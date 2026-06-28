"""Demo repository registry.

The primary demo is the bundled ``quickcart`` "disaster repo" — it always works
offline and is pre-seeded with ~25 findings across all six dimensions, so the
demo is dramatic and deterministic regardless of network or API state. GitHub
demos are also offered for the "analyze any repo" story.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

_DEMO_ROOT = Path(__file__).resolve().parents[3] / "demo-repos"


@dataclass
class DemoRepo:
    id: str
    name: str
    tagline: str
    description: str
    kind: str            # "local" | "github"
    source: str          # local path or github url
    language: str
    expected_grade: str
    highlights: list[str]

    @property
    def local_path(self) -> str | None:
        if self.kind != "local":
            return None
        return str(_DEMO_ROOT / self.source)


DEMOS: list[DemoRepo] = [
    DemoRepo(
        id="ai-checkout",
        name="AI Checkout",
        tagline="A checkout feature an AI agent just generated — review it before you ship it.",
        description="A small Python/FastAPI checkout feature of the kind an AI coding agent one-shots: "
                    "looks fine, but ships a hardcoded Stripe key, an OpenAI key, debug mode on, a SQL "
                    "injection, a None comparison and a bare except. Strata's swarm reviews it, then "
                    "FIXES it and re-verifies every patch — watch the health climb to green.",
        kind="local", source="ai-checkout", language="Python",
        expected_grade="C",
        highlights=[
            "What an AI coding agent actually generates",
            "6 fully-fixable issues — secrets, SQLi, debug, bare except",
            "One click: review → fix → re-verify → green",
            "Open a PR with the fixes",
            "The whole loop in seconds, only on Cerebras",
        ],
    ),
    DemoRepo(
        id="quickcart",
        name="QuickCart",
        tagline="A fast-growth e-commerce API that ships daily — and hides everything.",
        description="A synthetic but realistic Python/FastAPI codebase pre-seeded with the full "
                    "spectrum of failure modes: hardcoded production secrets, SQL injection, a god "
                    "object, a circular dependency, vulnerable dependencies, and an unverified JWT.",
        kind="local", source="quickcart", language="Python",
        expected_grade="F",
        highlights=[
            "6 critical · 12 high-severity findings",
            "Circular dependency: core ⇄ services",
            "God object: QuickCartCore (12 importers)",
            "5 dependencies with known CVEs",
            "Architecture diagram read via vision",
        ],
    ),
    DemoRepo(
        id="slopshop",
        name="SlopShop",
        tagline="A one-shot storefront UI that looks fine — until you really look.",
        description="A static landing page riddled with 'AI slop': lorem-ipsum copy, 'Your "
                    "Company' boilerplate, emoji icons, a stock gradient and low-contrast text. "
                    "Strata renders it in a real browser, screenshots it and walks you through "
                    "every interface problem — plus a hardcoded key and an XSS hiding in app.js.",
        kind="local", source="slopshop", language="JavaScript",
        expected_grade="D",
        highlights=[
            "Live browser screenshots, analyzed by vision",
            "AI-slop UI: lorem ipsum, emoji icons, stock gradient",
            "Low-contrast text flagged on the screenshot",
            "Hardcoded Stripe key in the bundle",
            "XSS via innerHTML in app.js",
        ],
    ),
    DemoRepo(
        id="flask",
        name="pallets/flask",
        tagline="The popular Python web framework — see how a mature codebase scores.",
        description="Analyze the real Flask repository straight from GitHub to show Strata on a "
                    "well-maintained, production-grade codebase.",
        kind="github", source="https://github.com/pallets/flask",
        language="Python", expected_grade="B",
        highlights=["Clean architecture", "Mature dependency hygiene", "Great contrast to QuickCart"],
    ),
    DemoRepo(
        id="express",
        name="expressjs/express",
        tagline="The Node.js web framework — JavaScript analysis end to end.",
        description="Analyze Express.js from GitHub to demonstrate multi-language support and the "
                    "dependency graph on a large JavaScript project.",
        kind="github", source="https://github.com/expressjs/express",
        language="JavaScript", expected_grade="B",
        highlights=["JavaScript import graph", "Middleware topology", "Real-world scale"],
    ),
]

_BY_ID = {d.id: d for d in DEMOS}


def get_demo(demo_id: str) -> DemoRepo | None:
    return _BY_ID.get(demo_id)
