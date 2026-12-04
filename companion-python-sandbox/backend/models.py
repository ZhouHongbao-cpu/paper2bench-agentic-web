"""Pydantic 请求/响应与 SSE 数据模型（严格对齐 `docs/api_contract.md`）。"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class PaperSection(BaseModel):
    section_id: str
    title: str
    text: str
    formulas: List[str] = Field(default_factory=list)
    highlight_tags: List[str] = Field(default_factory=list)


class ParamPreset(BaseModel):
    id: str
    label: str
    description: str = ""
    find_pattern: str = ""
    replace_with: str = ""
    canonical_assignments: Dict[str, str] = Field(default_factory=dict)
    expected_effect: str = "PASS"


class PaperMetadata(BaseModel):
    paper_id: str
    title: str
    short_title: str
    authors: List[str] = Field(default_factory=list)
    venue: str = ""
    year: int = 2025
    domain_tags: List[str] = Field(default_factory=list)
    abstract_summary: str = ""
    default_query: str = ""
    param_presets: List[ParamPreset] = Field(default_factory=list)
    sections: List[PaperSection] = Field(default_factory=list)


class SamplesResponse(BaseModel):
    samples: List[PaperMetadata]


class PaperUploadJSONRequest(BaseModel):
    title: Optional[str] = None
    content: str = Field(..., min_length=1, description="论文 Markdown 或纯文本正文")


class PaperUploadResponse(BaseModel):
    paper_id: str
    title: str
    short_title: str
    source_type: str
    char_count: int
    page_count: int
    domain_tags: List[str] = Field(default_factory=list)
    abstract_summary: str = ""
    default_query: str = ""
    param_presets: List[ParamPreset] = Field(default_factory=list)
    sections: List[PaperSection] = Field(default_factory=list)


class ExecuteRequest(BaseModel):
    code: str = Field(..., min_length=1)
    paper_id: Optional[str] = None
    timeout_sec: float = Field(default=12.0, ge=1.0, le=20.0)


class TestAssertionResult(BaseModel):
    name: str
    passed: bool
    actual: str = ""
    expected: str = ""
    detail: str = ""


class SecurityAuditResult(BaseModel):
    passed: bool
    ast_checked: bool = True
    blocked_reasons: List[str] = Field(default_factory=list)
    allowed_imports: List[str] = Field(default_factory=list)
    sandbox_mode: str = "ast_whitelist_isolated_subprocess"


class ExecuteResponse(BaseModel):
    ok: bool
    exit_code: int
    stdout: str
    stderr: str
    duration_ms: int
    metrics: Dict[str, Any] = Field(default_factory=dict)
    tests: List[TestAssertionResult] = Field(default_factory=list)
    charts_base64: List[str] = Field(default_factory=list)
    security_audit: SecurityAuditResult


class ProviderTestRequest(BaseModel):
    provider: str = Field(default="dashscope_qwen")
    api_key: Optional[str] = None
    model_name: Optional[str] = None


class RagSearchRequest(BaseModel):
    paper_id: str
    query: str = Field(..., min_length=1)
    top_k: int = Field(default=3, ge=1, le=10)


class RagHit(BaseModel):
    section_id: str
    title: str
    score: float
    snippet: str
    matched_terms: List[str] = Field(default_factory=list)


class RagSearchResponse(BaseModel):
    paper_id: str
    query: str
    engine: str
    elapsed_ms: float
    hits: List[RagHit] = Field(default_factory=list)


class HealthProviderItem(BaseModel):
    id: str
    label: str
    vendor: str
    model_name: str
    configured: bool
    status: str
    name: Optional[str] = None
    badge_label: Optional[str] = None
    model: Optional[str] = None
    endpoint: Optional[str] = None


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str = "1.0.0"
    default_mode: str
    live_available: bool
    sandbox_ready: bool = True
    rag_ready: bool = True
    providers: List[HealthProviderItem]
    timestamp: str
