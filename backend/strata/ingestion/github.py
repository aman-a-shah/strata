"""Fetch a public (or token-authorized) GitHub repository as a tarball.

Uses GitHub's codeload tarball endpoint — no ``git`` binary required and no
auth needed for public repos. Extracts into a temp directory and returns the
path to the repository root.
"""
from __future__ import annotations

import io
import re
import tarfile
import tempfile
from pathlib import Path

import httpx

_GITHUB_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com[/:]([\w.-]+)/([\w.-]+?)(?:\.git)?/?(?:/tree/([\w.-/]+))?$"
)


class GitHubError(RuntimeError):
    pass


def parse_github_url(url: str) -> tuple[str, str, str | None]:
    """Return (owner, repo, ref|None). Accepts many URL shapes and ``owner/repo``."""
    url = url.strip()
    # Normalize SSH/scp-style remotes (git@github.com:owner/repo.git) to https form.
    if url.startswith("git@github.com:"):
        url = "https://github.com/" + url[len("git@github.com:"):]
    elif url.startswith("ssh://git@github.com/"):
        url = "https://github.com/" + url[len("ssh://git@github.com/"):]
    m = _GITHUB_RE.match(url)
    if m:
        owner, repo, ref = m.group(1), m.group(2), m.group(3)
        return owner, repo, ref
    # bare "owner/repo[/tree/ref]"
    parts = url.split("/")
    if len(parts) >= 2 and "." not in parts[0]:
        owner, repo = parts[0], parts[1].removesuffix(".git")
        ref = parts[3] if len(parts) > 3 and parts[2] == "tree" else None
        return owner, repo, ref
    raise GitHubError(f"Could not parse GitHub reference: {url!r}")


async def _resolve_default_branch(client: httpx.AsyncClient, owner: str, repo: str) -> str:
    r = await client.get(f"https://api.github.com/repos/{owner}/{repo}")
    if r.status_code == 404:
        raise GitHubError(f"Repository {owner}/{repo} not found (or private).")
    if r.status_code == 403:
        raise GitHubError("GitHub rate limit hit. Set GITHUB_TOKEN to raise it.")
    r.raise_for_status()
    return r.json().get("default_branch", "main")


async def fetch_github_repo(url: str, *, token: str = "", work_dir: str | None = None) -> tuple[str, str, str]:
    """Download and extract a repo.

    Returns ``(extracted_root, repo_name, resolved_ref)``.
    """
    owner, repo, ref = parse_github_url(url)
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "strata-ingest"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    async with httpx.AsyncClient(headers=headers, timeout=60.0, follow_redirects=True) as client:
        if ref is None:
            ref = await _resolve_default_branch(client, owner, repo)
        tar_url = f"https://codeload.github.com/{owner}/{repo}/tar.gz/{ref}"
        resp = await client.get(tar_url)
        if resp.status_code != 200:
            raise GitHubError(f"Failed to download {owner}/{repo}@{ref} (HTTP {resp.status_code}).")
        data = resp.content

    dest = Path(work_dir) if work_dir else Path(tempfile.mkdtemp(prefix="strata-gh-"))
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tf:
        _safe_extract(tf, dest)

    # tarball extracts into a single "<repo>-<ref>" top dir.
    children = [p for p in dest.iterdir() if p.is_dir()]
    root = children[0] if len(children) == 1 else dest
    return str(root), repo, ref


def _safe_extract(tf: tarfile.TarFile, dest: Path) -> None:
    dest = dest.resolve()
    for member in tf.getmembers():
        target = (dest / member.name).resolve()
        if not str(target).startswith(str(dest)):
            raise GitHubError(f"Unsafe path in archive: {member.name}")
    tf.extractall(dest)


