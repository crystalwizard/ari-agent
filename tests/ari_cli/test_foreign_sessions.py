"""Tests for ari_cli.foreign_sessions — Claude Code / Codex CLI import.

Fixture JSONL is synthesized inline (tmp_path); the SessionDB is opened
against a temp path so nothing touches the real ARI_HOME store.
"""

import json
from pathlib import Path

import pytest

from ari_cli.foreign_sessions import (
    _list_sessions,
    gather_foreign_sessions,
    import_foreign_session,
    parse_claude_session,
)


# ── fixture builders ─────────────────────────────────────────────────────


def _claude_lines():
    def msg(role, content):
        return {
            "type": role,
            "sessionId": "abc-123",
            "cwd": "/home/user/proj",
            "message": {"role": role, "content": content},
        }

    return [
        {"type": "summary", "summary": "Fix the flaky test"},
        msg("user", "Please fix the flaky test in CI."),
        msg(
            "assistant",
            [
                {"type": "text", "text": "Looking into it now."},
                {"type": "tool_use", "name": "Bash", "id": "t1", "input": {}},
            ],
        ),
        # tool_result echoed back as a user message — must NOT become a turn
        msg("user", [{"type": "tool_result", "tool_use_id": "t1", "content": "ok"}]),
        msg("assistant", [{"type": "text", "text": "Fixed — the sleep was too short."}]),
        msg("user", "Great, thanks!"),
        msg("assistant", [{"type": "text", "text": "Anytime."}]),
    ]


def _write_claude_fixture(tmp_path, extra_lines=None):
    proj = tmp_path / ".claude" / "projects" / "-home-user-proj"
    proj.mkdir(parents=True)
    f = proj / "abc-123.jsonl"
    lines = [json.dumps(entry) for entry in _claude_lines()]
    if extra_lines:
        lines = extra_lines + lines
    f.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return f


@pytest.fixture
def session_db(tmp_path):
    from ari_state import SessionDB

    db = SessionDB(db_path=tmp_path / "state.db")
    yield db
    db.close()


def _assert_alternating(messages):
    roles = [m["role"] for m in messages]
    assert roles, "no messages"
    assert roles[0] == "user"
    for a, b in zip(roles, roles[1:]):
        assert a != b, f"two consecutive {a} messages"


# ── parsing ──────────────────────────────────────────────────────────────


def test_parse_claude_session(tmp_path):
    f = _write_claude_fixture(tmp_path)
    parsed = parse_claude_session(f)
    turns = parsed["turns"]
    _assert_alternating(turns)
    assert len(turns) == 4  # tool_result-only user line skipped; assistants merge
    assert parsed["cwd"] == "/home/user/proj"
    assert parsed["title_guess"] == "Fix the flaky test"
    assert parsed["session_id"] == "abc-123"
    # tool_use flattened to a bracketed summary, merged with adjacent text
    joined_assistant = "\n".join(t["content"] for t in turns if t["role"] == "assistant")
    assert "[ran tool: Bash]" in joined_assistant
    # no fabricated tool_call structures
    assert all(set(t) == {"role", "content"} for t in turns)


def test_malformed_lines_are_skipped(tmp_path):
    garbage = [
        "this is not json at all {{{",
        '"just a string"',
        json.dumps({"type": "user", "message": "not-a-dict-payload... wait, string"}),
        json.dumps({"type": "user"}),  # missing message
        "",
    ]
    f = _write_claude_fixture(tmp_path, extra_lines=garbage)
    parsed = parse_claude_session(f)
    assert len(parsed["turns"]) == 4  # good lines still parse


# ── discovery ────────────────────────────────────────────────────────────


def test_list_sessions(tmp_path):
    _write_claude_fixture(tmp_path)
    claude = _list_sessions("claude", tmp_path / ".claude" / "projects")
    assert len(claude) == 1 and claude[0].source == "claude"
    assert claude[0].turn_count == 4
    both = gather_foreign_sessions(claude_root=tmp_path / ".claude" / "projects")
    assert len(both) == 1  # newest first


