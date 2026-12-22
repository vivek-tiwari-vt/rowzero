"""Reads Hugging Face, and says whether a model can be used here (spec 9.4)."""

import asyncio
import json
import math
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.schemas.own_ai import HUB_NAME, Fit, FitReason, HubDataset, HubModel, LicenceUse
from app.services.own_ai.prices import gpus_for
from app.services.workspaces import NotFound, Rejected

HUB = "https://huggingface.co"
ROWS = "https://datasets-server.huggingface.co"
SECONDS = 10
KEPT_SECONDS = 600
MAX_BYTES = 2_000_000
KEPT_ANSWERS = 100
KEPT_BYTES = 10_000_000
PAGE = 100
SPREAD_PAGES = 20
EXPAND = ["safetensors", "gated", "private", "cardData", "config", "downloads", "tags", "usedStorage", "sha"]
FAMILIES = frozenset(
    "llama qwen2 qwen3 mistral gemma2 gemma3_text phi3 smollm3 nemotron_h olmo2 granite".split()
)
SUGGESTED = frozenset(
    {
        "HuggingFaceTB/SmolLM2-360M-Instruct",
        "Qwen/Qwen3-1.7B",
        "Qwen/Qwen3-4B",
        "nvidia/Llama-3.1-Nemotron-Nano-8B-v1",
    }
)
OPEN_LICENCES = frozenset("apache-2.0 mit bsd bsd-2-clause bsd-3-clause openmdw-1.1".split())
COMPRESSED_TAGS = frozenset({"gguf", "gptq", "awq"})
STRICTNESS: tuple[LicenceUse, ...] = ("open", "read_first", "not_for_business")


@dataclass(frozen=True)
class ModelFacts:
    """What Hugging Face says about one model."""

    name: str
    weights: int | None
    file_bytes: int | None
    has_safetensors: bool
    gated: bool
    private: bool
    licence: str | None
    architectures: tuple[str, ...]
    family: str | None
    needs_author_code: bool
    is_compressed: bool
    downloads: int
    sha: str | None


def licence_use(licence: str | None) -> LicenceUse:
    name = (licence or "").lower()
    if "-nc" in name or "noncommercial" in name or "non-commercial" in name:
        return "not_for_business"
    return "open" if name in OPEN_LICENCES else "read_first"


def judge_model(facts: ModelFacts, region: str) -> HubModel:
    """Whether the model can be trained and served in this region, and why not."""
    listed = facts.family in FAMILIES
    fitting = gpus_for(facts.weights, region) if facts.weights else []
    cannot: list[FitReason] = []
    if facts.needs_author_code and not listed:
        cannot.append("needs_author_code")
    if not any(name.endswith("ForCausalLM") for name in facts.architectures):
        cannot.append("not_a_text_model")
    if facts.is_compressed:
        cannot.append("already_compressed")
    if not facts.has_safetensors:
        cannot.append("no_safetensors")
    elif not facts.weights:
        cannot.append("size_unknown")
    if facts.weights and not fitting:
        cannot.append("too_large")
    account: list[FitReason] = [why for why, so in (("private", facts.private), ("gated", facts.gated)) if so]
    unlisted: list[FitReason] = [] if listed else ["family_not_listed"]
    fit: Fit = "cannot" if cannot else "needs_account" if account else "untried" if unlisted else "ready"
    return HubModel(
        name=facts.name,
        weights=facts.weights,
        file_bytes=facts.file_bytes,
        family=facts.family,
        licence=facts.licence,
        licence_use=licence_use(facts.licence),
        downloads=facts.downloads,
        fit=fit,
        reasons=cannot + account + unlisted,
        smallest_gpu=fitting[0].name if fitting else None,
        is_suggested=facts.name in SUGGESTED,
    )


def _licence(item: dict[str, Any]) -> str | None:
    """The licence of a model or dataset; when it names several, the strictest one."""
    card = item.get("cardData") or {}
    named = card.get("license") or [
        tag.removeprefix("license:") for tag in item.get("tags") or [] if tag.startswith("license:")
    ]
    if isinstance(named, str):
        named = [named]
    other = card.get("license_name")
    named = [other or one if one == "other" else one for one in named]
    return max(named, key=lambda one: STRICTNESS.index(licence_use(one)), default=other)


def _model_facts(item: dict[str, Any]) -> ModelFacts:
    config = item.get("config") or {}
    safetensors = item.get("safetensors") or {}
    tags = set(item.get("tags") or [])
    return ModelFacts(
        name=item["id"],
        weights=safetensors.get("total"),
        file_bytes=safetensors.get("totalFileSize") or item.get("usedStorage"),
        has_safetensors=bool(safetensors) or "safetensors" in tags,
        gated=item.get("gated") not in (None, False),
        private=bool(item.get("private")),
        licence=_licence(item),
        architectures=tuple(config.get("architectures") or ()),
        family=config.get("model_type"),
        needs_author_code=bool(config.get("auto_map")),
        is_compressed=bool(config.get("quantization_config")) or bool(tags & COMPRESSED_TAGS),
        downloads=item.get("downloads") or 0,
        sha=item.get("sha"),
    )


