"""Discovery keeps readable sessions available when a neighboring log is inaccessible."""

import json
from pathlib import Path

import pytest

from ari_cli.foreign_sessions_browser import list_foreign_sessions


@pytest.mark.parametrize("operation", ["resolve", "stat"])
def test_discovery_skips_inaccessible_log(tmp_path, monkeypatch, operation):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("ARI_HOME", str(tmp_path / ".ari"))
    monkeypatch.delenv("CLAUDE_CONFIG_DIR", raising=False)
    folder = tmp_path / ".claude" / "projects" / "proj"
    folder.mkdir(parents=True)
    for name in ("readable", "inaccessible"):
        (folder / f"session-{name}.jsonl").write_text(json.dumps({
            "type": "user", "message": {"role": "user", "content": name},
        }), encoding="utf-8")

    original = getattr(Path, operation)

    def access(path, *args, **kwargs):
        if path.name == "session-inaccessible.jsonl":
            raise PermissionError("Log access denied")
        return original(path, *args, **kwargs)

    monkeypatch.setattr(Path, operation, access)
    page = list_foreign_sessions("claude")
    assert [session["title"] for session in page["sessions"]] == ["readable"]