def test_list_sessions_missing_roots(tmp_path):
    assert _list_sessions("claude", tmp_path / "nope") == []


def test_env_overrides_relocate_default_roots(tmp_path, monkeypatch):
    """CLAUDE_CONFIG_DIR relocates discovery (ported from cline/cline#13827)."""
    claude_cfg = tmp_path / "relocated-claude"
    _write_claude_fixture(tmp_path)  # writes under tmp_path/.claude — becomes the store root below
    (tmp_path / ".claude").rename(claude_cfg)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)  # default roots are empty
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(claude_cfg))
    both = gather_foreign_sessions()
    assert {s.source for s in both} == {"claude"}


def test_blank_env_overrides_fall_back_to_home(tmp_path, monkeypatch):
    """A blank/whitespace override is unset, not a CWD-relative path (cline/cline#13827)."""
    _write_claude_fixture(tmp_path)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", "   ")
    both = gather_foreign_sessions()
    assert {s.source for s in both} == {"claude"}


# ── import into SessionDB ────────────────────────────────────────────────


def test_import_claude_session(tmp_path, session_db):
    f = _write_claude_fixture(tmp_path)
    session_id = import_foreign_session("claude", f, db=session_db)
    row = session_db.get_session(session_id)
    assert row is not None
    assert row["source"] == "claude-code"
    assert row["cwd"] == "/home/user/proj"
    assert row["message_count"] == 4
    title = session_db.get_session_title(session_id)
    assert title.startswith("Imported from Claude Code: ")
    assert "Please fix the flaky test" in title
    messages = session_db.get_messages(session_id)
    assert len(messages) == 4
    _assert_alternating(messages)
    origin = json.loads(row["origin_json"])
    assert origin["imported_from"]["tool"] == "claude-code"
    assert origin["imported_from"]["path"] == str(f)


def test_import_rejects_bad_input(tmp_path, session_db):
    with pytest.raises(ValueError, match="Unknown foreign session source"):
        import_foreign_session("gemini", tmp_path / "x.jsonl", db=session_db)
    with pytest.raises(ValueError, match="not found"):
        import_foreign_session("claude", tmp_path / "missing.jsonl", db=session_db)
    empty = tmp_path / "empty.jsonl"
    empty.write_text("not json\n", encoding="utf-8")
    with pytest.raises(ValueError, match="No user/assistant conversation"):
        import_foreign_session("claude", empty, db=session_db)


def test_whitespace_only_user_turn_does_not_break_discovery(tmp_path):
    """A blank user message (image-only / tool-only turn) must not crash listing; the title
    comes from the first non-blank user line and the blank turn is dropped."""
    project = tmp_path / ".claude" / "projects" / "p"
    project.mkdir(parents=True)
    f = project / "blank.jsonl"
    lines = [
        {"type": "user", "sessionId": "w", "message": {"role": "user", "content": "   \n  "}},
        {"type": "assistant", "sessionId": "w", "message": {"role": "assistant", "content": "hi"}},
        {"type": "user", "sessionId": "w", "message": {"role": "user", "content": "real question"}},
    ]
    f.write_text("\n".join(json.dumps(line) for line in lines) + "\n", encoding="utf-8")
    listed = _list_sessions("claude", project.parent)
    assert [s.title_guess for s in listed] == ["real question"]
    assert listed[0].turn_count == 3  # leading assistant reply gets the user stub


def test_leading_assistant_gets_single_stub(tmp_path):
    proj = tmp_path / ".claude" / "projects" / "p"
    proj.mkdir(parents=True)
    f = proj / "x.jsonl"
    f.write_text(json.dumps({"type": "assistant", "message": {"role": "assistant", "content": "Continuing from before."}}) + "\n",
                 encoding="utf-8")
    parsed = parse_claude_session(f)
    _assert_alternating(parsed["turns"])
    assert len(parsed["turns"]) == 2
    assert parsed["turns"][0]["role"] == "user"
