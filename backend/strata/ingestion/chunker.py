"""Context preparation for agents.

Implements the hierarchical-summarization strategy from the PRD: build a
compact, token-budgeted *repo map* (structure without raw code) that every
agent receives, plus a ranked set of *hotspot* files whose source is included
in full for the deep-analysis agents. This keeps token usage well under the
context cap while preserving analytical depth.
"""
from __future__ import annotations

from dataclasses import dataclass

from ..analysis.symbols import FileFacts
from ..models import GraphNode
from .walker import RepoBundle, SourceFile


def estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


def build_repo_map(bundle: RepoBundle, facts: dict[str, FileFacts], *, max_files: int = 220) -> str:
    """Compact structural overview: one line per file with key signals."""
    rows = sorted(
        facts.values(),
        key=lambda f: (f.complexity + f.loc / 5 + len(f.imports)),
        reverse=True,
    )[:max_files]
    lines = [f"# Repository: {bundle.name}", f"# {len(facts)} source files, {bundle.total_loc} LOC", ""]
    lines.append("## File structure (path · lang · loc · complexity · symbols)")
    for f in sorted(rows, key=lambda r: r.file):
        syms = ", ".join(s.name for s in f.symbols[:8])
        lines.append(
            f"- {f.file} · {f.language} · {f.loc} loc · cx{f.complexity}"
            + (f" · defs: {syms}" if syms else "")
        )
    if bundle.config_blobs:
        lines.append("\n## Manifests present: " + ", ".join(sorted(bundle.config_blobs)))
    return "\n".join(lines)


@dataclass
class Hotspot:
    file: str
    reason: str
    code: str


def select_hotspots(
    bundle: RepoBundle,
    facts: dict[str, FileFacts],
    nodes_by_path: dict[str, GraphNode],
    findings_by_file: dict[str, int],
    *,
    limit: int = 14,
    max_chars_per_file: int = 6000,
    token_budget: int = 14_000,
) -> list[Hotspot]:
    """Rank files by risk and return their (trimmed) source for deep agents."""
    text_by_path = {sf.rel_path: sf.content for sf in bundle.source_files}

    def score(path: str) -> float:
        f = facts[path]
        node = nodes_by_path.get(path)
        coupling = (node.metrics.fan_in + node.metrics.fan_out) if node else 0
        god = 250 if (node and node.is_god_object) else 0
        cycle = 120 if (node and node.in_cycle) else 0
        return f.complexity * 1.5 + coupling * 8 + god + cycle + findings_by_file.get(path, 0) * 60 + f.loc / 10

    ranked = sorted(facts.keys(), key=score, reverse=True)
    hotspots: list[Hotspot] = []
    used = 0
    for path in ranked:
        if len(hotspots) >= limit:
            break
        code = text_by_path.get(path, "")
        if not code.strip():
            continue
        if len(code) > max_chars_per_file:
            code = code[:max_chars_per_file] + "\n# … (truncated)"
        toks = estimate_tokens(code)
        if used + toks > token_budget and hotspots:
            break
        used += toks
        node = nodes_by_path.get(path)
        reason_bits = []
        if node and node.is_god_object:
            reason_bits.append("god object")
        if node and node.in_cycle:
            reason_bits.append("in dependency cycle")
        if findings_by_file.get(path):
            reason_bits.append(f"{findings_by_file[path]} static findings")
        if facts[path].complexity > 40:
            reason_bits.append(f"complexity {facts[path].complexity}")
        hotspots.append(Hotspot(file=path, reason=", ".join(reason_bits) or "high coupling", code=code))
    return hotspots


def render_hotspots(hotspots: list[Hotspot]) -> str:
    parts = []
    for h in hotspots:
        parts.append(f"### FILE: {h.file}  ({h.reason})\n```\n{h.code}\n```")
    return "\n\n".join(parts)
