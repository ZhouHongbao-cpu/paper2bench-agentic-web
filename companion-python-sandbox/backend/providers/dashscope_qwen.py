"""阿里云百炼（DashScope）通义千问 Qwen OpenAI 兼容推理适配器。

默认端点：`https://dashscope.aliyuncs.com/compatible-mode/v1`
默认模型：`qwen-plus`
环境变量：`DASHSCOPE_API_KEY`、`DASHSCOPE_BASE_URL`、`DASHSCOPE_MODEL`
"""

from __future__ import annotations

from .openai_compat import OpenAICompatProvider


class DashScopeQwenProvider(OpenAICompatProvider):
    """默认主力引擎：阿里云百炼 DashScope（Qwen 系列）兼容适配层。"""

    provider_id: str = "dashscope_qwen"
    name: str = "Alibaba Cloud DashScope"
    badge_label: str = "阿里云百炼 Qwen"
    vendor: str = "Alibaba Cloud DashScope"
    env_key_name: str = "DASHSCOPE_API_KEY"
    env_base_url_name: str = "DASHSCOPE_BASE_URL"
    env_model_name: str = "DASHSCOPE_MODEL"
    default_base_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    default_model: str = "qwen-plus"
    capabilities: tuple[str, ...] = (
        "streaming_sse",
        "json_structured",
        "chinese_academic",
    )
    description: str = "默认主力引擎：阿里云百炼 OpenAI 兼容端点，极低 TTFT 适配科研中文解构。"
    supports_stream_usage: bool = True
    supports_json_mode: bool = True
