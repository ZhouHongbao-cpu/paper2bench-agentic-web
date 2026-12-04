"""4-Agent DAG 流式编排器（`paper_parser` -> `diagram_architect` -> `bench_coder` -> `logic_critic`）。

核心特性：
1. 严格支持 `AUTO` / `LIVE` / `DEMO_FALLBACK` 三态请求与诚实状态汇报；
2. 无论 `LIVE` 还是 `DEMO_FALLBACK`，本地向量 RAG 检索均为 100% 真实运算；
3. 当用户选择 `LIVE` 但未配置 API Key 或运行中途遇到网络/超时/格式异常时，
   自动捕获 `ProviderUnavailableError` 并无缝降级至 `DEMO_FALLBACK` 继续完整发射全部 9 类 SSE 事件，
   绝不中途断流，且在 `session_start` / `error` / `telemetry` / `done` 中透明披露 `effective_mode` 与 `fallback_reason`。
"""

from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, AsyncGenerator, Dict, List, Optional

from .demo_cache import DIAGRAM_LEGEND, get_demo_bundle
from .executor import audit_code_ast
from .providers import (
    ProviderUnavailableError,
    TelemetryTracker,
    get_registry,
    get_vector_index,
)


REQUIRED_RADAR_DIMS = ("创新性", "数学完备性", "实验可复现性", "工程可落地性", "假设稳健性")
_CODE_FENCE_RE = re.compile(r"```(?:python)?\s*([\s\S]*?)\s*```", re.IGNORECASE)


