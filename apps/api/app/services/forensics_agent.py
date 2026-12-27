import asyncio
import json
import math
import re
from collections.abc import Iterable
from typing import Any

import pandas as pd
from pydantic import BaseModel, ValidationError

from app.models.entities import AnchorRow, Policy, StreamDecision, Workspace
from app.schemas.api import ForensicBrief, LedgerQuery, LlmUsage, RejectedMetric, VerifiedMetric
from app.services.forensics_sandbox import ForensicsSandbox, LedgerEntry, SqlRejected
from app.services.nebius_llm import LlmReplyInvalid, NebiusLLM, image_part, parse_json

MAX_TOOL_ROUNDS = 6
MAX_QUERIES = 12
# Only parentheses around a dollar amount denote a loss. A share in prose like "(33%)" is positive.
NUMBER = re.compile(
    r"(?P<accounting>\(\s*(?=\$))?"
    r"(?P<prefix>[+−–-]\s*\$\s*|\$\s*(?:[+−–-]\s*)?|(?<![\w./−–-])(?<!\d:)(?:[+−–-]\s*)?)"
    r"(?P<digits>\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)(?P<percent>%?)(?(accounting)\s*\))(?![\w:/−–-]|\.\d)"
)
WITHHELD = "Narrative withheld: it cited figures that no query in this session supports."
DECISION_COLUMNS = (
    "external_row_id",
    "predicted_class",
    "p_safe",
    "ood_score",
    "is_ood",
    "value_at_risk_usd",
    "execution_status",
)
SQL_TOOL = {
    "type": "function",
    "function": {
        "name": "run_readonly_sql",
        "description": (
            "Run one read-only DuckDB SELECT over the tables workspace_events and anchor_events. "
            "Returns the result rows and the query_hash to cite."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "sql": {"type": "string", "description": "One SELECT or WITH ... SELECT statement."},
                "metric_label": {"type": "string", "description": "What the query measures, in a few words."},
            },
            "required": ["sql", "metric_label"],
            "additionalProperties": False,
        },
    },
}
SYSTEM = """You are the forensic analyst of RowZero, a system that scores business rows against a plain-English policy.
Investigate one flagged decision. Call run_readonly_sql to measure anything you want to state as a figure.

Rules that a server-side check enforces after you answer:
- Every figure in your brief must be copied from a query result of this session or from the decision facts below.
  Write it as it appears (round only to the digits you show). No other numbers, no abbreviations such as 3.1k.
- Each verified metric cites the query_hash of the query whose result contains its value.
- You may describe the attached image. You may not take a figure from it.
- Values that look like <email:1a2b3c4d5e6f> are masked personal data. Count them; never try to reverse them."""
BRIEF_REQUEST = """Now write the brief as one JSON object with exactly these keys:
headline (one sentence), root_cause_synthesis (plain English: how the row's fields, the policy and the notes explain
the decision), verified_metrics (a list of {label, formatted_value, query_hash}), recommended_policy_refinement
(a suggested rule change, or null), visual_evidence_note (what the attached image shows, or null if none)."""


class MetricDraft(BaseModel):
    label: str
    formatted_value: str
    query_hash: str


class BriefDraft(BaseModel):
    headline: str
    root_cause_synthesis: str
    verified_metrics: list[MetricDraft] = []
    recommended_policy_refinement: str | None = None
    visual_evidence_note: str | None = None


def cited_numbers(text: str) -> list[tuple[str, float, int, bool]]:
    """Each number written in the text: its wording, its value, the decimals shown, and whether it is a percentage."""
    found = []
    for match in NUMBER.finditer(text):
        digits = match["digits"].replace(",", "")
        negative = match["accounting"] or any(sign in match["prefix"] for sign in "-−–")
        value = -float(digits) if negative else float(digits)
        found.append((match.group(), value, len(digits.partition(".")[2]), bool(match["percent"])))
    return found


