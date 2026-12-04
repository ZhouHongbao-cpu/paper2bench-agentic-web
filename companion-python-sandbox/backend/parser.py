"""论文多格式解析器（PDF / Markdown / TXT / JSON 文本）。

严格对齐 `docs/api_contract.md` 第 3.3 节返回结构：
优先使用 `pymupdf` (fitz)，其次兜底 `pypdf`、`pdfplumber`，
自动切分结构化章节 `section_id`，抽取公式、核心声明、关键词与语义高亮标签。
"""

from __future__ import annotations

import io
import re
import uuid
from typing import Any, Dict, List, Optional, Tuple


HEADING_RE = re.compile(
    r"^(?:"
    r"(?P<md>#{1,4})\s+(?P<md_title>.+)"
    r"|(?P<num>\d+(?:\.\d+)?)\s*[\.\):]?\s+(?P<num_title>[A-Z\u4e00-\u9fff][^\n]{2,80})"
    r"|(?P<std>Abstract|Introduction|Background|Related Work|Method|Methodology|"
    r"Architecture|Model|Experiments|Evaluation|Results|Discussion|Limitations|"
    r"Conclusion|Appendix|References|摘要|引言|相关工作|方法|模型架构|实验|局限性|结论)\s*[:：]?$"
    r")$",
    re.IGNORECASE,
)

FORMULA_PATTERNS = [
    re.compile(r"\$\$([^$]{4,240})\$\$"),
    re.compile(r"\$([^$\n]{4,160})\$"),
    re.compile(r"\\\[([^\]]{4,240})\\\]"),
]

EQUATION_LINE_RE = re.compile(
    r"([A-Za-z_][A-Za-z0-9_()\s,*+\-/^]{1,40}\s*=\s*[^。；;\n]{3,100})"
)

TAG_KEYWORDS: List[Tuple[str, Tuple[str, ...]]] = [
    ("Architecture", ("architecture", "layer", "transformer", "attention", "moe", "router", "架构", "模块", "编码器")),
    ("Loss Function", ("loss", "objective", "gradient", "regulariz", "aux", "损失", "梯度", "优化目标")),
    ("Complexity", ("flops", "memory", "kv-cache", "o(n", "latency", "bandwidth", "显存", "复杂度", "加速")),
    ("Benchmark", ("experiment", "benchmark", "ablation", "accuracy", "pass", "cv", "实验", "消融", "基准")),
    ("Limitation", ("limitation", "threat", "assumption", "fail", "risk", "degrade", "局限", "假设", "风险")),
    ("Theorem / Math", ("theorem", "lemma", "bound", "invariant", "norm", "softmax", "定理", "下界", "不变性")),
]


def _extract_pdf_text(file_bytes: bytes) -> Tuple[str, int, str]:
    """提取 PDF 文本，返回 (text, page_count, engine_used)。"""
    try:
        try:
            import pymupdf as fitz  # type: ignore
        except ImportError:
            import fitz  # type: ignore

        doc = fitz.open(stream=file_bytes, filetype="pdf")
        pages = [page.get_text("text") for page in doc]
        page_count = len(pages)
        doc.close()
        text = "\n\n".join(pages).strip()
        if text:
            return text, page_count, "pymupdf"
    except Exception:
        pass

    try:
        from pypdf import PdfReader  # type: ignore

        reader = PdfReader(io.BytesIO(file_bytes))
        pages = [(page.extract_text() or "") for page in reader.pages]
        text = "\n\n".join(pages).strip()
        if text:
            return text, len(pages), "pypdf"
    except Exception:
        pass

    try:
        import pdfplumber  # type: ignore

        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            pages = [(page.extract_text() or "") for page in pdf.pages]
            text = "\n\n".join(pages).strip()
            return text, len(pages), "pdfplumber"
    except Exception as exc:
        raise ValueError(f"无法解析 PDF 文件：{exc}") from exc


