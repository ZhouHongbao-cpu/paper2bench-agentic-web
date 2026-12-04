"""Paper2Bench 主办方模型生态适配层与本地向量检索包。

统一导出：
- Provider 抽象与降级异常：`BaseLLMProvider`, `ProviderUnavailableError`
- 三家主办方兼容适配器：`DashScopeQwenProvider`, `ModelScopeProvider`, `OpenAICompatProvider`
- 零依赖本地向量索引与扩展槽位：`VectorIndexAdapter`, `LocalNumpyVectorIndex`, `OceanBaseVectorAdapter`, `DashVectorAdapter`, `create_vector_adapter`
- 注册表与遥测追踪：`ProviderRegistry`, `ModeResolution`, `TelemetryTracker`, `get_registry`, `get_vector_index`, `provider_registry`
"""

from .base import (
    BaseLLMProvider,
    ProviderUnavailableError,
    estimate_messages_tokens,
    estimate_tokens,
    extract_json_object,
    is_valid_api_key,
    load_local_env,
)
from .dashscope_qwen import DashScopeQwenProvider
from .local_vector import (
    DashVectorAdapter,
    DashVectorConfig,
    IndexedSection,
    LocalNumpyVectorIndex,
    OceanBaseVectorAdapter,
    OceanBaseVectorConfig,
    VectorIndexAdapter,
    create_vector_adapter,
)
from .modelscope import ModelScopeProvider
from .openai_compat import OpenAICompatProvider
from .registry import (
    DEFAULT_SPONSOR_STACK,
    ModeResolution,
    ProviderRegistry,
    TelemetryTracker,
    get_registry,
    get_vector_index,
    provider_registry,
)

__all__ = [
    "BaseLLMProvider",
    "ProviderUnavailableError",
    "estimate_tokens",
    "estimate_messages_tokens",
    "extract_json_object",
    "is_valid_api_key",
    "load_local_env",
    "DashScopeQwenProvider",
    "ModelScopeProvider",
    "OpenAICompatProvider",
    "VectorIndexAdapter",
    "LocalNumpyVectorIndex",
    "IndexedSection",
    "OceanBaseVectorConfig",
    "OceanBaseVectorAdapter",
    "DashVectorConfig",
    "DashVectorAdapter",
    "create_vector_adapter",
    "DEFAULT_SPONSOR_STACK",
    "ModeResolution",
    "TelemetryTracker",
    "ProviderRegistry",
    "get_registry",
    "get_vector_index",
    "provider_registry",
]
