"""Tests for Arcee Trinity Large Thinking per-model overrides.

Arcee Trinity Large Thinking is a reasoning model that wants:
- Fixed temperature=0.5 (vs the global default)
- Compression threshold=0.75 (delay compression to preserve reasoning context)

The helpers must match the bare model name, including when it arrives via
OpenRouter as ``arcee-ai/trinity-large-thinking``, but must NOT hit sibling
Arcee models like trinity-large-preview or trinity-mini.
"""

from __future__ import annotations

import pytest

from agent.agent_init import _resolve_compression_threshold
from agent.auxiliary_client import (
    _compression_threshold_for_model,
    _is_arcee_trinity_thinking,
)


@pytest.mark.parametrize(
    "model",
    [
        "trinity-large-thinking",
        "arcee-ai/trinity-large-thinking",
        "Arcee-AI/Trinity-Large-Thinking",  # case-insensitive
        "  trinity-large-thinking  ",  # whitespace tolerant
    ],
)
def test_is_arcee_trinity_thinking_matches(model: str) -> None:
    assert _is_arcee_trinity_thinking(model) is True


def test_compression_threshold_default_none_for_other_models() -> None:
    # None means "leave the user's config value unchanged".
    assert _compression_threshold_for_model(None) is None
    assert _compression_threshold_for_model("") is None
    assert _compression_threshold_for_model("trinity-large-preview") is None
    assert _compression_threshold_for_model("claude-sonnet-4.6") is None
    assert _compression_threshold_for_model("kimi-k2") is None


# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------


# ── _resolve_compression_threshold (init_agent application logic) ────────────


def test_arcee_trinity_thinking_threshold_is_075() -> None:
    assert _compression_threshold_for_model("arcee-ai/trinity-large-thinking") == 0.75
    assert _compression_threshold_for_model("trinity-large-thinking", "openrouter") == 0.75


def test_resolve_no_override_keeps_global() -> None:
    assert _resolve_compression_threshold(0.50, None) == 0.50


def test_resolve_per_model_override_is_unconditional() -> None:
    # A per-model override applies whether it raises or lowers the global threshold.
    assert _resolve_compression_threshold(0.50, 0.75) == 0.75
    assert _resolve_compression_threshold(0.90, 0.75) == 0.75
