"""Regression tests for the Codex TTFB (first parsed stream event) watchdog.

The chatgpt.com/backend-api/codex endpoint has an intermittent failure mode
where it accepts the connection but never emits a single stream event. The
watchdog in ``interruptible_api_call`` kills such a connection at a short TTFB
cutoff (instead of waiting out the much longer wall-clock stale timeout) so the
retry loop can reconnect promptly. Once any stream event arrives, the TTFB
watchdog is satisfied and a separate idle watchdog handles streams that stop
emitting SSE events.

Parsed-event activity is recorded on the request-local watchdog state;
substantive model progress is recorded separately. For the implicit official
OpenAI Codex policy on large contexts, lifecycle frames satisfy TTFB without
arming the short post-progress idle budget. Small requests, explicit overrides,
and compatible backends retain their first-parsed-event semantics. Raw SSE
comments are outside this layer.
"""

from __future__ import annotations

import sys
import time
import types
from types import SimpleNamespace

import pytest

# Stub optional heavy imports so run_agent imports cleanly in isolation.
sys.modules.setdefault("fire", types.SimpleNamespace(Fire=lambda *a, **k: None))
sys.modules.setdefault("firecrawl", types.SimpleNamespace(Firecrawl=object))
sys.modules.setdefault("fal_client", types.SimpleNamespace())


def _make_codex_agent(
    tmp_path,
    monkeypatch,
    *,
    provider="openai-codex",
    base_url="https://chatgpt.com/backend-api/codex",
):
    monkeypatch.setenv("ARI_HOME", str(tmp_path))
    (tmp_path / ".env").write_text("", encoding="utf-8")
    (tmp_path / "config.yaml").write_text("{}\n", encoding="utf-8")
    # Every test here reasons about the built-in TTFB defaults; a developer shell override
    # must not leak in (tests that need an override setenv it after this).
    for name in ("ARI_CODEX_TTFB_TIMEOUT_SECONDS", "ARI_CODEX_TTFB_MAX_SECONDS",
                 "ARI_CODEX_TTFB_DISABLE_ABOVE_TOKENS", "ARI_CODEX_TTFB_STRICT"):
        monkeypatch.delenv(name, raising=False)
    from run_agent import AIAgent

    agent = AIAgent(
        model="gpt-5.5",
        provider=provider,
        api_key="sk-dummy",
        base_url=base_url,
        quiet_mode=True,
        skip_context_files=True,
        skip_memory=True,
        platform="cli",
    )
    # The watchdog is gated on the codex_responses api_mode; assert/force it so
    # the test is robust to detection-logic changes elsewhere.
    agent.api_mode = "codex_responses"
    monkeypatch.setattr(agent, "_emit_status", lambda *a, **k: None)
    # Keep the wall-clock stale timeout high so any early kill is unambiguously
    # the TTFB path, not the stale-call path.
    monkeypatch.setattr(
        agent, "_compute_non_stream_stale_timeout", lambda *a, **k: 60.0
    )
    return agent


def _shorten_implicit_idle_watchdog(monkeypatch, helpers, timeout=2.0):
    """Keep the resolver on its implicit branch while scaling time for tests."""
    monkeypatch.delenv("ARI_CODEX_EVENT_STALE_TIMEOUT_SECONDS", raising=False)
    original = helpers._resolve_nonstream_watchdogs

    def resolve(agent, api_kwargs):
        watchdogs = original(agent, api_kwargs)
        watchdogs.idle_timeout = timeout
        return watchdogs

    monkeypatch.setattr(helpers, "_resolve_nonstream_watchdogs", resolve)


def _install_codex_event_stream(agent, monkeypatch, event_factory, closes):
    client = SimpleNamespace(
        responses=SimpleNamespace(create=lambda **_kwargs: event_factory())
    )
    monkeypatch.setattr(
        agent, "_create_request_openai_client", lambda **_kwargs: client
    )
    monkeypatch.setattr(
        agent,
        "_abort_request_openai_client",
        lambda _client, reason=None: closes.append(reason),
    )
    monkeypatch.setattr(
        agent,
        "_close_request_openai_client",
        lambda _client, reason=None: closes.append(reason),
    )


