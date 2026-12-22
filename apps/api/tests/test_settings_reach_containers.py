"""A setting that .env.example offers but docker-compose.yml does not pass on would be ignored without a word."""

from pathlib import Path

from app.config import Settings

ROOT = Path(__file__).resolve().parents[3]


def test_every_setting_reaches_the_api_container_and_is_in_the_example() -> None:
    compose = (ROOT / "docker-compose.yml").read_text()
    api = compose[compose.index("\n  api:\n") : compose.index("\n  web:\n")]
    example = (ROOT / ".env.example").read_text()
    names = [name.upper() for name in Settings.model_fields]
    assert not [name for name in names if f"      {name}: " not in api]
    # The folder is a place inside the container, not a choice.
    assert [name for name in names if f"\n{name}=" not in example] == ["DATASETS_DIR"]
