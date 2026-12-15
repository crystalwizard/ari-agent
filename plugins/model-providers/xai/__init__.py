"""xAI (Grok) provider profile."""

from ari_cli import __version__ as _ARI_VERSION
from providers import register_provider
from providers.base import ProviderProfile

xai = ProviderProfile(
    name="xai", aliases=("grok", "x-ai", "x.ai"), api_mode="codex_responses", env_vars=("XAI_API_KEY",),
    base_url="https://api.x.ai/v1", auth_type="api_key",
    default_headers={"User-Agent": f"Ari-Agent/{_ARI_VERSION}"},
)

register_provider(xai)
