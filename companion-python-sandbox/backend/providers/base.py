"""Provider 基础抽象层、结构化降级异常与轻量环境变量/Token 辅助工具。

本模块严格零第三方重依赖（仅标准库），供 DashScope（阿里云百炼）、
ModelScope（魔搭）及通用 OpenAI 兼容端点统一继承。
"""

from __future__ import annotations

import json
import os
import re
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, AsyncGenerator, Mapping, Sequence

# 常见占位符密钥模式：避免用户仅复制 .env.example 未填写真实 Key 时误判为 LIVE
_PLACEHOLDER_PATTERNS = (
    "your_",
    "your-",
    "sk-xxx",
    "sk-your",
    "replace_me",
    "replace-me",
    "changeme",
    "placeholder",
    "<your",
    "example",
)

_CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_WORD_RE = re.compile(r"[A-Za-z0-9_]+")
_FENCE_JSON_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)\s*```", re.IGNORECASE)

_ENV_LOADED = False


def load_local_env(dotenv_path: Path | str | None = None, *, force: bool = False) -> bool:
    """轻量零依赖加载项目根目录 `.env` 文件（不覆盖已存在的系统环境变量）。"""
    global _ENV_LOADED
    if _ENV_LOADED and not force and dotenv_path is None:
        return False

    candidates: list[Path] = []
    if dotenv_path is not None:
        candidates.append(Path(dotenv_path))
    else:
        # backend/providers/base.py -> 项目根目录 Paper2Bench-Hackathon48h/.env
        project_root = Path(__file__).resolve().parents[2]
        candidates.append(project_root / ".env")
        cwd_env = Path.cwd() / ".env"
        if cwd_env != candidates[0]:
            candidates.append(cwd_env)

    loaded_any = False
    for path in candidates:
        if not path.is_file():
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except OSError:
            continue

        for raw_line in content.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("export "):
                line = line[7:].strip()
            if "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if not key:
                continue
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1]
            else:
                # 去除行尾注释（仅当 # 前有空格时）
                val = re.sub(r"\s+#.*$", "", val).strip()
            if key not in os.environ and val != "":
                os.environ[key] = val
        loaded_any = True
        break

    if dotenv_path is None:
        _ENV_LOADED = True
    return loaded_any


def is_valid_api_key(api_key: str | None) -> bool:
    """判断 API Key 是否为非空且非模板占位符。"""
    if not api_key:
        return False
    cleaned = api_key.strip()
    if len(cleaned) < 6:
        return False
    lowered = cleaned.lower()
    return not any(marker in lowered for marker in _PLACEHOLDER_PATTERNS)


def estimate_tokens(text: str | None) -> int:
    """中英混合文本的快速确定性 Token 估算器（无需 tiktoken）。"""
    if not text:
        return 0
    cjk_count = len(_CJK_RE.findall(text))
    word_count = len(_WORD_RE.findall(text))
    other_chars = max(0, len(text) - cjk_count - word_count * 4)
    estimated = int(round(cjk_count * 1.15 + word_count * 1.35 + other_chars * 0.25))
    return max(1, estimated)


def estimate_messages_tokens(
    messages: Sequence[Mapping[str, Any]],
    system_prompt: str | None = None,
) -> int:
    """估算对话上下文的总输入 Token 数。"""
    total = 0
    if system_prompt:
        total += estimate_tokens(system_prompt) + 4
    for msg in messages:
        content = msg.get("content", "")
        if isinstance(content, str):
            total += estimate_tokens(content) + 4
        elif isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and isinstance(part.get("text"), str):
                    total += estimate_tokens(part["text"])
            total += 4
    return max(1, total)


def extract_json_object(raw_text: str, *, provider_id: str | None = None) -> dict[str, Any]:
    """从大模型返回文本中鲁棒提取 JSON 对象，兼容 Markdown 代码块包裹。"""
    if not raw_text or not raw_text.strip():
        raise ProviderUnavailableError(
            "模型返回空内容，无法解析结构化 JSON。",
            fallback_suggested=True,
            provider_id=provider_id,
            error_code="EMPTY_JSON_RESPONSE",
        )

    cleaned = raw_text.strip()
    # 1. 直接解析
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # 2. 提取 ```json ... ``` 围栏块
    for match in _FENCE_JSON_RE.finditer(cleaned):
        candidate = match.group(1).strip()
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue

    # 3. 退化提取最外层 {...}
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        candidate = cleaned[start : end + 1]
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

    raise ProviderUnavailableError(
        "模型输出未遵循合法 JSON 对象格式，建议降级至离线高保真引擎。",
        fallback_suggested=True,
        provider_id=provider_id,
        error_code="INVALID_JSON_RESPONSE",
    )


class ProviderUnavailableError(RuntimeError):
    """结构化模型不可用/降级异常。

    当缺少 API Key、网络断开、超时、限流或上游返回异常时抛出，
    供 `backend/pipeline.py` 捕获并无感切换至 `DEMO_FALLBACK`，
    同时向前端透明汇报 `effective_mode="DEMO_FALLBACK"` 与精确降级原因。
    """

    def __init__(
        self,
        reason: str,
        fallback_suggested: bool = True,
        *,
        provider_id: str | None = None,
        error_code: str = "PROVIDER_UNAVAILABLE",
        status_code: int | None = None,
        cause: Exception | None = None,
    ) -> None:
        super().__init__(reason)
        self.reason = reason
        self.fallback_suggested = fallback_suggested
        self.provider_id = provider_id
        self.error_code = error_code
        self.status_code = status_code
        self.cause = cause

    def to_dict(self) -> dict[str, Any]:
        """转换为兼容 SSE `error` 事件的结构化字典（不含任何敏感密钥）。"""
        return {
            "message": self.reason,
            "reason": self.reason,
            "error_code": self.error_code,
            "provider": self.provider_id,
            "status_code": self.status_code,
            "recoverable": True,
            "fallback_suggested": self.fallback_suggested,
        }


class BaseLLMProvider(ABC):
    """所有主办方大模型推理适配器的统一抽象基类。"""

    provider_id: str = "base"
    name: str = "Base LLM Provider"
    badge_label: str = "Base Provider"
    vendor: str = "Generic"
    env_key_name: str = "API_KEY"
    env_base_url_name: str = "BASE_URL"
    env_model_name: str = "MODEL"
    default_base_url: str = ""
    default_model: str = ""
    capabilities: tuple[str, ...] = ("streaming_sse", "json_structured")
    description: str = ""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
    ) -> None:
        load_local_env()
        self._api_key_override = api_key
        self._base_url_override = base_url
        self._model_override = model
        self.last_usage: dict[str, Any] | None = None

    @property
    def api_key(self) -> str:
        raw = (
            self._api_key_override
            if self._api_key_override is not None
            else os.environ.get(self.env_key_name, "")
        )
        return (raw or "").strip()

    @property
    def base_url(self) -> str:
        raw = (
            self._base_url_override
            if self._base_url_override is not None
            else os.environ.get(self.env_base_url_name, self.default_base_url)
        )
        cleaned = (raw or self.default_base_url).strip().rstrip("/")
        return cleaned

    @property
    def model(self) -> str:
        raw = (
            self._model_override
            if self._model_override is not None
            else os.environ.get(self.env_model_name, self.default_model)
        )
        return (raw or self.default_model).strip()

    @property
    def is_configured(self) -> bool:
        return is_valid_api_key(self.api_key)

    def resolve_key(self, override_key: str | None = None) -> str:
        """获取有效 API Key，若未配置则抛出结构化降级异常。"""
        candidate = (override_key if override_key is not None else self.api_key).strip()
        if not is_valid_api_key(candidate):
            raise ProviderUnavailableError(
                reason=(
                    f"{self.env_key_name} 未配置，已自动无感降级至高保真离线引擎"
                    "（本地沙箱与向量检索仍 100% 真实运行）"
                ),
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="PROVIDER_NOT_CONFIGURED",
            )
        return candidate

    def health_check(self) -> dict[str, Any]:
        """返回主办方引擎健康状态与元数据（严禁暴露真实 API Key）。

        同时满足契约核心字段 `{id, name, badge_label, model, configured, endpoint, status}`
        与 REST `/api/providers`、`/api/health` 所需展示字段。
        """
        configured = self.is_configured
        status = "ready_live" if configured else "standby_offline"
        return {
            "id": self.provider_id,
            "name": self.name,
            "badge_label": self.badge_label,
            "label": self.badge_label,
            "vendor": self.vendor,
            "model": self.model,
            "model_name": self.model,
            "configured": configured,
            "endpoint": self.base_url,
            "base_url": self.base_url,
            "env_key_name": self.env_key_name,
            "status": status,
            "capabilities": list(self.capabilities),
            "description": self.description,
        }

    @abstractmethod
    async def stream_chat(
        self,
        messages: Sequence[Mapping[str, Any]],
        system_prompt: str | None = None,
        timeout: float = 8.0,
        *,
        temperature: float = 0.2,
        max_tokens: int | None = None,
        model: str | None = None,
        api_key: str | None = None,
    ) -> AsyncGenerator[tuple[str, dict[str, Any] | None], None]:
        """异步流式对话接口，逐块产出 `(chunk_text, usage_dict_or_none)`。"""
        raise NotImplementedError
        # pragma: no cover - 保持类型检查器识别为异步生成器
        yield ("", None)

    @abstractmethod
    async def complete_json(
        self,
        messages: Sequence[Mapping[str, Any]],
        system_prompt: str | None = None,
        timeout: float = 8.0,
        *,
        temperature: float = 0.1,
        max_tokens: int | None = None,
        model: str | None = None,
        api_key: str | None = None,
    ) -> dict[str, Any]:
        """异步结构化 JSON 补全接口，返回解析后的字典对象。"""
        raise NotImplementedError

    @abstractmethod
    async def test_connection(
        self,
        *,
        api_key: str | None = None,
        model_name: str | None = None,
        timeout: float = 6.0,
    ) -> dict[str, Any]:
        """检测引擎配置与连通性，永远返回结构化结果而不泄漏 Key。"""
        raise NotImplementedError
