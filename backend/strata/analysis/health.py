"""Composite health score across the six analysis dimensions.

Each dimension starts at 100 and is penalised by weighted findings, then the
overall score is a weighted blend. Deterministic so the same repo always
reports the same score — important for a repeatable demo.
"""
from __future__ import annotations

from ..models import (
    AnalysisReport,
    ArchitectureGraph,
    DebtItem,
    DependencyRisk,
    DimensionScore,
    Finding,
    HealthScore,
    Severity,
)

_DIMENSIONS = [
    ("architecture", "Architecture"),
    ("security", "Security"),
    ("bugs", "Bugs"),
    ("debt", "Tech Debt"),
    ("dependencies", "Dependencies"),
    ("maintainability", "Maintainability"),
]

# Which finding categories/agents feed which dimension.
_AGENT_DIM = {
    "vuln": "security",
    "bughunter": "bugs",
    "debt": "debt",
    "mapper": "architecture",
    "refactor": "maintainability",
}


def _grade(score: int) -> str:
    if score >= 90:
        return "A"
    if score >= 80:
        return "B"
    if score >= 68:
        return "C"
    if score >= 55:
        return "D"
    return "F"


def compute_health(
    findings: list[Finding],
    graph: ArchitectureGraph,
    debt: list[DebtItem],
    deps: list[DependencyRisk],
    total_loc: int,
) -> HealthScore:
    scores: dict[str, float] = {k: 100.0 for k, _ in _DIMENSIONS}
    counts: dict[str, int] = {k: 0 for k, _ in _DIMENSIONS}

    scale = max(1.0, (total_loc / 8000.0) ** 0.5)  # dampen penalties for big repos

    for f in findings:
        dim = _AGENT_DIM.get(f.agent.value, "maintainability")
        counts[dim] += 1
        scores[dim] -= f.severity.weight / scale

    # Architecture: penalise cycles + god objects directly.
    god = sum(1 for n in graph.nodes if n.is_god_object)
    cycles = len(graph.cycles)
    scores["architecture"] -= cycles * 9 + god * 6
    counts["architecture"] += cycles + god

    # Dependencies: from advisory matches.
    for d in deps:
        scores["dependencies"] -= d.severity.weight / 1.4
        counts["dependencies"] += 1

    # Debt + maintainability from debt items.
    high_debt = [d for d in debt if d.debt_score >= 60]
    scores["debt"] -= min(60, len(high_debt) * 7 + (debt[0].debt_score / 3 if debt else 0))
    scores["maintainability"] -= min(45, len(high_debt) * 4)
    counts["debt"] += len(high_debt)

    dims: list[DimensionScore] = []
    for key, label in _DIMENSIONS:
        s = int(max(2, min(100, round(scores[key]))))
        dims.append(DimensionScore(key=key, label=label, score=s, findings=counts[key]))

    weights = {"architecture": 0.20, "security": 0.25, "bugs": 0.18,
               "debt": 0.15, "dependencies": 0.10, "maintainability": 0.12}
    overall = round(sum(d.score * weights[d.key] for d in dims))
    overall = int(max(2, min(100, overall)))

    crit = sum(1 for f in findings if f.severity == Severity.critical)
    high = sum(1 for f in findings if f.severity == Severity.high)
    headline = _headline(overall, crit, high)

    return HealthScore(overall=overall, grade=_grade(overall), dimensions=dims, headline=headline)


def _headline(overall: int, crit: int, high: int) -> str:
    if crit:
        return f"{crit} critical and {high} high-severity issues need attention before shipping."
    if overall >= 85:
        return "Healthy codebase with only minor improvements recommended."
    if high:
        return f"{high} high-severity issues are the priority for the next sprint."
    return "Moderate health — focus on debt reduction and test coverage."
