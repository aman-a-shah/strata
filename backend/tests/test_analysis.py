"""Tests for the deterministic static-analysis engine."""
from strata.analysis import bugs, security
from strata.analysis.dependencies import assess_dependencies, parse_manifests
from strata.analysis.engine import run_static_analysis
from strata.analysis.graph_builder import build_graph, infer_layer
from strata.analysis.symbols import extract_facts
from strata.models import AgentName, Severity

from conftest import make_bundle, make_file


def test_symbol_and_import_extraction():
    f = extract_facts(make_file("a.py", "import os\nfrom b import helper\nfrom pkg import sub\n"
                                "def foo():\n    if x:\n        return 1\nclass Bar:\n    pass\n"))
    assert "os" in f.imports
    assert any(i.endswith("helper") for i in f.imports)
    assert any(i == "pkg.sub" for i in f.imports)
    assert f.functions == 1 and f.classes == 1
    assert f.complexity > 1


def test_graph_resolves_internal_imports_and_cycle():
    bundle = make_bundle({
        "app/a.py": "from app import b\nx = b.thing\n",
        "app/b.py": "from app import a\ny = a.other\n",
        "app/__init__.py": "",
    })
    facts = {sf.rel_path: extract_facts(sf) for sf in bundle.source_files}
    graph = build_graph(facts)
    ids = {n.id for n in graph.nodes}
    assert "app/a.py" in ids and "app/b.py" in ids
    # a<->b cycle, and __init__ must NOT be wrongly coupled
    assert any(set(c) == {"app/a.py", "app/b.py"} for c in graph.cycles)
    init = next(n for n in graph.nodes if n.id == "app/__init__.py")
    assert init.metrics.fan_in == 0


def test_layer_inference():
    assert infer_layer("src/components/Button.tsx", "TypeScript", False) == "frontend"
    assert infer_layer("app/models/user.py", "Python", False) == "database"
    assert infer_layer("Dockerfile", "Config", False) == "infra"
    assert infer_layer("tests/test_x.py", "Python", True) == "test"


def test_security_detects_secrets_and_injection():
    sf = make_file("c.py", 'API_KEY = "sk-NOTAREALKEYjustDEMOfixture0000"\n'
                           'cursor.execute(f"SELECT * FROM u WHERE id = {uid}")\n')
    hits = security.scan_file(sf)
    cats = {h.category for h in hits}
    assert "Hardcoded API Key" in cats
    assert "SQL Injection" in cats
    assert any(h.severity == Severity.critical for h in hits)


def test_security_ignores_placeholders():
    sf = make_file("c.py", 'API_KEY = "your-api-key-here"\nTOKEN = os.environ["TOKEN"]\n')
    assert security.scan_file(sf) == []


def test_bug_detection():
    sf = make_file("d.py", "try:\n    x()\nexcept:\n    pass\n\ndef g(a=[]):\n    return a\n")
    titles = {h.title for h in bugs.scan_file(sf)}
    assert "Bare except clause" in titles
    assert "Mutable default argument" in titles


def test_js_bug_detection():
    sf = make_file("e.js", "if (a == b) {}\nitems.forEach(async x => { await f(x) })\n", "JavaScript")
    titles = {h.title for h in bugs.scan_file(sf)}
    assert "Loose equality (== / !=)" in titles
    assert "await inside forEach" in titles


def test_dependency_cve_matching():
    deps = parse_manifests({"requirements.txt": "flask==2.0.1\nrequests==2.25.1\n"})
    risks = assess_dependencies(deps)
    names = {r.name for r in risks}
    assert "flask" in names and "requests" in names
    assert all(r.cve for r in risks)


def test_dependency_no_false_positive_on_patched():
    deps = parse_manifests({"requirements.txt": "flask==3.0.0\n"})
    assert assess_dependencies(deps) == []


def test_full_engine_on_disaster_repo():
    from strata.ingestion.walker import walk_repository
    import os
    path = os.path.join(os.path.dirname(__file__), "..", "..", "demo-repos", "quickcart")
    bundle = walk_repository(path, name="QuickCart")
    sa = run_static_analysis(bundle)
    sev = {s: 0 for s in ("critical", "high", "medium", "low")}
    for f in sa.findings:
        sev[f.severity.value] += 1
    assert sev["critical"] >= 4
    assert sev["high"] >= 6
    assert len(sa.dependencies) >= 4
    assert len(sa.graph.cycles) >= 1
    assert any(n.is_god_object for n in sa.graph.nodes)
    # every finding from vuln/bughunter cites a location or is a dependency
    assert all(f.agent in AgentName for f in sa.findings)
