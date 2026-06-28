"""Deterministic security scanning.

Pattern-based detectors for the most impactful, demo-worthy classes of
vulnerability: hardcoded secrets, injection sinks, weak crypto, unsafe
deserialization, dangerous eval/exec, permissive CORS, and disabled TLS
verification. Each hit maps to a CWE/OWASP reference for credibility.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from ..ingestion.walker import SourceFile
from ..models import Severity


@dataclass
class SecurityHit:
    category: str
    title: str
    severity: Severity
    file: str
    line: int
    snippet: str
    description: str
    suggestion: str
    cwe: str | None = None
    owasp: str | None = None


# (regex, category, severity, cwe, owasp, title, description, suggestion)
_PATTERNS: list[tuple[re.Pattern[str], str, Severity, str, str, str, str, str]] = [
    (
        re.compile(r"""(?i)(aws_secret_access_key|aws_access_key_id)\s*[:=]\s*['"][A-Za-z0-9/+=]{16,}['"]"""),
        "Hardcoded Cloud Credential", Severity.critical, "CWE-798", "A07:2021",
        "Hardcoded AWS credential",
        "An AWS credential is committed directly in source. Anyone with repository access can exfiltrate cloud resources.",
        "Move the credential to a secret manager (AWS Secrets Manager, Vault) and rotate the exposed key immediately.",
    ),
    (
        re.compile(r"""(?i)(sk-[A-Za-z0-9]{20,}|sk-proj-[A-Za-z0-9_-]{20,})"""),
        "Hardcoded API Key", Severity.critical, "CWE-798", "A07:2021",
        "Hardcoded OpenAI/LLM API key",
        "A live API key is hardcoded in the source. It can be scraped from git history and abused, generating real cost.",
        "Load the key from an environment variable and rotate the exposed key.",
    ),
    (
        re.compile(r"""(?i)\b(api_key|apikey|secret|password|passwd|token|private_key)\s*[:=]\s*['"][^'"\s$\{]{8,}['"]"""),
        "Hardcoded Secret", Severity.high, "CWE-798", "A07:2021",
        "Hardcoded secret in source",
        "A credential-like literal is assigned directly in code rather than injected at runtime.",
        "Replace the literal with an environment variable or secrets manager lookup.",
    ),
    (
        re.compile(r"""(?i)(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,})"""),
        "Hardcoded Secret", Severity.critical, "CWE-798", "A07:2021",
        "Hardcoded GitHub token",
        "A GitHub personal access token is embedded in source and can be used to push or read private repos.",
        "Revoke the token in GitHub settings and load it from the environment.",
    ),
    (
        re.compile(r"""(?i)(?:execute|executemany|cursor\.\w+|\.query|\.raw)\s*\([^)]*?['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b[^'"]*['"]\s*(?:%|\+\s*\w|\.format\()"""),
        "SQL Injection", Severity.critical, "CWE-89", "A03:2021",
        "Possible SQL injection via string building",
        "A SQL statement is assembled with string concatenation/formatting on what looks like untrusted input.",
        "Use parameterized queries / bound parameters instead of interpolating values into SQL.",
    ),
    (
        re.compile(r"""(?i)(?:execute|executemany|cursor\.\w+|\.query|\.raw)\s*\(\s*f['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b[^'"]*\{"""),
        "SQL Injection", Severity.critical, "CWE-89", "A03:2021",
        "Possible SQL injection via f-string",
        "A SQL statement is built from an f-string that interpolates a variable directly into the query.",
        "Use parameterized queries / bound parameters instead of f-string interpolation.",
    ),
    (
        re.compile(r"""(?<![\w.])(?:eval|exec)\s*\(""") ,
        "Dangerous Code Execution", Severity.high, "CWE-95", "A03:2021",
        "Use of eval/exec",
        "Dynamic code execution can lead to remote code execution if any portion of the input is attacker-controlled.",
        "Eliminate eval/exec; use explicit dispatch tables or safe parsers (ast.literal_eval, JSON).",
    ),
    (
        re.compile(r"""(?i)pickle\.loads?\s*\(|yaml\.load\s*\((?![^)]*Loader)|marshal\.loads?\s*\("""),
        "Unsafe Deserialization", Severity.high, "CWE-502", "A08:2021",
        "Unsafe deserialization",
        "Deserializing untrusted data with pickle/yaml.load can execute arbitrary code.",
        "Use yaml.safe_load / JSON, and never unpickle untrusted bytes.",
    ),
    (
        re.compile(r"""(?i)(md5|sha1)\s*\(|hashlib\.(md5|sha1)\("""),
        "Weak Cryptography", Severity.medium, "CWE-327", "A02:2021",
        "Weak hashing algorithm",
        "MD5/SHA-1 are cryptographically broken and unsuitable for passwords or integrity guarantees.",
        "Use SHA-256+ for integrity and a slow KDF (bcrypt/scrypt/argon2) for passwords.",
    ),
    (
        re.compile(r"""(?i)verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|CURLOPT_SSL_VERIFY(?:PEER|HOST)\s*,\s*(?:0|false)"""),
        "Disabled TLS Verification", Severity.high, "CWE-295", "A05:2021",
        "TLS certificate verification disabled",
        "Disabling certificate verification exposes the connection to man-in-the-middle attacks.",
        "Re-enable verification and pin/trust the correct CA bundle.",
    ),
    (
        re.compile(r"""(?i)Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]|cors\([^)]*origin\s*:\s*['"]?\*"""),
        "Permissive CORS", Severity.medium, "CWE-942", "A05:2021",
        "Wildcard CORS policy",
        "Allowing any origin can let malicious sites issue authenticated cross-origin requests.",
        "Restrict allowed origins to an explicit allowlist.",
    ),
    (
        re.compile(r"""(?i)(subprocess\.(?:call|run|Popen)|os\.system|os\.popen)\([^)]*(shell\s*=\s*True|[fF]['"])"""),
        "Command Injection", Severity.high, "CWE-78", "A03:2021",
        "Possible command injection",
        "Spawning a shell with interpolated input can allow arbitrary command execution.",
        "Pass arguments as a list without shell=True, and validate/escape any external input.",
    ),
    (
        re.compile(r"""(?i)DEBUG\s*=\s*True|app\.run\([^)]*debug\s*=\s*True"""),
        "Insecure Configuration", Severity.medium, "CWE-489", "A05:2021",
        "Debug mode enabled",
        "Running with debug enabled can leak stack traces and, in some frameworks, allow code execution.",
        "Disable debug mode in production via environment configuration.",
    ),
    (
        re.compile(r"""(?i)jwt\.decode\([^)]*verify\s*=\s*False|algorithms?\s*=\s*\[?['"]none['"]"""),
        "Broken Authentication", Severity.high, "CWE-347", "A07:2021",
        "JWT signature not verified",
        "Decoding a JWT without verifying the signature lets an attacker forge arbitrary claims.",
        "Always verify signatures and pin the expected algorithm.",
    ),
]

# Avoid flagging obvious placeholders.
_PLACEHOLDER = re.compile(
    r"(?i)(\byour[\w-]*|changeme|xxx+|example|placeholder|dummy|sample|redacted|"
    r"\bhere\b|todo|fixme|\$\{|\{\{|<[^>]+>|process\.env|os\.environ|getenv)"
)


def scan_file(sf: SourceFile) -> list[SecurityHit]:
    if sf.is_test:
        return []
    hits: list[SecurityHit] = []
    lines = sf.content.splitlines()
    for pat, category, sev, cwe, owasp, title, desc, fix in _PATTERNS:
        for m in pat.finditer(sf.content):
            line_no = sf.content[: m.start()].count("\n") + 1
            line_text = lines[line_no - 1] if line_no - 1 < len(lines) else m.group(0)
            if category in ("Hardcoded Secret", "Hardcoded API Key") and _PLACEHOLDER.search(line_text):
                continue
            hits.append(
                SecurityHit(
                    category=category, title=title, severity=sev, file=sf.rel_path,
                    line=line_no, snippet=line_text.strip()[:200], description=desc,
                    suggestion=fix, cwe=cwe, owasp=owasp,
                )
            )
    return hits
