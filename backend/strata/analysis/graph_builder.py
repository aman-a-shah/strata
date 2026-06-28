"""Build the architecture dependency graph from extracted import facts.

Resolves intra-repo imports into edges, detects circular dependencies via
Tarjan's strongly-connected-components, flags god objects, and infers a
layer (frontend/backend/database/infra/...) per node. The result is the
``ArchitectureGraph`` the MapperAgent narrates and the D3 view renders.
"""
from __future__ import annotations

import os
import posixpath
from collections import defaultdict

from ..models import (
    ArchitectureGraph,
    GraphEdge,
    GraphMetrics,
    GraphNode,
    Layer,
    NodeHealth,
)
from .symbols import FileFacts


# --------------------------------------------------------------------------- #
# Layer inference
# --------------------------------------------------------------------------- #
def infer_layer(path: str, language: str, is_test: bool) -> Layer:
    p = path.lower()
    if is_test or "test" in p or "spec" in p or "__tests__" in p:
        return "test"
    if any(k in p for k in ("dockerfile", "terraform", ".tf", "/deploy", "/infra", "k8s", "helm", ".github/workflows", "/ci/")):
        return "infra"
    if any(k in p for k in ("/models", "/model/", "schema", "migration", "/db/", "database", "/repository", "/repositories", "/dao", "entity", "entities")):
        return "database"
    if any(k in p for k in ("component", "/pages/", "/views/", "/ui/", "frontend", "/client/", ".tsx", ".jsx", ".vue", ".svelte", "/styles", "/hooks/")):
        return "frontend"
    if any(k in p for k in ("config", "settings", "/shared/", "/common/", "/utils", "/lib/", "/types")):
        return "shared"
    if language in ("JavaScript", "TypeScript", "Vue", "Svelte"):
        # server-side JS still counts as backend
        if any(k in p for k in ("server", "/api/", "route", "controller", "service", "/backend")):
            return "backend"
        return "frontend"
    return "backend"


# --------------------------------------------------------------------------- #
# Import resolution
# --------------------------------------------------------------------------- #
def _py_module_key(rel_path: str) -> str:
    no_ext = rel_path[:-3] if rel_path.endswith(".py") else rel_path
    no_ext = no_ext.replace("\\", "/")
    if no_ext.endswith("/__init__"):
        no_ext = no_ext[: -len("/__init__")]
    return no_ext.replace("/", ".")


def _build_python_index(facts: dict[str, FileFacts]) -> dict[str, str]:
    """dotted-module / suffix -> node id."""
    index: dict[str, str] = {}
    for path in facts:
        if not path.endswith(".py"):
            continue
        key = _py_module_key(path)
        index[key] = path
        # also register progressively shorter suffixes so `pkg.mod` and `mod` both hit
        parts = key.split(".")
        for i in range(len(parts)):
            suffix = ".".join(parts[i:])
            index.setdefault(suffix, path)
    return index


def _build_js_index(facts: dict[str, FileFacts]) -> dict[str, str]:
    index: dict[str, str] = {}
    for path in facts:
        norm = path.replace("\\", "/")
        stem, _ = os.path.splitext(norm)
        index[norm] = path
        index[stem] = path
        if stem.endswith("/index"):
            index[stem[: -len("/index")]] = path
    return index


def _resolve_python(imp: str, importer: str, index: dict[str, str]) -> str | None:
    if imp.startswith("."):
        # relative import: count leading dots
        dots = len(imp) - len(imp.lstrip("."))
        rest = imp.lstrip(".")
        base = importer[:-3] if importer.endswith(".py") else importer
        base = base.replace("\\", "/")
        pkg_parts = base.split("/")[:-1]  # package of importer
        for _ in range(dots - 1):
            if pkg_parts:
                pkg_parts.pop()
        target = ".".join([*pkg_parts, *([rest] if rest else [])]) if rest else ".".join(pkg_parts)
        target = target.replace("/", ".")
        return _resolve_dotted(target, index) or (index.get(rest) if rest else None)
    return _resolve_dotted(imp, index)


def _resolve_dotted(dotted: str, index: dict[str, str]) -> str | None:
    """Match a dotted import, progressively dropping trailing components.

    The last segment of ``from a.b import c`` is often a *symbol* (c), not a
    module, so we try ``a.b.c`` then ``a.b``. We never fall back to the bare
    package root, which would wrongly couple everything to ``__init__``.
    """
    parts = dotted.split(".")
    for i in range(len(parts), 0, -1):
        cand = ".".join(parts[:i])
        if cand in index:
            return index[cand]
    return None


def _resolve_js(imp: str, importer: str, index: dict[str, str]) -> str | None:
    if not imp.startswith("."):
        return None  # bare package = external
    importer_dir = posixpath.dirname(importer.replace("\\", "/"))
    target = posixpath.normpath(posixpath.join(importer_dir, imp))
    for cand in (target, f"{target}/index"):
        if cand in index:
            return index[cand]
    # try with extensions stripped already in index by stem
    return index.get(target)