def _extract_formulas(text: str, limit: int = 4) -> List[str]:
    """从段落中抽取 LaTeX 或关键数学表达式。"""
    found: List[str] = []
    seen = set()

    for pat in FORMULA_PATTERNS:
        for match in pat.findall(text):
            expr = " ".join(match.strip().split())
            if 4 <= len(expr) <= 180 and expr not in seen:
                seen.add(expr)
                found.append(expr)
                if len(found) >= limit:
                    return found

    for match in EQUATION_LINE_RE.findall(text):
        expr = " ".join(match.strip().split())
        if "http" in expr.lower() or len(expr) > 120:
            continue
        if any(sym in expr for sym in ("+", "-", "*", "/", "^", "(", "sum", "softmax", "max", "exp", "O(")):
            if expr not in seen:
                seen.add(expr)
                found.append(expr)
                if len(found) >= limit:
                    return found

    return found


def _infer_tags(title: str, text: str) -> List[str]:
    haystack = f"{title} {text}".lower()
    tags: List[str] = []
    for tag, keywords in TAG_KEYWORDS:
        if any(kw in haystack for kw in keywords):
            tags.append(tag)
        if len(tags) >= 3:
            break
    if not tags:
        tags.append("Key Section")
    return tags


def _slugify_section_id(index: int, title: str) -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")
    ascii_part = ascii_part[:20] if ascii_part else f"part_{index}"
    return f"sec_{index}_{ascii_part}"


