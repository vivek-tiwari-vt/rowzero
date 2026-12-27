"""The only module that talks to Nebius Token Factory, through the official openai SDK (ADR-001, ADR-007)."""

import base64
import json
import logging
import math
import re
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from fnmatch import fnmatch
from typing import Any, Literal

import httpx
from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncOpenAI,
    BadRequestError,
    OpenAIError,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import NEBIUS_HOST_SUFFIXES
from app.schemas.api import LlmUsage, TokenFactoryHealth
from app.services.budget import Budget
from app.services.own_ai.prices import PRICES, token_prices
from app.services.tracing import recorder

FAST_PRIORITY = ("nemotron-3-5-lightning", "nemotron*nano", "nemotron*flash", "nemotron*super")
REASONING_PRIORITY = (
    "nemotron-3-5-super-vl",
    "nemotron-3-ultra",
    "nemotron*ultra",
    "nemotron*super",
    "nemotron*",
)
THINK = re.compile(r"<think>.*?(?:</think>|$)", re.DOTALL)
NO_THINKING = {"chat_template_kwargs": {"enable_thinking": False}}
THINKING_MIN_TOKENS = 4096
MODELS_TIMEOUT_S = 15.0
NO_ANSWER = "Token Factory does not answer right now. It is tried again every minute."
CHAT_TIMEOUT_S = 120.0
Role = Literal["fast", "reasoning"]
# "Train your own AI" has a daily limit of its own (spec 9.1), so its calls do not count against these.
OWN_AI = "own_ai"
# The language-model lane of the Arena, by far the biggest spender, has a share of the limit for itself.
ARENA = "arena"
# What a picture in a message is counted as before the call.
IMAGE_TOKENS = 4000
UNANSWERED = "Nebius Token Factory did not answer. Try again in a minute."
logger = logging.getLogger(__name__)
_EVIDENCE: ContextVar[list[tuple[str | None, bool]] | None] = ContextVar("completion_evidence", default=None)


@contextmanager
def completion_evidence() -> Iterator[list[tuple[str | None, bool]]]:
    """Capture SDK model IDs and whether token usage was reported, never prompts or answers."""
    replies: list[tuple[str | None, bool]] = []
    token = _EVIDENCE.set(replies)
    try:
        yield replies
    finally:
        _EVIDENCE.reset(token)


class LlmUnavailable(RuntimeError):
    """`for_record` is kept in place of the message, which may repeat the prompt."""

    def __init__(self, message: str, for_record: str | None = None) -> None:
        super().__init__(message)
        if for_record:
            self.for_record = for_record


class LlmSpent(LlmUnavailable):
    """Today's limit for calls to the language model is used up."""

    def __init__(self) -> None:
        super().__init__("Today's budget for the language model is used up. It is back at 00:00 UTC.")


class LlmReplyInvalid(ValueError):
    pass


