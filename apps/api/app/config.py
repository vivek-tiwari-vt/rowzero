from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator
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
    bundled_demo_sorter: bool = False
    pii_hash_secret: str = "rowzero-local-dev"
    nebius_fast_model_id: str = ""
    nebius_reasoning_model_id: str = ""
    gpu_worker_url: str = "http://localhost:8090"
    gpu_worker_fallback_url: str = ""
    worker_token: SecretStr = SecretStr("")
    # Long, as there is no other worker to turn to by default; 3 is enough with a fallback worker.
    gpu_timeout_s: float = 15.0
    rate_limit_scores_per_15m: int = 300
    rate_limit_forensics_per_15m: int = 30
    rate_limit_auth_per_15m: int = 20
    new_businesses_per_day: int = 30
    allow_external_db_uri: bool = False
    auto_start_ceiling_usd: float = 500.0
    trusted_proxy_hops: int = 0
    public_demo_mode: bool = True
    heartbeat_s: float = 60.0
    cors_origins: str = "http://localhost:3000"
    worker_hourly_usd: float = 0.0
    api_hourly_usd: float = 0.0
    llm_input_usd_per_mtok: float = 0.0
    llm_output_usd_per_mtok: float = 0.0
    nebius_project_id: str = ""
    nebius_region: str = ""
    nebius_installation: str = Field("", pattern="^[a-z0-9]{0,12}$")
    nebius_service_account_id: str = ""
    nebius_public_key_id: str = ""
    nebius_private_key_path: str = ""
    nebius_iam_token: SecretStr = SecretStr("")
    nebius_bucket_id: str = ""
    nebius_bucket_name: str = ""
    nebius_s3_key_id: str = ""
    nebius_s3_secret: SecretStr = SecretStr("")
    gpu_spend_limit_usd: float = 0.0
    token_spend_limit_usd_per_day: float = 2.0
    llm_spend_limit_usd_per_day: float = 1.0
    arena_spend_limit_usd_per_day: float = 0.25
    secrets_key: SecretStr = SecretStr("")
    composio_api_key: SecretStr = SecretStr("")
    order_sheet_id: str = ""
    todo_repo: str = Field("", pattern=r"^([\w.-]+/[\w.-]+)?$")
    calendar_id: str = ""
    chat_channel: str = ""
    outside_sends_per_hour: int = 20
    outside_sends_per_day: int = 75
    tavily_api_key: SecretStr = SecretStr("")
    nebius_tracing_key: SecretStr = SecretStr("")

    _direct_nebius = field_validator("nebius_base_url")(validate_nebius_base_url)

    @property
    def nebius_missing(self) -> list[str]:
        """Names, never values, of the settings still needed before anything can be rented."""
        needed = (
            "nebius_project_id",
            "nebius_region",
            "nebius_installation",
            "nebius_bucket_id",
            "nebius_bucket_name",
            "nebius_s3_key_id",
            "nebius_s3_secret",
        )
        missing = [name.upper() for name in needed if not getattr(self, name)]
        key_pair = (self.nebius_service_account_id, self.nebius_public_key_id, self.nebius_private_key_path)
        if not self.nebius_iam_token and not all(key_pair):
            missing.append(
                "NEBIUS_IAM_TOKEN, or NEBIUS_SERVICE_ACCOUNT_ID with NEBIUS_PUBLIC_KEY_ID and "
                "NEBIUS_PRIVATE_KEY_PATH"
            )
        return missing

    @property
    def is_nebius_connected(self) -> bool:
        return not self.nebius_missing


@lru_cache
def get_settings() -> Settings:
    return Settings()
