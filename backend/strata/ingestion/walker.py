"""Filesystem walking, language detection and repository bundling.

Pure-Python and dependency-free so ingestion always works. Produces a
``RepoBundle`` of classified ``SourceFile`` objects that every downstream
analyzer and agent consumes.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

# Extension → canonical language name.
LANGUAGE_BY_EXT: dict[str, str] = {
    ".py": "Python", ".pyi": "Python",
    ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".ts": "TypeScript", ".tsx": "TypeScript",
    ".go": "Go",
    ".rs": "Rust",
    ".java": "Java",
    ".rb": "Ruby",
    ".php": "PHP",
    ".c": "C", ".h": "C",
    ".cpp": "C++", ".cc": "C++", ".hpp": "C++",
    ".cs": "C#",
    ".kt": "Kotlin", ".swift": "Swift", ".scala": "Scala",
    ".sql": "SQL",
    ".sh": "Shell", ".bash": "Shell",
    ".yml": "YAML", ".yaml": "YAML",
    ".tf": "Terraform",
    ".vue": "Vue", ".svelte": "Svelte",
}

# Files that carry dependency / config signal even though they aren't "source".
CONFIG_FILES: set[str] = {
    "package.json", "requirements.txt", "pyproject.toml", "pipfile", "go.mod",
    "cargo.toml", "pom.xml", "build.gradle", "gemfile", "composer.json",
    "dockerfile", "docker-compose.yml", "docker-compose.yaml", ".env.example",
}

IMAGE_EXT: set[str] = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"}
DOC_EXT: set[str] = {".md", ".mdx", ".rst", ".txt"}

# Directories that never contain first-party source worth analyzing.
IGNORE_DIRS: set[str] = {
    ".git", "node_modules", "dist", "build", "out", "target", "vendor",
    "__pycache__", ".venv", "venv", "env", ".env", ".next", ".nuxt",
    "coverage", ".pytest_cache", ".mypy_cache", ".idea", ".vscode",
    "site-packages", "bower_components", ".cache", "tmp", ".tox",
    "migrations/versions", "__snapshots__", ".turbo", ".parcel-cache",
}

IGNORE_SUFFIXES: tuple[str, ...] = (
    ".min.js", ".min.css", ".lock", ".map", ".bundle.js", ".d.ts",
    "-lock.json", ".snap", ".pyc", ".so", ".dylib", ".class",
)


@dataclass
class SourceFile:
    rel_path: str
    abs_path: str
    language: str
    content: str
    loc: int
    bytes: int
    is_test: bool = False
    is_config: bool = False

    @property
    def ext(self) -> str:
        return os.path.splitext(self.rel_path)[1].lower()


@dataclass
class RepoBundle:
    root: str
    name: str
    files: list[SourceFile] = field(default_factory=list)
    images: list[str] = field(default_factory=list)      # rel paths to images
    docs: list[str] = field(default_factory=list)        # rel paths to markdown/docs
    readme: str | None = None                            # readme content
    config_blobs: dict[str, str] = field(default_factory=dict)  # filename -> content
    total_loc: int = 0
    truncated: bool = False

    @property
    def source_files(self) -> list[SourceFile]:
        return [f for f in self.files if not f.is_config]

    def language_breakdown(self) -> dict[str, tuple[int, int]]:
        """language -> (files, loc)."""
        out: dict[str, tuple[int, int]] = {}
        for f in self.source_files:
            files, loc = out.get(f.language, (0, 0))
            out[f.language] = (files + 1, loc + f.loc)
        return out


def _is_ignored_dir(parts: tuple[str, ...]) -> bool:
    return any(p in IGNORE_DIRS for p in parts)


def _looks_test(rel_path: str) -> bool:
    low = rel_path.lower()
    return (
        "test" in low or "spec" in low or low.startswith("tests/")
        or "/tests/" in low or "/__tests__/" in low
    )


def _count_loc(text: str) -> int:
    """Non-blank lines."""
    return sum(1 for ln in text.splitlines() if ln.strip())


def walk_repository(
    root: str,
    *,
    name: str | None = None,
    max_loc: int = 200_000,
    max_files: int = 4_000,
    max_file_bytes: int = 400_000,
) -> RepoBundle:
    root_path = Path(root).resolve()
    bundle = RepoBundle(root=str(root_path), name=name or root_path.name)

    candidates: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root_path):
        rel_dir = Path(dirpath).relative_to(root_path)
        if _is_ignored_dir(rel_dir.parts):
            dirnames[:] = []
            continue
        dirnames[:] = [d for d in dirnames if d not in IGNORE_DIRS and not d.startswith(".")]
        for fn in filenames:
            candidates.append(Path(dirpath) / fn)

    # Stable order so analysis is deterministic across runs.
    candidates.sort(key=lambda p: str(p))

    for path in candidates:
        rel = str(path.relative_to(root_path))
        low = rel.lower()
        ext = path.suffix.lower()
        base = path.name.lower()

        if any(low.endswith(s) for s in IGNORE_SUFFIXES):
            continue

        # Images (for multimodal vision).
        if ext in IMAGE_EXT:
            bundle.images.append(rel)
            continue

        # Dependency manifests must be detected before the doc-extension check
        # (e.g. requirements.txt ends in .txt but is a manifest, not a doc).
        is_config = base in CONFIG_FILES

        # Docs / readme (skip manifests that happen to use a doc extension).
        if not is_config and (ext in DOC_EXT or base.startswith("readme")):
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            bundle.docs.append(rel)
            if base.startswith("readme") and bundle.readme is None:
                bundle.readme = text[:20_000]
            continue

        language = LANGUAGE_BY_EXT.get(ext)
        if language is None and not is_config:
            continue

        try:
            size = path.stat().st_size
        except OSError:
            continue
        if size > max_file_bytes:
            continue

        try:
            content = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if "\x00" in content[:2048]:  # binary guard
            continue

        loc = _count_loc(content)
        sf = SourceFile(
            rel_path=rel,
            abs_path=str(path),
            language=language or "Config",
            content=content,
            loc=loc,
            bytes=size,
            is_test=_looks_test(rel),
            is_config=is_config,
        )

        if is_config:
            bundle.config_blobs[base] = content
            bundle.files.append(sf)
            continue

        if bundle.total_loc + loc > max_loc or len(bundle.source_files) >= max_files:
            bundle.truncated = True
            continue

        bundle.total_loc += loc
        bundle.files.append(sf)

    return bundle
