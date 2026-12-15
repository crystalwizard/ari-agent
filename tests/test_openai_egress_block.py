"""OpenAI, Codex and ChatGPT hosts must never resolve inside the harness (owner decision, 2026-12-03)."""

import socket

import pytest

import ari_bootstrap


@pytest.mark.parametrize("host", [
    "api.openai.com", "openai.com", "API.OpenAI.com.", "chatgpt.com", "auth.openai.com",
    "files.oaiusercontent.com", "cdn.oaistatic.com", b"api.openai.com",
])
def test_blocked_hosts_do_not_resolve(host):
    ari_bootstrap.install_openai_egress_block()
    with pytest.raises(socket.gaierror):
        socket.getaddrinfo(host, 443)


@pytest.mark.parametrize("host", ["notopenai.com", "openai.com.evil.example", "api.venice.ai", "chatgpt.company"])
def test_lookalike_hosts_are_not_matched(host):
    assert ari_bootstrap.is_blocked_host(host) is False


def test_other_hosts_still_resolve():
    ari_bootstrap.install_openai_egress_block()
    assert socket.getaddrinfo("localhost", 80)


def test_install_is_idempotent():
    ari_bootstrap.install_openai_egress_block()
    first = socket.getaddrinfo
    ari_bootstrap.install_openai_egress_block()
    assert socket.getaddrinfo is first
