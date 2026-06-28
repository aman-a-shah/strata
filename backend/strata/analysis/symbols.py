"""Lightweight, dependency-free symbol & import extraction.

A pragmatic substitute for a full Tree-sitter pass that works reliably across
languages without native build steps. Extracts imports (for the dependency
graph), top-level definitions (functions/classes) and a cyclomatic-complexity
proxy per file. Good enough to build an accurate architecture map and to feed
agents precise structural context.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..ingestion.walker import SourceFile

# --- complexity proxy ------------------------------------------------------- #
# Branch-introducing tokens across C-family + Python.
_BRANCH_RE = re.compile(
    r"\b(if|elif|for|while|case|catch|except|switch)\b|\?\s*[^:.]|&&|\|\||\band\b|\bor\b"
)


@dataclass
class Symbol:
    name: str
    kind: str          # "function" | "class" | "method"
    line: int


@dataclass
class FileFacts:
    file: str
    language: str
    loc: int
    imports: list[str] = field(default_factory=list)        # raw import targets
    symbols: list[Symbol] = field(default_factory=list)
    functions: int = 0
    classes: int = 0
    complexity: int = 0
    max_function_loc: int = 0
    longest_function: str | None = None
    todo_count: int = 0


# --------------------------------------------------------------------------- #
# Per-language regexes
# --------------------------------------------------------------------------- #
_PY_PLAIN_IMPORT = re.compile(r"^\s*import\s+([\w.]+)(?:\s+as\s+\w+)?\s*$", re.M)
_PY_FROM_IMPORT = re.compile(r"^\s*from\s+([\w.]+)\s+import\s+(.+)$", re.M)
_PY_DEF = re.compile(r"^(\s*)(?:async\s+)?def\s+(\w+)", re.M)
_PY_CLASS = re.compile(r"^\s*class\s+(\w+)", re.M)

_JS_IMPORT = re.compile(
    r"""(?:import\s[^'"]*from\s*['"]([^'"]+)['"])|(?:require\(\s*['"]([^'"]+)['"]\s*\))|(?:import\(\s*['"]([^'"]+)['"]\s*\))|(?:export\s[^'"]*from\s*['"]([^'"]+)['"])"""
)
_JS_FUNC = re.compile(
    r"(?:function\s+(\w+))|(?:(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>)|(?:^\s*(\w+)\s*\([^)]*\)\s*\{)",
    re.M,
)
_JS_CLASS = re.compile(r"\bclass\s+(\w+)")

_GO_IMPORT_BLOCK = re.compile(r"import\s*\(([^)]*)\)", re.S)
_GO_IMPORT_SINGLE = re.compile(r'^\s*import\s+"([^"]+)"', re.M)
_GO_FUNC = re.compile(r"^\s*func\s+(?:\([^)]*\)\s*)?(\w+)", re.M)
_GO_TYPE = re.compile(r"^\s*type\s+(\w+)\s+struct", re.M)

_JAVA_IMPORT = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+)", re.M)
_JAVA_CLASS = re.compile(r"\b(?:class|interface)\s+(\w+)")
_JAVA_METHOD = re.compile(r"(?:public|private|protected|static|\s)+[\w<>\[\]]+\s+(\w+)\s*\([^)]*\)\s*\{", re.M)

_RUBY_REQUIRE = re.compile(r"^\s*require(?:_relative)?\s+['\"]([^'\"]+)['\"]", re.M)
_PHP_USE = re.compile(r"^\s*use\s+([\w\\]+)", re.M)


def _complexity(text: str) -> int:
    return 1 + len(_BRANCH_RE.findall(text))


def _function_sizes_python(text: str) -> tuple[int, str | None]:
    """Estimate the largest function by indentation block length."""
    lines = text.splitlines()
    longest = 0
    name = None
    for m in _PY_DEF.finditer(text):
        start = text[: m.start()].count("\n")
        indent = len(m.group(1))
        fname = m.group(2)
        size = 0
        for ln in lines[start + 1 :]:
            if not ln.strip():
                size += 1
                continue
            cur = len(ln) - len(ln.lstrip())
            if cur <= indent:
                break
            size += 1
        if size > longest:
            longest = size
            name = fname
    return longest, name


def extract_facts(sf: SourceFile) -> FileFacts:
    text = sf.content
    facts = FileFacts(file=sf.rel_path, language=sf.language, loc=sf.loc)
    facts.complexity = _complexity(text)
    facts.todo_count = len(re.findall(r"\b(TODO|FIXME|HACK|XXX|WIP)\b", text))

    lang = sf.language
    if lang == "Python":
        for m in _PY_PLAIN_IMPORT.finditer(text):
            facts.imports.append(m.group(1))
        # `from pkg import a, b` — each name may itself be a submodule (pkg.a).
        for m in _PY_FROM_IMPORT.finditer(text):
            base = m.group(1)
            names = re.split(r"[,\s]+", m.group(2).replace("(", " ").replace(")", " "))
            for nm in names:
                nm = nm.strip().split(" as ")[0]
                if nm and nm != "import" and re.match(r"^\w+$", nm) and nm != "*":
                    sep = "" if base.endswith(".") else "."
                    facts.imports.append(f"{base}{sep}{nm}")
        for m in _PY_DEF.finditer(text):
            facts.symbols.append(Symbol(m.group(2), "function", text[: m.start()].count("\n") + 1))
        for m in _PY_CLASS.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "class", text[: m.start()].count("\n") + 1))
        facts.max_function_loc, facts.longest_function = _function_sizes_python(text)

    elif lang in ("JavaScript", "TypeScript", "Vue", "Svelte"):
        for m in _JS_IMPORT.finditer(text):
            mod = m.group(1) or m.group(2) or m.group(3) or m.group(4)
            if mod:
                facts.imports.append(mod)
        for m in _JS_FUNC.finditer(text):
            nm = m.group(1) or m.group(2) or m.group(3)
            if nm and nm not in ("if", "for", "while", "switch", "catch", "function", "return"):
                facts.symbols.append(Symbol(nm, "function", text[: m.start()].count("\n") + 1))
        for m in _JS_CLASS.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "class", text[: m.start()].count("\n") + 1))

    elif lang == "Go":
        for block in _GO_IMPORT_BLOCK.finditer(text):
            for line in block.group(1).splitlines():
                m = re.search(r'"([^"]+)"', line)
                if m:
                    facts.imports.append(m.group(1))
        for m in _GO_IMPORT_SINGLE.finditer(text):
            facts.imports.append(m.group(1))
        for m in _GO_FUNC.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "function", text[: m.start()].count("\n") + 1))
        for m in _GO_TYPE.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "class", text[: m.start()].count("\n") + 1))

    elif lang == "Java":
        for m in _JAVA_IMPORT.finditer(text):
            facts.imports.append(m.group(1))
        for m in _JAVA_CLASS.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "class", text[: m.start()].count("\n") + 1))
        for m in _JAVA_METHOD.finditer(text):
            facts.symbols.append(Symbol(m.group(1), "method", text[: m.start()].count("\n") + 1))

    elif lang == "Ruby":
        for m in _RUBY_REQUIRE.finditer(text):
            facts.imports.append(m.group(1))
    elif lang == "PHP":
        for m in _PHP_USE.finditer(text):
            facts.imports.append(m.group(1))

    facts.functions = sum(1 for s in facts.symbols if s.kind in ("function", "method"))
    facts.classes = sum(1 for s in facts.symbols if s.kind == "class")
    if facts.max_function_loc == 0 and facts.functions:
        # crude proxy for non-python languages
        facts.max_function_loc = facts.loc // max(facts.functions, 1)
    return facts
