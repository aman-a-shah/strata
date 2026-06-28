"""Detect whether a repository ships a runnable/visual web interface.

Pure-Python and dependency-free. Inspects ``package.json`` (located on disk, so
it works even when a GitHub zip nests everything under a top-level folder) and
the file tree to decide *how* Strata can render the app for screenshotting:

* ``static``      — plain HTML/CSS/JS that can be served from a directory as-is
                    (no build step), so we can screenshot it live with zero install.
* ``dev-server``  — a framework app (Vite/Next/CRA/Vue/Svelte/Astro/Angular/…) that
                    needs an install + a dev server before it renders.
* ``none``        — no detectable interface.

The capture module consumes this to pick a strategy; everything degrades to the
grounded simulation when capture isn't possible.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field

from ..ingestion.walker import IGNORE_DIRS

# dependency name → (pretty framework, default dev port)
_FRAMEWORKS: list[tuple[str, str, int]] = [
    ("next", "Next.js", 3000),
    ("@remix-run/react", "Remix", 3000),
    ("nuxt", "Nuxt", 3000),
    ("@sveltejs/kit", "SvelteKit", 5173),
    ("gatsby", "Gatsby", 8000),
    ("astro", "Astro", 4321),
    ("@angular/core", "Angular", 4200),
    ("react-scripts", "Create React App", 3000),
    ("vite", "Vite", 5173),
    ("@vue/cli-service", "Vue CLI", 8080),
    ("vue", "Vue", 5173),
    ("svelte", "Svelte", 5173),
    ("solid-js", "SolidJS", 3000),
    ("react", "React", 5173),
    ("preact", "Preact", 5173),
]

_INDEX_DIR_PRIORITY = ("", "public", "dist", "build", "site", "www", "docs", "out", "_site", "src")

# (lockfile, package manager)
_LOCKFILES = [
    ("pnpm-lock.yaml", "pnpm"),
    ("yarn.lock", "yarn"),
    ("bun.lockb", "bun"),
    ("package-lock.json", "npm"),
    ("npm-shrinkwrap.json", "npm"),
]


@dataclass
class InterfaceDetection:
    has_interface: bool = False
    framework: str | None = None
    method: str = "none"             # "static" | "dev-server" | "none"
    project_dir: str | None = None   # abs dir containing package.json (dev-server cwd)
    static_dir: str | None = None    # abs dir to serve (static method)
    index_rel: str | None = None     # rel path of the index.html (static)
    package_manager: str = "npm"     # npm | pnpm | yarn | bun
    run_script: str = "dev"          # the npm script to launch
    run_command: list[str] = field(default_factory=list)  # full launch argv
    needs_install: bool = False
    dev_port: int | None = None      # best-guess; the real port is parsed from output
    dev_url: str | None = None
    routes: list[str] = field(default_factory=lambda: ["/"])
    reason: str = ""


def _walk_dirs(root: str):
    """Yield (dirpath, filenames) skipping vendored / ignored / hidden dirs."""
    root_abs = os.path.abspath(root)
    for dirpath, dirnames, filenames in os.walk(root_abs):
        rel = os.path.relpath(dirpath, root_abs)
        parts = tuple(p for p in rel.split(os.sep) if p and p != ".")
        if any(p in IGNORE_DIRS or p.startswith(".") for p in parts):
            dirnames[:] = []
            continue
        dirnames[:] = [d for d in dirnames if d not in IGNORE_DIRS and not d.startswith(".")]
        yield dirpath, filenames


def _depth(root_abs: str, path: str) -> int:
    rel = os.path.relpath(path, root_abs)
    return 0 if rel == "." else len(rel.split(os.sep))


def _find_package_json(root: str) -> tuple[dict, str] | None:
    """Return (parsed package.json, its directory) for the shallowest one found."""
    root_abs = os.path.abspath(root)
    found: list[str] = []
    for dirpath, filenames in _walk_dirs(root_abs):
        if "package.json" in filenames:
            found.append(os.path.join(dirpath, "package.json"))
    if not found:
        return None
    # Prefer the root-most package.json (the app, not a nested package/example).
    best = min(found, key=lambda p: _depth(root_abs, os.path.dirname(p)))
    try:
        with open(best, "r", encoding="utf-8", errors="ignore") as fh:
            pkg = json.load(fh)
    except (OSError, json.JSONDecodeError, ValueError):
        return None
    return pkg, os.path.dirname(best)


def _detect_framework(pkg: dict) -> tuple[str | None, int]:
    deps: dict = {}
    deps.update(pkg.get("dependencies", {}) or {})
    deps.update(pkg.get("devDependencies", {}) or {})
    for dep, pretty, port in _FRAMEWORKS:
        if dep in deps:
            if dep in ("react", "vue", "svelte", "solid-js", "preact") and "vite" in deps:
                return f"{pretty} (Vite)", 5173
            return pretty, port
    # No framework dependency, but a script that clearly launches a *frontend*
    # dev server still qualifies. (Deliberately strict: a backend service with a
    # generic `start` script is NOT a renderable UI and must not be run here.)
    scripts = pkg.get("scripts", {}) or {}
    blob = " ".join(str(v) for v in scripts.values()).lower()
    if any(k in blob for k in (
        "vite", "next dev", "next start", "react-scripts start", "webpack serve",
        "webpack-dev-server", "parcel", "astro dev", "ng serve", "snowpack dev",
        "remix dev", "gatsby develop", "nuxt", "vue-cli-service serve",
    )):
        return "Web app", 3000
    return None, 5173


def _pick_run_script(pkg: dict) -> str:
    scripts = pkg.get("scripts", {}) or {}
    for name in ("dev", "start", "serve", "develop", "preview"):
        if name in scripts:
            return name
    return "dev"


def _detect_pm(project_dir: str) -> str:
    for lock, pm in _LOCKFILES:
        if os.path.exists(os.path.join(project_dir, lock)):
            return pm
    return "npm"


def _run_command(pm: str, script: str) -> list[str]:
    if pm == "yarn":
        return ["yarn", script]
    if pm == "pnpm":
        return ["pnpm", "run", script]
    if pm == "bun":
        return ["bun", "run", script]
    # npm: `start` is the one script that doesn't need `run`
    return ["npm", "start"] if script == "start" else ["npm", "run", script]


def _find_index_html(root: str) -> tuple[str | None, str | None]:
    """Return (abs_dir, rel_index) of the best static index.html, or (None, None)."""
    root_abs = os.path.abspath(root)
    found: list[str] = []
    for dirpath, filenames in _walk_dirs(root_abs):
        if "index.html" in filenames:
            found.append(os.path.join(dirpath, "index.html"))
    if not found:
        return None, None

    def rank(path: str) -> tuple[int, int]:
        rel = os.path.relpath(os.path.dirname(path), root_abs)
        top = "" if rel == "." else rel.split(os.sep)[0]
        pri = _INDEX_DIR_PRIORITY.index(top) if top in _INDEX_DIR_PRIORITY else len(_INDEX_DIR_PRIORITY)
        return (pri, _depth(root_abs, os.path.dirname(path)))

    best = min(found, key=rank)
    return os.path.dirname(best), os.path.relpath(best, root_abs)


def detect_interface(bundle) -> InterfaceDetection:
    root = bundle.root
    pkg_hit = _find_package_json(root)
    index_dir, index_rel = _find_index_html(root)

    # 1) Framework app → needs a dev server (and an install).
    if pkg_hit is not None:
        pkg, project_dir = pkg_hit
        framework, port = _detect_framework(pkg)
        if framework:
            pm = _detect_pm(project_dir)
            script = _pick_run_script(pkg)
            return InterfaceDetection(
                has_interface=True,
                framework=framework,
                method="dev-server",
                project_dir=project_dir,
                package_manager=pm,
                run_script=script,
                run_command=_run_command(pm, script),
                needs_install=True,
                dev_port=port,
                dev_url=f"http://localhost:{port}",
                reason=f"Detected {framework} ({pm}) in {os.path.basename(project_dir) or 'root'}/package.json.",
            )

    # 2) Plain static site → serve the directory as-is (no build needed).
    if index_dir is not None:
        return InterfaceDetection(
            has_interface=True,
            framework="Static HTML",
            method="static",
            static_dir=index_dir,
            index_rel=index_rel,
            reason=f"Found static {index_rel} with no build tooling.",
        )

    return InterfaceDetection(
        has_interface=False, method="none",
        reason="No web interface detected (no package.json web app or index.html).",
    )
