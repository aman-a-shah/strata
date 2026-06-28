import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import pytest

from strata.config import Settings
from strata.ingestion.walker import RepoBundle, SourceFile

DEMO_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "demo-repos", "quickcart"))


@pytest.fixture
def sim_settings() -> Settings:
    return Settings(cerebras_api_key="", force_simulation=True)


def make_file(path: str, content: str, language: str = "Python") -> SourceFile:
    loc = sum(1 for ln in content.splitlines() if ln.strip())
    return SourceFile(rel_path=path, abs_path=path, language=language, content=content,
                      loc=loc, bytes=len(content), is_test="test" in path.lower())


def make_bundle(files: dict[str, str], *, name: str = "fixture", configs: dict[str, str] | None = None) -> RepoBundle:
    b = RepoBundle(root="/fixture", name=name)
    for path, content in files.items():
        lang = "JavaScript" if path.endswith((".js", ".jsx")) else "TypeScript" if path.endswith((".ts", ".tsx")) else "Python"
        sf = make_file(path, content, lang)
        b.files.append(sf)
        b.total_loc += sf.loc
    for cname, cblob in (configs or {}).items():
        b.config_blobs[cname] = cblob
    return b
