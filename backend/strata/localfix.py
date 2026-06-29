"""Materialize verified fixes into a real local git checkout — and, when asked,
take the whole engineer loop: **write → commit → push** to the actual remote.

The Fix engine patches an *in-memory* copy of the repo and re-verifies it. This
module writes that patched copy to disk on a new branch and (optionally) commits
it and pushes it to GitHub, so the natural "run Strata after every AI session"
loop ends with a branch that's ready for (or already has) a pull request.

Three source shapes, one outcome (a branch carrying the fixes):

* ``local``  — the bundle root *is* the user's real repo (with its own .git and
  remote). We branch in place and write the fixes into the working tree.
* ``github`` — there's no usable checkout (the analyzed copy was a tarball), so
  we ``git clone`` the repo into ``apply_work_dir`` and branch there. The clone
  keeps the (token-authorized) origin remote, so we can push.
* ``zip`` / ``demo`` — no remote to clone; we copy the extracted tree into
  ``apply_work_dir``, ``git init`` + commit a baseline, then branch and write the
  fixes (so ``git diff`` shows exactly the changes). Commits stay local.

Capability degrades gracefully: if committing is requested we always commit; if
pushing is requested but there's no remote or no usable credential, we keep the
commit and report exactly which manual step remains. Everything here is blocking
IO + subprocess; call it via ``asyncio.to_thread``.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote


class LocalApplyError(Exception):
    """A user-facing failure while materializing fixes to disk."""


@dataclass
class ApplyResult:
    path: str                 # directory the user should open
    branch: str | None        # new branch holding the fixes (None if not a git repo)
    vcs: str                  # "git" | "none"
    has_remote: bool          # True when `git push` has somewhere to go
    in_place: bool            # True = wrote into the user's own repo; False = a managed clone
    files: list[str]          # changed file paths (repo-relative)
    base_branch: str | None   # branch the fix branch was cut from
    # --- ship status (populated when commit/push were requested) ------------
    committed: bool = False           # the fixes are now a real local commit
    commit_sha: str | None = None     # short SHA of that commit
    commit_message: str | None = None
    pushed: bool = False              # the branch reached the remote
    remote_url: str | None = None     # origin URL (normalized; never carries a token)
    push_error: str | None = None     # why a requested push didn't happen (for the UI)


def _git(cwd: str | None, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    proc = subprocess.run(
        ["git", *args], cwd=cwd, capture_output=True, text=True,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},  # never block on a credential prompt
    )
    if check and proc.returncode != 0:
        raise LocalApplyError((proc.stderr or proc.stdout or f"git {args[0]} failed").strip())
    return proc


def _git_available() -> bool:
    try:
        return subprocess.run(["git", "--version"], capture_output=True).returncode == 0
    except FileNotFoundError:
        return False


def _is_git_repo(path: str) -> bool:
    return subprocess.run(
        ["git", "rev-parse", "--is-inside-work-tree"], cwd=path, capture_output=True, text=True,
    ).stdout.strip() == "true"


def _current_branch(path: str) -> str | None:
    out = _git(path, "rev-parse", "--abbrev-ref", "HEAD", check=False).stdout.strip()
    return out or None


def _has_remote(path: str) -> bool:
    return bool(_git(path, "remote", check=False).stdout.strip())


def _make_branch(repo: str, branch: str) -> None:
    """Create+switch to `branch` from the current HEAD; reuse it if it exists.

    Any uncommitted work in the tree (e.g. the AI session's changes) is carried
    onto the new branch, which is what we want — we add our fixes on top.
    """
    if _git(repo, "checkout", "-b", branch, check=False).returncode != 0:
        _git(repo, "checkout", branch)  # branch already exists → just switch to it


def _write_files(root: str, contents: dict[str, str], changed: list[str]) -> None:
    for rel in changed:
        dest = Path(root) / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(contents[rel], encoding="utf-8")


def _auth_clone_url(url: str, token: str) -> str:
    """Embed a token so private repos clone/push without an interactive prompt."""
    if token and url.startswith("https://github.com/"):
        rest = url[len("https://github.com/"):]
        if not rest.endswith(".git"):
            rest = rest.rstrip("/") + ".git"
        return f"https://x-access-token:{quote(token)}@github.com/{rest}"
    return url


def _remote_url(repo: str) -> str | None:
    """The origin push URL (without any embedded credential), or None."""
    out = _git(repo, "remote", "get-url", "origin", check=False).stdout.strip()
    if not out:
        return None
    # Strip any creds someone may have baked into the URL before showing it.
    return re.sub(r"//[^/@]+@", "//", out)


def _commit_fixes(repo: str, changed: list[str], message: str) -> str:
    """Stage *only* the fixed files and commit them. Returns the short SHA.

    Uses the repo's configured git identity when present (so the commit looks
    native), falling back to a Strata identity so the commit never fails for
    lack of one. Staging just ``changed`` leaves any other in-tree work (e.g.
    the AI session's other edits) untouched."""
    _git(repo, "add", "--", *changed)
    name = _git(repo, "config", "user.name", check=False).stdout.strip()
    email = _git(repo, "config", "user.email", check=False).stdout.strip()
    ident = [] if (name and email) else [
        "-c", "user.name=Strata", "-c", "user.email=strata-bot@users.noreply.github.com",
    ]
    proc = _git(repo, *ident, "commit", "-q", "-m", message, check=False)
    if proc.returncode != 0:
        raise LocalApplyError((proc.stderr or proc.stdout or "git commit failed").strip())
    return _git(repo, "rev-parse", "--short", "HEAD", check=False).stdout.strip()


def _push_branch(repo: str, branch: str, remote_url: str | None, token: str) -> tuple[bool, str | None]:
    """Push ``branch`` to origin. For HTTPS GitHub remotes we push through a
    one-shot token-authorized URL (never persisted); for SSH/other remotes we
    rely on the user's own git credentials. Returns ``(ok, error_or_None)``."""
    if remote_url and remote_url.startswith("https://github.com/") and token:
        target = _auth_clone_url(remote_url, token)
        proc = _git(repo, "push", "--force-with-lease", target, f"{branch}:{branch}", check=False)
    else:
        proc = _git(repo, "push", "--force-with-lease", "-u", "origin", branch, check=False)
    if proc.returncode == 0:
        return True, None
    err = (proc.stderr or proc.stdout or "git push failed").strip()
    # Scrub any token that a remote URL echoed back into the error text.
    return False, re.sub(r"x-access-token:[^@]+@", "x-access-token:***@", err)


def _finalize(
    *, repo: str, branch: str | None, base: str | None, changed: list[str], patched: dict[str, str],
    vcs: str, has_remote: bool, in_place: bool, commit: bool, push: bool, token: str, message: str,
) -> ApplyResult:
    """Write the fixes, then optionally commit and push them. Shared tail for
    every source shape."""
    _write_files(repo, patched, changed)
    res = ApplyResult(
        path=repo, branch=branch, vcs=vcs, has_remote=has_remote, in_place=in_place,
        files=changed, base_branch=base, remote_url=_remote_url(repo) if vcs == "git" else None,
    )
    if vcs != "git" or not commit:
        return res

    res.commit_sha = _commit_fixes(repo, changed, message)
    res.committed = True
    res.commit_message = message
    if not push:
        return res

    if not has_remote or not res.remote_url:
        res.push_error = "This checkout has no remote to push to."
        return res
    if branch is None:
        res.push_error = "No branch to push."
        return res
    ok, err = _push_branch(repo, branch, res.remote_url, token)
    res.pushed = ok
    if not ok:
        res.push_error = err
    return res


def materialize(
    *,
    bundle,
    patched: dict[str, str],
    source: str,
    ref: str | None,
    token: str,
    settings,
    run_id: str,
    commit: bool = False,
    push: bool = False,
    commit_message: str | None = None,
) -> ApplyResult:
    """Write `patched` to a git checkout and, when asked, commit + push it.

    See the module docstring for the three source shapes. ``commit``/``push``
    drive how far down the engineer loop we go; capability degrades gracefully.
    """
    original = {sf.rel_path: sf.content for sf in bundle.files}
    changed = sorted(p for p, c in patched.items() if original.get(p) != c)
    if not changed:
        raise LocalApplyError("No applicable fixes to write to a local copy.")

    branch = f"strata/fixes-{run_id[:6]}"
    message = commit_message or _default_commit_message(changed)

    # 1) local source → write straight into the user's repo.
    if source == "local":
        repo = ref or bundle.root
        if not repo or not os.path.isdir(repo):
            raise LocalApplyError("The original local folder is no longer available.")
        if _git_available() and _is_git_repo(repo):
            base = _current_branch(repo)
            _make_branch(repo, branch)
            return _finalize(
                repo=repo, branch=branch, base=base, changed=changed, patched=patched,
                vcs="git", has_remote=_has_remote(repo), in_place=True,
                commit=commit, push=push, token=token, message=message,
            )
        # not a git repo (or no git) → still write the fixes, leave VCS to the user
        _write_files(repo, patched, changed)
        return ApplyResult(repo, None, "none", False, True, changed, None)

    # 2) github / zip / demo → materialize a managed clone-or-copy we can branch.
    if not _git_available():
        raise LocalApplyError("git is required to create a reviewable local copy.")

    base_dir = Path(os.path.expanduser(settings.apply_work_dir or "~/.strata/work"))
    base_dir.mkdir(parents=True, exist_ok=True)
    work = base_dir / f"{bundle.name}-{run_id[:6]}"
    if work.exists():
        shutil.rmtree(work, ignore_errors=True)

    if source == "github" and ref:
        # Full clone (not --depth 1) so the pushed branch shares history with the
        # base and GitHub can compute a clean diff for the PR.
        _git(None, "clone", _auth_clone_url(ref, token), str(work))
        base = _current_branch(str(work))
        _make_branch(str(work), branch)
        return _finalize(
            repo=str(work), branch=branch, base=base, changed=changed, patched=patched,
            vcs="git", has_remote=True, in_place=False,
            commit=commit, push=push, token=token, message=message,
        )

    # zip / demo (no remote): copy the extracted tree, init a baseline, branch.
    shutil.copytree(bundle.root, work, dirs_exist_ok=True)
    _git(str(work), "init", "-q")
    _git(str(work), "add", "-A")
    _git(str(work), "-c", "user.name=Strata", "-c", "user.email=strata@local",
         "commit", "-q", "-m", "Strata baseline (pre-fix)")
    _make_branch(str(work), branch)
    return _finalize(
        repo=str(work), branch=branch, base="main", changed=changed, patched=patched,
        vcs="git", has_remote=False, in_place=False,
        commit=commit, push=push, token=token, message=message,
    )


def _default_commit_message(changed: list[str]) -> str:
    n = len(changed)
    return (
        f"fix: apply {n} Strata-verified {'fix' if n == 1 else 'fixes'}\n\n"
        "Each change resolves a finding confirmed by re-running static analysis "
        "(no regressions introduced).\n\nCo-authored-by: Strata <strata-bot@users.noreply.github.com>"
    )
