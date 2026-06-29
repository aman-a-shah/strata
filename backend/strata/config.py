"""Runtime configuration for Strata.

All settings are env-driven so the app runs out-of-the-box with zero config
(falling back to a fully-functional simulation engine) and lights up the real
Gemma-4-on-Cerebras pipeline the moment a ``CEREBRAS_API_KEY`` is present.
"""
from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="", extra="ignore")

    # --- Cerebras / Gemma 4 -------------------------------------------------
    cerebras_api_key: str = ""
    cerebras_base_url: str = "https://api.cerebras.ai/v1"
    cerebras_model: str = "gemma-4-31b"
    # Reasoning effort for agent calls: none | low | medium | high
    cerebras_reasoning_effort: str = "none"
    # Max output tokens per agent call. Kept tight on purpose: most agents emit
    # a few hundred tokens of JSON, and a smaller cap is the single biggest lever
    # on end-to-end latency (the agents that need more pass an explicit override).
    cerebras_max_tokens: int = 1600
    cerebras_temperature: float = 0.2
    # Per-call timeout (seconds). Cerebras is fast; keep this tight.
    cerebras_timeout: float = 45.0

    # Optional second provider for the live speed comparison (e.g. a GPU baseline).
    gemini_api_key: str = ""

    # --- GPU baseline provider for the live head-to-head race ---------------
    # OpenRouter gives a true apples-to-apples Gemma-on-GPU comparison via the
    # OpenAI-compatible API. Leave the key blank to run the race against a
    # calibrated simulated GPU lane (still fully functional / offline-safe).
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    # A Gemma model served on GPU. Override if a closer match is available.
    openrouter_model: str = "google/gemma-3-27b-it"
    openrouter_provider_label: str = "OpenRouter · GPU"

    # --- Ingestion ----------------------------------------------------------
    max_loc: int = 200_000
    max_files: int = 4_000
    max_file_bytes: int = 400_000
    github_token: str = ""  # optional fallback; per-user OAuth tokens take priority
    work_dir: str = ""  # defaults to a temp dir when blank
    # Where "Apply to local copy" materializes a reviewable git checkout for
    # GitHub/ZIP-sourced runs (local-folder runs write into the repo in place).
    apply_work_dir: str = "~/.strata/work"
    # Allow analyzing a path on the server's filesystem (the "local folder"
    # source). Safe for a locally-run hackathon app; gate it off for hosted use.
    allow_local_source: bool = True

    # --- GitHub OAuth (sign in to analyze private repos) --------------------
    github_client_id: str = ""
    github_client_secret: str = ""
    github_oauth_scope: str = "repo read:user"
    # The origin the browser uses — in dev this is the Vite frontend (which
    # proxies /api to the backend), in prod it's wherever Strata is served.
    public_url: str = "http://localhost:5173"

    # --- Server -------------------------------------------------------------
    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: str = "*"

    # --- Behaviour ----------------------------------------------------------
    # Force the simulation engine even if a key is present (deterministic demos).
    force_simulation: bool = False
    # Simulated GPU baseline tokens/sec used for the speed-comparison panel.
    gpu_baseline_tps: float = 95.0
    # The GPU runs the same agent swarm *in parallel* (just like Cerebras), only
    # far slower — its wall-clock is this multiple of Cerebras's, not a sequential
    # sum. Drives the "Nx faster" headline and the GPU swarm's pace in the race.
    gpu_slowdown: float = 18.0

    # --- Interface / UI capture (screenshots → vision UX agent) -------------
    # Master switch for live headless-browser capture (requires Playwright +
    # `playwright install chromium`). When off, the UX agent uses screenshots
    # already in the repo, or the grounded simulation.
    enable_ui_capture: bool = True
    # Whether to install deps + run a dev server for framework apps (React/Vite/
    # Next/…). This runs the project's own scripts; keep it on to render real
    # apps, set it false to restrict live capture to no-build static sites.
    ui_capture_install: bool = True
    # Seconds allowed for the screenshot phase itself (per capture).
    ui_capture_timeout: float = 30.0
    # Seconds allowed for the dependency install of a framework app.
    ui_install_timeout: float = 150.0
    # Seconds allowed for the dev server to boot and print its URL.
    ui_devserver_timeout: float = 60.0

    @property
    def has_cerebras(self) -> bool:
        return bool(self.cerebras_api_key) and not self.force_simulation

    @property
    def has_openrouter(self) -> bool:
        return bool(self.openrouter_api_key) and not self.force_simulation

    @property
    def has_github_oauth(self) -> bool:
        return bool(self.github_client_id and self.github_client_secret)

    @property
    def oauth_callback_url(self) -> str:
        return f"{self.public_url.rstrip('/')}/api/auth/github/callback"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
