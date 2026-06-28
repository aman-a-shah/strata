"""Dependency manifest parsing + vulnerability matching.

Parses common manifests (requirements.txt, package.json, go.mod, Cargo.toml,
pyproject) and matches pinned versions against a small bundled advisory
database of well-known CVEs. Deterministic and offline — enough to surface
credible supply-chain risk in the demo without a network call.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass

from ..models import DependencyRisk, Severity


@dataclass
class Dependency:
    name: str
    version: str | None
    ecosystem: str
    direct: bool = True


# Bundled advisory DB: (ecosystem, name) -> list of (vuln_spec, severity, cve, advisory, fixed_in)
# vuln_spec is a simple "<=x.y.z" or "<x.y.z" or "==x.y" matcher.
_ADVISORIES: dict[tuple[str, str], list[tuple[str, Severity, str, str, str]]] = {
    ("pypi", "flask"): [("<2.2.5", Severity.high, "CVE-2023-30861",
        "Flask may cache responses containing session cookies, leaking sessions across clients.", "2.2.5")],
    ("pypi", "requests"): [("<2.31.0", Severity.medium, "CVE-2023-32681",
        "requests leaks Proxy-Authorization header on redirect to a different host.", "2.31.0")],
    ("pypi", "pyyaml"): [("<5.4", Severity.high, "CVE-2020-14343",
        "PyYAML full_load/load allows arbitrary code execution via crafted YAML.", "5.4")],
    ("pypi", "jinja2"): [("<3.1.3", Severity.medium, "CVE-2024-22195",
        "Jinja2 xmlattr filter allowed injection of arbitrary HTML attributes.", "3.1.3")],
    ("pypi", "cryptography"): [("<42.0.0", Severity.high, "CVE-2023-50782",
        "Bleichenbacher-style timing oracle in RSA decryption.", "42.0.0")],
    ("pypi", "django"): [("<3.2.25", Severity.high, "CVE-2024-27351",
        "Potential ReDoS in django.utils.text.Truncator.", "3.2.25")],
    ("pypi", "urllib3"): [("<1.26.18", Severity.medium, "CVE-2023-45803",
        "urllib3 leaks request body on certain redirects.", "1.26.18")],
    ("pypi", "aiohttp"): [("<3.9.2", Severity.high, "CVE-2024-23334",
        "aiohttp directory traversal when follow_symlinks is enabled.", "3.9.2")],
    ("npm", "lodash"): [("<4.17.21", Severity.high, "CVE-2021-23337",
        "lodash command injection via template / prototype pollution.", "4.17.21")],
    ("npm", "axios"): [("<1.6.0", Severity.medium, "CVE-2023-45857",
        "axios leaks XSRF token to third-party hosts via redirects.", "1.6.0")],
    ("npm", "minimist"): [("<1.2.6", Severity.high, "CVE-2021-44906",
        "minimist prototype pollution.", "1.2.6")],
    ("npm", "express"): [("<4.19.2", Severity.medium, "CVE-2024-29041",
        "express open redirect via malformed URLs in res.location.", "4.19.2")],
    ("npm", "next"): [("<13.5.1", Severity.high, "CVE-2023-46298",
        "Next.js cache poisoning / DoS via crafted requests.", "13.5.1")],
    ("npm", "ws"): [("<8.17.1", Severity.high, "CVE-2024-37890",
        "ws DoS via excessive HTTP headers.", "8.17.1")],
    ("npm", "jsonwebtoken"): [("<9.0.0", Severity.high, "CVE-2022-23529",
        "jsonwebtoken signature verification bypass via crafted key.", "9.0.0")],
}

_SEMVER = re.compile(r"(\d+)\.(\d+)(?:\.(\d+))?")


def _parse_version(v: str) -> tuple[int, int, int] | None:
    m = _SEMVER.search(v)
    if not m:
        return None
    return int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)


def _matches(spec: str, version: str) -> bool:
    pv = _parse_version(version)
    if pv is None:
        return False
    op = "<="
    if spec.startswith("<="):
        op, bound = "<=", spec[2:]
    elif spec.startswith("<"):
        op, bound = "<", spec[1:]
    elif spec.startswith("=="):
        op, bound = "==", spec[2:]
    else:
        op, bound = "<", spec
    bv = _parse_version(bound)
    if bv is None:
        return False
    if op == "<":
        return pv < bv
    if op == "<=":
        return pv <= bv
    return pv == bv


# --------------------------------------------------------------------------- #
# Manifest parsers
# --------------------------------------------------------------------------- #
def _parse_requirements(text: str) -> list[Dependency]:
    deps = []
    for line in text.splitlines():
        line = line.split("#")[0].strip()
        if not line or line.startswith("-"):
            continue
        m = re.match(r"^([A-Za-z0-9_.\-]+)\s*(?:[=<>!~]=?\s*([0-9][\w.]*))?", line)
        if m:
            deps.append(Dependency(m.group(1).lower(), m.group(2), "pypi"))
    return deps


def _parse_package_json(text: str) -> list[Dependency]:
    deps = []
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return deps
    for field, direct in (("dependencies", True), ("devDependencies", False)):
        for name, ver in (data.get(field) or {}).items():
            deps.append(Dependency(name.lower(), str(ver).lstrip("^~>=< "), "npm", direct))
    return deps


def _parse_go_mod(text: str) -> list[Dependency]:
    deps = []
    for m in re.finditer(r"^\s*([\w./\-]+)\s+v([\w.\-]+)", text, re.M):
        deps.append(Dependency(m.group(1).split("/")[-1].lower(), m.group(2), "go"))
    return deps


def parse_manifests(config_blobs: dict[str, str]) -> list[Dependency]:
    deps: list[Dependency] = []
    for fname, content in config_blobs.items():
        low = fname.lower()
        if low == "requirements.txt" or low == "pipfile":
            deps += _parse_requirements(content)
        elif low == "package.json":
            deps += _parse_package_json(content)
        elif low == "go.mod":
            deps += _parse_go_mod(content)
        elif low == "pyproject.toml":
            for m in re.finditer(r'"([A-Za-z0-9_.\-]+)\s*(?:[=<>~!]=?\s*([0-9][\w.]*))?"', content):
                deps.append(Dependency(m.group(1).lower(), m.group(2), "pypi"))
    # de-dup by (ecosystem, name)
    seen: set[tuple[str, str]] = set()
    out = []
    for d in deps:
        key = (d.ecosystem, d.name)
        if key not in seen:
            seen.add(key)
            out.append(d)
    return out


def assess_dependencies(deps: list[Dependency]) -> list[DependencyRisk]:
    risks: list[DependencyRisk] = []
    for d in deps:
        if d.version is None:
            continue
        advisories = _ADVISORIES.get((d.ecosystem, d.name))
        if not advisories:
            continue
        for spec, sev, cve, advisory, fixed in advisories:
            if _matches(spec, d.version):
                risks.append(DependencyRisk(
                    name=d.name, version=d.version, ecosystem=d.ecosystem,
                    severity=sev, cve=cve, advisory=advisory, fixed_in=fixed, direct=d.direct,
                ))
    return risks
