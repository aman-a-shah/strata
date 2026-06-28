"""Technical-debt scoring from structural facts.

Combines size, complexity, coupling, duplication and TODO density into a
0-100 debt score per file and an estimated remediation effort. Powers the
DebtAgent heatmap and the refactor priority ordering.
"""
from __future__ import annotations

import hashlib
from collections import defaultdict

from ..models import DebtItem, GraphNode
from .symbols import FileFacts


def _duplication_index(facts: dict[str, FileFacts], files_text: dict[str, str]) -> dict[str, int]:
    """Count near-duplicate blocks by hashing normalized 6-line windows."""
    block_owners: dict[str, set[str]] = defaultdict(set)
    for path, text in files_text.items():
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        for i in range(0, max(0, len(lines) - 6), 3):
            window = "\n".join(lines[i : i + 6])
            if len(window) < 80:
                continue
            h = hashlib.md5(window.encode("utf-8", "ignore")).hexdigest()
            block_owners[h].add(path)
    dup_count: dict[str, int] = defaultdict(int)
    for owners in block_owners.values():
        if len(owners) > 1:
            for p in owners:
                dup_count[p] += 1
    return dup_count


def compute_debt(
    facts: dict[str, FileFacts],
    files_text: dict[str, str],
    nodes_by_path: dict[str, GraphNode],
) -> list[DebtItem]:
    dup = _duplication_index(facts, files_text)
    items: list[DebtItem] = []
    for path, f in facts.items():
        node = nodes_by_path.get(path)
        fan = (node.metrics.fan_in + node.metrics.fan_out) if node else 0
        classification: list[str] = []

        size_score = min(40.0, f.loc / 25.0)
        cx_score = min(35.0, f.complexity / 4.0)
        couple_score = min(15.0, fan * 1.5)
        dup_score = min(20.0, dup.get(path, 0) * 2.0)
        todo_score = min(8.0, f.todo_count * 2.0)
        long_fn_score = min(15.0, max(0.0, (f.max_function_loc - 40) / 6.0))

        if node and node.is_god_object:
            classification.append("god object")
        if node and node.in_cycle:
            classification.append("circular dependency")
        if f.complexity > 80:
            classification.append("high complexity")
        if dup.get(path, 0) >= 3:
            classification.append("duplicated logic")
        if f.max_function_loc > 80:
            classification.append("long function")
        if f.todo_count >= 3:
            classification.append("unfinished work")
        if not classification and (size_score + cx_score) < 8:
            continue  # clean file, skip

        debt = min(100.0, size_score + cx_score + couple_score + dup_score + todo_score + long_fn_score)
        # remediation: rough engineer-days
        days = round((debt / 100.0) * (1.0 + f.loc / 500.0) * (1.5 if "god object" in classification else 1.0), 1)

        items.append(DebtItem(
            file=path, loc=f.loc, complexity=float(f.complexity),
            debt_score=round(debt, 1), classification=classification or ["moderate complexity"],
            remediation_days=max(0.2, days),
        ))
    items.sort(key=lambda d: d.debt_score, reverse=True)
    return items
