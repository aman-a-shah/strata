"""Shared analysis context passed to every agent.

Built once after ingestion + static analysis. Holds the repo bundle, the
static baseline, the token-budgeted repo map and hotspot source, plus
multimodal image references. Agents read from this; the orchestrator owns it.
"""
from __future__ import annotations

import base64
import mimetypes
import os
from dataclasses import dataclass, field

from ..analysis.engine import StaticAnalysis
from ..config import Settings
from ..ingestion.chunker import Hotspot, build_repo_map, render_hotspots, select_hotspots
from ..ingestion.walker import RepoBundle
from ..models import CodebaseMeta, GraphNode


@dataclass
class ImageRef:
    rel_path: str
    data_uri: str
    bytes: int


@dataclass
class AnalysisContext:
    settings: Settings
    bundle: RepoBundle
    static: StaticAnalysis
    meta: CodebaseMeta
    repo_map: str
    hotspots: list[Hotspot]
    hotspot_text: str
    nodes_by_path: dict[str, GraphNode]
    images: list[ImageRef] = field(default_factory=list)
    readme: str = ""

    @property
    def has_images(self) -> bool:
        return bool(self.images)


def _load_images(bundle: RepoBundle, *, max_images: int = 3, max_bytes: int = 1_500_000) -> list[ImageRef]:
    """Load README/architecture images as base64 data URIs for Gemma 4 vision."""
    refs: list[ImageRef] = []
    # Prefer diagram-like images (architecture/erd/diagram/schema in name).
    def priority(p: str) -> int:
        low = p.lower()
        return -sum(k in low for k in ("architect", "diagram", "erd", "schema", "flow", "topology", "system"))

    for rel in sorted(bundle.images, key=priority):
        if len(refs) >= max_images:
            break
        if rel.lower().endswith(".svg"):
            continue  # vision models want raster
        abs_path = os.path.join(bundle.root, rel)
        try:
            size = os.path.getsize(abs_path)
            if size > max_bytes:
                continue
            with open(abs_path, "rb") as fh:
                raw = fh.read()
        except OSError:
            continue
        mime = mimetypes.guess_type(abs_path)[0] or "image/png"
        b64 = base64.b64encode(raw).decode()
        refs.append(ImageRef(rel_path=rel, data_uri=f"data:{mime};base64,{b64}", bytes=size))
    return refs


def build_context(
    settings: Settings,
    bundle: RepoBundle,
    static: StaticAnalysis,
    meta: CodebaseMeta,
) -> AnalysisContext:
    nodes_by_path = {n.path: n for n in static.graph.nodes}
    repo_map = build_repo_map(bundle, static.facts)
    hotspots = select_hotspots(bundle, static.facts, nodes_by_path, static.findings_by_file)
    hotspot_text = render_hotspots(hotspots)
    images = _load_images(bundle) if bundle.images else []
    return AnalysisContext(
        settings=settings,
        bundle=bundle,
        static=static,
        meta=meta,
        repo_map=repo_map,
        hotspots=hotspots,
        hotspot_text=hotspot_text,
        nodes_by_path=nodes_by_path,
        images=images,
        readme=(bundle.readme or "")[:6000],
    )