def _check_name(name: str) -> str:
    if not re.fullmatch(HUB_NAME, name):
        raise Rejected("A Hugging Face name looks like owner/name.")
    return name


def _plain_name(label: str) -> str:
    """A class name as words: "Refund_not_showing_up" is "refund not showing up"."""
    return " ".join(label.replace("_", " ").replace("?", " ").split()).lower()


def _classes(features: list[dict[str, Any]]) -> dict[str, list[str] | None]:
    """Column name to its class names, None for a column that holds its values itself."""
    return {
        f["name"]: f["type"]["names"]
        if isinstance(f.get("type"), dict) and f["type"].get("_type") == "ClassLabel"
        else None
        for f in features
    }


def _cell(value: Any, names: list[str] | None) -> str:
    if names is not None:
        known = isinstance(value, int) and 0 <= value < len(names)
        return _plain_name(names[value]) if known else ""
    if value is None:
        return ""
    return value.strip() if isinstance(value, str) else json.dumps(value)


def _where(column: str, only: Sequence[str], names: list[str] | None) -> str:
    """The dataset server's filter: the column quoted, string values escaped. It refuses IN with a 422."""
    quoted = '"' + column.replace('"', '""') + '"'
    if names is None:
        values = ["'" + value.replace("'", "''") + "'" for value in only]
    else:
        numbers = {_plain_name(name): str(i) for i, name in enumerate(names)}
        unknown = [value for value in only if _plain_name(value) not in numbers]
        if unknown:
            raise Rejected(f"The column {column!r} has no class {unknown[0]!r}.")
        values = [numbers[_plain_name(value)] for value in only]
    return " OR ".join(f"{quoted}={value}" for value in values)