# --------------------------------------------------------------------------- #
# Tarjan SCC for cycle detection
# --------------------------------------------------------------------------- #
def _strongly_connected(adj: dict[str, set[str]]) -> list[list[str]]:
    index_counter = [0]
    stack: list[str] = []
    lowlink: dict[str, int] = {}
    index: dict[str, int] = {}
    on_stack: dict[str, bool] = {}
    result: list[list[str]] = []

    def strongconnect(node: str) -> None:
        index[node] = index_counter[0]
        lowlink[node] = index_counter[0]
        index_counter[0] += 1
        stack.append(node)
        on_stack[node] = True
        for succ in adj.get(node, ()):  # noqa: SIM118
            if succ not in index:
                strongconnect(succ)
                lowlink[node] = min(lowlink[node], lowlink[succ])
            elif on_stack.get(succ):
                lowlink[node] = min(lowlink[node], index[succ])
        if lowlink[node] == index[node]:
            comp = []
            while True:
                w = stack.pop()
                on_stack[w] = False
                comp.append(w)
                if w == node:
                    break
            if len(comp) > 1:
                result.append(comp)

    import sys
    old = sys.getrecursionlimit()
    sys.setrecursionlimit(max(old, len(adj) * 2 + 100))
    try:
        for node in adj:
            if node not in index:
                strongconnect(node)
    finally:
        sys.setrecursionlimit(old)
    return result


# --------------------------------------------------------------------------- #
# Public API
# --------------------------------------------------------------------------- #
def build_graph(
    facts: dict[str, FileFacts],
    *,
    test_paths: set[str] | None = None,
    findings_by_file: dict[str, int] | None = None,
) -> ArchitectureGraph:
    test_paths = test_paths or set()
    findings_by_file = findings_by_file or {}

    py_index = _build_python_index(facts)
    js_index = _build_js_index(facts)

    edges: list[GraphEdge] = []
    adj: dict[str, set[str]] = defaultdict(set)
    fan_in: dict[str, int] = defaultdict(int)
    fan_out: dict[str, int] = defaultdict(int)
    edge_set: set[tuple[str, str]] = set()

    for path, f in facts.items():
        for imp in f.imports:
            target: str | None = None
            if f.language == "Python":
                target = _resolve_python(imp, path, py_index)
            elif f.language in ("JavaScript", "TypeScript", "Vue", "Svelte"):
                target = _resolve_js(imp, path, js_index)
            if target and target != path and (path, target) not in edge_set:
                edge_set.add((path, target))
                edges.append(GraphEdge(source=path, target=target, type="import"))
                adj[path].add(target)
                fan_out[path] += 1
                fan_in[target] += 1

    # Cycles
    cycles = _strongly_connected({k: adj.get(k, set()) for k in facts})
    nodes_in_cycle: set[str] = {n for comp in cycles for n in comp}
    cycle_edge_pairs: set[tuple[str, str]] = set()
    for comp in cycles:
        comp_set = set(comp)
        for n in comp:
            for t in adj.get(n, ()):  # noqa: SIM118
                if t in comp_set:
                    cycle_edge_pairs.add((n, t))

    # Nodes
    nodes: list[GraphNode] = []
    loc_values = [f.loc for f in facts.values()] or [1]
    median_loc = sorted(loc_values)[len(loc_values) // 2]
    for path, f in facts.items():
        layer = infer_layer(path, f.language, path in test_paths)
        fi, fo = fan_in.get(path, 0), fan_out.get(path, 0)
        coupling = fi + fo
        is_god = (
            (f.loc > 400 and coupling >= 6)
            or (f.loc > 700)
            or (f.complexity > 120)
            or (fi >= 10 and fo >= 3)  # central AND coupled outward, not just a shared data model
        )
        in_cycle = path in nodes_in_cycle
        nfind = findings_by_file.get(path, 0)

        if in_cycle or is_god or nfind >= 3 or f.complexity > 120:
            health = NodeHealth.critical
        elif coupling >= 8 or f.complexity > 60 or f.loc > median_loc * 3 or nfind >= 1:
            health = NodeHealth.moderate
        else:
            health = NodeHealth.healthy

        nodes.append(
            GraphNode(
                id=path,
                label=_short_label(path),
                path=path,
                type="module" if path.endswith(("__init__.py", "/index.ts", "/index.js")) else "file",
                layer=layer,
                health=health,
                is_god_object=is_god,
                in_cycle=in_cycle,
                metrics=GraphMetrics(
                    loc=f.loc,
                    complexity=float(f.complexity),
                    fan_in=fi,
                    fan_out=fo,
                    findings=nfind,
                ),
            )
        )

    for e in edges:
        e.in_cycle = (e.source, e.target) in cycle_edge_pairs

    layers_present = sorted({n.layer for n in nodes})
    return ArchitectureGraph(
        nodes=nodes,
        edges=edges,
        cycles=[list(c) for c in cycles],
        layers=layers_present,
        data_flows=[],
    )


def _short_label(path: str) -> str:
    base = os.path.basename(path)
    if base in ("__init__.py", "index.ts", "index.js", "index.tsx"):
        parent = os.path.basename(os.path.dirname(path))
        return parent or base
    return base
