"""In-memory stores for reports and pending uploads.

Hackathon-scale persistence: a process-local dict with a bounded LRU. Swap for
Redis/Postgres in production without touching the API surface.
"""
from __future__ import annotations

import time
from collections import OrderedDict
from dataclasses import dataclass

from typing import TYPE_CHECKING

from .models import AnalysisReport

if TYPE_CHECKING:
    from .ingestion.walker import RepoBundle
    from .models import Finding, HealthScore


class ReportStore:
    def __init__(self, capacity: int = 64):
        self._data: OrderedDict[str, AnalysisReport] = OrderedDict()
        self.capacity = capacity

    def put(self, report: AnalysisReport) -> None:
        self._data[report.id] = report
        self._data.move_to_end(report.id)
        while len(self._data) > self.capacity:
            self._data.popitem(last=False)

    def get(self, report_id: str) -> AnalysisReport | None:
        r = self._data.get(report_id)
        if r is not None:
            self._data.move_to_end(report_id)
        return r

    def list(self) -> list[AnalysisReport]:
        return list(reversed(self._data.values()))


@dataclass
class Upload:
    id: str
    name: str
    data: bytes
    created: float


class UploadStore:
    def __init__(self, ttl: float = 1800.0):
        self._data: dict[str, Upload] = {}
        self.ttl = ttl

    def put(self, upload: Upload) -> None:
        self._gc()
        self._data[upload.id] = upload

    def get(self, upload_id: str) -> Upload | None:
        self._gc()
        return self._data.get(upload_id)

    def _gc(self) -> None:
        now = time.time()
        for k in [k for k, v in self._data.items() if now - v.created > self.ttl]:
            self._data.pop(k, None)


@dataclass
class Session:
    id: str
    token: str          # GitHub access token — kept server-side, never sent to the client
    login: str
    name: str
    avatar_url: str
    created: float


class SessionStore:
    """Server-side sessions. The browser only ever holds an opaque session id."""

    def __init__(self, ttl: float = 60 * 60 * 24):
        self._data: dict[str, Session] = {}
        self.ttl = ttl

    def put(self, session: Session) -> None:
        self._gc()
        self._data[session.id] = session

    def get(self, session_id: str | None) -> Session | None:
        if not session_id:
            return None
        self._gc()
        return self._data.get(session_id)

    def delete(self, session_id: str | None) -> None:
        if session_id:
            self._data.pop(session_id, None)

    def _gc(self) -> None:
        now = time.time()
        for k in [k for k, v in self._data.items() if now - v.created > self.ttl]:
            self._data.pop(k, None)


class OAuthStateStore:
    """Short-lived CSRF states for the OAuth handshake."""

    def __init__(self, ttl: float = 600.0):
        self._data: dict[str, float] = {}
        self.ttl = ttl

    def add(self, state: str) -> None:
        self._gc()
        self._data[state] = time.time()

    def consume(self, state: str) -> bool:
        self._gc()
        return self._data.pop(state, None) is not None

    def _gc(self) -> None:
        now = time.time()
        for k in [k for k, v in self._data.items() if now - v > self.ttl]:
            self._data.pop(k, None)


@dataclass
class FixContext:
    """Everything the Fix engine needs to patch + re-verify a finished analysis:
    the in-memory repo bundle (file contents), the verified findings, and the
    health before fixing. Stashed when an analysis completes."""
    id: str
    bundle: "RepoBundle"
    findings: "list[Finding]"
    health_before: "HealthScore"
    created: float
    # Populated after a fix run, so /patch and /pr can serve the result.
    patched: "dict[str, str] | None" = None
    patch: "str | None" = None
    url: "str | None" = None


class FixContextStore:
    def __init__(self, capacity: int = 24):
        self._data: OrderedDict[str, FixContext] = OrderedDict()
        self.capacity = capacity

    def put(self, ctx: FixContext) -> None:
        self._data[ctx.id] = ctx
        self._data.move_to_end(ctx.id)
        while len(self._data) > self.capacity:
            self._data.popitem(last=False)

    def get(self, ctx_id: str) -> FixContext | None:
        c = self._data.get(ctx_id)
        if c is not None:
            self._data.move_to_end(ctx_id)
        return c


reports = ReportStore()
fix_contexts = FixContextStore()
uploads = UploadStore()
sessions = SessionStore()
oauth_states = OAuthStateStore()
SESSION_COOKIE = "strata_session"
