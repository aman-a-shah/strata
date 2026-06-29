"""Strata FastAPI application: streaming analysis + REST + exports."""
from __future__ import annotations

import asyncio
import os
import uuid

from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import __version__, store
from .agents.orchestrator import Orchestrator
from .auth import router as auth_router
from .config import get_settings
from .demo import DEMOS, get_demo
from .export import report_to_markdown, report_to_pdf
from .ingestion import extract_zip, fetch_github_repo, walk_repository
from .ingestion.github import GitHubError
from .ingestion.walker import RepoBundle
from .models import WSEvent

settings = get_settings()
orchestrator = Orchestrator(settings)

app = FastAPI(title="Strata", version=__version__, description="AI-powered codebase intelligence")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)


# --------------------------------------------------------------------------- #
# Ingestion routing
# --------------------------------------------------------------------------- #
# Fetched-bundle cache. A GitHub analysis downloads + extracts + walks the whole
# repo before any agent can run — tens of seconds for a large repo. While you
# iterate on the same repo, that work is identical every time, so we cache the
# self-contained bundle (file contents live in memory) keyed by repo identity.
# The first press still pays the download; every press after it is instant.
_BUNDLE_CACHE: dict[str, tuple[float, RepoBundle, str, str | None]] = {}
_BUNDLE_TTL = 900.0  # seconds


def _bundle_cache_key(spec: dict) -> str | None:
    """A stable key for cacheable sources (remote fetches). Returns None for
    sources that are already instant or volatile (local folder, upload)."""
    source = spec.get("source", "github")
    if source == "github":
        url = (spec.get("url") or "").strip().lower().rstrip("/")
        if url.endswith(".git"):
            url = url[:-4]
        return f"github:{url}" if url else None
    if source == "demo":
        demo = get_demo(spec.get("demo_id", ""))
        # Local demos already ingest in milliseconds; only remote demos benefit.
        return f"demo:{spec.get('demo_id', '')}" if demo and demo.kind == "github" else None
    return None


async def _ingest(spec: dict, *, token: str = "") -> tuple[RepoBundle, str, str | None]:
    """Resolve a start spec into a RepoBundle, caching remote fetches so repeat
    analyses of the same repo skip the download + parse entirely."""
    import hashlib
    import time as _t

    key = _bundle_cache_key(spec)
    # Never share a private-repo bundle across users: scope the key to the token.
    if key and token:
        key = f"{key}|{hashlib.sha1(token.encode()).hexdigest()[:8]}"

    if key:
        hit = _BUNDLE_CACHE.get(key)
        if hit and hit[0] > _t.monotonic():
            return hit[1], hit[2], hit[3]

    result = await _ingest_uncached(spec, token=token)

    if key:
        _BUNDLE_CACHE[key] = (_t.monotonic() + _BUNDLE_TTL, *result)
    return result


async def _ingest_uncached(spec: dict, *, token: str = "") -> tuple[RepoBundle, str, str | None]:
    """Resolve a start spec into a RepoBundle. Runs blocking IO off the loop.

    ``token`` is the signed-in user's GitHub token (for private repos); it falls
    back to the configured server token when absent.
    """
    source = spec.get("source", "github")
    gh_token = token or settings.github_token
    limits = dict(max_loc=settings.max_loc, max_files=settings.max_files, max_file_bytes=settings.max_file_bytes)

    if source == "demo":
        demo = get_demo(spec.get("demo_id", ""))
        if demo is None:
            raise ValueError("Unknown demo repository.")
        if demo.kind == "local":
            bundle = await asyncio.to_thread(walk_repository, demo.local_path, name=demo.name, **limits)
            return bundle, "demo", None
        root, name, ref = await fetch_github_repo(demo.source, token=gh_token)
        bundle = await asyncio.to_thread(walk_repository, root, name=demo.name, **limits)
        return bundle, "github", demo.source

    if source == "github":
        url = (spec.get("url") or "").strip()
        if not url:
            raise ValueError("A GitHub URL is required.")
        root, name, ref = await fetch_github_repo(url, token=gh_token)
        bundle = await asyncio.to_thread(walk_repository, root, name=name, **limits)
        return bundle, "github", url

    if source == "local":
        if not settings.allow_local_source:
            raise ValueError("Analyzing a local folder is disabled on this server.")
        raw = (spec.get("path") or "").strip()
        if not raw:
            raise ValueError("A local folder path is required.")
        path = os.path.abspath(os.path.expanduser(raw))
        if not os.path.isdir(path):
            raise ValueError(f"Not a directory: {raw}")
        bundle = await asyncio.to_thread(walk_repository, path, name=os.path.basename(path), **limits)
        return bundle, "local", path

    if source == "upload":
        upload = store.uploads.get(spec.get("upload_id", ""))
        if upload is None:
            raise ValueError("Upload not found or expired. Please re-upload.")
        root, name = await asyncio.to_thread(extract_zip, upload.data, name=upload.name)
        bundle = await asyncio.to_thread(walk_repository, root, name=name, **limits)
        return bundle, "zip", None

    raise ValueError(f"Unknown source: {source!r}")