def test_local_endpoint_ttfb_default_uses_local_stale_ceiling(tmp_path, monkeypatch):
    """#92302: a local Responses endpoint gets the local stale ceiling as its implicit
    no-event TTFB cutoff (the chat-completions siblings already grant local servers that
    prefill grace); hosted endpoints keep the 120s default."""
    from agent import chat_completion_helpers as h

    monkeypatch.setenv("ARI_LOCAL_STREAM_STALE_TIMEOUT", "600")
    local = _make_codex_agent(tmp_path, monkeypatch, provider="custom", base_url="http://127.0.0.1:11434/v1")
    hosted = _make_codex_agent(tmp_path, monkeypatch, provider="custom", base_url="https://api.example.com/v1")
    kwargs = {"model": "qwen3-27b", "input": "hi"}

    assert h._resolve_nonstream_watchdogs(local, kwargs).ttfb_timeout == 600.0
    assert h._resolve_nonstream_watchdogs(hosted, kwargs).ttfb_timeout == 120.0


def test_local_endpoint_ttfb_explicit_env_still_wins(tmp_path, monkeypatch):
    """An operator-set ARI_CODEX_TTFB_TIMEOUT_SECONDS is honoured verbatim on local endpoints."""
    from agent import chat_completion_helpers as h

    monkeypatch.setenv("ARI_LOCAL_STREAM_STALE_TIMEOUT", "600")
    local = _make_codex_agent(tmp_path, monkeypatch, provider="custom", base_url="http://127.0.0.1:11434/v1")
    monkeypatch.setenv("ARI_CODEX_TTFB_TIMEOUT_SECONDS", "45")

    assert h._resolve_nonstream_watchdogs(local, {"model": "qwen3-27b", "input": "hi"}).ttfb_timeout == 45.0


def test_ttfb_installs_and_retires_the_codex_request_token(tmp_path, monkeypatch):
    """The watchdog must publish a per-request token and clear it on the kill.

    ``run_codex_stream`` reads ``agent._active_codex_stream_request_token`` to
    tell whether it is still the owning attempt. Without an install here the
    whole retirement guard would be inert, and without the clear on kill a
    retired worker would keep normalizing partial deltas into a "completed"
    response.

    The worker also unwinds with its own local error after the force-close;
    that error must not replace the watchdog's retryable ``TimeoutError``.
    """
    from agent import chat_completion_helpers as h

    agent = _make_codex_agent(tmp_path, monkeypatch)
    monkeypatch.setenv("ARI_CODEX_TTFB_TIMEOUT_SECONDS", "1")

    closes: list = []
    seen = {"token_while_running": None}
    dummy_client = SimpleNamespace()
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **k: dummy_client)
    monkeypatch.setattr(
        agent,
        "_abort_request_openai_client",
        lambda c, reason=None: closes.append(reason),
    )
    monkeypatch.setattr(
        agent,
        "_close_request_openai_client",
        lambda c, reason=None: closes.append(reason),
    )

    def fake_stream(api_kwargs, client=None, on_first_delta=None):
        seen["token_while_running"] = getattr(
            agent, "_active_codex_stream_request_token", None
        )
        deadline = time.time() + 30
        while time.time() < deadline:
            if getattr(agent, "_active_codex_stream_request_token", None) is None:
                # Retired by the watchdog — mimic the transport unwinding.
                raise RuntimeError("retired worker stream ended without terminal")
            time.sleep(0.02)
        raise RuntimeError("test timed out waiting for retirement")

    monkeypatch.setattr(agent, "_run_codex_stream", fake_stream)

    with pytest.raises(TimeoutError) as excinfo:
        h.interruptible_api_call(agent, {"model": "gpt-5.5", "input": "hi"})

    assert seen["token_while_running"] is not None, (
        "interruptible_api_call must install a request token before the worker runs"
    )
    assert "TTFB" in str(excinfo.value)
    assert "retired worker" not in str(excinfo.value)
    assert "codex_ttfb_kill" in closes
    assert getattr(agent, "_active_codex_stream_request_token", None) is None






def test_ttfb_does_not_kill_when_events_flow(tmp_path, monkeypatch):
    """Once a stream event has arrived, a generation that runs past the TTFB
    cutoff is NOT killed by the watchdog — it completes normally."""
    from agent import chat_completion_helpers as h

    agent = _make_codex_agent(tmp_path, monkeypatch)
    monkeypatch.setenv("ARI_CODEX_TTFB_TIMEOUT_SECONDS", "0.4")

    closes: list = []
    dummy_client = SimpleNamespace()
    monkeypatch.setattr(agent, "_create_request_openai_client", lambda **k: dummy_client)
    monkeypatch.setattr(
        agent, "_abort_request_openai_client",
        lambda c, reason=None: closes.append(reason),
    )
    monkeypatch.setattr(
        agent, "_close_request_openai_client",
        lambda c, reason=None: closes.append(reason),
    )

    sentinel = SimpleNamespace(ok=True)

    def fake_stream(api_kwargs, client=None, on_first_delta=None):
        # A parsed event marks stream activity right away; then keep generating
        # past the 0.4s TTFB cutoff before returning a real response.
        from agent.responses_stream import _codex_watchdog_state_var

        now = time.time()
        state = _codex_watchdog_state_var.get()
        with state.lock:
            state.last_event_ts = now
        if on_first_delta:
            on_first_delta()
        time.sleep(0.9)
        return sentinel

    monkeypatch.setattr(agent, "_run_codex_stream", fake_stream)

    resp = h.interruptible_api_call(agent, {"model": "gpt-5.5", "input": "hi"})
    assert resp is sentinel
    assert "codex_ttfb_kill" not in closes


