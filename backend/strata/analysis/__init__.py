"""Deterministic static analysis: symbols, graph, metrics, secrets, health.

This layer always runs (no LLM, no network) and produces a real baseline of
findings, a real dependency graph and real complexity metrics. The Gemma-4
agents enrich this baseline with semantic reasoning.
"""
