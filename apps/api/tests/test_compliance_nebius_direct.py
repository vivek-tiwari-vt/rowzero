import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from app.config import NEBIUS_HOST_SUFFIXES, REPO_ROOT, Settings, validate_nebius_base_url

OFFICIAL = [
    "https://api.tokenfactory.nebius.com/v1",
    "https://api.tokenfactory.nebius.com/v1/",
    "https://API.TokenFactory.Nebius.com/v1",
    "https://inference.eu-north1.nebius.cloud/v1",
]
REJECTED = [
    "https://openrouter.ai/api/v1",
    "https://api.together.xyz/v1",
    "https://api.fireworks.ai/inference/v1",
    "https://llm-gateway.example.com/v1",
    "https://evilnebius.com/v1",
    "https://api.tokenfactory.nebius.com.evil.io/v1",
    "https://api.nebius.com@evil.io/v1",
    "https://evil.io/api.tokenfactory.nebius.com/v1",
    "http://api.tokenfactory.nebius.com/v1",
    "api.tokenfactory.nebius.com/v1",
    "",
]


def test_root_license_is_apache() -> None:
    text = (REPO_ROOT / "LICENSE").read_text(encoding="utf-8")
    assert "Apache License" in text
    assert "Version 2.0" in text


@pytest.mark.parametrize("url", OFFICIAL)
def test_official_nebius_hosts_are_accepted(url: str) -> None:
    assert validate_nebius_base_url(url) == url


@pytest.mark.parametrize("url", REJECTED)
def test_everything_else_is_rejected(url: str) -> None:
    with pytest.raises(ValueError, match="third-party LLM routers are not allowed"):
        validate_nebius_base_url(url)


@given(
    host=st.from_regex(
        r"[a-z0-9]([a-z0-9-]{0,20}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,20}[a-z0-9])?){1,3}", fullmatch=True
    )
)
def test_any_host_outside_nebius_is_rejected(host: str) -> None:
    if host.endswith(NEBIUS_HOST_SUFFIXES):
        return
    with pytest.raises(ValueError):
        validate_nebius_base_url(f"https://{host}/v1")


def test_settings_refuse_a_router_base_url() -> None:
    with pytest.raises(ValidationError, match="third-party LLM routers are not allowed"):
        Settings(_env_file=None, nebius_base_url="https://openrouter.ai/api/v1")


def test_default_settings_point_at_token_factory() -> None:
    assert Settings(_env_file=None).nebius_base_url == "https://api.tokenfactory.nebius.com/v1"