def format_sse(event: str, data: Dict[str, Any]) -> str:
    """编码标准单行 JSON SSE 帧：`event: <type>\\ndata: <json>\\n\\n`。"""
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return f"event: {event}\ndata: {payload}\n\n"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _chunk_code_for_stream(code: str, target_chunks: int = 18) -> List[str]:
    """按行均匀切分 Python 代码用于丝滑打字机流式输出。"""
    lines = code.splitlines(keepends=True)
    if not lines:
        return [code]
    chunk_size = max(1, (len(lines) + target_chunks - 1) // target_chunks)
    return ["".join(lines[i : i + chunk_size]) for i in range(0, len(lines), chunk_size)]


def _build_paper_context(paper: Dict[str, Any], rag_hits: List[Dict[str, Any]]) -> str:
    parts = [f"论文标题：{paper.get('title', '')}", f"摘要：{paper.get('abstract_summary', '')}"]
    for sec in paper.get("sections", [])[:6]:
        formulas = " ; ".join(sec.get("formulas") or [])
        parts.append(
            f"[{sec['section_id']}] {sec['title']}\n{sec.get('text', '')[:500]}"
            + (f"\n公式：{formulas}" if formulas else "")
        )
    if rag_hits:
        hit_desc = ", ".join(f"{h['section_id']}({h['score']})" for h in rag_hits)
        parts.append(f"本地向量检索最相关章节：{hit_desc}")
    return "\n\n".join(parts)


def _validate_live_diagram(raw: Dict[str, Any], valid_section_ids: List[str], fallback: Dict[str, Any]) -> Dict[str, Any]:
    """校验 LIVE 模型生成的图谱 JSON，并确保每个节点带合法坐标与 linked_section_id。"""
    nodes = raw.get("nodes")
    edges = raw.get("edges")
    if not isinstance(nodes, list) or len(nodes) < 3 or not isinstance(edges, list):
        return fallback

    default_sec = valid_section_ids[0] if valid_section_ids else "sec_abstract"
    grid_positions = [
        (24, 118),
        (208, 40),
        (208, 196),
        (414, 40),
        (414, 196),
        (620, 118),
    ]
    clean_nodes: List[Dict[str, Any]] = []
    node_ids = set()
    for idx, n in enumerate(nodes[:6]):
        if not isinstance(n, dict):
            continue
        nid = str(n.get("id") or f"node_{idx + 1}")
        node_ids.add(nid)
        linked = str(n.get("linked_section_id") or default_sec)
        if valid_section_ids and linked not in valid_section_ids:
            linked = valid_section_ids[idx % len(valid_section_ids)]
        gx, gy = grid_positions[min(idx, len(grid_positions) - 1)]
        kind = str(n.get("kind") or "router")
        if kind not in {"input", "router", "loss", "expert", "risk"}:
            kind = "router"
        clean_nodes.append(
            {
                "id": nid,
                "label": str(n.get("label") or f"Module {idx + 1}")[:26],
                "sublabel": str(n.get("sublabel") or "")[:28],
                "layer": int(n.get("layer", idx // 2)),
                "kind": kind,
                "linked_section_id": linked,
                "x": gx,
                "y": gy,
                "width": 166 if idx not in (0, 5) else 156,
                "height": 76,
                "tooltip": str(n.get("tooltip") or n.get("label") or ""),
            }
        )

    if len(clean_nodes) < 3:
        return fallback

    clean_edges: List[Dict[str, Any]] = []
    for idx, e in enumerate(edges[:10]):
        if not isinstance(e, dict):
            continue
        src, dst = str(e.get("source") or ""), str(e.get("target") or "")
        if src in node_ids and dst in node_ids and src != dst:
            clean_edges.append(
                {
                    "id": str(e.get("id") or f"e{idx + 1}"),
                    "source": src,
                    "target": dst,
                    "label": str(e.get("label") or "")[:14],
                    "style": "dashed" if e.get("style") == "dashed" else "solid",
                }
            )

    if not clean_edges:
        return fallback

    return {
        "diagram_type": "architecture_flow",
        "title": str(raw.get("title") or fallback["title"]),
        "subtitle": str(raw.get("subtitle") or fallback["subtitle"]),
        "nodes": clean_nodes,
        "edges": clean_edges,
        "svg_spec": {
            "viewBox": "0 0 820 320",
            "theme": "dark_neon",
            "legend": DIAGRAM_LEGEND,
        },
    }


def _validate_live_critic(raw: Dict[str, Any], valid_section_ids: List[str], fallback: Dict[str, Any]) -> Dict[str, Any]:
    """校验 LIVE 模型生成的 5 维红队雷达，确保严格包含 5 个规定中文维度。"""
    dims = raw.get("dimensions")
    vulns = raw.get("vulnerabilities")
    if not isinstance(dims, list) or not isinstance(vulns, list) or not vulns:
        return fallback

    dim_map: Dict[str, Dict[str, Any]] = {}
    for d in dims:
        if isinstance(d, dict) and isinstance(d.get("name"), str):
            score = max(10, min(100, int(d.get("score", 75))))
            dim_map[d["name"].strip()] = {
                "name": d["name"].strip(),
                "score": score,
                "max_score": 100,
                "comment": str(d.get("comment") or "")[:140],
            }

    fallback_map = {d["name"]: d for d in fallback["dimensions"]}
    normalized_dims = [dim_map.get(name, fallback_map[name]) for name in REQUIRED_RADAR_DIMS]
    overall = int(round(sum(d["score"] for d in normalized_dims) / len(normalized_dims)))

    default_sec = valid_section_ids[0] if valid_section_ids else "sec_abstract"
    normalized_vulns: List[Dict[str, Any]] = []
    for idx, v in enumerate(vulns[:4]):
        if not isinstance(v, dict):
            continue
        sev = str(v.get("severity") or "MEDIUM").upper()
        if sev not in {"CRITICAL", "HIGH", "MEDIUM", "LOW"}:
            sev = "MEDIUM"
        sec_id = str(v.get("section_id") or default_sec)
        if valid_section_ids and sec_id not in valid_section_ids:
            sec_id = valid_section_ids[idx % len(valid_section_ids)]
        normalized_vulns.append(
            {
                "id": str(v.get("id") or f"vuln_live_{idx + 1}"),
                "severity": sev,
                "title": str(v.get("title") or "关键假设风险"),
                "section_id": sec_id,
                "evidence": str(v.get("evidence") or ""),
                "fix_suggestion": str(v.get("fix_suggestion") or ""),
                "tunable_param": str(v.get("tunable_param") or ""),
            }
        )

    if not normalized_vulns:
        return fallback

    risk_level = str(raw.get("risk_level") or ("HIGH" if overall < 75 else "MEDIUM")).upper()
    if risk_level not in {"HIGH", "MEDIUM", "LOW"}:
        risk_level = "MEDIUM"

    return {
        "dimensions": normalized_dims,
        "overall_score": overall,
        "risk_level": risk_level,
        "verdict": str(raw.get("verdict") or fallback["verdict"]),
        "vulnerabilities": normalized_vulns,
    }


async def stream_paper_analysis(
    paper: Dict[str, Any],
    *,
    requested_mode: str = "AUTO",
    provider_id: str = "dashscope_qwen",
    query: str = "",
) -> AsyncGenerator[str, None]:
    """执行 4-Agent DAG 流式解构，逐帧 yield 标准 SSE 文本块。"""
    t_run_start = time.perf_counter()
    run_id = f"run_{uuid.uuid4().hex[:8]}"
    paper_id = paper["paper_id"]
    sections = paper.get("sections", [])
    valid_section_ids = [s["section_id"] for s in sections]

    registry = get_registry()
    vector_index = get_vector_index()

    # 确保该论文已建立本地向量索引
    if not vector_index.has_paper(paper_id):
        vector_index.index_sections(paper_id, sections)

    resolution = registry.resolve_mode(requested_mode=requested_mode, provider_id=provider_id)
    effective_mode = resolution.effective_mode
    fallback_reason = resolution.fallback_reason
    provider = resolution.provider

    tracker = TelemetryTracker(
        provider=resolution.provider_id,
        provider_label=resolution.provider_label,
        model_name=resolution.model_name,
        mode=resolution.requested_mode,
        effective_mode=effective_mode,
    )

    # 1. session_start（必发，第 1 帧）
    session_payload = {
        "run_id": run_id,
        "paper_id": paper_id,
        **resolution.to_session_fields(),
        "started_at": _utc_now_iso(),
    }
    yield format_sse("session_start", session_payload)

    # 预发送其余 3 个 Agent 排队状态，点亮 DAG 管线骨架
    yield format_sse(
        "agent_status",
        {
            "agent_id": "paper_parser",
            "label": "论文解析 & 本地RAG",
            "status": "running",
            "progress": 25,
            "detail": f"正在结构化解析 {len(sections)} 个章节并执行本地混合向量检索…",
            "elapsed_ms": 15,
        },
    )
    for aid, alabel in (
        ("diagram_architect", "原理架构图谱设计"),
        ("bench_coder", "最小复现实验生成"),
        ("logic_critic", "红队逻辑漏洞审计"),
    ):
        yield format_sse(
            "agent_status",
            {
                "agent_id": aid,
                "label": alabel,
                "status": "queued",
                "progress": 0,
                "detail": "等待上游论文解析与证据检索完成",
                "elapsed_ms": 0,
            },
        )

    # === Agent 1: paper_parser（100% 真实本地向量 RAG 检索）===
    t_a1 = time.perf_counter()
    effective_query = (query or "").strip() or paper.get("default_query") or paper.get("title", "")
    rag_hits = vector_index.search(query=effective_query, top_k=3, paper_id=paper_id)
    tracker.record_rag_hits(len(rag_hits))
    bundle = get_demo_bundle(paper, rag_hits=rag_hits)
    paper_context = _build_paper_context(paper, rag_hits)
    tracker.add_prompt_text(paper_context)

    if effective_mode == "DEMO_FALLBACK":
        await asyncio.sleep(0.18)

    tracker.mark_first_token()
    a1_ms = max(18, int((time.perf_counter() - t_a1) * 1000))
    yield format_sse(
        "paper_highlights",
        {
            "paper_id": paper_id,
            "sections": bundle["highlights_sections"],
            "key_claims": bundle["key_claims"],
            "rag_hits": rag_hits,
        },
    )
    yield format_sse(
        "agent_status",
        {
            "agent_id": "paper_parser",
            "label": "论文解析 & 本地RAG",
            "status": "done",
            "progress": 100,
            "detail": f"抽取 {len(sections)} 个结构化段落，本地向量 RAG 命中 {len(rag_hits)} 条高相关证据",
            "elapsed_ms": a1_ms,
        },
    )

    # === Agent 2: diagram_architect ===
    t_a2 = time.perf_counter()
    yield format_sse(
        "agent_status",
        {
            "agent_id": "diagram_architect",
            "label": "原理架构图谱设计",
            "status": "running",
            "progress": 45,
            "detail": "正在构建 6 节点模块数据流图并绑定左侧论文原文 section_id…",
            "elapsed_ms": 20,
        },
    )

    diagram_data = bundle["diagram"]
    diagram_status = "done"

    if effective_mode == "LIVE":
        try:
            sys_prompt = (
                "你是顶级 AI 论文架构图谱设计师。请严格返回 JSON 对象，包含 title, subtitle, nodes(5-6个), edges。"
                f"每个 node 必须包含 id, label, sublabel, layer(0-3), kind(input|router|loss|expert|risk), "
                f"linked_section_id(只能从 {valid_section_ids} 中选择), tooltip。"
            )
            live_diag = await provider.complete_json(
                messages=[{"role": "user", "content": paper_context}],
                system_prompt=sys_prompt,
                timeout=8.0,
            )
            tracker.record_usage(provider.last_usage)
            diagram_data = _validate_live_diagram(live_diag, valid_section_ids, bundle["diagram"])
        except ProviderUnavailableError as exc:
            effective_mode = "DEMO_FALLBACK"
            fallback_reason = exc.reason
            tracker.mark_fallback(exc.reason)
            diagram_status = "fallback"
            yield format_sse("error", exc.to_dict())
        except Exception as exc:
            effective_mode = "DEMO_FALLBACK"
            fallback_reason = f"LIVE 图谱生成异常({type(exc).__name__})，已无缝切换高保真离线引擎。"
            tracker.mark_fallback(fallback_reason)
            diagram_status = "fallback"
            yield format_sse(
                "error",
                {
                    "message": fallback_reason,
                    "error_code": "LIVE_PIPELINE_FALLBACK",
                    "recoverable": True,
                    "fallback_suggested": True,
                },
            )
    else:
        await asyncio.sleep(0.28)
        tracker.add_completion_text(json.dumps(diagram_data, ensure_ascii=False))

    a2_ms = max(25, int((time.perf_counter() - t_a2) * 1000))
    yield format_sse("diagram_ready", diagram_data)
    yield format_sse(
        "agent_status",
        {
            "agent_id": "diagram_architect",
            "label": "原理架构图谱设计",
            "status": diagram_status,
            "progress": 100,
            "detail": f"生成 {len(diagram_data['nodes'])} 节点 / {len(diagram_data['edges'])} 连线互动 SVG 原理图谱",
            "elapsed_ms": a2_ms,
        },
    )

    # === Agent 3: bench_coder（实时流式打字机生成纯 numpy+matplotlib 可运行复现代码）===
    t_a3 = time.perf_counter()
    yield format_sse(
        "agent_status",
        {
            "agent_id": "bench_coder",
            "label": "最小复现实验生成",
            "status": "running",
            "progress": 20,
            "detail": "正在流式编写纯 numpy + matplotlib 最小可运行复现基准与断言…",
            "elapsed_ms": 15,
        },
    )

    coder_status = "done"
    streamed_live_ok = False

    if effective_mode == "LIVE":
        try:
            code_sys_prompt = (
                "你是顶级 AI 科研复现工程师。请只输出纯 Python 代码（不要解释文字），"
                "严格只允许导入 math, json, numpy, matplotlib.pyplot，严禁导入 os/sys/subprocess/open，"
                "顶部放置清晰可调超参常量，运行输出 4 条 [PASS]/[FAIL] 断言、METRIC: key=value 指标，"
                "并用 matplotlib 绘制暗黑背景(#070b14) 双子图（不调用 plt.show()）。"
            )
            collected_parts: List[str] = []
            async for delta, usage in provider.stream_chat(
                messages=[{"role": "user", "content": paper_context}],
                system_prompt=code_sys_prompt,
                timeout=12.0,
            ):
                if usage:
                    tracker.record_usage(usage)
                if delta:
                    collected_parts.append(delta)

            raw_live_code = "".join(collected_parts).strip()
            m_fence = _CODE_FENCE_RE.search(raw_live_code)
            if m_fence:
                raw_live_code = m_fence.group(1).strip()

            audit = audit_code_ast(raw_live_code)
            if audit["passed"] and len(raw_live_code) > 120:
                chunks = _chunk_code_for_stream(raw_live_code, target_chunks=16)
                for idx, chunk in enumerate(chunks):
                    yield format_sse(
                        "code_chunk",
                        {
                            "delta": chunk,
                            "done": False,
                            "language": "python",
                            "chunk_index": idx,
                            "total_chunks": len(chunks),
                        },
                    )
                    await asyncio.sleep(0.03)
                yield format_sse(
                    "code_chunk",
                    {
                        "delta": "",
                        "done": True,
                        "language": "python",
                        "chunk_index": len(chunks),
                        "total_chunks": len(chunks),
                    },
                )
                streamed_live_ok = True
            else:
                raise ProviderUnavailableError(
                    reason="LIVE 模型生成的代码未通过本地 AST 安全白名单预检，已无缝切换经安全审计的参考复现基准。",
                    fallback_suggested=True,
                    provider_id=resolution.provider_id,
                    error_code="LIVE_CODE_AUDIT_FALLBACK",
                )
        except ProviderUnavailableError as exc:
            effective_mode = "DEMO_FALLBACK"
            fallback_reason = exc.reason
            tracker.mark_fallback(exc.reason)
            coder_status = "fallback"
            yield format_sse("error", exc.to_dict())
        except Exception as exc:
            effective_mode = "DEMO_FALLBACK"
            fallback_reason = f"LIVE 代码生成流中断({type(exc).__name__})，已无缝切换高保真复现基准。"
            tracker.mark_fallback(fallback_reason)
            coder_status = "fallback"
            yield format_sse(
                "error",
                {
                    "message": fallback_reason,
                    "error_code": "LIVE_CODE_FALLBACK",
                    "recoverable": True,
                    "fallback_suggested": True,
                },
            )

    if not streamed_live_ok:
        code_text = bundle["code"]
        tracker.add_completion_text(code_text)
        chunks = _chunk_code_for_stream(code_text, target_chunks=18)
        total_c = len(chunks)
        for idx, chunk in enumerate(chunks):
            yield format_sse(
                "code_chunk",
                {
                    "delta": chunk,
                    "done": False,
                    "language": "python",
                    "chunk_index": idx,
                    "total_chunks": total_c,
                },
            )
            if idx == total_c // 2:
                yield format_sse(
                    "agent_status",
                    {
                        "agent_id": "bench_coder",
                        "label": "最小复现实验生成",
                        "status": "running",
                        "progress": 65,
                        "detail": "正在写入自动化 [PASS]/[FAIL] 断言与暗黑 Matplotlib 对比图脚本…",
                        "elapsed_ms": int((time.perf_counter() - t_a3) * 1000),
                    },
                )
            await asyncio.sleep(0.055)
        yield format_sse(
            "code_chunk",
            {
                "delta": "",
                "done": True,
                "language": "python",
                "chunk_index": total_c,
                "total_chunks": total_c,
            },
        )

    a3_ms = max(40, int((time.perf_counter() - t_a3) * 1000))
    yield format_sse(
        "agent_status",
        {
            "agent_id": "bench_coder",
            "label": "最小复现实验生成",
            "status": coder_status,
            "progress": 100,
            "detail": "已生成 AST 白名单兼容的可执行复现代码，随时可点击一键沙箱运行",
            "elapsed_ms": a3_ms,
        },
    )

    # === Agent 4: logic_critic（5 维独立红队漏洞雷达）===
    t_a4 = time.perf_counter()
    yield format_sse(
        "agent_status",
        {
            "agent_id": "logic_critic",
            "label": "红队逻辑漏洞审计",
            "status": "running",
            "progress": 50,
            "detail": "正在从 5 个科研维度扫描隐藏假设、数学边界与可证伪漏洞…",
            "elapsed_ms": 15,
        },
    )

    critic_data = bundle["critic_radar"]
    critic_status = "done"

    if effective_mode == "LIVE":
        try:
            critic_sys_prompt = (
                "你是顶会尖锐红队审稿专家。请返回严格 JSON：dimensions（严格5项，name 必须为 "
                "创新性, 数学完备性, 实验可复现性, 工程可落地性, 假设稳健性，含 score(0-100), max_score=100, comment）、"
                f"overall_score, risk_level(LOW|MEDIUM|HIGH), verdict, vulnerabilities（3条，每条含 id, severity, title, "
                f"section_id(仅限 {valid_section_ids}), evidence, fix_suggestion, tunable_param）。"
            )
            live_critic = await provider.complete_json(
                messages=[{"role": "user", "content": paper_context}],
                system_prompt=critic_sys_prompt,
                timeout=8.0,
            )
            tracker.record_usage(provider.last_usage)
            critic_data = _validate_live_critic(live_critic, valid_section_ids, bundle["critic_radar"])
        except ProviderUnavailableError as exc:
            effective_mode = "DEMO_FALLBACK"
            fallback_reason = exc.reason
            tracker.mark_fallback(exc.reason)
            critic_status = "fallback"
            yield format_sse("error", exc.to_dict())
        except Exception:
            effective_mode = "DEMO_FALLBACK"
            tracker.mark_fallback("LIVE 红队审稿解析异常，已无缝切换高保真红队雷达。")
            critic_status = "fallback"
    else:
        await asyncio.sleep(0.24)
        tracker.add_completion_text(json.dumps(critic_data, ensure_ascii=False))

    a4_ms = max(25, int((time.perf_counter() - t_a4) * 1000))
    yield format_sse("critic_radar", critic_data)
    yield format_sse(
        "agent_status",
        {
            "agent_id": "logic_critic",
            "label": "红队逻辑漏洞审计",
            "status": critic_status,
            "progress": 100,
            "detail": f"综合稳健分 {critic_data['overall_score']}/100，锁定 {len(critic_data['vulnerabilities'])} 条高价值漏洞证据",
            "elapsed_ms": a4_ms,
        },
    )

    # === 遥测与收束帧 ===
    telemetry_payload = tracker.finish()
    telemetry_payload["requested_mode"] = resolution.requested_mode
    telemetry_payload["fallback_reason"] = fallback_reason
    registry.record_telemetry(resolution.provider_id, telemetry_payload)
    yield format_sse("telemetry", telemetry_payload)

    total_elapsed_ms = max(1, int((time.perf_counter() - t_run_start) * 1000))
    yield format_sse(
        "done",
        {
            "run_id": run_id,
            "summary": (
                f"4 个科研 Agent 已完成解构：生成 {len(diagram_data['nodes'])} 节点互动原理图谱、"
                f"可执行复现基准与 {len(critic_data['vulnerabilities'])} 条红队漏洞证据。"
            ),
            "effective_mode": effective_mode,
            "total_elapsed_ms": total_elapsed_ms,
        },
    )
