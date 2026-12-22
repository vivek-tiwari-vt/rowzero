import httpx
import pytest
from cryptography.fernet import Fernet

from app.services.own_ai import hub
from app.services.workspaces import NotFound, Rejected

TOKEN = "hf_secret_value"
EU = "eu-north1"


def item(**over) -> dict:
    return {
        "id": "Qwen/Qwen3-4B",
        "safetensors": {"total": 4_020_000_000, "totalFileSize": 8_100_000_000},
        "gated": False,
        "private": False,
        "cardData": {"license": "apache-2.0"},
        "config": {"architectures": ["Qwen3ForCausalLM"], "model_type": "qwen3"},
        "downloads": 5,
        "tags": ["safetensors"],
        "sha": "abc",
    } | over


def client(handler, token=TOKEN, clock=lambda: 0.0) -> hub.HubClient:
    return hub.HubClient(httpx.AsyncClient(transport=httpx.MockTransport(handler)), token, clock)


def answer(body, status=200):
    return lambda request: httpx.Response(status, json=body)


def config(architecture="Qwen3ForCausalLM", family="qwen3", **more) -> dict:
    return {"config": {"architectures": [architecture], "model_type": family} | more}


@pytest.mark.parametrize(
    ("over", "fit", "reasons"),
    [
        ({}, "ready", []),
        (config(family="newthing"), "untried", ["family_not_listed"]),
        (config(auto_map={"a": "b"}), "ready", []),
        (config(family="x", auto_map={"a": "b"}), "cannot", ["needs_author_code", "family_not_listed"]),
        (config("Qwen3ForConditionalGeneration"), "cannot", ["not_a_text_model"]),
        (config(quantization_config={"bits": 4}), "cannot", ["already_compressed"]),
        ({"safetensors": None, "tags": []}, "cannot", ["no_safetensors"]),
        ({"safetensors": None}, "cannot", ["size_unknown"]),
        ({"safetensors": {"total": 10**12}}, "cannot", ["too_large"]),
        ({"gated": "manual"}, "needs_account", ["gated"]),
        ({"private": True}, "needs_account", ["private"]),
        ({"tags": ["safetensors", "gguf"]}, "cannot", ["already_compressed"]),
    ],
)
async def test_can_it_be_used(over, fit, reasons):
    model = hub.judge_model(await client(answer(item(**over))).read_model("Qwen/Qwen3-4B"), EU)
    assert (model.fit, model.reasons) == (fit, reasons)


@pytest.mark.parametrize(
    ("licence", "use"),
    [
        ("apache-2.0", "open"),
        ("openmdw-1.1", "open"),
        ("cc-by-nc-4.0", "not_for_business"),
        ("cc-by-nc-sa-4.0", "not_for_business"),
        ("llama3.1", "read_first"),
        ("mit-ish", "read_first"),
        (None, "read_first"),
    ],
)
def test_licences(licence, use):
    assert hub.licence_use(licence) == use


async def test_search_asks_for_what_it_reads_and_keeps_answers_ten_minutes():
    asked, now = [], [0.0]

    def handler(request):
        asked.append(request)
        other = item(cardData={"license": "other", "license_name": "nvidia-open"}, usedStorage=7)
        return httpx.Response(200, json=[item(), other])

    reader = client(handler, clock=lambda: now[0])
    first, second = await reader.search_models("qwen & co")
    assert (first.file_bytes, second.licence) == (8_100_000_000, "nvidia-open")
    url = asked[0].url
    assert (url.host, url.scheme, url.params["search"]) == ("huggingface.co", "https", "qwen & co")
    assert "safetensors" in url.params.get_list("expand[]")
    assert asked[0].headers["authorization"] == f"Bearer {TOKEN}"
    now[0] = 599
    await reader.search_models("qwen & co")
    assert len(asked) == 1
    now[0] = 601
    await reader.search_models("qwen & co")
    assert len(asked) == 2


@pytest.mark.parametrize("name", ["gpt2", "a/b/c", "a/..", "a/b?x=1", "../etc", "a/b\n"])
async def test_bad_names_never_leave(name):
    def handler(request):
        raise AssertionError("asked")

    with pytest.raises(Rejected):
        await client(handler).read_model(name)


async def test_failures_do_not_carry_the_token():
    def broken(request):
        raise httpx.ConnectError(f"failed {request.headers['authorization']}", request=request)

    def away(request):
        return httpx.Response(302, headers={"location": "https://evil.example/x"})

    def huge(request):
        return httpx.Response(200, content=b"[" + b" " * hub.MAX_BYTES + b"]")

    def garbled(request):
        return httpx.Response(200, content=b'"\xff"')

    for handler, kind in (
        (garbled, Rejected),
        (broken, Rejected),
        (away, Rejected),
        (huge, Rejected),
        (answer({}, 500), Rejected),
        (answer({}, 404), NotFound),
    ):
        reader = client(handler)
        with pytest.raises(kind) as raised:
            await reader.read_model("a/b")
        shown = f"{raised.value}{raised.value!r}{reader!r}"
        assert TOKEN not in shown and raised.value.__cause__ is None
        assert raised.value.__context__ is None or raised.value.__suppress_context__
    pasted = TOKEN + "\u201d"
    for call in (client(answer({}), pasted).read_model("a/b"), client(answer({})).whoami(pasted)):
        with pytest.raises(Rejected) as raised:
            await call
        assert TOKEN not in f"{raised.value!r}" and raised.value.__context__ is None


