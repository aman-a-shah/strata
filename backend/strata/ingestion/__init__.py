"""Repository ingestion: fetch, walk, classify and chunk source code."""
from .walker import SourceFile, RepoBundle, walk_repository
from .github import fetch_github_repo
from .zip_loader import extract_zip

__all__ = [
    "SourceFile",
    "RepoBundle",
    "walk_repository",
    "fetch_github_repo",
    "extract_zip",
]
