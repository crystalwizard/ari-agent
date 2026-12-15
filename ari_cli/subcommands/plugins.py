"""``ari plugins`` subcommand parser."""

from __future__ import annotations

from typing import Callable

from ari_cli.subcommands._shared import add_json_flag


def build_plugins_parser(subparsers, *, cmd_plugins: Callable) -> None:
    """Attach the ``plugins`` subcommand to ``subparsers``."""
    plugins_parser = subparsers.add_parser(
        "plugins", help="Manage and validate plugins",
        description="Enable, disable, remove, or list native Ari plugins "
            "and portable Agent Plugins v1 packages. Outside plugins cannot be installed.")
    plugins_subparsers = plugins_parser.add_subparsers(dest="plugins_action")

    plugins_remove = plugins_subparsers.add_parser(
        "remove", aliases=["rm", "uninstall"], help="Remove an installed plugin")
    plugins_remove.add_argument("name", help="Plugin directory name to remove")

    plugins_list = plugins_subparsers.add_parser(
        "list", aliases=["ls"], help="List installed plugins")
    plugins_list.add_argument("--enabled", action="store_true", help="Show only enabled plugins")
    plugins_list.add_argument(
        "--user", action="store_true",
        help="Show only user-installed plugins (including git plugins)")
    plugins_list.add_argument("--no-bundled", action="store_true", help="Hide bundled plugins")
    plugins_list.add_argument(
        "--plain", action="store_true",
        help="Print compact plain-text output instead of a Rich table")
    add_json_flag(plugins_list, "Print machine-readable JSON")

    plugins_enable = plugins_subparsers.add_parser("enable", help="Enable a disabled plugin")
    plugins_enable.add_argument("name", help="Plugin name to enable")
    _enable_override_group = plugins_enable.add_mutually_exclusive_group()
    _enable_override_group.add_argument(
        "--allow-tool-override", action="store_true",
        help="Grant this plugin permission to replace built-in tools "
        "(e.g. shell_exec, write_file). Skips the confirmation prompt.")
    _enable_override_group.add_argument(
        "--no-allow-tool-override", action="store_true",
        help="Enable without granting built-in tool override (skip prompt).")

    plugins_disable = plugins_subparsers.add_parser(
        "disable", help="Disable a plugin without removing it")
    plugins_disable.add_argument("name", help="Plugin name to disable")

    plugins_capabilities = plugins_subparsers.add_parser(
        "capabilities", help="Show declared vs granted capabilities per plugin",
        description="Show each plugin's declared capabilities (from plugin.yaml) "
            "against what the user has granted. Capabilities are a consent "
            "and audit layer over host API surfaces — NOT a sandbox.")
    plugins_capabilities.add_argument(
        "name", nargs="?", default=None,
        help="Plugin id to inspect (omit to list all plugins with capabilities)")

    plugins_doctor = plugins_subparsers.add_parser(
        "doctor", help="Validate a plugin with the real runtime contracts")
    plugins_doctor.add_argument(
        "target", nargs="?", default=".",
        help="Plugin path or installed plugin id (default: current directory)")
    plugins_doctor.add_argument(
        "--ci", action="store_true", help="Exit non-zero when validation reports an error")

    plugins_compat = plugins_subparsers.add_parser(
        "compat",
        help="Show installed plugins that import paths removed by the Sep 2026 decomposition",
        description="Statically scans every enabled external plugin for imports of pre-decomposition "
            "module paths (see COMPAT_MANIFEST.md) and prints file:line, old path -> new path. "
            "Exits 1 when any plugin is affected. Plugins still affected on the removal date are "
            "not loaded (override: plugins.allow_deprecated_imports: true).")
    plugins_compat.add_argument("--json", action="store_true", help="Machine-readable output")
    plugins_compat.add_argument(
        "path", nargs="?", help="Scan one plugin directory instead of the installed set (for plugin authors)")

    plugins_show = plugins_subparsers.add_parser(
        "show", aliases=["info"], help="Show details for a single plugin (including emits/listens)")
    plugins_show.add_argument("name", help="Plugin name or key to show")

    plugins_parser.set_defaults(func=cmd_plugins)
