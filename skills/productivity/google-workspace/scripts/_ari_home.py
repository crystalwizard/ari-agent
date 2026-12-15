"""Resolve ARI_HOME for standalone skill scripts.

Skill scripts may run outside the Ari process (e.g. system Python,
nix env, CI) where ``ari_constants`` is not importable.  This module
provides the same ``get_ari_home()`` and ``display_ari_home()``
contracts as ``ari_constants`` without requiring it on ``sys.path``.

When ``ari_constants`` IS available it is used directly so that any
future enhancements (profile resolution, Docker detection, etc.) are
picked up automatically.  The fallback path replicates the core logic
from ``ari_constants.py`` using only the stdlib.

All scripts under ``google-workspace/scripts/`` should import from here
instead of duplicating the ``ARI_HOME = Path(os.getenv(...))`` pattern.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from ari_constants import display_ari_home as display_ari_home
    from ari_constants import get_ari_home as get_ari_home
except (ModuleNotFoundError, ImportError):

    def get_ari_home() -> Path:
        """Return the Ari home directory (default: ~/.ari).

        Mirrors ``ari_constants.get_ari_home()``."""
        val = os.environ.get("ARI_HOME", "").strip()
        return Path(val) if val else Path.home() / ".ari"

    def display_ari_home() -> str:
        """Return a user-friendly ``~/``-shortened display string.

        Mirrors ``ari_constants.display_ari_home()``."""
        home = get_ari_home()
        try:
            return "~/" + home.relative_to(Path.home()).as_posix()
        except ValueError:
            return str(home)
