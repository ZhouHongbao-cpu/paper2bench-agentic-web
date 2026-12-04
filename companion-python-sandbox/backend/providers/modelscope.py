"""魔搭（ModelScope）API-Inference 开源大模型推理适配器。

默认端点：`https://api-inference.modelscope.cn/v1`
默认模型：`Qwen/Qwen2.5-72B-Instruct`
环境变量：`MODELSCOPE_API_KEY`、`MODELSCOPE_BASE_URL`、`MODELSCOPE_MODEL`
"""

from __future__ import annotations

from .openai_compat import OpenAICompatProvider


class ModelScopeProvider(OpenAICompatProvider):
    """魔搭 ModelScope 开源模型 API 推理适配层。"""

    provider_id: str = "modelscope"
    name: str = "ModelScope API-Inference"
    badge_label: str = "魔搭 ModelScope"
    vendor: str = "ModelScope API-Inference"
    env_key_name: str = "MODELSCOPE_API_KEY"
    env_base_url_name: str = "MODELSCOPE_BASE_URL"
    env_model_name: str = "MODELSCOPE_MODEL"
    default_base_url: str = "https://api-inference.modelscope.cn/v1"
    default_model: str = "Qwen/Qwen2.5-72B-Instruct"
    capabilities: tuple[str, ...] = (
        "streaming_sse",
        "open_weights_ecosystem",
    )
    description: str = "魔搭开源社区推理接口，无缝对接通义千问等开源大模型权重。"
    supports_stream_usage: bool = True
    supports_json_mode: bool = True