# --------------------------------------------------------------------------- #
# REST
# --------------------------------------------------------------------------- #
@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "version": __version__,
        "engine": orchestrator.engine,
        "model": settings.cerebras_model,
        "cerebras_connected": orchestrator.client.available,
        "oauth_enabled": settings.has_github_oauth,
        "race_baseline": settings.openrouter_provider_label if settings.has_openrouter else "simulated GPU",
        "race_live": settings.has_openrouter,
    }


@app.get("/api/demos")
async def demos():
    return {
        "demos": [
            {
                "id": d.id, "name": d.name, "tagline": d.tagline, "description": d.description,
                "kind": d.kind, "source": d.source, "language": d.language,
                "expected_grade": d.expected_grade, "highlights": d.highlights,
                "has_image": d.kind == "local" and os.path.exists(os.path.join(d.local_path or "", "architecture.png")),
            }
            for d in DEMOS
        ]
    }


@app.get("/api/demos/{demo_id}/image")
async def demo_image(demo_id: str):
    demo = get_demo(demo_id)
    if demo is None or demo.kind != "local":
        raise HTTPException(404, "No image")
    path = os.path.join(demo.local_path or "", "architecture.png")
    if not os.path.exists(path):
        raise HTTPException(404, "No image")
    with open(path, "rb") as fh:
        return Response(content=fh.read(), media_type="image/png")


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):
    data = await file.read()
    if len(data) > 60_000_000:
        raise HTTPException(413, "ZIP too large (max 60MB).")
    upload_id = uuid.uuid4().hex[:12]
    store.uploads.put(store.Upload(id=upload_id, name=file.filename or "upload.zip", data=data, created=_now()))
    return {"upload_id": upload_id, "name": file.filename}


@app.get("/api/reports")
async def list_reports():
    return {
        "reports": [
            {"id": r.id, "name": r.meta.name, "health": r.health.overall, "grade": r.health.grade,
             "created_at": r.created_at, "findings": len(r.findings)}
            for r in store.reports.list()
        ]
    }


