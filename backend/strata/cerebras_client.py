"""Cerebras Inference client for Gemma 4.

Thin async wrapper over the OpenAI-compatible Chat Completions API that
Cerebras exposes. Provides structured-output (strict JSON schema) and plain
completions, and captures precise per-call timing so the UI can show real
tokens-per-second — the load-bearing differentiator for this project.
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Any

from .config import Settings


@dataclass
class CallStats:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    duration_ms: float = 0.0
    tokens_per_sec: float = 0.0
    model: str = ""
    ttft_ms: float = 0.0   # time-to-first-token (measured only on streamed calls)


@dataclass
class CallResult:
    data: Any = None          # parsed JSON (structured) or str (plain)
    text: str = ""
    stats: CallStats = field(default_factory=CallStats)
    ok: bool = True
    error: str | None = None


class CerebrasClient:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._client = None
        if settings.has_cerebras:
            from openai import AsyncOpenAI

            self._client = AsyncOpenAI(
                api_key=settings.cerebras_api_key,
                base_url=settings.cerebras_base_url,
                timeout=settings.cerebras_timeout,
                max_retries=1,
            )

    @property
    def available(self) -> bool:
        return self._client is not None

    async def chat_json(
        self,
        *,
        system: str,
        user: str,
        schema: dict[str, Any],
        schema_name: str = "result",
        max_tokens: int | None = None,
        temperature: float | None = None,
        images: list[str] | None = None,
        stream: bool = False,
    ) -> CallResult:
        """Strict structured-output call. Returns parsed JSON in ``data``.

        ``images`` is an optional list of data URIs (Gemma 4 multimodal vision).
        ``stream`` switches to a streamed call so we can measure a real
        time-to-first-token (``stats.ttft_ms``) — used for the swarm's headline.
        """
        s = self.settings
        if images:
            user_content: Any = [{"type": "text", "text": user}]
            for uri in images:
                user_content.append({"type": "image_url", "image_url": {"url": uri}})
        else:
            user_content = user
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": user_content},
        ]
        kwargs: dict[str, Any] = {
            "model": s.cerebras_model,
            "messages": messages,
            "max_tokens": max_tokens or s.cerebras_max_tokens,
            "temperature": temperature if temperature is not None else s.cerebras_temperature,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": schema_name, "strict": True, "schema": schema},
            },
        }
        if s.cerebras_reasoning_effort and s.cerebras_reasoning_effort != "none":
            kwargs["reasoning_effort"] = s.cerebras_reasoning_effort

        if stream:
            return await self._chat_json_streamed(kwargs)

        t0 = time.perf_counter()
        try:
            completion = await self._client.chat.completions.create(**kwargs)  # type: ignore[union-attr]
        except Exception as exc:  # noqa: BLE001
            return CallResult(ok=False, error=f"{type(exc).__name__}: {exc}")
        dt = (time.perf_counter() - t0) * 1000.0

        content = completion.choices[0].message.content or "{}"
        stats = self._stats(completion, dt)
        try:
            data = json.loads(content)
        except json.JSONDecodeError:
            data = _salvage_json(content)
            if data is None:
                return CallResult(ok=False, error="Malformed JSON from model", text=content, stats=stats)
        return CallResult(data=data, text=content, stats=stats)

    async def _chat_json_streamed(self, kwargs: dict[str, Any]) -> CallResult:
        """Streamed structured-output call that records a real TTFT."""
        kwargs = {**kwargs, "stream": True, "stream_options": {"include_usage": True}}
        t0 = time.perf_counter()
        ttft_ms = 0.0
        chunks: list[str] = []
        usage = None
        model = self.settings.cerebras_model
        try:
            stream = await self._client.chat.completions.create(**kwargs)  # type: ignore[union-attr]
            async for chunk in stream:
                if getattr(chunk, "usage", None):
                    usage = chunk.usage
                if getattr(chunk, "model", None):
                    model = chunk.model
                if not chunk.choices:
                    continue
                delta = chunk.choices[0].delta
                piece = getattr(delta, "content", None)
                if piece:
                    if ttft_ms == 0.0:
                        ttft_ms = (time.perf_counter() - t0) * 1000.0
                    chunks.append(piece)
        except Exception as exc:  # noqa: BLE001
            return CallResult(ok=False, error=f"{type(exc).__name__}: {exc}")
        dt = (time.perf_counter() - t0) * 1000.0
        content = "".join(chunks) or "{}"
        ct = getattr(usage, "completion_tokens", 0) or 0
        pt = getattr(usage, "prompt_tokens", 0) or 0
        gen_ms = max(dt - ttft_ms, 1.0)
        tps = (ct / (gen_ms / 1000.0)) if ct else (ct / (dt / 1000.0) if dt else 0.0)
        stats = CallStats(
            prompt_tokens=pt, completion_tokens=ct, total_tokens=(ct + pt) or 0,
            duration_ms=dt, tokens_per_sec=round(tps, 1), model=model, ttft_ms=round(ttft_ms, 1),
        )
        try:
            data = json.loads(content)
        except json.JSONDecodeError:
            data = _salvage_json(content)
            if data is None:
                return CallResult(ok=False, error="Malformed JSON from model", text=content, stats=stats)
        return CallResult(data=data, text=content, stats=stats)

    async def chat_text(
        self, *, system: str, user: str, max_tokens: int | None = None, temperature: float | None = None
    ) -> CallResult:
        s = self.settings
        t0 = time.perf_counter()
        try:
            completion = await self._client.chat.completions.create(  # type: ignore[union-attr]
                model=s.cerebras_model,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                max_tokens=max_tokens or s.cerebras_max_tokens,
                temperature=temperature if temperature is not None else s.cerebras_temperature,
            )
        except Exception as exc:  # noqa: BLE001
            return CallResult(ok=False, error=f"{type(exc).__name__}: {exc}")
        dt = (time.perf_counter() - t0) * 1000.0
        text = completion.choices[0].message.content or ""
        return CallResult(data=text, text=text, stats=self._stats(completion, dt))

    def _stats(self, completion: Any, duration_ms: float) -> CallStats:
        usage = getattr(completion, "usage", None)
        ct = getattr(usage, "completion_tokens", 0) or 0
        pt = getattr(usage, "prompt_tokens", 0) or 0
        tt = getattr(usage, "total_tokens", ct + pt) or (ct + pt)
        # Prefer Cerebras-reported timing when present; else wall clock.
        tps = 0.0
        time_info = getattr(completion, "time_info", None) or _extra(completion, "time_info")
        if isinstance(time_info, dict):
            completion_time = time_info.get("completion_time") or time_info.get("total_time")
            if completion_time:
                tps = ct / completion_time if completion_time else 0.0
        if tps == 0.0 and duration_ms > 0:
            tps = ct / (duration_ms / 1000.0)
        return CallStats(
            prompt_tokens=pt, completion_tokens=ct, total_tokens=tt,
            duration_ms=duration_ms, tokens_per_sec=round(tps, 1),
            model=getattr(completion, "model", self.settings.cerebras_model),
        )


def _extra(obj: Any, key: str) -> Any:
    me = getattr(obj, "model_extra", None)
    if isinstance(me, dict):
        return me.get(key)
    return None


def _salvage_json(text: str) -> Any | None:
    """Best-effort recovery of a JSON object embedded in extra prose."""
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            return None
    return None
