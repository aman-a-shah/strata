"""Tests for the orchestrator, exports, health and ingestion helpers."""
import os

import pytest

from strata.agents.orchestrator import Orchestrator
from strata.export import report_to_markdown, report_to_pdf
from strata.ingestion.github import GitHubError, parse_github_url
from strata.ingestion.walker import walk_repository
from strata.models import Severity

DEMO = os.path.join(os.path.dirname(__file__), "..", "..", "demo-repos", "quickcart")


@pytest.mark.asyncio
async def test_orchestrator_simulation(sim_settings):
    bundle = walk_repository(DEMO, name="QuickCart")
    events = []

    async def emit(ev):
        events.append(ev.type)

    report = await Orchestrator(sim_settings).run("t1", bundle, source="demo", emit=emit)
    assert report.health.overall < 60  # disaster repo scores poorly
    assert report.health.grade in ("D", "F")
    assert len(report.findings) >= 20
    assert len(report.refactors) >= 1
    # Supervisor + 5 wave-1 specialists + Refactor + Verifier + Exporter = 9.
    assert len(report.agents) == 9
    agent_names = {a.agent.value for a in report.agents}
    assert {"supervisor", "verifier"} <= agent_names
    assert all(a.state.value == "done" for a in report.agents)
    # streaming happened
    assert events.count("finding") >= 15
    assert "analysis_complete" in events
    # multi-agent coordination surfaced
    assert "plan" in events and "verify" in events
    assert events.count("agent_message") >= 5
    assert events.count("handoff") >= 5
    assert report.plan.summary and len(report.plan.hotspots) >= 1
    assert len(report.messages) >= 5
    # verifier annotated the verified finding set
    assert any(f.verified for f in report.findings)
    # interface report present (QuickCart is a backend repo → no interface)
    assert "ui" in events
    assert report.ui.has_interface is False
    # speed comparison populated
    assert report.speed.cerebras_tps > 0
    assert report.speed.speedup > 1
    assert report.speed.ttft_ms > 0
    assert report.speed.aggregate_tps > report.speed.cerebras_tps  # summed concurrent rate


@pytest.mark.asyncio
async def test_report_dimensions_and_context(sim_settings):
    bundle = walk_repository(DEMO, name="QuickCart")
    report = await Orchestrator(sim_settings).run("t2", bundle, source="demo")
    assert len(report.health.dimensions) == 6
    assert {d.key for d in report.health.dimensions} == {
        "architecture", "security", "bugs", "debt", "dependencies", "maintainability"
    }
    assert report.context.llm_context_blob
    assert report.context.onboarding_guide
    assert report.context.critical_issues
    assert "QuickCart" in report.context.codebase_summary


@pytest.mark.asyncio
async def test_exports_render(sim_settings):
    bundle = walk_repository(DEMO, name="QuickCart")
    report = await Orchestrator(sim_settings).run("t3", bundle, source="demo")
    # The Markdown export is the AI-coding-agent remediation brief.
    md = report_to_markdown(report)
    assert "# Remediation Brief" in md
    assert "## Remediation tasks" in md
    assert "## Completion checklist" in md
    assert "### TASK 1" in md
    pdf = report_to_pdf(report)
    assert pdf[:4] == b"%PDF"
    assert len(pdf) > 2000


@pytest.mark.asyncio
async def test_findings_sorted_by_severity(sim_settings):
    bundle = walk_repository(DEMO, name="QuickCart")
    report = await Orchestrator(sim_settings).run("t4", bundle, source="demo")
    weights = [f.severity.weight for f in report.findings]
    assert weights == sorted(weights, reverse=True)
    assert report.findings[0].severity == Severity.critical


def test_github_url_parsing():
    assert parse_github_url("https://github.com/pallets/flask") == ("pallets", "flask", None)
    assert parse_github_url("github.com/a/b.git") == ("a", "b", None)
    assert parse_github_url("pallets/flask") == ("pallets", "flask", None)
    owner, repo, ref = parse_github_url("https://github.com/a/b/tree/dev")
    assert (owner, repo, ref) == ("a", "b", "dev")
    with pytest.raises(GitHubError):
        parse_github_url("not a url")


def test_walker_filters_and_classifies():
    bundle = walk_repository(DEMO, name="QuickCart")
    assert bundle.total_loc > 0
    assert any(f.rel_path.endswith(".py") for f in bundle.source_files)
    assert "requirements.txt" in bundle.config_blobs  # manifest not eaten by .txt rule
    assert bundle.images  # architecture.png discovered
    assert bundle.readme  # README discovered