async def test_a_move_on_the_same_host_is_followed():
    def handler(request):
        if request.url.path.endswith("old/name"):
            return httpx.Response(307, headers={"location": "/api/models/Qwen/Qwen3-4B"})
        return httpx.Response(200, json=item())

    assert (await client(handler).read_model("old/name")).name == "Qwen/Qwen3-4B"


NAMES = ["Refund_not_showing_up", "card_arrival", "why?"]


def dataset(asked: list, total: int = 900):
    """Rows of one class sit together, as they do in real datasets."""

    def handler(request):
        asked.append(request.url)
        path, params = request.url.path, request.url.params
        if path == "/splits":
            splits = [{"config": "default", "split": s} for s in ("test", "train")]
            return httpx.Response(200, json={"splits": splits})
        if path.startswith("/api/datasets/"):
            return httpx.Response(200, json={"downloads": 9, "cardData": {"license": ["cc-by-4.0"]}})
        start, length = int(params["offset"]), int(params["length"])
        features = [
            {"name": "text", "type": {"dtype": "string", "_type": "Value"}},
            {"name": "label", "type": {"names": NAMES, "_type": "ClassLabel"}},
        ]
        rows = [
            {"row": {"text": f"message {i}", "label": i * 3 // total}}
            for i in range(start, min(start + length, total))
        ]
        return httpx.Response(200, json={"features": features, "rows": rows, "num_rows_total": total})

    return handler


async def test_reading_a_dataset():
    asked = []
    found = await client(dataset(asked)).read_dataset("PolyAI/banking77")
    assert (found.rows, found.columns, found.licence) == (900, ["text", "label"], "cc-by-4.0")
    assert found.sample[0] == {"text": "message 0", "label": "refund not showing up"}
    assert asked[-1].params["split"] == "train"


@pytest.mark.parametrize(
    ("wanted", "total"),
    [(21, 900), (60, 900), (101, 900), (300, 900), (50, 51), (21, 24), (29, 31), (301, 305), (2000, 2001)],
)
async def test_rows_are_spread_without_repeats(wanted, total):
    pairs = await client(dataset([], total)).dataset_rows("a/b", "text", "label", [], wanted)
    numbers = [int(question.split()[1]) for question, _ in pairs]
    assert len(set(numbers)) == len(numbers) == wanted
    assert max(numbers) >= total - total // 20 - 3
    assert {answer for _, answer in pairs} == {"refund not showing up", "card arrival", "why"}


async def test_a_small_dataset_is_read_whole():
    assert len(await client(dataset([], total=25)).dataset_rows("a/b", "text", "label", [], 300)) == 25
    assert len(await client(dataset([], total=250)).dataset_rows("a/b", "text", "label", [], 2000)) == 250


@pytest.mark.parametrize(
    ("over", "licence"),
    [
        ({"cardData": {"license": ["cc-by-4.0", "cc-by-nc-4.0"]}}, "cc-by-nc-4.0"),
        ({"cardData": {"license": ["cc-by-nc-4.0", "mit"]}}, "cc-by-nc-4.0"),
        ({"cardData": {"license": ["llama3", "cc-by-nc-4.0"]}}, "cc-by-nc-4.0"),
        ({"cardData": {}, "tags": ["license:mit", "license:cc-by-nc-4.0"]}, "cc-by-nc-4.0"),
        ({"cardData": {"license": ["mit", "llama3"]}}, "llama3"),
    ],
)
async def test_the_strictest_licence_counts(over, licence):
    assert (await client(answer(item(**over))).read_model("a/b")).licence == licence


async def test_only_so_many_answers_are_kept():
    reader = client(answer([item()]))
    for i in range(hub.KEPT_ANSWERS + 20):
        await reader.search_models(f"text {i}")
    assert len(reader._kept) == hub.KEPT_ANSWERS
    large = client(answer([item(padding="x" * 1_900_000)]))
    for i in range(10):
        await large.search_models(f"text {i}")
    assert sum(size for _, size, _ in large._kept.values()) <= hub.KEPT_BYTES


async def test_only_the_chosen_answers_are_asked_for():
    asked = []
    reader = client(dataset(asked))
    await reader.dataset_rows("a/b", "text", "label", ["why", "card arrival"], 20)
    assert asked[-1].path == "/filter" and asked[-1].params["where"] == '"label"=2 OR "label"=1'
    await client(dataset(asked)).dataset_rows("a/b", "label", "text", ["it's ') OR 1=1"], 20)
    assert asked[-1].params["where"] == """"text"='it''s '') OR 1=1'"""
    with pytest.raises(Rejected):
        await reader.dataset_rows("a/b", "text", "label", ["nonsense"], 20)
    with pytest.raises(Rejected):
        await reader.dataset_rows("a/b", "text", 'no" column', [], 20)


async def test_whoami_and_the_sealed_token():
    assert await client(answer({"name": "vee"}), token=None).whoami(TOKEN) == "vee"
    key = Fernet.generate_key().decode()
    sealed = hub.seal_token(TOKEN, key)
    assert TOKEN not in sealed and hub.open_token(sealed, key) == TOKEN
    for bad_key in (Fernet.generate_key().decode(), "short"):
        with pytest.raises(Rejected):
            hub.open_token(sealed, bad_key)
