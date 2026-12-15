"""Platform scope rules for configured toolsets."""

from typing import Set


# Toolsets without a restriction entry are available on every platform.
# "cli" is the desktop window: Reed reads the Village there (owner, 2026-12-11). Still off unless configured.
_TOOLSET_PLATFORM_RESTRICTIONS = {"discord": {"discord", "cli"}, "discord_admin": {"discord"}}


def toolset_allowed_for_platform(ts_key: str, platform: str) -> bool:
    """Return whether ``ts_key`` is available on ``platform``."""
    allowed: Set[str] | None = _TOOLSET_PLATFORM_RESTRICTIONS.get(ts_key)
    return allowed is None or platform in allowed