class HubClient:
    """Reads the two Hugging Face hosts. `token` opens private and gated things; it is never shown.

    Answers are kept ten minutes by `clock` (seconds). Raises `NotFound` or `Rejected`.
    """

    def __init__(
        self, http: httpx.AsyncClient, token: str | None, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._http = http
        self._token = token
        self._clock = clock
        self._kept: dict[str, tuple[float, int, Any]] = {}  # asked at, bytes, answer

    async def _fetch(self, url: httpx.URL, token: str | None) -> tuple[Any, int]:
        """The answer and its size in bytes."""
        if token and not (token.isascii() and token.isprintable()):
            # httpx would fail with an error that shows the whole header.
            raise Rejected("A Hugging Face token holds only plain letters, digits and signs.")
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        body = bytearray()
        try:
            async with asyncio.timeout(SECONDS):
                for _ in range(3):
                    async with self._http.stream(
                        "GET", url, headers=headers, follow_redirects=False, timeout=SECONDS
                    ) as response:
                        if response.is_redirect:
                            moved = url.join(response.headers.get("location", ""))
                            if (moved.scheme, moved.host) != ("https", url.host):
                                raise Rejected("Hugging Face pointed somewhere else.")
                            url = moved
                            continue
                        if response.status_code in (401, 403, 404):
                            raise NotFound("Hugging Face has no such thing, or it needs an account.")
                        if response.status_code == 429:
                            raise Rejected("Hugging Face asks us to wait. Try again in five minutes.")
                        if response.status_code == 503 and url.host == httpx.URL(ROWS).host:
                            raise Rejected(
                                "Hugging Face is still preparing this dataset. Try again in a minute."
                            )
                        if response.status_code != 200:
                            raise Rejected(f"Hugging Face answered {response.status_code}.")
                        async for chunk in response.aiter_bytes():
                            body += chunk
                            if len(body) > MAX_BYTES:
                                raise Rejected("Hugging Face sent more than can be read.")
                        return json.loads(bytes(body)), len(body)
            raise Rejected("Hugging Face kept redirecting.")
        except (httpx.HTTPError, TimeoutError, json.JSONDecodeError, UnicodeError):
            # Dropped on purpose: httpx errors carry the request, and with it the token.
            raise Rejected("Hugging Face did not answer.") from None

    async def _get(self, url: str, params: Sequence[tuple[str, Any]] = ()) -> Any:
        address = httpx.URL(url, params=list(params)) if params else httpx.URL(url)
        key, now = str(address), self._clock()
        self._kept = {k: kept for k, kept in self._kept.items() if now - kept[0] < KEPT_SECONDS}
        if key in self._kept:
            return self._kept[key][2]
        answer, size = await self._fetch(address, self._token)
        self._kept[key] = (now, size, answer)
        while len(self._kept) > KEPT_ANSWERS or sum(kept[1] for kept in self._kept.values()) > KEPT_BYTES:
            del self._kept[next(iter(self._kept))]  # the oldest
        return answer

    async def search_models(self, text: str) -> list[ModelFacts]:
        params = [("search", text), ("pipeline_tag", "text-generation"), ("sort", "downloads"), ("limit", 20)]
        found = await self._get(f"{HUB}/api/models", params + [("expand[]", one) for one in EXPAND])
        return [_model_facts(item) for item in found]

    async def read_model(self, name: str) -> ModelFacts:
        url = f"{HUB}/api/models/{_check_name(name)}"
        return _model_facts(await self._get(url, [("expand[]", one) for one in EXPAND]))

    async def search_datasets(self, text: str) -> list[HubDataset]:
        """Names, licences and downloads only; `read_dataset` fills in the rest."""
        params = [("search", text), ("sort", "downloads"), ("limit", 20), ("full", "true")]
        found = await self._get(f"{HUB}/api/datasets", params)
        return [
            HubDataset(
                name=item["id"],
                licence=_licence(item),
                rows=None,
                downloads=item.get("downloads") or 0,
                columns=[],
                sample=[],
            )
            for item in found
            if re.fullmatch(HUB_NAME, item["id"])
        ]

    async def _split(self, name: str) -> list[tuple[str, str]]:
        """The query naming the split to read: "train" of the default configuration when there is one."""
        splits = (await self._get(f"{ROWS}/splits", [("dataset", name)])).get("splits") or []
        if not splits:
            raise Rejected("This dataset has no rows that can be read.")
        best = min(splits, key=lambda s: (s["split"] != "train", s["config"] != "default"))
        return [("dataset", name), ("config", best["config"]), ("split", best["split"])]

    async def _page(
        self, query: list[tuple[str, str]], offset: int, length: int, where: str | None = None
    ) -> dict[str, Any]:
        params = [*query, ("offset", offset), ("length", length)]
        if where is None:
            return await self._get(f"{ROWS}/rows", params)
        return await self._get(f"{ROWS}/filter", [*params, ("where", where)])

    async def read_dataset(self, name: str) -> HubDataset:
        info = await self._get(f"{HUB}/api/datasets/{_check_name(name)}")
        page = await self._page(await self._split(name), 0, 5)
        classes = _classes(page["features"])
        return HubDataset(
            name=name,
            licence=_licence(info),
            rows=page.get("num_rows_total"),
            downloads=info.get("downloads") or 0,
            columns=list(classes),
            sample=[
                {column: _cell(item["row"].get(column), names)[:200] for column, names in classes.items()}
                for item in page["rows"][:5]
            ],
        )

    async def dataset_rows(
        self,
        name: str,
        question_column: str,
        answer_column: str,
        only_answers: Sequence[str],
        rows: int,
    ) -> list[tuple[str, str | None]]:
        """Up to `rows` (question, answer) pairs, taken in small runs from all over the split, because
        rows of one class often sit together. Rows without a question are skipped."""
        query = await self._split(_check_name(name))
        classes = _classes((await self._page(query, 0, 1))["features"])
        for column in (question_column, answer_column):
            if column not in classes:
                raise Rejected(f"The dataset has no column {column!r}.")
        where = _where(answer_column, only_answers, classes[answer_column]) if only_answers else None
        runs = min(rows, max(math.ceil(rows / PAGE), SPREAD_PAGES))
        taken = [i * rows // runs for i in range(runs + 1)]  # how many of `rows` come before run i
        first = await self._page(query, 0, taken[1], where)
        total = first.get("num_rows_total") or 0
        if total <= rows:
            wanted = [(offset, PAGE) for offset in range(taken[1], total, PAGE)]
        else:
            # Each run starts after the rows already taken and its share of those left out, so runs
            # never overlap and their lengths add up to `rows`.
            wanted = [
                (taken[i] + i * (total - rows) // runs, taken[i + 1] - taken[i]) for i in range(1, runs)
            ]
        pages = [first] + [await self._page(query, offset, length, where) for offset, length in wanted]
        pairs = [
            (
                _cell(item["row"].get(question_column), classes[question_column]),
                _cell(item["row"].get(answer_column), classes[answer_column]) or None,
            )
            for page in pages
            for item in page["rows"]
        ]
        return [pair for pair in pairs if pair[0]]

    async def whoami(self, token: str) -> str:
        """The account name the token belongs to. Never kept."""
        account, _ = await self._fetch(httpx.URL(f"{HUB}/api/whoami-v2"), token)
        return str(account["name"])


def seal_token(token: str, secrets_key: str) -> str:
    """The token encrypted for storing."""
    return _fernet(secrets_key).encrypt(token.encode()).decode()


def open_token(sealed: str, secrets_key: str) -> str:
    try:
        return _fernet(secrets_key).decrypt(sealed.encode()).decode()
    except InvalidToken:
        raise Rejected("The stored token cannot be read any more. Connect the account again.") from None


def _fernet(secrets_key: str) -> Fernet:
    try:
        return Fernet(secrets_key)
    except ValueError:
        raise Rejected("Tokens cannot be stored: the key of this server is not set up correctly.") from None
