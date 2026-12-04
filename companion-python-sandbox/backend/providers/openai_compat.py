"""通用 OpenAI 协议兼容异步推理适配器（基于 httpx.AsyncClient）。

无需安装 `openai` SDK，直接兼容：
- OpenAI 官方接口
- DeepSeek / 智谱 BigModel / SiliconFlow / OneAPI
- 本地私有化 vLLM / SGLang / Ollama OpenAI 兼容网关
- 作为阿里云百炼（DashScope）与魔搭（ModelScope）的底层协议引擎
"""

from __future__ import annotations

import json
import time
from typing import Any, AsyncGenerator, Mapping, Sequence

import httpx

from .base import (
    BaseLLMProvider,
    ProviderUnavailableError,
    estimate_messages_tokens,
    estimate_tokens,
    extract_json_object,
    is_valid_api_key,
)


def _normalize_usage(raw_usage: Mapping[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(raw_usage, Mapping):
        return None
    prompt_tokens = int(raw_usage.get("prompt_tokens") or 0)
    completion_tokens = int(raw_usage.get("completion_tokens") or 0)
    total_tokens = int(raw_usage.get("total_tokens") or (prompt_tokens + completion_tokens))
    return {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
        "estimated": False,
    }


def _safe_error_snippet(body: bytes, secret_to_redact: str) -> str:
    text = body.decode("utf-8", errors="replace").strip()
    if secret_to_redact:
        text = text.replace(secret_to_redact, "***")
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            err = parsed.get("error")
            if isinstance(err, dict) and err.get("message"):
                text = str(err["message"])
            elif isinstance(parsed.get("message"), str):
                text = parsed["message"]
    except json.JSONDecodeError:
        pass
    if len(text) > 220:
        text = text[:220] + "..."
    return text


class OpenAICompatProvider(BaseLLMProvider):
    """通用 OpenAI Chat Completions 异步兼容适配器。"""

    provider_id: str = "openai_compat"
    name: str = "OpenAI Compatible Endpoint"
    badge_label: str = "OpenAI 兼容接口"
    vendor: str = "OpenAI / vLLM / SiliconFlow"
    env_key_name: str = "OPENAI_API_KEY"
    env_base_url_name: str = "OPENAI_BASE_URL"
    env_model_name: str = "OPENAI_MODEL"
    default_base_url: str = "https://api.openai.com/v1"
    default_model: str = "gpt-4o-mini"
    capabilities: tuple[str, ...] = ("streaming_sse", "custom_base_url")
    description: str = "标准 OpenAI 协议适配层，支持私有化 vLLM、DeepSeek、智谱或任意兼容网关。"

    supports_stream_usage: bool = True
    supports_json_mode: bool = True

    def _chat_completions_url(self) -> str:
        base = self.base_url.rstrip("/")
        if base.endswith("/chat/completions"):
            return base
        return f"{base}/chat/completions"

    def _build_headers(self, api_key: str, *, accept_sse: bool = False) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream" if accept_sse else "application/json",
        }
        return headers

    def _build_messages(
        self,
        messages: Sequence[Mapping[str, Any]],
        system_prompt: str | None = None,
        *,
        require_json_hint: bool = False,
    ) -> list[dict[str, Any]]:
        formatted: list[dict[str, Any]] = []
        sys_text = (system_prompt or "").strip()

        if require_json_hint:
            has_json_word = "json" in sys_text.lower() or any(
                "json" in str(m.get("content", "")).lower() for m in messages
            )
            if not has_json_word:
                hint = "请严格输出合法的 JSON 对象（不要包含额外解释文本）。"
                sys_text = f"{sys_text}\n{hint}".strip() if sys_text else hint

        if sys_text:
            formatted.append({"role": "system", "content": sys_text})

        for msg in messages:
            role = str(msg.get("role", "user"))
            content = msg.get("content", "")
            formatted.append({"role": role, "content": content})

        if not formatted:
            formatted.append({"role": "user", "content": "Hello"})
        return formatted

    def _build_timeout(self, timeout: float) -> httpx.Timeout:
        clamped = max(1.0, float(timeout))
        connect_timeout = min(clamped, 5.0)
        return httpx.Timeout(
            connect=connect_timeout,
            read=clamped,
            write=connect_timeout,
            pool=connect_timeout,
        )

    def _raise_http_error(self, status_code: int, body: bytes, api_key: str) -> None:
        snippet = _safe_error_snippet(body, api_key)
        if status_code in (401, 403):
            code = "PROVIDER_AUTH_FAILED"
            reason = f"{self.badge_label} 鉴权失败（HTTP {status_code}），请检查 {self.env_key_name}：{snippet}"
        elif status_code == 404:
            code = "PROVIDER_MODEL_NOT_FOUND"
            reason = f"{self.badge_label} 模型或端点不存在（HTTP 404，model={self.model}）：{snippet}"
        elif status_code == 429:
            code = "PROVIDER_RATE_LIMITED"
            reason = f"{self.badge_label} 触发频率或配额限制（HTTP 429）：{snippet}"
        elif status_code >= 500:
            code = "PROVIDER_UPSTREAM_ERROR"
            reason = f"{self.badge_label} 上游推理服务异常（HTTP {status_code}）：{snippet}"
        else:
            code = "PROVIDER_HTTP_ERROR"
            reason = f"{self.badge_label} 请求被拒绝（HTTP {status_code}）：{snippet}"

        raise ProviderUnavailableError(
            reason=reason,
            fallback_suggested=True,
            provider_id=self.provider_id,
            error_code=code,
            status_code=status_code,
        )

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
        """异步流式推理，严格 yield `(chunk_text, usage_dict_or_none)`。"""
        effective_key = self.resolve_key(api_key)
        effective_model = (model or self.model).strip()
        formatted_messages = self._build_messages(messages, system_prompt)
        url = self._chat_completions_url()
        headers = self._build_headers(effective_key, accept_sse=True)

        payload: dict[str, Any] = {
            "model": effective_model,
            "messages": formatted_messages,
            "stream": True,
            "temperature": temperature,
        }
        if self.supports_stream_usage:
            payload["stream_options"] = {"include_usage": True}
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens

        est_prompt_tokens = estimate_messages_tokens(messages, system_prompt)
        accumulated_chunks: list[str] = []
        final_usage: dict[str, Any] | None = None
        http_timeout = self._build_timeout(timeout)

        try:
            async with httpx.AsyncClient(timeout=http_timeout) as client:
                retry_without_stream_options = False
                for attempt in range(2):
                    if retry_without_stream_options:
                        payload.pop("stream_options", None)

                    async with client.stream("POST", url, headers=headers, json=payload) as resp:
                        if resp.status_code == 400 and attempt == 0 and "stream_options" in payload:
                            err_body = await resp.aread()
                            err_text = err_body.decode("utf-8", errors="ignore").lower()
                            if "stream_options" in err_text or "include_usage" in err_text:
                                retry_without_stream_options = True
                                continue
                            self._raise_http_error(resp.status_code, err_body, effective_key)

                        if resp.status_code >= 400:
                            err_body = await resp.aread()
                            self._raise_http_error(resp.status_code, err_body, effective_key)

                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line or line.startswith(":"):
                                continue
                            if not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if not data_str:
                                continue
                            if data_str == "[DONE]":
                                break
                            try:
                                event_obj = json.loads(data_str)
                            except json.JSONDecodeError:
                                continue

                            usage = _normalize_usage(event_obj.get("usage"))
                            if usage is not None:
                                final_usage = usage

                            delta_text = ""
                            choices = event_obj.get("choices")
                            if isinstance(choices, list) and choices:
                                first = choices[0] or {}
                                delta = first.get("delta")
                                if isinstance(delta, dict) and isinstance(delta.get("content"), str):
                                    delta_text = delta["content"]
                                elif isinstance(first.get("message"), dict) and isinstance(
                                    first["message"].get("content"), str
                                ):
                                    delta_text = first["message"]["content"]

                            if delta_text:
                                accumulated_chunks.append(delta_text)
                            if delta_text or usage is not None:
                                yield (delta_text, usage)
                        break
        except ProviderUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError(
                reason=(
                    f"{self.badge_label} 流式推理超时（>{int(timeout * 1000)}ms），"
                    "已自动建议切换至离线高保真引擎"
                ),
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="PROVIDER_TIMEOUT",
                cause=exc,
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                reason=(
                    f"{self.badge_label} 网络不可达（断网或端点访问受限），"
                    "已自动建议切换至离线高保真引擎"
                ),
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="PROVIDER_NETWORK_ERROR",
                cause=exc,
            ) from exc

        if final_usage is None:
            comp_tokens = estimate_tokens("".join(accumulated_chunks))
            final_usage = {
                "prompt_tokens": est_prompt_tokens,
                "completion_tokens": comp_tokens,
                "total_tokens": est_prompt_tokens + comp_tokens,
                "estimated": True,
            }
            self.last_usage = final_usage
            yield ("", final_usage)
        else:
            self.last_usage = final_usage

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
        """异步请求结构化 JSON 输出，并自动处理 `response_format` 兼容降级。"""
        effective_key = self.resolve_key(api_key)
        effective_model = (model or self.model).strip()
        formatted_messages = self._build_messages(
            messages, system_prompt, require_json_hint=True
        )
        url = self._chat_completions_url()
        headers = self._build_headers(effective_key, accept_sse=False)

        payload: dict[str, Any] = {
            "model": effective_model,
            "messages": formatted_messages,
            "stream": False,
            "temperature": temperature,
        }
        if self.supports_json_mode:
            payload["response_format"] = {"type": "json_object"}
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens

        est_prompt_tokens = estimate_messages_tokens(messages, system_prompt)
        http_timeout = self._build_timeout(timeout)

        try:
            async with httpx.AsyncClient(timeout=http_timeout) as client:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code == 400 and "response_format" in payload:
                    err_text = resp.text.lower()
                    if "response_format" in err_text or "json_object" in err_text:
                        payload.pop("response_format", None)
                        resp = await client.post(url, headers=headers, json=payload)

                if resp.status_code >= 400:
                    self._raise_http_error(resp.status_code, resp.content, effective_key)

                data = resp.json()
        except ProviderUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderUnavailableError(
                reason=(
                    f"{self.badge_label} JSON 推理超时（>{int(timeout * 1000)}ms），"
                    "已自动建议切换至离线高保真引擎"
                ),
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="PROVIDER_TIMEOUT",
                cause=exc,
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailableError(
                reason=(
                    f"{self.badge_label} 网络连接失败，已自动建议切换至离线高保真引擎"
                ),
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="PROVIDER_NETWORK_ERROR",
                cause=exc,
            ) from exc
        except ValueError as exc:
            raise ProviderUnavailableError(
                reason=f"{self.badge_label} 返回非合法 HTTP JSON 响应体。",
                fallback_suggested=True,
                provider_id=self.provider_id,
                error_code="INVALID_HTTP_BODY",
                cause=exc,
            ) from exc

        choices = data.get("choices") if isinstance(data, dict) else None
        raw_content = ""
        if isinstance(choices, list) and choices:
            msg_obj = (choices[0] or {}).get("message") or {}
            raw_content = str(msg_obj.get("content") or "")

        usage = _normalize_usage(data.get("usage") if isinstance(data, dict) else None)
        if usage is None:
            comp_tokens = estimate_tokens(raw_content)
            usage = {
                "prompt_tokens": est_prompt_tokens,
                "completion_tokens": comp_tokens,
                "total_tokens": est_prompt_tokens + comp_tokens,
                "estimated": True,
            }
        self.last_usage = usage

        return extract_json_object(raw_content, provider_id=self.provider_id)

    async def test_connection(
        self,
        *,
        api_key: str | None = None,
        model_name: str | None = None,
        timeout: float = 6.0,
    ) -> dict[str, Any]:
        """探测当前主办方引擎配置与实时连通性（匹配 `/api/providers/test` 契约）。"""
        t0 = time.perf_counter()
        effective_model = (model_name or self.model).strip()
        candidate_key = (api_key if api_key is not None else self.api_key).strip()
        configured = is_valid_api_key(candidate_key)

        if not configured:
            elapsed_ms = max(1, int(round((time.perf_counter() - t0) * 1000)))
            return {
                "provider": self.provider_id,
                "provider_label": self.badge_label,
                "model_name": effective_model,
                "configured": False,
                "ok": False,
                "mode": "DEMO_FALLBACK",
                "latency_ms": elapsed_ms,
                "message": (
                    f"未检测到环境变量 {self.env_key_name}，"
                    "当前处于离线高保真演示就绪态（填入 Key 后自动切为 LIVE）。"
                ),
            }

        try:
            chunks: list[str] = []
            async for delta, _usage in self.stream_chat(
                messages=[{"role": "user", "content": "Reply with OK"}],
                system_prompt="You are a concise health-check responder.",
                timeout=timeout,
                temperature=0.0,
                max_tokens=8,
                model=effective_model,
                api_key=candidate_key,
            ):
                if delta:
                    chunks.append(delta)
            elapsed_ms = max(1, int(round((time.perf_counter() - t0) * 1000)))
            return {
                "provider": self.provider_id,
                "provider_label": self.badge_label,
                "model_name": effective_model,
                "configured": True,
                "ok": True,
                "mode": "LIVE",
                "latency_ms": elapsed_ms,
                "message": f"{self.badge_label}（{effective_model}）实时推理链路连通正常，延迟 {elapsed_ms} ms。",
            }
        except ProviderUnavailableError as exc:
            elapsed_ms = max(1, int(round((time.perf_counter() - t0) * 1000)))
            return {
                "provider": self.provider_id,
                "provider_label": self.badge_label,
                "model_name": effective_model,
                "configured": True,
                "ok": False,
                "mode": "DEMO_FALLBACK",
                "latency_ms": elapsed_ms,
                "message": f"{exc.reason}（已就绪自动降级至离线高保真模式）",
            }
