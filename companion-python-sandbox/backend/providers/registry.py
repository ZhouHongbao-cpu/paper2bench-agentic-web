"""主办方 Provider 统一注册表、双模式自动探测降级策略与 TelemetryTracker 遥测追踪器。"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from typing import Any, Mapping

from .base import (
    BaseLLMProvider,
    ProviderUnavailableError,
    estimate_tokens,
    load_local_env,
)
from .dashscope_qwen import DashScopeQwenProvider
from .local_vector import LocalNumpyVectorIndex, VectorIndexAdapter, create_vector_adapter
from .modelscope import ModelScopeProvider
from .openai_compat import OpenAICompatProvider

DEFAULT_SPONSOR_STACK: tuple[str, ...] = (
    "阿里云百炼 Qwen 兼容层",
    "魔搭 ModelScope 协议",
    "本地混合向量检索",
)

VALID_MODES = frozenset({"AUTO", "LIVE", "DEMO_FALLBACK"})


@dataclass
class ModeResolution:
    """单次多智能体分析请求的运行模式决策结果。"""

    requested_mode: str
    effective_mode: str
    provider_id: str
    provider_label: str
    model_name: str
    fallback_reason: str | None
    provider_configured: bool
    provider: BaseLLMProvider

    def to_session_fields(self) -> dict[str, Any]:
        """直接产出 SSE `session_start` 事件所需的核心模式与引擎字段。"""
        return {
            "mode": self.requested_mode,
            "requested_mode": self.requested_mode,
            "effective_mode": self.effective_mode,
            "fallback_reason": self.fallback_reason,
            "provider": self.provider_id,
            "provider_label": self.provider_label,
            "model_name": self.model_name,
        }


class TelemetryTracker:
    """全链路推理遥测追踪器：记录 TTFT、总耗时、真实/估算 Token 用量与 RAG 命中数。"""

    def __init__(
        self,
        *,
        provider: str,
        provider_label: str,
        model_name: str,
        mode: str = "AUTO",
        effective_mode: str = "DEMO_FALLBACK",
        sponsor_stack: tuple[str, ...] | list[str] | None = None,
    ) -> None:
        self.provider = provider
        self.provider_label = provider_label
        self.model_name = model_name
        self.mode = mode
        self.effective_mode = effective_mode
        self.fallback_reason: str | None = None
        self.sponsor_stack = list(sponsor_stack) if sponsor_stack is not None else list(DEFAULT_SPONSOR_STACK)

        self._started_at: float = time.perf_counter()
        self._ttft_ms: int | None = None
        self._finished_total_ms: int | None = None

        self.prompt_tokens: int = 0
        self.completion_tokens: int = 0
        self._explicit_total_tokens: int | None = None
        self.rag_hits_count: int = 0
        self.used_estimated_tokens: bool = False

    def start(self) -> None:
        """手动重置计时起点（默认已在初始化时自动开始计时）。"""
        self._started_at = time.perf_counter()
        self._ttft_ms = None
        self._finished_total_ms = None

    def mark_first_token(self) -> int:
        """标记首字节/首 Token 到达时刻（幂等，仅首次调用生效），返回 `ttft_ms`。"""
        if self._ttft_ms is None:
            elapsed = int(round((time.perf_counter() - self._started_at) * 1000))
            self._ttft_ms = max(1, elapsed)
        return self._ttft_ms

    def record_usage(self, usage: Mapping[str, Any] | None) -> None:
        """累加 Provider 返回的真实或估算 usage 字典。"""
        if not isinstance(usage, Mapping):
            return
        pt = int(usage.get("prompt_tokens") or 0)
        ct = int(usage.get("completion_tokens") or 0)
        tt = int(usage.get("total_tokens") or (pt + ct))
        self.prompt_tokens += max(0, pt)
        self.completion_tokens += max(0, ct)
        if tt > 0:
            self._explicit_total_tokens = (self._explicit_total_tokens or 0) + tt
        if usage.get("estimated"):
            self.used_estimated_tokens = True

    def add_usage(
        self,
        *,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
        total_tokens: int | None = None,
        estimated: bool = False,
    ) -> None:
        """按字段直接累加 Token 计数。"""
        self.prompt_tokens += max(0, int(prompt_tokens))
        self.completion_tokens += max(0, int(completion_tokens))
        if total_tokens is not None:
            self._explicit_total_tokens = (self._explicit_total_tokens or 0) + max(0, int(total_tokens))
        if estimated:
            self.used_estimated_tokens = True

    def add_prompt_text(self, text: str) -> int:
        """按文本估算输入 Token 并累加（用于离线高保真回放或无 usage 上游）。"""
        tokens = estimate_tokens(text)
        self.prompt_tokens += tokens
        self.used_estimated_tokens = True
        return tokens

    def add_completion_text(self, text: str) -> int:
        """按文本估算输出 Token 并累加。"""
        tokens = estimate_tokens(text)
        self.completion_tokens += tokens
        self.used_estimated_tokens = True
        return tokens

    def record_rag_hits(self, count: int, *, accumulate: bool = False) -> None:
        """记录本地向量 RAG 检索命中条数。"""
        val = max(0, int(count))
        if accumulate:
            self.rag_hits_count += val
        else:
            self.rag_hits_count = val

    def mark_fallback(self, reason: str | None = None) -> None:
        """运行中从 LIVE 降级至 DEMO_FALLBACK 时同步更新状态。"""
        self.effective_mode = "DEMO_FALLBACK"
        if reason:
            self.fallback_reason = reason

    @property
    def total_tokens(self) -> int:
        summed = self.prompt_tokens + self.completion_tokens
        if self._explicit_total_tokens is not None and self._explicit_total_tokens >= summed:
            return self._explicit_total_tokens
        return summed

    def finish(self) -> dict[str, Any]:
        """冻结总耗时并返回符合 SSE `telemetry` 契约的遥测字典。"""
        if self._finished_total_ms is None:
            elapsed = int(round((time.perf_counter() - self._started_at) * 1000))
            self._finished_total_ms = max(1, elapsed)
        return self.to_event_dict()

    def to_event_dict(self) -> dict[str, Any]:
        """导出严格对齐 `docs/api_contract.md` 的 SSE `telemetry` 事件载荷。"""
        total_ms = (
            self._finished_total_ms
            if self._finished_total_ms is not None
            else max(1, int(round((time.perf_counter() - self._started_at) * 1000)))
        )
        ttft_ms = self._ttft_ms if self._ttft_ms is not None else max(1, min(total_ms, 120))
        if total_ms < ttft_ms:
            total_ms = ttft_ms

        return {
            "provider": self.provider,
            "provider_label": self.provider_label,
            "model_name": self.model_name,
            "mode": self.mode,
            "effective_mode": self.effective_mode,
            "ttft_ms": ttft_ms,
            "total_ms": total_ms,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.total_tokens,
            "rag_hits_count": self.rag_hits_count,
            "sponsor_stack": list(self.sponsor_stack),
        }

    # 兼容别名
    to_dict = to_event_dict
    snapshot = to_event_dict


class ProviderRegistry:
    """主办方模型适配器统一注册表与运行时模式决策中心。"""

    def __init__(self) -> None:
        load_local_env()
        self._providers: dict[str, BaseLLMProvider] = {}
        self._last_telemetry: dict[str, dict[str, Any]] = {}

        # 按主办方推荐优先级注册默认 3 家引擎
        self.register(DashScopeQwenProvider())
        self.register(ModelScopeProvider())
        self.register(OpenAICompatProvider())

    def register(self, provider: BaseLLMProvider) -> None:
        self._providers[provider.provider_id] = provider

    @property
    def default_provider_id(self) -> str:
        env_default = os.environ.get("PAPER2BENCH_DEFAULT_PROVIDER", "dashscope_qwen").strip()
        if env_default in self._providers:
            return env_default
        return "dashscope_qwen"

    def list_ids(self) -> list[str]:
        return list(self._providers.keys())

    def get(self, provider_id: str | None = None) -> BaseLLMProvider:
        """获取指定 Provider 实例；为空时返回默认主力引擎（`dashscope_qwen`）。"""
        key = (provider_id or "").strip() or self.default_provider_id
        provider = self._providers.get(key)
        if provider is None:
            raise ProviderUnavailableError(
                reason=f"未知的模型提供方 '{key}'，可选值为：{', '.join(self._providers.keys())}",
                fallback_suggested=True,
                provider_id=key,
                error_code="UNKNOWN_PROVIDER",
            )
        return provider

    def live_available(self) -> bool:
        """判断当前环境中是否存在至少一个已配置有效 API Key 的主办方引擎。"""
        return any(p.is_configured for p in self._providers.values())

    def default_mode(self) -> str:
        """计算系统默认展示模式（用于 `/api/health` 与 `/api/providers`）。"""
        env_mode = os.environ.get("PAPER2BENCH_DEFAULT_MODE", "AUTO").strip().upper()
        if env_mode == "DEMO_FALLBACK":
            return "DEMO_FALLBACK"
        return "LIVE" if self.live_available() else "DEMO_FALLBACK"

    def resolve_mode(
        self,
        requested_mode: str | None = None,
        provider_id: str | None = None,
    ) -> ModeResolution:
        """根据用户请求模式与实时环境变量，决策有效运行模式与降级建议。"""
        env_default = os.environ.get("PAPER2BENCH_DEFAULT_MODE", "AUTO").strip().upper()
        norm_mode = (requested_mode or env_default or "AUTO").strip().upper()
        if norm_mode not in VALID_MODES:
            norm_mode = "AUTO"

        fallback_note_prefix = ""
        target_id = (provider_id or "").strip() or self.default_provider_id
        if target_id not in self._providers:
            fallback_note_prefix = f"未识别的引擎 '{target_id}'，已回退默认引擎 {self.default_provider_id}；"
            target_id = self.default_provider_id

        provider = self._providers[target_id]
        configured = provider.is_configured

        if norm_mode == "DEMO_FALLBACK":
            return ModeResolution(
                requested_mode=norm_mode,
                effective_mode="DEMO_FALLBACK",
                provider_id=provider.provider_id,
                provider_label=provider.badge_label,
                model_name=provider.model,
                fallback_reason=fallback_note_prefix.rstrip("；") or None,
                provider_configured=configured,
                provider=provider,
            )

        if configured:
            return ModeResolution(
                requested_mode=norm_mode,
                effective_mode="LIVE",
                provider_id=provider.provider_id,
                provider_label=provider.badge_label,
                model_name=provider.model,
                fallback_reason=fallback_note_prefix.rstrip("；") or None,
                provider_configured=True,
                provider=provider,
            )

        if norm_mode == "LIVE":
            reason = (
                f"{fallback_note_prefix}{provider.env_key_name} 未配置，"
                "已自动无感降级至高保真离线引擎（本地沙箱与向量检索仍 100% 真实运行）"
            )
        else:
            reason = (
                f"{fallback_note_prefix}{provider.env_key_name} 未配置，"
                "自动运行于高保真离线演示引擎（配置 Key 后自动切换 LIVE）"
            )

        return ModeResolution(
            requested_mode=norm_mode,
            effective_mode="DEMO_FALLBACK",
            provider_id=provider.provider_id,
            provider_label=provider.badge_label,
            model_name=provider.model,
            fallback_reason=reason,
            provider_configured=False,
            provider=provider,
        )

    def create_tracker(
        self,
        provider_id: str | None = None,
        *,
        mode: str = "AUTO",
        effective_mode: str | None = None,
        model_name: str | None = None,
    ) -> TelemetryTracker:
        """为一次多智能体流式分析创建 `TelemetryTracker`。"""
        resolution = self.resolve_mode(requested_mode=mode, provider_id=provider_id)
        return TelemetryTracker(
            provider=resolution.provider_id,
            provider_label=resolution.provider_label,
            model_name=model_name or resolution.model_name,
            mode=resolution.requested_mode,
            effective_mode=effective_mode or resolution.effective_mode,
        )

    def record_telemetry(self, provider_id: str, telemetry: Mapping[str, Any]) -> None:
        """缓存指定引擎最近一次调用的遥测快照（供 `/api/providers` 展示）。"""
        self._last_telemetry[provider_id] = dict(telemetry)

    def get_last_telemetry(self, provider_id: str) -> dict[str, Any] | None:
        snap = self._last_telemetry.get(provider_id)
        return dict(snap) if snap is not None else None

    def health_summary(self) -> list[dict[str, Any]]:
        """返回所有已注册 Provider 的完整健康状态与最近遥测。"""
        items: list[dict[str, Any]] = []
        for pid, provider in self._providers.items():
            info = provider.health_check()
            info["last_telemetry"] = self.get_last_telemetry(pid)
            items.append(info)
        return items

    def health_providers_payload(self) -> list[dict[str, Any]]:
        """返回精简版健康列表，直接供 `GET /api/health` 使用。"""
        items: list[dict[str, Any]] = []
        for provider in self._providers.values():
            info = provider.health_check()
            items.append(
                {
                    "id": info["id"],
                    "name": info["name"],
                    "badge_label": info["badge_label"],
                    "label": info["label"],
                    "vendor": info["vendor"],
                    "model": info["model"],
                    "model_name": info["model_name"],
                    "configured": info["configured"],
                    "endpoint": info["endpoint"],
                    "status": info["status"],
                }
            )
        return items

    def providers_payload(self) -> dict[str, Any]:
        """直接产出符合 `GET /api/providers` 契约的完整响应字典。"""
        return {
            "default_provider": self.default_provider_id,
            "default_mode": self.default_mode(),
            "providers": self.health_summary(),
        }

    async def test_provider(
        self,
        provider_id: str,
        *,
        api_key: str | None = None,
        model_name: str | None = None,
        timeout: float = 6.0,
    ) -> dict[str, Any]:
        """执行指定引擎连通性探测，直接产出符合 `POST /api/providers/test` 契约的结果。"""
        try:
            provider = self.get(provider_id)
        except ProviderUnavailableError as exc:
            return {
                "provider": provider_id,
                "provider_label": provider_id,
                "model_name": model_name or "",
                "configured": False,
                "ok": False,
                "mode": "DEMO_FALLBACK",
                "latency_ms": 1,
                "message": exc.reason,
            }

        return await provider.test_connection(
            api_key=api_key,
            model_name=model_name,
            timeout=timeout,
        )


_REGISTRY_SINGLETON: ProviderRegistry | None = None
_VECTOR_INDEX_SINGLETON: VectorIndexAdapter | None = None


def get_registry() -> ProviderRegistry:
    """获取进程级共享的 `ProviderRegistry` 单例。"""
    global _REGISTRY_SINGLETON
    if _REGISTRY_SINGLETON is None:
        _REGISTRY_SINGLETON = ProviderRegistry()
    return _REGISTRY_SINGLETON


def get_vector_index() -> VectorIndexAdapter:
    """获取进程级共享的向量检索适配器单例（默认 `LocalNumpyVectorIndex`）。"""
    global _VECTOR_INDEX_SINGLETON
    if _VECTOR_INDEX_SINGLETON is None:
        load_local_env()
        backend = os.environ.get("PAPER2BENCH_VECTOR_BACKEND", "local_numpy")
        _VECTOR_INDEX_SINGLETON = create_vector_adapter(backend)
    return _VECTOR_INDEX_SINGLETON


provider_registry: ProviderRegistry = get_registry()