@pytest.mark.parametrize(
    "stale_timeout",
    [float("inf"), float("-inf"), float("nan")],
)
def test_wait_notice_omits_reconnect_when_all_deadlines_are_non_finite(
    stale_timeout,
):
    """A disabled watchdog must not be advertised as a future reconnect."""
    from agent import chat_completion_wait_notice as wn

    recovery = wn.codex_watchdog_deadline(
        stale_timeout=stale_timeout,
        ttfb_enabled=False,
        ttfb_timeout=float("nan"),
        last_event_ts=None,
        last_progress_ts=None,
        retry_started_ts=None,
        call_start=100.0,
        idle_enabled=False,
        idle_timeout=float("nan"),
        idle_requires_progress=False,
        elapsed=30.0,
    )

    assert recovery is None






def test_moa_heartbeat_survives_infinite_stale_timeout(monkeypatch):
    """A MoA silence notice must leave an unbounded healthy call running."""
    from agent import chat_completion_helpers as h

    notices: list[str] = []
    response = SimpleNamespace(ok=True)
    agent = SimpleNamespace(
        platform="desktop",
        api_mode="chat_completions",
        provider="moa",
        _consecutive_stale_streams=0,
        _interrupt_requested=False,
        _compute_non_stream_stale_timeout=lambda _kwargs: float("inf"),
        _touch_activity=lambda _message: None,
        _emit_wait_notice=notices.append,
    )

    now = [1000.0]
    monkeypatch.setattr(h.time, "time", lambda: now[0])

    class HeartbeatThread:
        """Keep the synthetic worker alive through the first silence notice."""

        def __init__(self, *, target, daemon):
            self._polls = 0
            self._target = target

        def start(self):
            pass

        def join(self, timeout=None):
            now[0] = round(now[0] + timeout, 1)

        def is_alive(self):
            self._polls += 1
            if self._polls == 201:
                self._target()
                return False
            return True

    monkeypatch.setattr(h.threading, "Thread", HeartbeatThread)
    monkeypatch.setattr(
        h,
        "_dispatch_nonstreaming_api_request",
        lambda *_args, **_kwargs: response,
    )

    result = h.interruptible_api_call(agent, {"model": "openai-xai-wide"})

    assert result is response
    assert len(notices) == 1
    assert "waiting on openai-xai-wide" in notices[0]
    assert "auto-reconnect" not in notices[0]


def test_wait_notice_formatting_error_does_not_abort_request(monkeypatch):
    """Status construction is fail-open even if its formatter breaks."""
    from agent import chat_completion_helpers as h

    response = SimpleNamespace(ok=True)
    agent = SimpleNamespace(
        platform="desktop",
        api_mode="chat_completions",
        provider="moa",
        _consecutive_stale_streams=0,
        _interrupt_requested=False,
        _compute_non_stream_stale_timeout=lambda _kwargs: float("inf"),
        _touch_activity=lambda _message: None,
        _emit_wait_notice=lambda _message: None,
    )

    now = [1000.0]
    monkeypatch.setattr(h.time, "time", lambda: now[0])

    class HeartbeatThread:
        def __init__(self, *, target, daemon):
            self._polls = 0
            self._target = target

        def start(self):
            pass

        def join(self, timeout=None):
            now[0] = round(now[0] + timeout, 1)

        def is_alive(self):
            self._polls += 1
            if self._polls == 201:
                self._target()
                return False
            return True

    monkeypatch.setattr(h.threading, "Thread", HeartbeatThread)
    monkeypatch.setattr(
        h,
        "_dispatch_nonstreaming_api_request",
        lambda *_args, **_kwargs: response,
    )
    from agent import chat_completion_wait_notice as wn

    monkeypatch.setattr(
        wn,
        "codex_watchdog_deadline",
        lambda **_kwargs: (_ for _ in ()).throw(ValueError("bad display state")),
    )

    result = h.interruptible_api_call(agent, {"model": "openai-xai-wide"})

    assert result is response