@app.get("/api/report/{report_id}")
async def get_report(report_id: str):
    r = store.reports.get(report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    return JSONResponse(r.model_dump(mode="json"))


@app.get("/api/report/{report_id}/markdown")
async def report_markdown(report_id: str):
    r = store.reports.get(report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    md = report_to_markdown(r)
    return Response(content=md, media_type="text/markdown",
                    headers={"Content-Disposition": f'attachment; filename="strata-{_slug(r.meta.name)}.md"'})


@app.get("/api/report/{report_id}/json")
async def report_json_download(report_id: str):
    r = store.reports.get(report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    import json
    payload = json.dumps(r.model_dump(mode="json"), indent=2)
    return Response(content=payload, media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="strata-{_slug(r.meta.name)}.json"'})


@app.get("/api/report/{report_id}/pdf")
async def report_pdf(report_id: str):
    r = store.reports.get(report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    pdf = await asyncio.to_thread(report_to_pdf, r)
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="strata-{_slug(r.meta.name)}.pdf"'})


@app.get("/api/report/{report_id}/blob")
async def report_blob(report_id: str):
    r = store.reports.get(report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    # The Export tab's primary artifact is the AI-agent remediation brief.
    return {"blob": r.context.remediation_report or r.context.llm_context_blob}


@app.get("/api/report/{report_id}/patch")
async def report_patch(report_id: str):
    """Downloadable unified diff of the fixes. Runs the fix engine if needed."""
    from . import fix_engine

    ctx = store.fix_contexts.get(report_id)
    if ctx is None:
        raise HTTPException(404, "No fixable context for this report (it may have expired).")
    if ctx.patch is None:
        # No prior fix run — produce one silently so the patch is available.
        async def _noop(_ev):
            return None
        _result, patched = await fix_engine.run_fix(ctx, orchestrator.client, _noop)
        original = {sf.rel_path: sf.content for sf in ctx.bundle.files}
        ctx.patched = patched
        ctx.patch = fix_engine.make_patch(original, patched)
        store.fix_contexts.put(ctx)
    if not ctx.patch.strip():
        raise HTTPException(409, "No applicable fixes were produced for this report.")
    return Response(content=ctx.patch, media_type="text/x-patch",
                    headers={"Content-Disposition": f'attachment; filename="strata-{_slug(report_id)}.patch"'})


@app.post("/api/report/{report_id}/pr")
async def report_pr(report_id: str, request: Request):
    """Open a GitHub PR that applies the fixes (needs a signed-in GitHub session)."""
    from . import fix_engine
    from .ingestion.github import GitHubError, create_pull_request, parse_github_url

    r = store.reports.get(report_id)
    ctx = store.fix_contexts.get(report_id)
    if r is None or ctx is None:
        raise HTTPException(404, "Report or fix context not found.")
    repo_url = ctx.url or r.meta.url
    if r.meta.source != "github" or not repo_url:
        raise HTTPException(400, "Opening a PR is supported for GitHub repositories. Use Download patch instead.")
    session = store.sessions.get(request.cookies.get(store.SESSION_COOKIE))
    token = (session.token if session else "") or settings.github_token
    if not token:
        raise HTTPException(401, "Sign in with GitHub to open a pull request.")

    if ctx.patched is None:
        async def _noop(_ev):
            return None
        _res, patched = await fix_engine.run_fix(ctx, orchestrator.client, _noop)
        ctx.patched = patched
        ctx.patch = fix_engine.make_patch({sf.rel_path: sf.content for sf in ctx.bundle.files}, patched)
        store.fix_contexts.put(ctx)

    original = {sf.rel_path: sf.content for sf in ctx.bundle.files}
    changed = {p: c for p, c in (ctx.patched or {}).items() if original.get(p) != c}
    if not changed:
        raise HTTPException(409, "No applicable fixes to open a PR for.")
    owner, repo, _ref = parse_github_url(repo_url)
    body = ("This PR was generated by **Strata** — a Gemma-4-on-Cerebras agent swarm that reviewed, fixed, "
            f"and re-verified the code.\n\n{len(changed)} file(s) patched; every fix was confirmed by re-running "
            "static analysis (no regressions introduced).")
    try:
        url = await create_pull_request(token, owner, repo, changed,
                                        title="Strata: automated fixes (verified)", body=body)
    except GitHubError as exc:
        raise HTTPException(400, str(exc))
    return {"url": url}


@app.post("/api/report/{report_id}/apply-local")
async def report_apply_local(report_id: str, request: Request):
    """Materialize the verified fixes into a real git checkout and, depending on
    ``mode``, take the engineer loop as far as a live pull request:

    * ``write``  — write uncommitted changes on a new branch (review-only).
    * ``commit`` — write **and commit** them locally (default).
    * ``pr``     — write, commit, **push**, and **open a PR** on the real repo.

    Everything degrades gracefully: if a push or PR can't happen (no remote, no
    credential), the local commit still stands and the response says exactly
    what's left to do by hand.
    """
    from . import fix_engine, localfix
    from .ingestion.github import (
        GitHubError, create_pull_request, open_pr_for_branch, parse_github_url,
    )

    r = store.reports.get(report_id)
    ctx = store.fix_contexts.get(report_id)
    if r is None or ctx is None:
        raise HTTPException(404, "Report or fix context not found.")

    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    mode = (body or {}).get("mode", "commit")
    if mode not in ("write", "commit", "pr"):
        mode = "commit"
    want_commit = mode in ("commit", "pr")
    want_pr = mode == "pr"

    if ctx.patched is None:
        async def _noop(_ev):
            return None
        _res, patched = await fix_engine.run_fix(ctx, orchestrator.client, _noop)
        ctx.patched = patched
        ctx.patch = fix_engine.make_patch({sf.rel_path: sf.content for sf in ctx.bundle.files}, patched)
        store.fix_contexts.put(ctx)

    session = store.sessions.get(request.cookies.get(store.SESSION_COOKIE))
    token = (session.token if session else "") or settings.github_token

    try:
        res = await asyncio.to_thread(
            localfix.materialize,
            bundle=ctx.bundle, patched=ctx.patched or {}, source=r.meta.source,
            ref=ctx.url or r.meta.url, token=token, settings=settings, run_id=report_id,
            commit=want_commit, push=want_pr,
        )
    except localfix.LocalApplyError as exc:
        raise HTTPException(400, str(exc))

    out = {
        "path": res.path, "branch": res.branch, "vcs": res.vcs,
        "has_remote": res.has_remote, "in_place": res.in_place,
        "base_branch": res.base_branch, "files": res.files,
        "committed": res.committed, "commit_sha": res.commit_sha,
        "pushed": res.pushed, "remote_url": res.remote_url, "push_error": res.push_error,
        "pr_url": None, "compare_url": None, "pr_error": None,
    }

    if not want_pr:
        return out

    # Resolve the GitHub repo this branch belongs to (works for github-sourced
    # runs and for local repos whose origin is a github remote).
    repo_ref = res.remote_url or ctx.url or r.meta.url
    owner = repo = None
    if repo_ref:
        try:
            owner, repo, _ = parse_github_url(repo_ref)
        except GitHubError:
            owner = repo = None

    pr_body = (
        "This PR was generated by **Strata** — a Gemma-4-on-Cerebras agent swarm that reviewed, fixed, "
        f"and re-verified the code. {len(res.files)} file(s) patched; every fix was confirmed by re-running "
        "static analysis (no regressions introduced)."
    )

    if owner and repo and res.pushed and token and res.branch:
        # Best path: the branch is already on the remote — just open the PR.
        try:
            out["pr_url"] = await open_pr_for_branch(
                token, owner, repo, res.branch, base=res.base_branch,
                title="Strata: automated fixes (verified)", body=pr_body,
            )
        except GitHubError as exc:
            out["pr_error"] = str(exc)
    elif owner and repo and token and r.meta.source == "github":
        # Couldn't push the local branch (e.g. SSH-only, no creds), but we can
        # still open a real PR via the contents API from the patched files.
        original = {sf.rel_path: sf.content for sf in ctx.bundle.files}
        changed = {p: c for p, c in (ctx.patched or {}).items() if original.get(p) != c}
        try:
            out["pr_url"] = await create_pull_request(
                token, owner, repo, changed,
                title="Strata: automated fixes (verified)", body=pr_body,
            )
        except GitHubError as exc:
            out["pr_error"] = str(exc)

    # When we pushed but couldn't open the PR (usually: signed out), hand back a
    # one-click compare link so the user can open it themselves.
    if not out["pr_url"] and res.pushed and owner and repo and res.branch:
        base = res.base_branch or "main"
        out["compare_url"] = f"https://github.com/{owner}/{repo}/compare/{base}...{res.branch}?expand=1"
        if not out["pr_error"]:
            out["pr_error"] = "Pushed the branch, but you're not signed in to GitHub — use the compare link to open the PR."

    return out


# --------------------------------------------------------------------------- #
# WebSocket streaming analysis
# --------------------------------------------------------------------------- #
@app.websocket("/api/ws")
async def ws_analyze(ws: WebSocket):
    await ws.accept()
    try:
        spec = await ws.receive_json()
    except Exception:
        await ws.close()
        return

    analysis_id = uuid.uuid4().hex[:12]
    session = store.sessions.get(ws.cookies.get(store.SESSION_COOKIE))
    token = session.token if session else ""

    async def emit(ev: WSEvent) -> None:
        try:
            await ws.send_json(ev.model_dump(mode="json"))
        except Exception:
            raise WebSocketDisconnect()

    try:
        await emit(WSEvent(type="log", data={"message": "Fetching repository…"}, ts=_now()))
        bundle, src, url = await _ingest(spec, token=token)
        if not bundle.source_files:
            await emit(WSEvent(type="error", data={"message": "No analyzable source files found in this repository."}))
            await ws.close()
            return
        report = await orchestrator.run(analysis_id, bundle, source=src, url=url, emit=emit)
        store.reports.put(report)
        # Stash everything the Fix engine needs to patch + re-verify this run.
        store.fix_contexts.put(store.FixContext(
            id=analysis_id, bundle=bundle, findings=report.findings,
            health_before=report.health, created=_now(), url=url,
        ))
    except GitHubError as exc:
        await emit(WSEvent(type="error", data={"message": str(exc)}))
    except ValueError as exc:
        await emit(WSEvent(type="error", data={"message": str(exc)}))
    except WebSocketDisconnect:
        return
    except Exception as exc:  # noqa: BLE001
        await emit(WSEvent(type="error", data={"message": f"Analysis failed: {exc}"}))
    finally:
        try:
            await ws.close()
        except Exception:
            pass


# --------------------------------------------------------------------------- #
# WebSocket: live head-to-head race (Cerebras vs GPU baseline)
# --------------------------------------------------------------------------- #
@app.websocket("/api/ws/race")
async def ws_race(ws: WebSocket):
    from .race import run_race

    await ws.accept()
    try:
        # An optional client message lets us start on demand; ignore its content.
        try:
            await ws.receive_text()
        except Exception:
            pass

        async def emit(ev: WSEvent) -> None:
            try:
                await ws.send_json(ev.model_dump(mode="json"))
            except Exception:
                raise WebSocketDisconnect()

        await run_race(settings, emit)
    except WebSocketDisconnect:
        return
    except Exception as exc:  # noqa: BLE001
        try:
            await ws.send_json(WSEvent(type="error", data={"message": f"Race failed: {exc}"}).model_dump(mode="json"))
        except Exception:
            pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass


# --------------------------------------------------------------------------- #
# WebSocket: the Fix engine (propose → apply → re-verify, streamed)
# --------------------------------------------------------------------------- #
@app.websocket("/api/ws/fix")
async def ws_fix(ws: WebSocket):
    from . import fix_engine

    await ws.accept()
    try:
        spec = await ws.receive_json()
    except Exception:
        await ws.close()
        return

    report_id = (spec or {}).get("report_id", "")
    ctx = store.fix_contexts.get(report_id)
    if ctx is None:
        try:
            await ws.send_json(WSEvent(type="error", data={
                "message": "Fix context not found — re-run the analysis."}).model_dump(mode="json"))
        finally:
            await ws.close()
        return

    async def emit(ev: WSEvent) -> None:
        try:
            await ws.send_json(ev.model_dump(mode="json"))
        except Exception:
            raise WebSocketDisconnect()

    try:
        _result, patched = await fix_engine.run_fix(ctx, orchestrator.client, emit)
        original = {sf.rel_path: sf.content for sf in ctx.bundle.files}
        ctx.patched = patched
        ctx.patch = fix_engine.make_patch(original, patched)
        store.fix_contexts.put(ctx)
    except WebSocketDisconnect:
        return
    except Exception as exc:  # noqa: BLE001
        try:
            await ws.send_json(WSEvent(type="error", data={"message": f"Fix failed: {exc}"}).model_dump(mode="json"))
        except Exception:
            pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass


# --------------------------------------------------------------------------- #
# Helpers + static frontend
# --------------------------------------------------------------------------- #
def _now() -> float:
    import time
    return time.time()


def _slug(name: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "report"


_DIST = os.path.join(os.path.dirname(os.path.dirname(__file__)), "..", "frontend", "dist")
if os.path.isdir(_DIST):
    app.mount("/", StaticFiles(directory=_DIST, html=True), name="static")
else:
    @app.get("/")
    async def root():
        return HTMLResponse(
            "<html><body style='font-family:system-ui;background:#0A0A0A;color:#fff;padding:40px'>"
            "<h1>Strata API</h1><p>Backend is running. Start the frontend with "
            "<code>npm run dev</code> in <code>frontend/</code>, or build it for production.</p>"
            f"<p>Engine: <b>{orchestrator.engine}</b> · Model: {settings.cerebras_model}</p></body></html>"
        )
