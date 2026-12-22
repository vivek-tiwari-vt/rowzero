import asyncio
import importlib.util
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr

from app.config import Settings
from app.services.connectors import outside

SCRIPT = Path(__file__).resolve().parents[1] / "check_apps.py"
spec = importlib.util.spec_from_file_location("check_apps", SCRIPT)
check_apps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_apps)


@pytest.mark.parametrize("read_only", [False, True])
@pytest.mark.parametrize(
    ("accounts", "channel", "failed", "said"),
    [
        (0, "C123", True, "slack: 0 accounts, connect it again with the user ID demo"),
        (2, "C123", True, "slack: 2 accounts, keep one"),
        (0, "", False, "chat: not set, skipped"),
    ],
)
def test_an_app_that_is_set_up_without_one_account_is_a_failure(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture,
    read_only: bool,
    accounts: int,
    channel: str,
    failed: bool,
    said: str,
) -> None:
    item = {"id": "ca_1", "status": "ACTIVE", "toolkit": {"slug": "slack"}}
    far_end = httpx.MockTransport(lambda _: httpx.Response(200, json={"items": [item] * accounts}))
    start = outside.start
    monkeypatch.setattr(outside, "start", lambda settings, templates: start(settings, templates, far_end))
    settings = Settings(_env_file=None, composio_api_key=SecretStr("ck"), chat_channel=channel)
    checks = check_apps.Checks()
    asyncio.run(check_apps.composio(checks, settings, read_only))
    assert checks.failed is failed
    printed = capsys.readouterr().out
    assert said in printed or (read_only and not channel)
