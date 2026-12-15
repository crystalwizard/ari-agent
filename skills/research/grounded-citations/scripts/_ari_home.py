"""Resolve ARI_HOME for standalone skill scripts.

Skill scripts may run outside the Ari process (system Python, nix env,
CI) where ``ari_constants`` is not importable.  This module provides the
same ``get_ari_home()`` contract without requiring it on ``sys.path``.

When ``ari_constants`` IS available it is used directly so profile
resolution and any future enhancements are picked up automatically.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from ari_constants import get_ari_home as get_ari_home
except (ModuleNotFoundError, ImportError):

    def get_ari_home() -> Path:
        """Return the Ari home directory (default: ``~/.ari``)."""
        val = os.environ.get("ARI_HOME", "").strip()
        return Path(val) if val else Path.home() / ".ari"
