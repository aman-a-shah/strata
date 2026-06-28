"""Live head-to-head race: Gemma 4 on Cerebras vs the same family on a GPU.

The single most legible proof of why Cerebras is load-bearing — fire the *same*
prompt at both providers simultaneously and stream both token streams to the
client side by side. Cerebras finishes while the GPU lane is still crawling.

Both lanes are OpenAI-compatible (Cerebras + OpenRouter). When a provider key
is missing the lane falls back to a *calibrated* simulation (real TTFT/throughput
profiles) so the race is always demoable and offline-safe.
"""
from __future__ import annotations

import asyncio
import time
from typing import Awaitable, Callable

from .config import Settings
from .models import PaceTiming, RaceLane, RaceResult, WSEvent

Emit = Callable[[WSEvent], Awaitable[None]]

# A compact, deterministic review prompt — enough tokens to make the race
# visible (~250), small enough that Cerebras finishes in well under a second.
RACE_SYSTEM = (
    "You are a senior staff engineer doing a rapid code-health review. "
    "Be concrete and terse."
)
RACE_USER = (
    "A web service has a hardcoded AWS secret in config.py, a SQL query built via "
    "string concatenation in db.py, a 1,400-line god object orchestrator.py, and a "
    "circular import between services. Write a prioritized remediation summary: the "
    "top 5 risks, why each matters, and the first fix for each. ~220 words."
)

# Calibrated fallback text streamed when a provider key is absent.
_SIM_TEXT = (
    "Priority 1 — Hardcoded AWS secret (config.py): a leaked credential is an "
    "immediate breach vector; rotate the key now and load it from the environment. "
    "Priority 2 — SQL injection (db.py): string-built queries let an attacker read "
    "or drop tables; switch to parameterized statements. Priority 3 — God object "
    "(orchestrator.py): 1,400 lines concentrate risk and block parallel work; extract "
    "cohesive collaborators behind clear interfaces. Priority 4 — Circular import: "
    "tight coupling prevents independent deploys and slows builds; invert one "
    "dependency or introduce an interface boundary. Priority 5 — Missing tests around "
    "the above: add regression tests for the secret-loading path and a parameterized "
    "query test asserting injection is neutralized. Sequence the work secret-first, "
    "then injection, then the structural refactors once tests pin behavior."
)


def _baseline_client(settings: Settings):
    if not settings.has_openrouter:
        return None
    from openai import AsyncOpenAI

    return AsyncOpenAI(
        api_key=settings.openrouter_api_key,
        base_url=settings.openrouter_base_url,
        timeout=60.0,
        max_retries=0,
    )


