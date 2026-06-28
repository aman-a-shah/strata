"""Static-analysis engine: turns a RepoBundle into a deterministic baseline.

Runs every analyzer (symbols → graph, security, bugs, dependencies, debt) and
emits typed ``Finding`` objects with stable ids. This baseline is real and
always present; the Gemma-4 agents layer semantic findings on top.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, field

from ..ingestion.walker import RepoBundle
from ..models import (
    AgentName,
    ArchitectureGraph,
    DebtItem,
    DependencyRisk,
    Effort,
    Finding,
    Severity,
)
from . import bugs as bug_scan
from . import security as sec_scan
from .dependencies import assess_dependencies, parse_manifests
from .graph_builder import build_graph
from .metrics import compute_debt
from .symbols import FileFacts, extract_facts


def _fid(*parts: object) -> str:
    raw = "::".join(str(p) for p in parts)
    return "F" + hashlib.sha1(raw.encode()).hexdigest()[:10]


@dataclass
class StaticAnalysis:
    facts: dict[str, FileFacts]
    graph: ArchitectureGraph
    findings: list[Finding]
    debt: list[DebtItem]
    dependencies: list[DependencyRisk]
    findings_by_file: dict[str, int] = field(default_factory=dict)

    def findings_by_agent(self, agent: AgentName) -> list[Finding]:
        return [f for f in self.findings if f.agent == agent]


def _effort_for(sev: Severity) -> Effort:
    return {
        Severity.critical: Effort.medium,
        Severity.high: Effort.medium,
        Severity.medium: Effort.small,
        Severity.low: Effort.small,
        Severity.info: Effort.small,
    }[sev]


def run_static_analysis(bundle: RepoBundle) -> StaticAnalysis:
    facts: dict[str, FileFacts] = {}
    files_text: dict[str, str] = {}
    test_paths: set[str] = set()
    findings: list[Finding] = []

    for sf in bundle.source_files:
        facts[sf.rel_path] = extract_facts(sf)
        files_text[sf.rel_path] = sf.content
        if sf.is_test:
            test_paths.add(sf.rel_path)

        # security
        for hit in sec_scan.scan_file(sf):
            findings.append(Finding(
                id=_fid("vuln", hit.file, hit.line, hit.title),
                agent=AgentName.vuln, category=hit.category, title=hit.title,
                description=hit.description, severity=hit.severity, file=hit.file,
                line_start=hit.line, line_end=hit.line, code_snippet=hit.snippet,
                suggestion=hit.suggestion, cwe=hit.cwe, owasp=hit.owasp,
                effort=_effort_for(hit.severity), impact=["security"], confidence=0.9,
                source="static", tags=["security"],
            ))
        # bugs
        for hit in bug_scan.scan_file(sf):
            findings.append(Finding(
                id=_fid("bug", hit.file, hit.line, hit.title),
                agent=AgentName.bughunter, category=hit.category, title=hit.title,
                description=hit.description, severity=hit.severity, file=hit.file,
                line_start=hit.line, line_end=hit.line, code_snippet=hit.snippet,
                suggestion=hit.suggestion, cwe=hit.cwe,
                effort=_effort_for(hit.severity), impact=["correctness"], confidence=0.75,
                source="static", tags=["bug"],
            ))

    findings_by_file: dict[str, int] = {}
    for f in findings:
        if f.file:
            findings_by_file[f.file] = findings_by_file.get(f.file, 0) + 1

    graph = build_graph(facts, test_paths=test_paths, findings_by_file=findings_by_file)
    nodes_by_path = {n.path: n for n in graph.nodes}

    # Architecture findings from graph topology (cycles, god objects).
    for comp in graph.cycles:
        members = ", ".join(c.split("/")[-1] for c in comp[:5])
        findings.append(Finding(
            id=_fid("arch-cycle", *sorted(comp)),
            agent=AgentName.mapper, category="Circular Dependency",
            title=f"Circular dependency among {len(comp)} modules",
            description=f"These modules form an import cycle ({members}), preventing independent "
                        "testing/deployment and making refactors risky.",
            severity=Severity.high if len(comp) > 2 else Severity.medium,
            file=comp[0], impact=["architecture", "maintainability"],
            suggestion="Break the cycle by extracting shared types/interfaces into a separate module "
                       "or inverting one dependency.",
            effort=Effort.medium, confidence=0.95, source="static", tags=["architecture"],
        ))
    for n in graph.nodes:
        if n.is_god_object:
            findings.append(Finding(
                id=_fid("arch-god", n.path),
                agent=AgentName.debt, category="God Object",
                title=f"God object: {n.label}",
                description=f"`{n.path}` has {n.metrics.loc} LOC, complexity {int(n.metrics.complexity)}, "
                            f"and is coupled to {n.metrics.fan_in + n.metrics.fan_out} modules. It concentrates "
                            "too much responsibility and is a single point of failure.",
                severity=Severity.high if n.metrics.loc > 600 else Severity.medium,
                file=n.path, impact=["maintainability", "architecture"],
                suggestion="Split responsibilities into cohesive modules following the single-responsibility principle.",
                effort=Effort.large, confidence=0.85, source="static", tags=["debt", "architecture"],
            ))

    # Dependencies
    deps = parse_manifests(bundle.config_blobs)
    dep_risks = assess_dependencies(deps)
    for d in dep_risks:
        findings.append(Finding(
            id=_fid("dep", d.ecosystem, d.name, d.cve),
            agent=AgentName.vuln, category="Vulnerable Dependency",
            title=f"{d.name} {d.version} has a known vulnerability",
            description=f"{d.advisory} ({d.cve}).",
            severity=d.severity, file=None, cve=d.cve,
            suggestion=f"Upgrade {d.name} to {d.fixed_in} or later.",
            effort=Effort.small, impact=["security"], confidence=0.95,
            source="static", tags=["security", "dependency"],
        ))

    # recompute per-file counts including arch/god findings for graph health was already set;
    debt = compute_debt(facts, files_text, nodes_by_path)

    return StaticAnalysis(
        facts=facts, graph=graph, findings=findings, debt=debt,
        dependencies=dep_risks, findings_by_file=findings_by_file,
    )
