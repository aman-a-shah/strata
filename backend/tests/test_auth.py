"""GitHub OAuth flow — verified end-to-end with the GitHub API mocked."""
import time

import pytest
from fastapi.testclient import TestClient

import strata.auth as auth
from strata import store
from strata.main import app
from strata.store import SESSION_COOKIE, Session


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def oauth_enabled(monkeypatch):
    monkeypatch.setattr(auth.settings, "github_client_id", "Iv1_test", raising=False)
    monkeypatch.setattr(auth.settings, "github_client_secret", "secret", raising=False)
    monkeypatch.setattr(auth.settings, "public_url", "http://localhost:5173", raising=False)


def _make_session() -> Session:
    s = Session(id="sess_test_123", token="gho_faketoken", login="octocat",
                name="The Octocat", avatar_url="https://avatars.githubusercontent.com/u/1", created=time.time())
    store.sessions.put(s)
    return s


def test_me_unauthenticated(client):
    r = client.get("/api/auth/me")
    assert r.status_code == 200
    assert r.json()["authenticated"] is False


def test_login_disabled_without_credentials(client):
    # No creds configured by default → 503
    r = client.get("/api/auth/github/login", follow_redirects=False)
    assert r.status_code == 503


def test_login_redirects_to_github(client, oauth_enabled):
    r = client.get("/api/auth/github/login", follow_redirects=False)
    assert r.status_code == 307 or r.status_code == 302
    loc = r.headers["location"]
    assert loc.startswith("https://github.com/login/oauth/authorize")
    assert "client_id=Iv1_test" in loc
    assert "scope=repo" in loc
    assert "redirect_uri=http%3A%2F%2Flocalhost%3A5173%2Fapi%2Fauth%2Fgithub%2Fcallback" in loc


def test_callback_creates_session(client, oauth_enabled, monkeypatch):
    async def fake_exchange(code, **kw):
        assert code == "abc123"
        return "gho_realtoken"

    async def fake_user(token):
        assert token == "gho_realtoken"
        return {"login": "octocat", "name": "The Octocat", "avatar_url": "https://x/y.png"}

    monkeypatch.setattr(auth, "exchange_code_for_token", fake_exchange)
    monkeypatch.setattr(auth, "get_github_user", fake_user)

    store.oauth_states.add("state_xyz")
    r = client.get("/api/auth/github/callback?code=abc123&state=state_xyz", follow_redirects=False)
    # The callback renders a popup-closing page (postMessage back to the app).
    assert r.status_code == 200
    assert "strata-auth" in r.text
    assert 'status:"ok"' in r.text
    assert SESSION_COOKIE in r.cookies

    # the new session cookie now authenticates /me
    me = client.get("/api/auth/me", cookies={SESSION_COOKIE: r.cookies[SESSION_COOKIE]})
    body = me.json()
    assert body["authenticated"] is True
    assert body["user"]["login"] == "octocat"


def test_callback_rejects_bad_state(client, oauth_enabled):
    r = client.get("/api/auth/github/callback?code=abc&state=never_issued", follow_redirects=False)
    assert r.status_code == 200
    assert 'status:"invalid"' in r.text
    assert SESSION_COOKIE not in r.cookies


def test_repos_requires_auth(client):
    assert client.get("/api/github/repos").status_code == 401


def test_repos_lists_with_session(client, monkeypatch):
    sess = _make_session()

    async def fake_list(token, **kw):
        assert token == "gho_faketoken"
        return [
            {"full_name": "octocat/secret", "name": "secret", "private": True, "description": "private",
             "language": "Python", "default_branch": "main", "updated_at": None, "stars": 3, "fork": False, "html_url": None},
            {"full_name": "octocat/public", "name": "public", "private": False, "description": None,
             "language": "Go", "default_branch": "main", "updated_at": None, "stars": 9, "fork": False, "html_url": None},
        ]

    monkeypatch.setattr(auth, "list_user_repos", fake_list)
    r = client.get("/api/github/repos", cookies={SESSION_COOKIE: sess.id})
    assert r.status_code == 200
    repos = r.json()["repos"]
    assert len(repos) == 2
    assert any(x["private"] for x in repos)

    # search filter
    r2 = client.get("/api/github/repos?q=secret", cookies={SESSION_COOKIE: sess.id})
    assert [x["full_name"] for x in r2.json()["repos"]] == ["octocat/secret"]


def test_logout_clears_session(client):
    sess = _make_session()
    r = client.post("/api/auth/logout", cookies={SESSION_COOKIE: sess.id})
    assert r.json()["ok"] is True
    assert store.sessions.get(sess.id) is None