def prompt_tokens(messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> float:
    """A generous count of the tokens sent, taken before the call: three characters each, a fixed number
    for a picture."""
    chars, pictures = len(json.dumps(tools)) if tools else 0, 0
    for message in messages:
        content = message.get("content") or ""
        for part in content if isinstance(content, list) else [{"text": content}]:
            pictures += part.get("type") == "image_url"
            chars += len(part.get("text", ""))
        chars += len(json.dumps(message["tool_calls"])) if message.get("tool_calls") else 0
    return chars / 3 + pictures * IMAGE_TOKENS


def normalize_slug(model_id: str) -> str:
    return re.sub(r"[._]", "-", model_id.lower())


def pick_model(model_ids: list[str], priority: tuple[str, ...], override: str = "") -> str | None:
    """The override if one is set, else the first listed model that matches the earliest priority pattern."""
    listed = {normalize_slug(model_id): model_id for model_id in model_ids}
    if override:
        return listed.get(normalize_slug(override), override)
    for pattern in priority:
        for slug, model_id in listed.items():
            if fnmatch(slug, f"*{pattern}*"):
                return model_id
    return None


def token_cost(prices: tuple[float, float], sent: int, answered: int) -> float | None:
    """Dollars, from dollars per million input and output tokens; None when neither price is set."""
    if not any(prices):
        return None
    return (sent * prices[0] + answered * prices[1]) / 1_000_000


def reply_text(content: Any) -> str:
    """The reply as plain text: content parts joined, <think> blocks removed."""
    if content is None:
        return ""
    if not isinstance(content, str):
        content = "".join(
            part.get("text", "") if isinstance(part, dict) else getattr(part, "text", "") or ""
            for part in content
        )
    return THINK.sub("", content).strip()


def outside_thought(text: str, thinking: bool) -> tuple[str, str, bool]:
    """For a reply that arrives in pieces: what of `text` may be shown now, what to put before the next piece
    because a tag may be cut there, and whether a <think> block is still open."""
    shown = ""
    while True:
        tag = "</think>" if thinking else "<think>"
        before, found, after = text.partition(tag)
        if not found:
            break
        shown += "" if thinking else before
        text, thinking = after, not thinking
    cut = len(text) - next((size for size in range(len(tag) - 1, 0, -1) if text.endswith(tag[:size])), 0)
    shown += "" if thinking else text[:cut]
    return shown, text[cut:], thinking


def parse_json(text: str) -> dict[str, Any]:
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise LlmReplyInvalid("The model's reply holds no JSON object.")
    try:
        parsed = json.loads(text[start : end + 1])
    except json.JSONDecodeError as error:
        raise LlmReplyInvalid(f"The model's reply is not valid JSON: {error.msg}.") from error
    if not isinstance(parsed, dict):
        raise LlmReplyInvalid("The model's reply is JSON but not an object.")
    return parsed


def image_part(data: bytes, mime: str) -> dict[str, Any]:
    return {
        "type": "image_url",
        "image_url": {"url": f"data:{mime};base64,{base64.b64encode(data).decode()}"},
    }


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str


@dataclass
class Reply:
    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)

    def as_message(self) -> dict[str, Any]:
        message: dict[str, Any] = {"role": "assistant", "content": self.text}
        if self.tool_calls:
            message["tool_calls"] = [
                {
                    "id": call.id,
                    "type": "function",
                    "function": {"name": call.name, "arguments": call.arguments},
                }
                for call in self.tool_calls
            ]
        return message


