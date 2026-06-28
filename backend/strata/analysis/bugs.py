"""Heuristic bug detection beyond linters.

Targets correctness smells that frequently become real defects: bare excepts
that swallow errors, mutable default arguments, identity-vs-equality mistakes,
unhandled promise rejections, and assignment-in-condition. Conservative by
design — every hit cites a line so it can be verified instantly.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from ..ingestion.walker import SourceFile
from ..models import Severity


@dataclass
class BugHit:
    category: str
    title: str
    severity: Severity
    file: str
    line: int
    snippet: str
    description: str
    suggestion: str
    cwe: str | None = None


_PY_RULES = [
    (re.compile(r"^\s*except\s*:\s*$", re.M), "Error Handling", Severity.medium,
     "Bare except clause",
     "A bare `except:` swallows every exception including KeyboardInterrupt/SystemExit, hiding real failures.",
     "Catch the specific exception type, or `except Exception` at minimum and log it.", "CWE-396"),
    (re.compile(r"def\s+\w+\([^)]*=\s*(\[\]|\{\})", re.S), "Logic Bug", Severity.medium,
     "Mutable default argument",
     "A mutable default ([] or {}) is shared across all calls, so state leaks between invocations.",
     "Default to None and create the container inside the function body.", "CWE-665"),
    (re.compile(r"==\s*None|!=\s*None"), "Code Smell", Severity.low,
     "Equality comparison to None",
     "Comparing to None with == can be wrong for objects overriding __eq__.",
     "Use `is None` / `is not None`.", None),
    (re.compile(r"open\(\s*[^)]*\)(?!\s*as\b)(?![^\n]*with\b)", re.M), "Resource Leak", Severity.low,
     "File opened without context manager",
     "Opening a file without a `with` block risks leaking the file descriptor on error paths.",
     "Use `with open(...) as f:` to guarantee the handle is closed.", "CWE-772"),
]

_JS_RULES = [
    (re.compile(r"[^=!<>]==[^=]|[^=!]!=[^=]"), "Logic Bug", Severity.medium,
     "Loose equality (== / !=)",
     "Loose equality performs type coercion and is a classic source of subtle bugs.",
     "Use strict equality (=== / !==).", "CWE-697"),
    (re.compile(r"\.forEach\(\s*async\b"), "Async Bug", Severity.high,
     "await inside forEach",
     "`await` inside Array.forEach does not wait — the loop fires off promises and continues immediately.",
     "Use a for...of loop or Promise.all(map(...)).", "CWE-662"),
    (re.compile(r"\.then\([^)]*\)(?!\s*\.catch)\s*;"), "Async Bug", Severity.medium,
     "Unhandled promise rejection",
     "A promise chain without a .catch leaves rejections unhandled.",
     "Add a .catch handler or wrap in try/await.", "CWE-755"),
    (re.compile(r"\bconsole\.log\("), "Code Smell", Severity.low,
     "console.log left in code",
     "Debug logging left in source can leak data and clutters production logs.",
     "Remove or route through a logger with levels.", None),
    (re.compile(r"if\s*\(\s*\w+\s*=\s*[^=]"), "Logic Bug", Severity.high,
     "Assignment in condition",
     "An assignment (=) inside an if condition is almost always a typo for comparison.",
     "Use === for comparison, or make the assignment explicit outside the condition.", "CWE-481"),
]


def scan_file(sf: SourceFile) -> list[BugHit]:
    if sf.is_test:
        return []
    hits: list[BugHit] = []
    if sf.language == "Python":
        rules = _PY_RULES
    elif sf.language in ("JavaScript", "TypeScript"):
        rules = _JS_RULES
    else:
        return []
    lines = sf.content.splitlines()
    seen: set[tuple[str, int]] = set()
    for pat, category, sev, title, desc, fix, cwe in rules:
        for m in pat.finditer(sf.content):
            line_no = sf.content[: m.start()].count("\n") + 1
            key = (title, line_no)
            if key in seen:
                continue
            seen.add(key)
            line_text = lines[line_no - 1].strip() if line_no - 1 < len(lines) else ""
            if line_text.startswith(("#", "//", "*")):
                continue
            hits.append(BugHit(
                category=category, title=title, severity=sev, file=sf.rel_path,
                line=line_no, snippet=line_text[:200], description=desc, suggestion=fix, cwe=cwe,
            ))
    return hits
