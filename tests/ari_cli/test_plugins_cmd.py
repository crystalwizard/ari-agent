"""Tests for ari_cli.plugins_cmd — the ``ari plugins`` CLI subcommand."""

from __future__ import annotations

import json
import logging
import os
import shutil
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
import yaml

from ari_cli.plugins_cmd import (PluginOperationError, _read_manifest, _sanitize_plugin_name)


def _write_portable_app_plugin(root: Path, app: Path) -> None:
    from ari_cli.agent_plugins import MCP_SCHEMA_V1, PLUGIN_SCHEMA_V1
    from ari_platform.host.facts import os_family

    (root / "plugin.json").write_text(json.dumps({
        "$schema": PLUGIN_SCHEMA_V1,
        "name": "example-plugin",
        "extensions": {"com.nousresearch.ari": {"servers": {"worker": {
            "app": {os_family(): {"presence": "executable", "location": str(app)}},
            "requires": {"app": True},
        }}}},
    }), encoding="utf-8")
    (root / "mcp.json").write_text(json.dumps({
        "$schema": MCP_SCHEMA_V1,
        "mcpServers": {"worker": {"type": "stdio", "command": "python"}},
    }), encoding="utf-8")


# ── _sanitize_plugin_name ─────────────────────────────────────────────────


class TestSanitizePluginName:
    """Reject path-traversal attempts while accepting valid names."""

    def test_valid_simple_name(self, tmp_path):
        target = _sanitize_plugin_name("my-plugin", tmp_path)
        assert target == (tmp_path / "my-plugin").resolve()


    def test_rejects_dot_dot(self, tmp_path):
        with pytest.raises(ValueError, match="must not contain"):
            _sanitize_plugin_name("../../etc/passwd", tmp_path)


    # ── allow_subdir=True ──


# ── _resolve_git_url ──────────────────────────────────────────────────────


# ── _resolve_subdir_within ──────────────────────────────────────────────────


# ── _resolve_git_executable ─────────────────────────────────────────────────


# ── _repo_name_from_url ──────────────────────────────────────────────────


# ── plugins_command dispatch ──────────────────────────────────────────────


# ── _read_manifest ────────────────────────────────────────────────────────


class TestReadManifest:
    """Manifest reading edge cases."""


    def test_missing_file_returns_empty(self, tmp_path):
        result = _read_manifest(tmp_path)
        assert result == {}

    def test_invalid_yaml_returns_empty_and_logs(self, tmp_path, caplog):
        (tmp_path / "plugin.yaml").write_text(": : : bad yaml [[[", encoding="utf-8")
        with caplog.at_level(logging.WARNING, logger="ari_cli.plugins_cmd"):
            result = _read_manifest(tmp_path)
        assert result == {}
        assert any("Failed to read plugin.yaml" in r.message for r in caplog.records)

    def test_empty_file_returns_empty(self, tmp_path):
        (tmp_path / "plugin.yaml").write_text("", encoding="utf-8")
        result = _read_manifest(tmp_path)
        assert result == {}


# ── cmd_install tests ─────────────────────────────────────────────────────────


# ── cmd_update tests ─────────────────────────────────────────────────────────


# ── cmd_remove tests ─────────────────────────────────────────────────────────


class TestCmdRemove:
    """Test the remove command."""


    @patch("ari_cli.plugins_cmd._sanitize_plugin_name")
    @patch("ari_cli.plugins_cmd._plugins_dir")
    def test_remove_plugin_not_found(self, mock_plugins_dir, mock_sanitize):
        from ari_cli.plugins_cmd import cmd_remove

        mock_plugins_dir_val = MagicMock()
        mock_plugins_dir_val.iterdir.return_value = []
        mock_plugins_dir.return_value = mock_plugins_dir_val
        mock_target = MagicMock()
        mock_target.exists.return_value = False
        mock_sanitize.return_value = mock_target

        with pytest.raises(SystemExit) as exc_info:
            cmd_remove("nonexistent-plugin")

        assert exc_info.value.code == 1

    def test_remove_plugin_core_deletes_read_only_git_tree(self, tmp_path):
        """Git leaves loose objects read-only: removal must clear that, not abort (#117179)."""
        from ari_cli.plugins_cmd import _remove_plugin_core

        target = tmp_path / "plugins" / "demo"
        obj_dir = target / ".git" / "objects" / "4b"
        obj_dir.mkdir(parents=True)
        obj = obj_dir / "825dc642cb6eb9a060e54bf8d69288fbee4904"
        obj.write_text("blob", encoding="utf-8")
        obj.chmod(0o444)
        obj_dir.chmod(0o555)

        _remove_plugin_core(target)

        assert not target.exists()


# ── cmd_list tests ─────────────────────────────────────────────────────────


# ── _copy_example_files tests ─────────────────────────────────────────────────