class NebiusLLM:
    def __init__(
        self,
        api_key: str,
        base_url: str,
        fast_override: str = "",
        reasoning_override: str = "",
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = base_url
        self.overrides = {"fast": fast_override, "reasoning": reasoning_override}
        self.models: dict[str, str | None] = {"fast": None, "reasoning": None}
        self.listed_models: frozenset[str] = frozenset()
        self.connected = False
        self.prices = (0.0, 0.0)
        """For a model that is not on the price list: dollars per million tokens; 0 and 0 means not set."""
        self.daily = Budget(math.inf)
        self.arena = Budget(math.inf)
        self.client = (
            AsyncOpenAI(
                api_key=api_key,
                base_url=base_url,
                http_client=http_client,
                timeout=CHAT_TIMEOUT_S,
                max_retries=1,
            )
            if api_key
            else None
        )

    async def connect(self) -> bool:
        """Lists the models and picks the fast and the reasoning model; says whether the list could be read.

        Never raises: the app starts without it. A failure leaves an earlier connection as it was.
        """
        if self.client is None:
            return False
        try:
            try:
                listed = await self.client.models.list(
                    extra_query={"verbose": "true"}, timeout=MODELS_TIMEOUT_S
                )
            except OpenAIError:
                listed = await self.client.models.list(timeout=MODELS_TIMEOUT_S)
        except OpenAIError:
            return False
        model_ids = [model.id for model in listed.data]
        self.listed_models = frozenset(model_ids)
        self.models = {
            "fast": pick_model(model_ids, FAST_PRIORITY, self.overrides["fast"]),
            "reasoning": pick_model(model_ids, REASONING_PRIORITY, self.overrides["reasoning"]),
        }
        self.connected = True
        return True

    def price(self, model: str) -> tuple[float, float]:
        """What a limit counts: dollars per million tokens. An unknown price counts as the dearer listed one."""
        known = token_prices(model)
        if known:
            return known
        return self.prices if any(self.prices) else (PRICES.super_in.usd, PRICES.super_out.usd)

    async def load_spending(self, session: AsyncSession) -> None:
        """What today's calls cost before a restart."""

        def cost(call: dict[str, Any]) -> float:
            sent, answered = self.price(call.get("model", ""))
            return (call.get("prompt_tokens", 0) * sent + call.get("completion_tokens", 0) * answered) / 1e6

        await self.daily.load(session, lambda call: 0 if call.get("feature") == OWN_AI else cost(call))
        await self.arena.load(session, lambda call: cost(call) if call.get("feature") == ARENA else 0)

    def _budgets(self, feature: str | None) -> list[Budget]:
        if feature == OWN_AI:
            return []
        return [self.daily, self.arena] if feature == ARENA else [self.daily]

    def _reserve(self, model: str, tokens: float, max_tokens: int, feature: str | None) -> float:
        """Holds the dearest cost of one call against today's limits, or raises `LlmSpent`."""
        sent, answered = self.price(model)
        worst = (tokens * sent + max_tokens * answered) / 1e6
        budgets = self._budgets(feature)
        if any(budget.spent() + worst > budget.limit_usd for budget in budgets):
            raise LlmSpent
        for budget in budgets:
            budget.add(worst)
        return worst

    def _give_back(self, error: Exception, worst: float, feature: str | None) -> None:
        """Returns a reservation when the error proves that nothing was generated: the call was refused, or
        never got through. After a timeout or a server's error the cost is not known, so it stays."""
        refused = isinstance(error, APIStatusError) and error.status_code < 500
        unsent = isinstance(error, APIConnectionError) and not isinstance(error, APITimeoutError)
        if refused or unsent:
            for budget in self._budgets(feature):
                budget.add(-worst)

    def health(self) -> TokenFactoryHealth:
        return TokenFactoryHealth(
            connected=self.connected,
            base_url=self.base_url,
            fast_model=self.models["fast"],
            reasoning_model=self.models["reasoning"],
        )

    def model(self, role: Role) -> str:
        if self.client is not None and not self.connected:
            raise LlmUnavailable(NO_ANSWER)
        if not self.connected or self.models[role] is None:
            raise LlmUnavailable("Not connected: this needs Nebius Token Factory.")
        return self.models[role]

    async def chat(
        self,
        role: Role,
        messages: list[dict[str, Any]],
        usage: LlmUsage,
        *,
        tools: list[dict[str, Any]] | None = None,
        json_schema: tuple[str, dict[str, Any]] | None = None,
        thinking: bool = False,
        max_tokens: int = 1024,
        feature: str | None = None,
    ) -> Reply:
        """`feature` is stored on the step, so that one feature's spending can be added up."""
        request: dict[str, Any] = {
            "model": self.model(role),
            "messages": messages,
            "temperature": 0,
            "max_tokens": max(max_tokens, THINKING_MIN_TOKENS) if thinking else max_tokens,
        }
        if tools:
            request["tools"] = tools
        if not thinking:
            request["extra_body"] = NO_THINKING
        if json_schema:
            name, schema = json_schema
            request["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": name, "schema": schema, "strict": True},
            }
        worst = self._reserve(
            request["model"], prompt_tokens(messages, tools), request["max_tokens"], feature
        )
        with recorder.step("ai_call", part="ai") as step:
            step.set(model=request["model"], role=role)
            if feature:
                step.set(feature=feature)
            try:
                try:
                    completion = await self.client.chat.completions.create(**request)
                except BadRequestError:
                    if not json_schema:
                        raise
                    request["response_format"] = {"type": "json_object"}
                    completion = await self.client.chat.completions.create(**request)
            except OpenAIError as error:
                self._give_back(error, worst, feature)
                status = getattr(error, "status_code", "no status")
                # The error's own text may repeat the prompt, so only its kind is logged.
                logger.warning("A Token Factory call failed: %s (%s)", type(error).__name__, status)
                raise LlmUnavailable(UNANSWERED, for_record=f"{type(error).__name__} ({status})") from error
            if (observed := _EVIDENCE.get()) is not None:
                counts = completion.usage
                observed.append(
                    (completion.model, bool(counts and counts.prompt_tokens and counts.completion_tokens))
                )
            if not completion.choices:
                raise LlmReplyInvalid("Token Factory returned no answer.")
            usage.calls += 1
            step.set(finish_reason=completion.choices[0].finish_reason)
            self._count(step, usage, request["model"], completion.usage, worst, feature)
        message = completion.choices[0].message
        return Reply(
            text=reply_text(message.content),
            tool_calls=[
                ToolCall(id=call.id, name=call.function.name, arguments=call.function.arguments or "{}")
                for call in message.tool_calls or []
            ],
        )

    async def stream(
        self, role: Role, messages: list[dict[str, Any]], usage: LlmUsage, *, max_tokens: int
    ) -> AsyncIterator[str]:
        """The reply's text as it arrives, without <think> blocks. Closing the iterator stops the call; its
        tokens are then not known."""
        model = self.model(role)
        worst = self._reserve(model, prompt_tokens(messages), max_tokens, None)
        started = False
        with recorder.step("ai_call", part="ai") as step:
            step.set(model=model, role=role)
            try:
                chunks = await self.client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=0,
                    max_tokens=max_tokens,
                    extra_body=NO_THINKING,
                    stream=True,
                    stream_options={"include_usage": True},
                )
                started = True
                usage.calls += 1
                held, thinking = "", False
                async with chunks:
                    async for chunk in chunks:
                        self._count(step, usage, model, chunk.usage, worst, None)
                        if not chunk.choices:
                            continue
                        if reason := chunk.choices[0].finish_reason:
                            step.set(finish_reason=reason)
                        content = chunk.choices[0].delta.content or ""
                        shown, held, thinking = outside_thought(held + content, thinking)
                        if shown:
                            yield shown
                if held and not thinking:
                    yield held
            # ValueError: a chunk the SDK cannot decode.
            except (OpenAIError, httpx.HTTPError, ValueError) as error:
                if not started:
                    self._give_back(error, worst, None)
                logger.warning("A Token Factory call failed: %s", type(error).__name__)
                raise LlmUnavailable(UNANSWERED, for_record=type(error).__name__) from error

    def _count(
        self, step: Any, usage: LlmUsage, model: str, reported: Any, worst: float, feature: str | None
    ) -> None:
        """Stores the tokens on the step and replaces what was reserved by what the call cost."""
        if not reported:
            return
        sent = reported.prompt_tokens or 0
        answered = reported.completion_tokens or 0
        usage.prompt_tokens += sent
        usage.completion_tokens += answered
        step.set(prompt_tokens=sent, completion_tokens=answered)
        if sent or answered:
            price_in, price_out = self.price(model)
            for budget in self._budgets(feature):
                budget.add((sent * price_in + answered * price_out) / 1e6 - worst)
        cost = token_cost(token_prices(model) or self.prices, sent, answered)
        if cost is not None:
            step.set(cost_usd=cost)

    async def aclose(self) -> None:
        if self.client is not None:
            await self.client.close()


