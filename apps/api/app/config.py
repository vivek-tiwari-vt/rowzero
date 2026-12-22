from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[1].parent.parent
NEBIUS_HOST_SUFFIXES = (".nebius.com", ".nebius.cloud")


def validate_nebius_base_url(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host.endswith(NEBIUS_HOST_SUFFIXES):
        raise ValueError(
            f"NEBIUS_BASE_URL must be an https URL on a nebius.com or nebius.cloud host, got {url!r}. "
            "Call Nebius Token Factory directly; third-party LLM routers are not allowed."
        )
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    nebius_api_key: str = ""
    nebius_base_url: str = "https://api.tokenfactory.nebius.com/v1"
    database_url: str = "postgresql+asyncpg://rowzero:rowzero@localhost:5433/rowzero"
    datasets_dir: Path = REPO_ROOT / "datasets"
    pii_hash_secret: str = "rowzero-local-dev"
    nebius_fast_model_id: str = ""
    nebius_reasoning_model_id: str = ""
    gpu_worker_url: str = "http://localhost:8090"
    gpu_worker_fallback_url: str = ""
    gpu_timeout_s: float = 3.0
    rate_limit_scores_per_15m: int = 300
    rate_limit_forensics_per_15m: int = 30
    rate_limit_auth_per_15m: int = 20
    allow_external_db_uri: bool = False
    auto_start_ceiling_usd: float = 500.0
    nebius_project_id: str = ""
    trusted_proxy_hops: int = 0
    heartbeat_s: float = 60.0
    cors_origins: str = "http://localhost:3000"
    worker_hourly_usd: float = 0.0
    api_hourly_usd: float = 0.0
    llm_input_usd_per_mtok: float = 0.0
    llm_output_usd_per_mtok: float = 0.0

    _direct_nebius = field_validator("nebius_base_url")(validate_nebius_base_url)


@lru_cache
def get_settings() -> Settings:
    return Settings()
