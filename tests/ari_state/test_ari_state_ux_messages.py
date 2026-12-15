"""Plain-language contracts for ari_state user-facing errors (CLI UX message campaign, cluster D)."""

import ari_state
from ari_state import format_session_db_unavailable








def test_db_unavailable_is_one_line_for_chat_surfaces_by_default():
    ari_state._set_last_init_error("OperationalError: database is locked")
    try:
        text = format_session_db_unavailable(prefix="Cannot resume")
    finally:
        ari_state._set_last_init_error(None)
    assert "\n" not in text
    assert "Details:" not in text
    assert text.startswith("Cannot resume:")






def test_db_unavailable_commands_are_pinned_to_the_failing_profile(monkeypatch, tmp_path):
    """Both fallbacks that bypass the shared cause table (no cause; network-drive gloss) name the
    profile whose store failed, like the table's actions do."""
    from ari_constants import profile_cli_selector

    monkeypatch.setenv("ARI_HOME", str(tmp_path / ".ari" / "profiles" / "research"))
    selector = profile_cli_selector()
    assert selector.strip()
    ari_state._set_last_init_error(None)
    no_cause = format_session_db_unavailable()
    ari_state._set_last_init_error("OperationalError: locking protocol")
    try:
        network = format_session_db_unavailable()
    finally:
        ari_state._set_last_init_error(None)
    for text in (no_cause, network):
        assert f"`ari {selector}doctor`" in text and "`ari doctor`" not in text
        assert "{profile_arg}" not in text