def numbers_in(values: Iterable[Any]) -> list[float]:
    """Every number among the values, including numbers written inside text and nested lists or objects."""
    numbers: list[float] = []
    for value in values:
        if isinstance(value, bool) or value is None:
            continue
        if isinstance(value, int | float):
            if math.isfinite(value):
                numbers.append(float(value))
        elif isinstance(value, str):
            numbers.extend(number for _, number, _, _ in cited_numbers(value))
        elif isinstance(value, dict):
            numbers.extend(numbers_in(value.values()))
        elif isinstance(value, list | tuple):
            numbers.extend(numbers_in(value))
    return numbers


def is_grounded(value: float, decimals: int, is_percent: bool, known: list[float]) -> bool:
    """True when a known number rounds to the cited one at the decimals shown (a percentage may be a 0-1 share)."""
    tolerance = 0.5 * 10**-decimals + 1e-9
    scales = (1.0, 100.0) if is_percent else (1.0,)
    return any(
        abs(number * scale - value) <= tolerance
        for number in known
        if value == 0 or (number < 0) == (value < 0)
        for scale in scales
    )


def verify_brief(
    draft: BriefDraft, ledger: dict[str, LedgerEntry], facts: list[float]
) -> tuple[list[VerifiedMetric], list[RejectedMetric], list[str]]:
    """The gate of spec 4.2: keeps a metric only if its query ran here and its value is in that result.

    Also returns every number in the prose that neither a kept metric's result nor the decision facts support.
    """
    verified, rejected = [], []
    supported = list(facts)
    for metric in draft.verified_metrics:
        entry = ledger.get(metric.query_hash)
        reason = None
        if entry is None:
            reason = "No query with this hash ran in this session."
        else:
            cells = numbers_in(entry.rows)
            cited = cited_numbers(metric.formatted_value)
            texts = {str(cell).casefold() for row in entry.rows for cell in row}
            if cited and not all(is_grounded(value, places, pct, cells) for _, value, places, pct in cited):
                reason = "The value does not appear in that query's result."
            elif not cited and metric.formatted_value.casefold() not in texts:
                reason = "The value does not appear in that query's result."
        if reason:
            rejected.append(RejectedMetric(**metric.model_dump(), reason=reason))
            continue
        supported.extend(cells)
        verified.append(
            VerifiedMetric(**metric.model_dump(), sql=entry.sql, columns=entry.columns, rows=entry.rows)
        )
    prose = " ".join(
        filter(
            None,
            [
                draft.headline,
                draft.root_cause_synthesis,
                draft.recommended_policy_refinement,
                draft.visual_evidence_note,
            ],
        )
    )
    ungrounded = [
        token
        for token, value, places, pct in cited_numbers(prose)
        if not is_grounded(value, places, pct, supported)
    ]
    return verified, rejected, list(dict.fromkeys(ungrounded))


def sandbox_tables(decisions: list[StreamDecision], anchors: list[AnchorRow]) -> dict[str, pd.DataFrame]:
    """The two tables the model may query. Payloads are already PII-masked; no outcome label of a stream row is included."""
    events = pd.DataFrame(
        [
            decision.masked_payload
            | {name: getattr(decision, name) for name in DECISION_COLUMNS}
            | {"decided_at": decision.created_at.isoformat() if decision.created_at else None}
            for decision in decisions
        ]
    )
    labelled = pd.DataFrame(
        [
            anchor.row_payload | {"assigned_label": anchor.assigned_label, "anchor_source": anchor.source}
            for anchor in anchors
        ]
    )
    return {"workspace_events": events, "anchor_events": labelled}


def decision_facts(decision: StreamDecision, workspace: Workspace, policy: Policy) -> dict[str, Any]:
    return {
        "workspace": workspace.name,
        "policy": policy.natural_language_rules,
        "class_definitions": policy.class_definitions,
        "safe_classes": policy.safe_classes,
        "risk_threshold": policy.risk_threshold,
        "ood_threshold": policy.ood_threshold,
        "row": decision.masked_payload,
        "predicted_class": decision.predicted_class,
        "class_probabilities": decision.class_probabilities,
        "p_safe": decision.p_safe,
        "ood_score": decision.ood_score,
        "is_ood": decision.is_ood,
        "value_at_risk_usd": decision.value_at_risk_usd,
        "recommended_action": decision.recommended_action,
        "quantile_forecast": decision.quantile_forecast,
    }