async def _stream_openai(aclient, model, messages, max_tokens, on_token) -> tuple[int, float, float]:
    """Stream a completion, invoking on_token(cumulative_text, tokens, ttft_ms, elapsed_ms).

    Returns (completion_tokens, ttft_ms, duration_ms).
    """
    t0 = time.perf_counter()
    ttft_ms = 0.0
    text_parts: list[str] = []
    approx_tokens = 0
    usage_tokens = 0
    stream = await aclient.chat.completions.create(
        model=model, messages=messages, max_tokens=max_tokens, temperature=0.2,
        stream=True, stream_options={"include_usage": True},
    )
    async for chunk in stream:
        if getattr(chunk, "usage", None):
            usage_tokens = getattr(chunk.usage, "completion_tokens", 0) or usage_tokens
        if not chunk.choices:
            continue
        piece = getattr(chunk.choices[0].delta, "content", None)
        if not piece:
            continue
        now = (time.perf_counter() - t0) * 1000.0
        if ttft_ms == 0.0:
            ttft_ms = now
        text_parts.append(piece)
        approx_tokens += max(1, len(piece) // 4)
        await on_token("".join(text_parts), approx_tokens, ttft_ms, now)
    dt = (time.perf_counter() - t0) * 1000.0
    return (usage_tokens or approx_tokens), ttft_ms, dt


async def _stream_sim(text, tps, ttft_ms, on_token) -> tuple[int, float, float]:
    """Simulate a provider streaming `text` at `tps` tokens/sec after `ttft_ms`."""
    t0 = time.perf_counter()
    words = text.split(" ")
    # ~1.4 tokens per word; emit a few words per tick to keep it smooth.
    await asyncio.sleep(ttft_ms / 1000.0)
    chunk_words = 3
    tokens = 0
    out: list[str] = []
    per_tick = (chunk_words * 1.4) / tps  # seconds per emitted chunk
    for i in range(0, len(words), chunk_words):
        seg = " ".join(words[i : i + chunk_words])
        out.append(seg)
        tokens += int(chunk_words * 1.4)
        now = (time.perf_counter() - t0) * 1000.0
        await on_token(" ".join(out), tokens, ttft_ms, now)
        await asyncio.sleep(per_tick)
    dt = (time.perf_counter() - t0) * 1000.0
    return tokens, ttft_ms, dt


async def measure_pace(settings: Settings, emit: Emit) -> PaceTiming:
    """Fire one short prompt at the GPU provider to capture real TTFT + tok/s for
    this session — used to calibrate the live 'GPU ghost' lanes. Calibrated sim
    when no GPU key. Never raises."""
    gpu_client = _baseline_client(settings)
    messages = [
        {"role": "system", "content": RACE_SYSTEM},
        {"role": "user", "content": "List the top 3 risks in insecure web code in one sentence each."},
    ]
    pace = PaceTiming(
        provider=settings.openrouter_provider_label if gpu_client else "GPU baseline",
        model=settings.openrouter_model if gpu_client else "gemma (GPU, simulated)",
        simulated=gpu_client is None,
    )
    try:
        if gpu_client is not None:
            async def _noop(*_a):
                return None
            tokens, ttft, dt = await _stream_openai(gpu_client, settings.openrouter_model, messages, 160, _noop)
            pace.ttft_ms = round(ttft, 1)
            pace.tokens_per_sec = round(tokens / (max(dt - ttft, 1.0) / 1000.0), 1) if tokens else 0.0
        else:
            pace.ttft_ms = 2600.0
            pace.tokens_per_sec = settings.gpu_baseline_tps
    except Exception:  # noqa: BLE001 — a dead pace car must never break analysis
        pace.ttft_ms = 2600.0
        pace.tokens_per_sec = settings.gpu_baseline_tps
        pace.simulated = True
    await emit(WSEvent(type="pace", data=pace.model_dump(mode="json"), ts=time.time()))
    return pace


async def run_race(settings: Settings, emit: Emit) -> RaceResult:
    """Run both lanes concurrently, streaming race_token events, return RaceResult."""
    messages = [
        {"role": "system", "content": RACE_SYSTEM},
        {"role": "user", "content": RACE_USER},
    ]

    cb_client = None
    if settings.has_cerebras:
        from openai import AsyncOpenAI

        cb_client = AsyncOpenAI(
            api_key=settings.cerebras_api_key, base_url=settings.cerebras_base_url,
            timeout=60.0, max_retries=0,
        )
    gpu_client = _baseline_client(settings)

    cerebras = RaceLane(
        id="cerebras", provider="Cerebras", model=settings.cerebras_model,
        hardware="Cerebras WSE", simulated=cb_client is None,
    )
    gpu = RaceLane(
        id="gpu", provider=settings.openrouter_provider_label if gpu_client else "GPU baseline",
        model=settings.openrouter_model if gpu_client else "gemma (GPU, simulated)",
        hardware="NVIDIA GPU", simulated=gpu_client is None,
    )

    await emit(WSEvent(type="race_started", data={
        "prompt_label": "Code-health review",
        "prompt": RACE_USER,
        "lanes": [cerebras.model_dump(mode="json"), gpu.model_dump(mode="json")],
    }, ts=time.time()))

    async def lane_token(lane: RaceLane, text, tokens, ttft_ms, elapsed_ms):
        lane.tokens = tokens
        lane.ttft_ms = round(ttft_ms, 1)
        lane.duration_ms = round(elapsed_ms, 1)
        lane.tokens_per_sec = round(tokens / (max(elapsed_ms - ttft_ms, 1.0) / 1000.0), 1)
        await emit(WSEvent(type="race_token", data={
            "lane": lane.id, "text": text, "tokens": tokens,
            "tokens_per_sec": lane.tokens_per_sec, "ttft_ms": lane.ttft_ms,
            "elapsed_ms": lane.duration_ms,
        }, ts=time.time()))

    async def run_lane(lane: RaceLane, client, model, sim_tps, sim_ttft):
        try:
            if client is not None:
                tokens, ttft, dt = await _stream_openai(
                    client, model, messages, 480, lambda t, n, f, e: lane_token(lane, t, n, f, e))
            else:
                tokens, ttft, dt = await _stream_sim(
                    _SIM_TEXT, sim_tps, sim_ttft, lambda t, n, f, e: lane_token(lane, t, n, f, e))
            lane.tokens = tokens
            lane.ttft_ms = round(ttft, 1)
            lane.duration_ms = round(dt, 1)
            lane.tokens_per_sec = round(tokens / (max(dt - ttft, 1.0) / 1000.0), 1)
        except Exception as exc:  # noqa: BLE001 — a dead lane shouldn't kill the race
            lane.error = f"{type(exc).__name__}: {exc}"
        finally:
            lane.done = True
            await emit(WSEvent(type="race_token", data={
                "lane": lane.id, "done": True, "tokens": lane.tokens,
                "tokens_per_sec": lane.tokens_per_sec, "ttft_ms": lane.ttft_ms,
                "elapsed_ms": lane.duration_ms, "error": lane.error,
            }, ts=time.time()))

    await asyncio.gather(
        run_lane(cerebras, cb_client, settings.cerebras_model, 2000.0, 320.0),
        run_lane(gpu, gpu_client, settings.openrouter_model, settings.gpu_baseline_tps, 2600.0),
    )

    speedup = round(gpu.duration_ms / cerebras.duration_ms, 1) if cerebras.duration_ms else 0.0
    ttft_speedup = round(gpu.ttft_ms / cerebras.ttft_ms, 1) if cerebras.ttft_ms else 0.0
    result = RaceResult(
        prompt_label="Code-health review", lanes=[cerebras, gpu],
        speedup=speedup, ttft_speedup=ttft_speedup,
    )
    await emit(WSEvent(type="race_done", data=result.model_dump(mode="json"), ts=time.time()))
    return result
