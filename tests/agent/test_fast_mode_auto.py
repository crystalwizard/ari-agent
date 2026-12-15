"""Bounded /fast auto|cold windows and the shared route-aware gate."""

from types import SimpleNamespace

from agent import fast_mode


def _agent(**kw):
    base = dict(
        service_tier="auto",
        model="gpt-5.4",
        provider="openai",
        base_url="https://api.openai.com/v1",
        api_mode="chat_completions",
        request_overrides={"extra_body": {"keep": 1}},
        fast_auto_seconds=60,
    )
    base.update(kw)
    return SimpleNamespace(**base)


def test_fast_auto_and_cold_parse_and_slash_command(monkeypatch):
    import ari_cli.config as config_mod

    if not hasattr(config_mod, "save_env_value_secure"):
        config_mod.save_env_value_secure = lambda key, value: {"success": True}
    import cli as cli_mod
    from gateway.run import GatewayRunner
    from ari_cli.commands import COMMAND_REGISTRY
    from ari_cli.config import DEFAULT_CONFIG

    # config parsing: CLI, gateway, TUI all accept auto/cold; default stays off
    for raw, expected in (("auto", "auto"), ("COLD", "cold"), ("fast", "priority"), ("", None), ("bogus", None)):
        assert cli_mod._parse_service_tier_config(raw) == expected
        monkeypatch.setattr(
            "gateway.run._load_gateway_config", lambda: {"agent": {"service_tier": raw}}
        )
        assert GatewayRunner._load_service_tier() == expected
    assert DEFAULT_CONFIG["agent"]["service_tier"] == ""
    assert DEFAULT_CONFIG["agent"]["fast_auto_seconds"] == 60

    # /fast auto — session-scoped, agent rebuilt, status reports the mode
    fast_cmd = next(c for c in COMMAND_REGISTRY if c.name == "fast")
    assert {"auto", "cold"} <= set(fast_cmd.subcommands)
    printed = []
    monkeypatch.setattr(cli_mod, "_cprint", lambda *a, **k: printed.append(" ".join(map(str, a))))
    monkeypatch.setattr(cli_mod, "save_config_value", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no config write")))
    stub = SimpleNamespace(
        service_tier=None, model="gpt-5.4", agent=object(), _fast_command_available=lambda: True
    )
    cli_mod.AriCLI._handle_fast_command(stub, "/fast auto")
    assert stub.service_tier == "auto"
    assert stub.agent is None
    cli_mod.AriCLI._handle_fast_command(stub, "/fast status")
    assert any("auto" in line for line in printed)
    cli_mod.AriCLI._handle_fast_command(stub, "/fast cold")
    assert stub.service_tier == "cold"

    # auto/cold do NOT pin a static override into the turn route
    route_stub = SimpleNamespace(
        model="gpt-5.4", api_key="k", base_url="https://api.openai.com/v1", provider="openai",
        api_mode="chat_completions", acp_command=None, acp_args=[], _credential_pool=None,
        service_tier="auto",
    )
    assert cli_mod.AriCLI._resolve_turn_agent_config(route_stub, "hi")["request_overrides"] is None
    route_stub.service_tier = "priority"
    assert cli_mod.AriCLI._resolve_turn_agent_config(route_stub, "hi")["request_overrides"] == {
        "service_tier": "priority"
    }
    route_stub.base_url = "https://openrouter.ai/api/v1"
    route_stub.provider = "openrouter"
    assert cli_mod.AriCLI._resolve_turn_agent_config(route_stub, "hi")["request_overrides"] is None