class TestPromptPluginEnvVars:
    """Tests for _prompt_plugin_env_vars."""


    def test_prompts_for_missing_var_rich_format(self):
        from ari_cli.plugins_cmd import _prompt_plugin_env_vars
        from unittest.mock import MagicMock, patch

        console = MagicMock()
        manifest = {
            "name": "langfuse_tracing",
            "requires_env": [
                {
                    "name": "LANGFUSE_PUBLIC_KEY",
                    "description": "Public key",
                    "url": "https://langfuse.com",
                    "secret": False,
                },
            ],
        }

        with patch("ari_cli.config.get_env_value", return_value=None), \
             patch("builtins.input", return_value="pk-lf-123"), \
             patch("ari_cli.config.save_env_value") as mock_save:
            _prompt_plugin_env_vars(manifest, console)

        mock_save.assert_called_once_with("LANGFUSE_PUBLIC_KEY", "pk-lf-123")
        # Should show url hint
        printed = " ".join(str(c) for c in console.print.call_args_list)
        assert "langfuse.com" in printed

    def test_secret_uses_masked_prompt(self):
        from ari_cli.plugins_cmd import _prompt_plugin_env_vars
        from unittest.mock import MagicMock, patch

        console = MagicMock()
        manifest = {
            "name": "test",
            "requires_env": [{"name": "SECRET_KEY", "secret": True}],
        }

        with patch("ari_cli.config.get_env_value", return_value=None), \
             patch("ari_cli.plugins_cmd.masked_secret_prompt", return_value="s3cret") as mock_prompt, \
             patch("ari_cli.config.save_env_value"):
            _prompt_plugin_env_vars(manifest, console)

        mock_prompt.assert_called_once()


# ── curses_radiolist ─────────────────────────────────────────────────────


class TestCursesRadiolist:
    """Test the curses_radiolist function."""

    def test_non_tty_returns_default(self):
        from ari_cli.curses_ui import curses_radiolist
        with patch("sys.stdin") as mock_stdin:
            mock_stdin.isatty.return_value = False
            result = curses_radiolist("Pick one", ["a", "b", "c"], selected=1)
            assert result == 1


# ── Provider discovery helpers ───────────────────────────────────────────


class TestProviderDiscovery:
    """Test provider plugin discovery and config helpers."""


    def test_save_context_engine(self, tmp_path, monkeypatch):
        """Saving a context engine persists to config.yaml."""
        monkeypatch.setenv("ARI_HOME", str(tmp_path))
        config_file = tmp_path / "config.yaml"
        config_file.write_text("context:\n  engine: compressor\n", encoding="utf-8")
        from ari_cli.plugins_cmd import _save_context_engine
        _save_context_engine("lcm")
        content = yaml.safe_load(config_file.read_text(encoding="utf-8"))
        assert content["context"]["engine"] == "lcm"


    def test_discover_context_engines_empty(self):
        """Discovery returns empty list when import fails."""
        with patch("plugins.context_engine.discover_context_engines",
                    side_effect=ImportError("no module")):
            from ari_cli.plugins_cmd import _discover_context_engines
            result = _discover_context_engines()
            assert result == []


# ── Auto-activation fix ──────────────────────────────────────────────────


# ── End-to-end subdirectory install ──────────────────────────────────────────


def test_portable_manifest_is_visible_to_plugin_cli(tmp_path):
    import json

    from ari_cli.agent_plugins import PLUGIN_SCHEMA_V1
    from ari_cli.plugins_cmd import _read_manifest_info

    plugin = tmp_path / "portable"
    plugin.mkdir()
    (plugin / "plugin.json").write_text(
        json.dumps(
            {
                "$schema": PLUGIN_SCHEMA_V1,
                "name": "portable.test",
                "version": "1.0.0",
                "description": "Portable test plugin",
            }
        )
    )

    assert _read_manifest_info(plugin, "") == (
        "portable.test",
        "1.0.0",
        "Portable test plugin",
        "portable.test",
    )


def test_toggle_plugin_toolset_rewrites_a_list_literal_string_platform_entry(tmp_path, monkeypatch):
    """``ari plugins enable`` must reach a platform whose ``platform_toolsets`` entry is the
    list-literal string an older ``ari config set`` stored, and re-save it as a real list —
    the runtime already reads that string as the user's selection (follow-up to #115866)."""

    from ari_cli import plugins_cmd

    monkeypatch.setenv("ARI_HOME", str(tmp_path))
    (tmp_path / "config.yaml").write_text(
        yaml.safe_dump({"platform_toolsets": {"cli": '["web", "terminal"]', "telegram": ["ari-telegram"]}}),
        encoding="utf-8")
    monkeypatch.setattr(plugins_cmd, "_get_plugin_toolset_key", lambda name: "my-plugin")

    plugins_cmd._toggle_plugin_toolset("my-plugin", enable=True)
    saved = yaml.safe_load((tmp_path / "config.yaml").read_text(encoding="utf-8"))["platform_toolsets"]
    assert saved["cli"] == ["web", "terminal", "my-plugin"]
    assert saved["telegram"] == ["ari-telegram", "my-plugin"]

    plugins_cmd._toggle_plugin_toolset("my-plugin", enable=False)
    saved = yaml.safe_load((tmp_path / "config.yaml").read_text(encoding="utf-8"))["platform_toolsets"]
    assert saved["cli"] == ["web", "terminal"]