def managed_endpoint(address: str) -> str | None:
    """Reject legacy bare IPs and untrusted hosts before sending a model's bearer token."""
    try:
        endpoint = httpx.URL(address)
    except httpx.InvalidURL:
        return None
    if (
        endpoint.scheme != "https"
        or not endpoint.host.endswith(NEBIUS_HOST_SUFFIXES)
        or endpoint.userinfo
        or endpoint.query
        or endpoint.fragment
    ):
        return None
    return str(endpoint).rstrip("/")


async def ask_own_model(
    address: str, token: str, http: httpx.AsyncClient, prompt: str, question: str, max_tokens: int
) -> str:
    """One question to a trained model on our own endpoint at Nebius AI Cloud (spec 9.8).

    `http` is the caller's to close. Raises `LlmUnavailable` while the endpoint does not answer.
    """
    endpoint = managed_endpoint(address)
    if not endpoint:
        raise LlmUnavailable("The model needs a managed HTTPS endpoint.")
    client = AsyncOpenAI(
        base_url=f"{endpoint}/v1",
        api_key=token,
        http_client=http,
        timeout=60,
        max_retries=0,
    )

    async def send(*turns: tuple[str, str]) -> str:
        reply = await client.chat.completions.create(
            model="own",
            messages=[{"role": role, "content": text} for role, text in turns],
            temperature=0,
            max_tokens=max_tokens,
            extra_body=NO_THINKING,
        )
        return reply_text(reply.choices[0].message.content)

    try:
        try:
            return await send(("system", prompt), ("user", question))
        except BadRequestError:
            # The rule of services/trainer/train.py for a chat template without a system turn.
            return await send(("user", f"{prompt}\n\n{question}"))
    except OpenAIError as error:
        raise LlmUnavailable("The model's endpoint did not answer.", type(error).__name__) from None
