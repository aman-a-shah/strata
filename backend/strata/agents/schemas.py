"""Strict JSON schemas for each agent's structured output.

Cerebras supports OpenAI-style structured outputs with ``strict: true``. These
schemas constrain Gemma 4 to emit exactly the shape we parse — no fragile
free-text parsing.
"""
from __future__ import annotations

from typing import Any

_SEVERITY = {"type": "string", "enum": ["critical", "high", "medium", "low", "info"]}
_EFFORT = {"type": "string", "enum": ["small", "medium", "large"]}


def _finding_items(extra_required: list[str] | None = None) -> dict[str, Any]:
    props = {
        "category": {"type": "string"},
        "title": {"type": "string"},
        "description": {"type": "string"},
        "severity": _SEVERITY,
        "file": {"type": "string"},
        "line_start": {"type": "integer"},
        "suggestion": {"type": "string"},
        "confidence": {"type": "number"},
    }
    required = ["category", "title", "description", "severity", "file", "line_start", "suggestion", "confidence"]
    return {
        "type": "array",
        "items": {
            "type": "object",
            "properties": props,
            "required": required,
            "additionalProperties": False,
        },
    }


PLAN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "hotspots": {"type": "array", "items": {"type": "string"}},
        "assignments": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "agent": {"type": "string", "enum": ["mapper", "bughunter", "vuln", "debt", "refactor", "ux"]},
                    "focus": {"type": "string"},
                },
                "required": ["agent", "focus"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "hotspots", "assignments"],
    "additionalProperties": False,
}

VERIFY_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "verdicts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "verdict": {"type": "string", "enum": ["confirmed", "downgraded", "dropped"]},
                    "note": {"type": "string"},
                    "confidence": {"type": "number"},
                },
                "required": ["id", "verdict", "note", "confidence"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "verdicts"],
    "additionalProperties": False,
}

BUG_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"findings": _finding_items()},
    "required": ["findings"],
    "additionalProperties": False,
}

VULN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "category": {"type": "string"},
                    "title": {"type": "string"},
                    "description": {"type": "string"},
                    "severity": _SEVERITY,
                    "file": {"type": "string"},
                    "line_start": {"type": "integer"},
                    "suggestion": {"type": "string"},
                    "cwe": {"type": "string"},
                    "owasp": {"type": "string"},
                    "confidence": {"type": "number"},
                },
                "required": ["category", "title", "description", "severity", "file",
                             "line_start", "suggestion", "cwe", "owasp", "confidence"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["findings"],
    "additionalProperties": False,
}

MAPPER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "data_flows": {"type": "array", "items": {"type": "string"}},
        "components": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "role": {"type": "string"},
                    "layer": {"type": "string"},
                },
                "required": ["name", "role", "layer"],
                "additionalProperties": False,
            },
        },
        "image_insight": {"type": "string"},
    },
    "required": ["summary", "data_flows", "components", "image_insight"],
    "additionalProperties": False,
}

DEBT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "file": {"type": "string"},
                    "insight": {"type": "string"},
                },
                "required": ["file", "insight"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "items"],
    "additionalProperties": False,
}

REFACTOR_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "refactors": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "file": {"type": "string"},
                    "language": {"type": "string"},
                    "rationale": {"type": "string"},
                    "before_code": {"type": "string"},
                    "after_code": {"type": "string"},
                    "effort": _EFFORT,
                    "impact": {"type": "array", "items": {"type": "string"}},
                    "loc_reduction": {"type": "integer"},
                    "test_suggestion": {"type": "string"},
                },
                "required": ["title", "file", "language", "rationale", "before_code",
                             "after_code", "effort", "impact", "loc_reduction", "test_suggestion"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["refactors"],
    "additionalProperties": False,
}

_UX_CATEGORY = {
    "type": "string",
    "enum": ["AI slop", "Hierarchy", "Contrast", "Spacing", "Copy",
             "Consistency", "Accessibility", "Responsive", "Polish"],
}

UX_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "category": _UX_CATEGORY,
                    "severity": _SEVERITY,
                    "description": {"type": "string"},
                    "suggestion": {"type": "string"},
                    "confidence": {"type": "number"},
                    "region": {
                        "type": "object",
                        "properties": {
                            "x": {"type": "number"},
                            "y": {"type": "number"},
                            "w": {"type": "number"},
                            "h": {"type": "number"},
                        },
                        "required": ["x", "y", "w", "h"],
                        "additionalProperties": False,
                    },
                },
                "required": ["title", "category", "severity", "description",
                             "suggestion", "confidence", "region"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "findings"],
    "additionalProperties": False,
}

FIX_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "fixes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "finding_id": {"type": "string"},
                    "title": {"type": "string"},
                    "file": {"type": "string"},
                    "language": {"type": "string"},
                    "original_code": {"type": "string"},
                    "new_code": {"type": "string"},
                    "explanation": {"type": "string"},
                    "confidence": {"type": "number"},
                },
                "required": ["finding_id", "title", "file", "language",
                             "original_code", "new_code", "explanation", "confidence"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["fixes"],
    "additionalProperties": False,
}

EXPORT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "codebase_summary": {"type": "string"},
        "architecture_overview": {"type": "string"},
        "onboarding_guide": {"type": "string"},
        "knowledge_gaps": {"type": "array", "items": {"type": "string"}},
        "llm_context_blob": {"type": "string"},
        "remediation_strategy": {"type": "string"},
    },
    "required": ["codebase_summary", "architecture_overview", "onboarding_guide",
                 "knowledge_gaps", "llm_context_blob", "remediation_strategy"],
    "additionalProperties": False,
}