# --------------------------------------------------------------------------- #
# OAuth + API helpers (sign in, list private repos)
# --------------------------------------------------------------------------- #
async def create_pull_request(
    token: str, owner: str, repo: str, files: dict[str, str], *, title: str, body: str,
) -> str:
    """Open a PR that applies Strata's fixes. Creates a branch, commits each
    changed file via the contents API, and opens the PR. Returns its html_url."""
    import base64
    import time as _t

    if not token:
        raise GitHubError("Sign in with GitHub to open a pull request.")
    if not files:
        raise GitHubError("No changed files to open a PR for.")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "strata"}
    branch = f"strata/fixes-{int(_t.time())}"
    async with httpx.AsyncClient(headers=headers, timeout=30.0) as client:
        base = await _resolve_default_branch(client, owner, repo)
        ref = await client.get(f"https://api.github.com/repos/{owner}/{repo}/git/ref/heads/{base}")
        if ref.status_code != 200:
            raise GitHubError("Could not read the repository's default branch (check token scope).")
        base_sha = ref.json()["object"]["sha"]
        mk = await client.post(f"https://api.github.com/repos/{owner}/{repo}/git/refs",
                               json={"ref": f"refs/heads/{branch}", "sha": base_sha})
        if mk.status_code not in (200, 201):
            raise GitHubError(f"Could not create a branch ({mk.status_code}). The token needs write access.")
        for path, content in files.items():
            cur = await client.get(f"https://api.github.com/repos/{owner}/{repo}/contents/{path}",
                                   params={"ref": branch})
            sha = cur.json().get("sha") if cur.status_code == 200 else None
            payload = {"message": f"strata: fix {path}", "branch": branch,
                       "content": base64.b64encode(content.encode()).decode()}
            if sha:
                payload["sha"] = sha
            put = await client.put(f"https://api.github.com/repos/{owner}/{repo}/contents/{path}", json=payload)
            if put.status_code not in (200, 201):
                raise GitHubError(f"Could not commit {path} ({put.status_code}).")
        pr = await client.post(f"https://api.github.com/repos/{owner}/{repo}/pulls",
                               json={"title": title, "head": branch, "base": base, "body": body})
        if pr.status_code not in (200, 201):
            raise GitHubError(f"Could not open the pull request ({pr.status_code}).")
        return pr.json().get("html_url", f"https://github.com/{owner}/{repo}/pulls")


async def open_pr_for_branch(
    token: str, owner: str, repo: str, head: str, *, title: str, body: str, base: str | None = None,
) -> str:
    """Open a PR for a branch that has ALREADY been pushed to the remote.

    Used by the local-git ship path (clone/branch → commit → push → here), as
    opposed to ``create_pull_request`` which commits via the contents API. If a
    PR for this branch already exists, returns it instead of erroring.
    """
    if not token:
        raise GitHubError("Sign in with GitHub to open a pull request.")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "strata"}
    async with httpx.AsyncClient(headers=headers, timeout=30.0) as client:
        if not base:
            base = await _resolve_default_branch(client, owner, repo)
        pr = await client.post(
            f"https://api.github.com/repos/{owner}/{repo}/pulls",
            json={"title": title, "head": head, "base": base, "body": body},
        )
        if pr.status_code in (200, 201):
            return pr.json().get("html_url", f"https://github.com/{owner}/{repo}/pulls")
        # 422 commonly means "a PR already exists for these commits" → surface it.
        if pr.status_code == 422:
            existing = await client.get(
                f"https://api.github.com/repos/{owner}/{repo}/pulls",
                params={"head": f"{owner}:{head}", "state": "open"},
            )
            if existing.status_code == 200 and existing.json():
                return existing.json()[0].get("html_url", f"https://github.com/{owner}/{repo}/pulls")
            detail = (pr.json().get("errors") or [{}])[0].get("message") if pr.headers.get("content-type", "").startswith("application/json") else None
            raise GitHubError(detail or "GitHub rejected the pull request (nothing to compare, or it already exists).")
        raise GitHubError(f"Could not open the pull request ({pr.status_code}).")


async def exchange_code_for_token(code: str, *, client_id: str, client_secret: str, redirect_uri: str) -> str:
    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.post(
            "https://github.com/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "code": code,
                "redirect_uri": redirect_uri,
            },
        )
    if r.status_code != 200:
        raise GitHubError("Failed to exchange code with GitHub.")
    data = r.json()
    token = data.get("access_token")
    if not token:
        raise GitHubError(data.get("error_description") or "GitHub did not return an access token.")
    return token


async def get_github_user(token: str) -> dict:
    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.get(
            "https://api.github.com/user",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "strata"},
        )
    if r.status_code != 200:
        raise GitHubError("Failed to fetch GitHub profile.")
    return r.json()


async def list_user_repos(token: str, *, limit: int = 100) -> list[dict]:
    """Return the user's repos (including private), most-recently-updated first."""
    out: list[dict] = []
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "strata"}
    async with httpx.AsyncClient(timeout=25.0, headers=headers) as client:
        page = 1
        while len(out) < limit and page <= 5:
            r = await client.get(
                "https://api.github.com/user/repos",
                params={"per_page": 100, "page": page, "sort": "updated", "affiliation": "owner,collaborator,organization_member"},
            )
            if r.status_code != 200:
                raise GitHubError("Failed to list repositories.")
            batch = r.json()
            if not batch:
                break
            for repo in batch:
                out.append({
                    "full_name": repo["full_name"],
                    "name": repo["name"],
                    "private": repo["private"],
                    "description": repo.get("description"),
                    "language": repo.get("language"),
                    "default_branch": repo.get("default_branch"),
                    "updated_at": repo.get("updated_at"),
                    "stars": repo.get("stargazers_count", 0),
                    "fork": repo.get("fork", False),
                    "html_url": repo.get("html_url"),
                })
            page += 1
    return out[:limit]
