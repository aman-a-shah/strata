"""Materialize verified fixes into a reviewable local git checkout.

The Fix engine patches an *in-memory* copy of the repo and re-verifies it. This
module writes that patched copy to disk as **uncommitted changes on a new
branch**, so a user can review them (``git diff``), then commit and push if they
like — the natural "run Strata after every AI session" loop.

Three source shapes, one outcome (a branch with unstaged fixes):

* ``local``  — the bundle root *is* the user's real repo (with its own .git and
  remote). We branch in place and write the fixes into the working tree.
* ``github`` — there's no usable checkout (the analyzed copy was a tarball), so
  we ``git clone`` the repo into ``apply_work_dir`` and branch there. The clone
  keeps the origin remote, so the user can push.
* ``zip`` / ``demo`` — no remote to clone; we copy the extracted tree into
  ``apply_work_dir``, ``git init`` + commit a baseline, then branch and write the
  fixes (so ``git diff`` shows exactly the changes).

Everything here is blocking IO + subprocess; call it via ``asyncio.to_thread``.
"""
from __future__ import annotations

import os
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
    """Embed a token so private repos clone without an interactive prompt."""
    if token and url.startswith("https://github.com/"):
        rest = url[len("https://github.com/"):]
        if not rest.endswith(".git"):
            rest = rest.rstrip("/") + ".git"
        return f"https://x-access-token:{quote(token)}@github.com/{rest}"
    return url


def materialize(
    *,
    bundle,
    patched: dict[str, str],
    source: str,
    ref: str | None,
    token: str,
    settings,
    run_id: str,
) -> ApplyResult:
    """Write `patched` to a reviewable git checkout. See module docstring."""
    original = {sf.rel_path: sf.content for sf in bundle.files}
    changed = sorted(p for p, c in patched.items() if original.get(p) != c)
    if not changed:
        raise LocalApplyError("No applicable fixes to write to a local copy.")

    branch = f"strata/fixes-{run_id[:6]}"

    # 1) local source → write straight into the user's repo.
    if source == "local":
        repo = ref or bundle.root
        if not repo or not os.path.isdir(repo):
            raise LocalApplyError("The original local folder is no longer available.")
        if _git_available() and _is_git_repo(repo):
            base = _current_branch(repo)
            _make_branch(repo, branch)
            _write_files(repo, patched, changed)
            return ApplyResult(repo, branch, "git", _has_remote(repo), True, changed, base)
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
        _git(None, "clone", "--depth", "1", _auth_clone_url(ref, token), str(work))
        base = _current_branch(str(work))
        _make_branch(str(work), branch)
        _write_files(str(work), patched, changed)
        return ApplyResult(str(work), branch, "git", True, False, changed, base)

    # zip / demo (no remote): copy the extracted tree, init a baseline, branch.
    shutil.copytree(bundle.root, work, dirs_exist_ok=True)
    _git(str(work), "init", "-q")
    _git(str(work), "add", "-A")
    _git(str(work), "-c", "user.name=Strata", "-c", "user.email=strata@local",
         "commit", "-q", "-m", "Strata baseline (pre-fix)")
    _make_branch(str(work), branch)
    _write_files(str(work), patched, changed)
    return ApplyResult(str(work), branch, "git", False, False, changed, "main")