def parse_paper_text(
    raw_text: str,
    title: Optional[str] = None,
    filename: Optional[str] = None,
    paper_id: Optional[str] = None,
    page_count: int = 1,
    source_type: str = "json",
    parser_engine: str = "markdown_text",
) -> Dict[str, Any]:
    """将纯文本/Markdown 论文结构化切分为符合契约的上传论文对象。"""
    cleaned = raw_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not cleaned:
        raise ValueError("论文内容为空，无法解析。")

    lines = cleaned.split("\n")
    detected_title = (title or "").strip()

    content_start_idx = 0
    if not detected_title:
        for idx, line in enumerate(lines[:10]):
            s = line.strip()
            if not s:
                continue
            if s.startswith("# "):
                detected_title = s.lstrip("#").strip()
                content_start_idx = idx + 1
                break
            if 5 <= len(s) <= 140:
                detected_title = s.lstrip("#").strip()
                content_start_idx = idx + 1
                break
    if not detected_title:
        detected_title = (filename or "Uploaded Research Paper").rsplit(".", 1)[0]

    raw_sections: List[Tuple[str, List[str]]] = []
    current_title = "Abstract"
    current_lines: List[str] = []

    for line in lines[content_start_idx:]:
        stripped = line.strip()
        m = HEADING_RE.match(stripped)
        if m and len(stripped) <= 95:
            if current_lines and "".join(current_lines).strip():
                raw_sections.append((current_title, current_lines))
            if m.group("md_title"):
                current_title = m.group("md_title").strip()
            elif m.group("num_title"):
                current_title = f"{m.group('num')}. {m.group('num_title').strip()}"
            else:
                current_title = stripped.rstrip(":：")
            current_lines = []
        else:
            current_lines.append(line)

    if current_lines and "".join(current_lines).strip():
        raw_sections.append((current_title, current_lines))

    # 若未检测到多标题，按段落智能切分为 3~5 个章节以支撑图谱和溯源
    if len(raw_sections) <= 1:
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", cleaned) if p.strip()]
        if len(paragraphs) >= 3:
            bucket_titles = [
                "1. Abstract & Motivation",
                "2. Problem Formulation",
                "3. Core Methodology",
                "4. Experiments & Metrics",
                "5. Limitations & Outlook",
            ]
            chunk_size = max(1, (len(paragraphs) + 3) // 4)
            raw_sections = []
            for idx in range(0, len(paragraphs), chunk_size):
                chunk = paragraphs[idx : idx + chunk_size]
                sec_name = bucket_titles[min(len(raw_sections), len(bucket_titles) - 1)]
                raw_sections.append((sec_name, chunk))

    sections: List[Dict[str, Any]] = []
    for idx, (sec_title, sec_lines) in enumerate(raw_sections[:12], start=1):
        sec_text = "\n".join(sec_lines).strip()
        sec_text = re.sub(r"\n{3,}", "\n\n", sec_text)
        if not sec_text:
            continue
        truncated_text = sec_text[:2400]
        sections.append(
            {
                "section_id": _slugify_section_id(idx, sec_title),
                "title": sec_title,
                "text": truncated_text,
                "formulas": _extract_formulas(truncated_text),
                "highlight_tags": _infer_tags(sec_title, truncated_text),
            }
        )

    if not sections:
        sections.append(
            {
                "section_id": "sec_1_overview",
                "title": "Abstract",
                "text": cleaned[:2400],
                "formulas": _extract_formulas(cleaned[:2400]),
                "highlight_tags": _infer_tags(detected_title, cleaned[:2400]),
            }
        )

    abstract_summary = sections[0]["text"][:280].replace("\n", " ")
    for sec in sections:
        if "abstract" in sec["title"].lower() or "摘要" in sec["title"]:
            abstract_summary = sec["text"][:280].replace("\n", " ")
            break

    domain_tags: List[str] = ["Uploaded Paper"]
    for sec in sections:
        for t in sec["highlight_tags"]:
            if t not in domain_tags:
                domain_tags.append(t)
            if len(domain_tags) >= 4:
                break

    pid = paper_id or f"upload_{uuid.uuid4().hex[:8]}"
    short_title = detected_title[:24] + ("…" if len(detected_title) > 24 else "")

    return {
        "paper_id": pid,
        "title": detected_title,
        "short_title": short_title,
        "authors": [f"Uploaded ({filename or 'inline'})"],
        "venue": f"Custom Upload · {parser_engine}",
        "year": 2025,
        "source_type": source_type,
        "char_count": len(cleaned),
        "page_count": page_count,
        "domain_tags": domain_tags,
        "abstract_summary": abstract_summary,
        "default_query": "核心方法、数学假设与潜在实验漏洞是什么？",
        "param_presets": [
            {
                "id": "custom_default",
                "label": "✅ 基准推荐配置 (SCALE=1.0)",
                "description": "按提取的核心方法运行数值稳定与收敛基准，验证全部断言 PASS。",
                "find_pattern": "ABLATION_REG_WEIGHT = 0.0",
                "replace_with": "ABLATION_REG_WEIGHT = 0.05",
                "canonical_assignments": {"ABLATION_REG_WEIGHT": "0.05"},
                "expected_effect": "PASS",
            },
            {
                "id": "custom_ablation_attack",
                "label": "💥 破坏实验：移除核心正则/约束 (0.0)",
                "description": "将核心约束权重归零，现场检验方法假设稳健性与收敛退化。",
                "find_pattern": "ABLATION_REG_WEIGHT = 0.05",
                "replace_with": "ABLATION_REG_WEIGHT = 0.0",
                "canonical_assignments": {"ABLATION_REG_WEIGHT": "0.0"},
                "expected_effect": "FAIL",
            },
        ],
        "sections": sections,
    }


def parse_uploaded_file(
    file_bytes: bytes,
    filename: str,
    title: Optional[str] = None,
) -> Dict[str, Any]:
    """根据文件扩展名自动路由到 PDF 或纯文本/Markdown 解析器。"""
    lower_name = (filename or "").lower()
    if lower_name.endswith(".pdf") or file_bytes[:4] == b"%PDF":
        raw_text, page_count, engine = _extract_pdf_text(file_bytes)
        return parse_paper_text(
            raw_text=raw_text,
            title=title,
            filename=filename,
            page_count=page_count,
            source_type="pdf",
            parser_engine=engine,
        )

    if lower_name.endswith(".md") or lower_name.endswith(".markdown"):
        source_type = "markdown"
    elif lower_name.endswith(".txt") or not lower_name:
        source_type = "txt"
    else:
        raise ValueError(f"不支持的文件格式：{filename}（仅支持 .pdf / .md / .txt）")

    raw_text = ""
    for enc in ("utf-8-sig", "utf-8", "gb18030", "latin-1"):
        try:
            raw_text = file_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue

    return parse_paper_text(
        raw_text=raw_text,
        title=title,
        filename=filename,
        page_count=1,
        source_type=source_type,
        parser_engine="text_decoder",
    )