def run_tool(sandbox: ForensicsSandbox, arguments: str) -> dict[str, Any]:
    if len(sandbox.ledger) >= MAX_QUERIES:
        return {
            "error": f"The limit of {MAX_QUERIES} queries is reached. Write the brief with what you have."
        }
    try:
        parsed = json.loads(arguments)
        entry = sandbox.run_readonly_sql(str(parsed["sql"]), str(parsed["metric_label"]))
    except (json.JSONDecodeError, KeyError, TypeError):
        return {"error": "The arguments must be a JSON object with the keys sql and metric_label."}
    except SqlRejected as error:
        return {"error": str(error)}
    return {
        "query_hash": entry.query_hash,
        "columns": entry.columns,
        "rows": entry.rows,
        "truncated": entry.truncated,
    }


async def write_brief(llm: NebiusLLM, messages: list[dict[str, Any]], usage: LlmUsage) -> BriefDraft:
    reply = await llm.chat(
        "reasoning",
        messages,
        usage,
        json_schema=("forensic_brief", BriefDraft.model_json_schema()),
        max_tokens=1500,
    )
    messages.append(reply.as_message())
    try:
        return BriefDraft.model_validate(parse_json(reply.text))
    except ValidationError as error:
        raise LlmReplyInvalid("The model's brief does not have the required fields. Try again.") from error


async def investigate(
    llm: NebiusLLM,
    sandbox: ForensicsSandbox,
    facts: dict[str, Any],
    evidence: tuple[bytes, str] | None = None,
    evidence_image: str | None = None,
) -> ForensicBrief:
    """Lets the reasoning model query the sandbox, then keeps only what the ledger supports (spec 4.2)."""
    usage = LlmUsage()
    briefing = (
        f"Decision facts:\n{json.dumps(facts, default=str)}\n\n"
        f"Tables and their columns:\n{json.dumps(sandbox.schema())}"
    )
    content: list[dict[str, Any]] = [{"type": "text", "text": briefing}]
    if evidence:
        content.append(image_part(*evidence))
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": content},
    ]

    for _ in range(MAX_TOOL_ROUNDS):
        reply = await llm.chat("reasoning", messages, usage, tools=[SQL_TOOL], thinking=True)
        messages.append(reply.as_message())
        if not reply.tool_calls:
            break
        for call in reply.tool_calls:
            result = (
                await asyncio.to_thread(run_tool, sandbox, call.arguments)
                if call.name == "run_readonly_sql"
                else {"error": f"There is no tool named {call.name}. The only tool is run_readonly_sql."}
            )
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call.id,
                    "name": call.name,
                    "content": json.dumps(result, default=str),
                }
            )

    known = numbers_in([facts])
    messages.append({"role": "user", "content": BRIEF_REQUEST})
    draft = await write_brief(llm, messages, usage)
    verified, rejected, ungrounded = verify_brief(draft, sandbox.ledger, known)
    if rejected or ungrounded:
        problems = [f"metric {metric.label!r}: {metric.reason}" for metric in rejected] + [
            f"the figure {token} is in no query result and not in the decision facts" for token in ungrounded
        ]
        messages.append(
            {
                "role": "user",
                "content": "The server-side check rejected this brief:\n- "
                + "\n- ".join(problems)
                + "\nRewrite the JSON. Remove or replace every rejected item; add no new figures.",
            }
        )
        draft = await write_brief(llm, messages, usage)
        verified, rejected, ungrounded = verify_brief(draft, sandbox.ledger, known)

    withheld = bool(ungrounded)
    return ForensicBrief(
        headline=WITHHELD if withheld else draft.headline,
        root_cause_synthesis="" if withheld else draft.root_cause_synthesis,
        verified_metrics=verified,
        recommended_policy_refinement=None if withheld else draft.recommended_policy_refinement,
        visual_evidence_note=None if withheld else draft.visual_evidence_note,
        narrative_withheld=withheld,
        ungrounded_numbers=ungrounded,
        rejected_metrics=rejected,
        ledger=[LedgerQuery(**vars(entry)) for entry in sandbox.ledger.values()],
        evidence_image=evidence_image,
        model=llm.model("reasoning"),
        usage=usage,
    )
