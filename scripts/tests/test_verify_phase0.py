import importlib.util
import os
import string
import sys
import tempfile
import types
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

SCRIPT = Path(__file__).resolve().parents[1] / "verify_phase0.py"
spec = importlib.util.spec_from_file_location("verify_phase0", SCRIPT)
verify_phase0 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify_phase0)

KEYS = ("RZ_INLINE", "RZ_HASH", "RZ_QUOTED", "RZ_SINGLE", "RZ_EXISTING", "RZ_EMPTY")
VALUE_CHARS = "".join(c for c in string.printable if c not in string.whitespace + "\"'")


@pytest.fixture
def clean_env(monkeypatch):
    for key in KEYS:
        monkeypatch.delenv(key, raising=False)
    return monkeypatch


def test_dotenv_parses_values_and_comments(tmp_path, clean_env):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# a comment line\n"
        "\n"
        "not a key value line\n"
        "RZ_INLINE=auto            # trailing explanation\n"
        "RZ_HASH=abc#def\n"
        'RZ_QUOTED="hello world"\n'
        "RZ_SINGLE='x'\n"
        "RZ_EMPTY=\n",
        encoding="utf-8",
    )
    verify_phase0.load_dotenv_simple(env_file)
    assert os.environ["RZ_INLINE"] == "auto"
    assert os.environ["RZ_HASH"] == "abc#def"
    assert os.environ["RZ_QUOTED"] == "hello world"
    assert os.environ["RZ_SINGLE"] == "x"
    assert os.environ["RZ_EMPTY"] == ""


def test_dotenv_keeps_existing_env_var(tmp_path, clean_env):
    clean_env.setenv("RZ_EXISTING", "from-shell")
    env_file = tmp_path / ".env"
    env_file.write_text("RZ_EXISTING=from-file\n", encoding="utf-8")
    verify_phase0.load_dotenv_simple(env_file)
    assert os.environ["RZ_EXISTING"] == "from-shell"


def test_dotenv_missing_file_is_a_no_op(tmp_path):
    verify_phase0.load_dotenv_simple(tmp_path / "absent.env")


@given(
    key=st.from_regex(r"[A-Z_]{1,12}", fullmatch=True),
    value=st.text(alphabet=VALUE_CHARS, min_size=1, max_size=40),
)
def test_dotenv_round_trips_any_unquoted_value(key, value):
    name = f"RZPROP_{key}"
    os.environ.pop(name, None)
    with tempfile.TemporaryDirectory() as folder:
        env_file = Path(folder) / ".env"
        env_file.write_text(f"{name}={value}   # note\n", encoding="utf-8")
        try:
            verify_phase0.load_dotenv_simple(env_file)
            assert os.environ[name] == value
        finally:
            os.environ.pop(name, None)


@pytest.mark.parametrize(
    "served",
    ["nvidia/Nemotron-3.5-Super-VL", "nvidia/nemotron-3_5-super-vl", "NVIDIA/Nemotron_3.5_Super_VL"],
)
def test_slug_match_ignores_case_and_punctuation(served):
    assert verify_phase0.normalize_slug(served) == verify_phase0.normalize_slug(verify_phase0.REASONING_SLUG)


def test_slug_match_distinguishes_models():
    assert verify_phase0.normalize_slug("nvidia/Nemotron-3_5-Lightning") != verify_phase0.normalize_slug(
        verify_phase0.REASONING_SLUG
    )


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://api.tokenfactory.nebius.com/v1", True),
        ("https://openrouter.ai/api/v1", False),
        ("https://api.together.xyz/v1", False),
        ("https://api.openai.com/v1", False),
        ("https://nebius.com.evil.example/v1", False),
        ("", False),
    ],
)
def test_check_nebius_url(url, expected):
    assert verify_phase0.check_nebius_url(url) is expected


def test_sdm_signature_drift_fails_the_audit(monkeypatch, capsys):
    class Model:
        def __init__(self, device=None):
            pass

        def fit(self):
            pass

        def predict(self):
            pass

    fake = types.ModuleType("sdm")
    fake.models = types.SimpleNamespace(KumoTabular=Model, KumoLabsTLP=Model)
    fake.infer_stypes = lambda df: {}
    fake.TableTensor = types.SimpleNamespace(from_pandas=lambda df: df)
    monkeypatch.setitem(sys.modules, "sdm", fake)

    assert verify_phase0.check_sdm_signatures() is False
    out = capsys.readouterr().out
    assert "`task`" in out and "clear is missing" in out
    assert "KumoTabular.fit has no `generator` parameter" in out
    assert "KumoLabsTLP._forward is missing" in out


@pytest.mark.parametrize(
    "url",
    [
        "https://evilnebius.com/v1",
        "https://api.tokenfactory.nebius.com.evil.io/v1",
        "https://api.nebius.com@evil.io/v1",
        "https://openrouter.ai/api/v1",
    ],
)
def test_lookalike_hosts_fail_the_url_check(url):
    assert verify_phase0.check_nebius_url(url) is False
