"""GitHub OAuth — sign in to analyze private repositories.

Classic OAuth web flow. The GitHub access token is stored server-side in a
session; the browser only ever holds an opaque, httponly session-id cookie, so
the token is never exposed to frontend JavaScript.
"""
from __future__ import annotations

import secrets
import time

from fastapi import APIRouter, Cookie, HTTPException, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

from . import store
from .config import get_settings
from .ingestion.github import (
    GitHubError,
    exchange_code_for_token,
    get_github_user,
    list_user_repos,
)
from .store import SESSION_COOKIE, Session

router = APIRouter(prefix="/api", tags=["auth"])
settings = get_settings()


def current_session(session_id: str | None) -> Session | None:
    return store.sessions.get(session_id)


def token_for_cookie(session_id: str | None) -> str:
    """The GitHub token for a session, or the configured fallback token."""
    sess = store.sessions.get(session_id)
    if sess:
        return sess.token
    return settings.github_token


@router.get("/auth/status")
async def auth_status():
    return {"oauth_enabled": settings.has_github_oauth}


@router.get("/auth/github/login")
async def github_login():
    if not settings.has_github_oauth:
        raise HTTPException(503, "GitHub sign-in is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.")
    state = secrets.token_urlsafe(24)
    store.oauth_states.add(state)
    params = {
        "client_id": settings.github_client_id,
        "redirect_uri": settings.oauth_callback_url,
        "scope": settings.github_oauth_scope,
        "state": state,
        "allow_signup": "false",
    }
    qs = "&".join(f"{k}={_q(v)}" for k, v in params.items())
    return RedirectResponse(f"https://github.com/login/oauth/authorize?{qs}", status_code=302)


@router.get("/auth/github/callback")
async def github_callback(code: str = "", state: str = "", error: str = ""):
    if error:
        return _auth_result_response("denied")
    if not code or not store.oauth_states.consume(state):
        return _auth_result_response("invalid")
    try:
        token = await exchange_code_for_token(
            code,
            client_id=settings.github_client_id,
            client_secret=settings.github_client_secret,
            redirect_uri=settings.oauth_callback_url,
        )
        user = await get_github_user(token)
    except GitHubError:
        return _auth_result_response("error")

    session = Session(
        id=secrets.token_urlsafe(32),
        token=token,
        login=user.get("login", ""),
        name=user.get("name") or user.get("login", ""),
        avatar_url=user.get("avatar_url", ""),
        created=time.time(),
    )
    store.sessions.put(session)
    return _auth_result_response("ok", session.id)


@router.get("/auth/me")
async def auth_me(strata_session: str | None = Cookie(default=None)):
    sess = store.sessions.get(strata_session)
    if not sess:
        return {"authenticated": False, "oauth_enabled": settings.has_github_oauth}
    return {
        "authenticated": True,
        "oauth_enabled": True,
        "user": {"login": sess.login, "name": sess.name, "avatar_url": sess.avatar_url},
    }


@router.post("/auth/logout")
async def auth_logout(strata_session: str | None = Cookie(default=None)):
    store.sessions.delete(strata_session)
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(SESSION_COOKIE, path="/")
    return resp


@router.get("/github/repos")
async def github_repos(q: str = "", strata_session: str | None = Cookie(default=None)):
    sess = store.sessions.get(strata_session)
    if not sess:
        raise HTTPException(401, "Sign in with GitHub to list your repositories.")
    try:
        repos = await list_user_repos(sess.token)
    except GitHubError as exc:
        raise HTTPException(502, str(exc))
    if q:
        ql = q.lower()
        repos = [r for r in repos if ql in r["full_name"].lower() or ql in (r["description"] or "").lower()]
    return {"repos": repos}


# A minimal page that closes the OAuth popup and hands the result back to the
# app via postMessage. Falls back to a top-level redirect when there is no
# opener (popup blocked → the login ran as a full-page navigation instead).
_RESULT_PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>Strata · GitHub</title></head>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0A0A;color:#8A8A93;font:14px ui-sans-serif,system-ui,-apple-system">
<div>Completing sign-in…</div>
<script>
(function(){
  var msg = {source:"strata-auth", status:"__STATUS__"};
  var origin = "__ORIGIN__";
  if (window.opener && window.opener !== window) {
    try { window.opener.postMessage(msg, origin); } catch (e) {}
    window.close();
    setTimeout(function(){ document.body.innerHTML = "<div>You can close this window.</div>"; }, 400);
  } else {
    window.location.replace(origin + "/?auth=__STATUS__");
  }
})();
</script></body></html>"""


def _auth_result_response(status: str, session_id: str | None = None) -> Response:
    origin = settings.public_url.rstrip("/")
    html = _RESULT_PAGE.replace("__STATUS__", status).replace("__ORIGIN__", origin)
    resp = HTMLResponse(html)
    if session_id:
        _set_session_cookie(resp, session_id)
    return resp


def _set_session_cookie(resp: Response, session_id: str) -> None:
    secure = settings.public_url.startswith("https")
    resp.set_cookie(
        SESSION_COOKIE,
        session_id,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=60 * 60 * 24,
        path="/",
    )


def _q(v: str) -> str:
    from urllib.parse import quote

    return quote(str(v), safe="")
