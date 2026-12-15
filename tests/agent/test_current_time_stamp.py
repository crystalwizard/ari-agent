"""Each turn tells the model the time and the gap since the previous typed message (owner, 2026-12-12)."""
import re
import sqlite3
import time
from types import SimpleNamespace

import pytest

from agent import turn_context as tc

pytestmark = pytest.mark.real_current_time


def _db(tmp_path, monkeypatch, rows):
    monkeypatch.setattr("ari_constants.get_ari_home", lambda: tmp_path)
    conn = sqlite3.connect(tmp_path / "state.db")
    conn.execute("CREATE TABLE sessions (id TEXT, source TEXT)")
    conn.execute("CREATE TABLE messages (session_id TEXT, role TEXT, timestamp REAL, display_kind TEXT,"
                 " _compressed_summary INTEGER)")
    for i, (source, ago, kind) in enumerate(rows):
        conn.execute("INSERT INTO sessions VALUES (?, ?)", (str(i), source))
        conn.execute("INSERT INTO messages VALUES (?, 'user', ?, ?, 0)", (str(i), time.time() - ago, kind))
    conn.commit()
    conn.close()


def test_time_and_gap_skip_jobs_and_machine_notes(tmp_path, monkeypatch):
    _db(tmp_path, monkeypatch, [("desktop", 3 * 3600 + 120, None), ("cron", 60, None),
                                ("desktop", 90, "process_complete")])
    line = tc._add_current_time(SimpleNamespace(platform="desktop"), "", time.time())
    assert re.match(r"\[Time now: \w+ \d{4}-\d\d-\d\d \d\d:\d\d, local\.", line)
    assert "previous message typed to you: 3 h 2 min." in line


def test_no_history_or_messaging_platform_gives_time_only(tmp_path, monkeypatch):
    _db(tmp_path, monkeypatch, [("desktop", 600, None)])
    line = tc._add_current_time(SimpleNamespace(platform="discord"), "hook text", time.time())
    assert line.startswith("[Time now:") and "previous message" not in line and line.endswith("\n\nhook text")
