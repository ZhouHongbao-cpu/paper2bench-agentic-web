"""Paper2Bench FastAPI 主入口（REST API + SSE 多智能体流式引擎 + 同源前端静态托管）。

严格对齐 `docs/api_contract.md` 冻结契约：
- 默认单端口 `http://127.0.0.1:8765`
- 挂载 CORS 支持本地分离调试
- 启动时预加载 2 篇经典微缩论文并自动构建本地混合向量 RAG 索引
- 所有非 200 业务异常返回标准 `{"detail": ..., "error_code": ...}`
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from . import __version__
from .executor import execute_python_sandbox
from .models import (
    ExecuteRequest,
    ProviderTestRequest,
    RagSearchRequest,
)
from .parser import parse_paper_text, parse_uploaded_file
from .pipeline import stream_paper_analysis
from .providers import get_registry, get_vector_index
from .sample_papers import SAMPLE_PAPERS, list_sample_papers


MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB

PROJECT_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIR = PROJECT_ROOT / "frontend"


class APIError(Exception):
    """契约标准业务异常：`{"detail": "...", "error_code": "..."}`。"""

    def __init__(self, status_code: int, detail: str, error_code: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.error_code = error_code


# 进程内存论文存储（包含内置 2 篇 + 动态上传论文）
PAPER_STORE: Dict[str, Dict[str, Any]] = {}


def _bootstrap_builtin_papers() -> None:
    """启动时预加载内置 2 篇论文并构建本地向量 RAG 索引。"""
    vector_index = get_vector_index()
    for pid, paper in SAMPLE_PAPERS.items():
        PAPER_STORE[pid] = paper
        vector_index.index_sections(pid, paper["sections"])


app = FastAPI(
    title="Paper2Bench API",
    version=__version__,
    description="48h 黑客松 AI 科研 Agent 工作台：论文解构、双向溯源图谱、红队漏洞雷达与本地受限复现沙箱。",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(APIError)
async def handle_api_error(_request: Request, exc: APIError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "error_code": exc.error_code},
    )


@app.exception_handler(HTTPException)
async def handle_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": detail, "error_code": f"HTTP_{exc.status_code}"},
    )


# 初始化内置论文与本地向量索引
_bootstrap_builtin_papers()


@app.get("/api/health")
async def get_health() -> Dict[str, Any]:
    registry = get_registry()
    return {
        "status": "ok",
        "version": __version__,
        "default_mode": registry.default_mode(),
        "live_available": registry.live_available(),
        "sandbox_ready": True,
        "rag_ready": True,
        "providers": registry.health_providers_payload(),
        "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


@app.get("/api/samples")
async def get_samples() -> Dict[str, Any]:
    return {"samples": list_sample_papers()}


@app.post("/api/papers/upload")
async def upload_paper(request: Request) -> Dict[str, Any]:
    """同时支持 multipart/form-data (.pdf/.md/.txt) 与 application/json ({title, content}) 上传。"""
    content_type = (request.headers.get("content-type") or "").lower()
    paper: Optional[Dict[str, Any]] = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        upload_file = form.get("file")
        title_val = form.get("title")
        title_str = str(title_val).strip() if isinstance(title_val, str) and title_val.strip() else None

        if upload_file is None or not hasattr(upload_file, "read"):
            raise APIError(400, "multipart 请求中缺少 `file` 字段。", "MISSING_FILE")

        file_bytes = await upload_file.read()
        if not file_bytes:
            raise APIError(400, "上传的文件内容为空。", "EMPTY_FILE")
        if len(file_bytes) > MAX_UPLOAD_BYTES:
            raise APIError(413, "上传文件超过 10MB 大小限制。", "FILE_TOO_LARGE")

        filename = getattr(upload_file, "filename", None) or "uploaded.md"
        try:
            paper = parse_uploaded_file(file_bytes=file_bytes, filename=filename, title=title_str)
        except ValueError as exc:
            raise APIError(400, str(exc), "INVALID_PAPER_FILE") from exc

    elif "application/json" in content_type or not content_type:
        try:
            body = await request.json()
        except Exception as exc:
            raise APIError(400, f"无效的 JSON 请求体：{exc}", "INVALID_JSON") from exc

        if not isinstance(body, dict):
            raise APIError(400, "JSON 请求体必须为对象。", "INVALID_JSON")

        content = str(body.get("content") or "").strip()
        title = str(body.get("title") or "").strip() or None
        if not content:
            raise APIError(400, "论文正文 `content` 不能为空。", "EMPTY_CONTENT")
        if len(content.encode("utf-8")) > MAX_UPLOAD_BYTES:
            raise APIError(413, "论文文本超过 10MB 大小限制。", "CONTENT_TOO_LARGE")

        try:
            paper = parse_paper_text(raw_text=content, title=title, source_type="json", parser_engine="json_text")
        except ValueError as exc:
            raise APIError(400, str(exc), "INVALID_PAPER_CONTENT") from exc
    else:
        raise APIError(
            400,
            f"不支持的 Content-Type: {content_type}，请使用 multipart/form-data 或 application/json。",
            "UNSUPPORTED_MEDIA_TYPE",
        )

    assert paper is not None
    PAPER_STORE[paper["paper_id"]] = paper
    get_vector_index().index_sections(paper["paper_id"], paper["sections"])

    return {
        "paper_id": paper["paper_id"],
        "title": paper["title"],
        "short_title": paper["short_title"],
        "source_type": paper.get("source_type", "json"),
        "char_count": paper.get("char_count", 0),
        "page_count": paper.get("page_count", 1),
        "domain_tags": paper.get("domain_tags", []),
        "abstract_summary": paper.get("abstract_summary", ""),
        "default_query": paper.get("default_query", ""),
        "param_presets": paper.get("param_presets", []),
        "sections": paper["sections"],
    }


@app.get("/api/analyze/stream")
async def analyze_stream(
    paper_id: str = Query(..., description="论文 ID（内置 ID 或 upload_*）"),
    mode: str = Query("AUTO", description="AUTO | DEMO_FALLBACK | LIVE"),
    provider: str = Query("dashscope_qwen", description="dashscope_qwen | modelscope | openai_compat"),
    query: str = Query("", description="可选聚焦问题，用于本地向量 RAG 检索"),
) -> StreamingResponse:
    paper = PAPER_STORE.get(paper_id)
    if paper is None:
        raise APIError(404, f"未找到指定的论文 paper_id: {paper_id}", "PAPER_NOT_FOUND")

    generator = stream_paper_analysis(
        paper=paper,
        requested_mode=mode,
        provider_id=provider,
        query=query,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/execute")
async def execute_code(payload: ExecuteRequest) -> Dict[str, Any]:
    """在受限 AST 白名单 + 隔离 `-I` 子进程沙箱中真实运行 Python 代码。"""
    result = await asyncio.to_thread(
        execute_python_sandbox,
        payload.code,
        payload.timeout_sec,
    )
    return result


@app.get("/api/providers")
async def list_providers() -> Dict[str, Any]:
    return get_registry().providers_payload()


@app.post("/api/providers/test")
async def test_provider(payload: ProviderTestRequest) -> Dict[str, Any]:
    return await get_registry().test_provider(
        payload.provider,
        api_key=payload.api_key,
        model_name=payload.model_name,
    )


@app.post("/api/rag/search")
async def rag_search(payload: RagSearchRequest) -> Dict[str, Any]:
    paper = PAPER_STORE.get(payload.paper_id)
    if paper is None:
        raise APIError(404, f"未找到指定的论文 paper_id: {payload.paper_id}", "PAPER_NOT_FOUND")

    vector_index = get_vector_index()
    if not vector_index.has_paper(payload.paper_id):
        vector_index.index_sections(payload.paper_id, paper["sections"])

    return vector_index.search_paper(
        paper_id=payload.paper_id,
        query=payload.query,
        top_k=payload.top_k,
    )


# 静态托管前端目录（单端口直接访问全站），放在所有 /api/* 路由之后避免拦截 API
@app.get("/", include_in_schema=False)
async def serve_frontend_index() -> Any:
    index_path = FRONTEND_DIR / "index.html"
    if index_path.is_file():
        return FileResponse(index_path)
    return JSONResponse(
        {
            "service": "Paper2Bench Backend",
            "status": "ok",
            "message": "Frontend index.html not yet generated; /api/* endpoints are ready.",
        }
    )


@app.get("/{file_path:path}", include_in_schema=False)
async def serve_frontend_assets(file_path: str) -> Any:
    if file_path.startswith("api/"):
        raise APIError(404, f"API 路由不存在: /{file_path}", "API_NOT_FOUND")
    if not FRONTEND_DIR.is_dir():
        raise APIError(404, "Frontend directory not ready.", "FRONTEND_NOT_READY")
    frontend_root = FRONTEND_DIR.resolve()
    candidate = (frontend_root / file_path).resolve()
    try:
        candidate.relative_to(frontend_root)
    except ValueError as exc:
        raise APIError(403, "Forbidden static path.", "FORBIDDEN_PATH") from exc
    if candidate.is_file():
        return FileResponse(candidate)
    index_path = frontend_root / "index.html"
    if index_path.is_file():
        return FileResponse(index_path)
    raise APIError(404, f"Static file not found: {file_path}", "FILE_NOT_FOUND")
