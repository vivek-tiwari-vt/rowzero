"""Deciding and doing: who starts a fix, storing checked orders, approving, declining and the rules.

Order of authority for a risky order that has a fix: the stop switch, then the first enabled rule whose
conditions all hold, then the mode and the limit. Nothing starts a fix by itself above the ceiling.
"""

import asyncio
import math
import uuid
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import NamedTuple, get_args

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AutomationRule, Policy, StreamDecision, Workspace
from app.schemas.api import RescueAction
from app.schemas.automations import (
    AutomationCreate,
    AutomationOut,
    AutomationOutcome,
    AutomationPreview,
    AutomationTry,
    AutomationUpdate,
    Condition,
    DecidedBy,
)
from app.schemas.gpu import GPURowScore
from app.schemas.profile import SchemaProfile
from app.services import deliveries
from app.services.access import Viewer
from app.services.activity import record, utc
from app.services.scoring import Evaluation, to_decision
from app.services.tracing import current_trace_id, recorder
from app.services.workspaces import Conflict, NotFound, Rejected, active_policy

APPROVABLE = ("awaiting_approval", "shadow_logged")
OUTCOME_OF: dict[str, AutomationOutcome] = {
    "auto_executed": "start_fix",
    "awaiting_approval": "ask_person",
    "shadow_logged": "note_only",
}
LINE_OF = {"auto_executed": "fix_started", "awaiting_approval": "approval_needed"}
EXAMPLES = 5
MAX_RULES = 50
# shortcut: a preview covers the newest 1,000 orders that have a fix; page them if a longer view is wanted.
PREVIEWED = 1000


class Verdict(NamedTuple):
    status: str
    by: DecidedBy | None


def holds(condition: Condition, evaluation: Evaluation) -> bool:
    """A missing cell, or one that is not a number where a number is compared, holds nothing."""
    score = evaluation.score
    fix = evaluation.actions[0]
    match condition.field:
        case "problem":
            value = score.predicted_class
        case "at_stake_usd":
            value = evaluation.value_at_risk
        case "fix_cost_usd":
            value = fix.total_cost_usd
        case "worth_usd":
            value = fix.delta_ev_usd
        case "certainty":
            value = score.class_probabilities.get(score.predicted_class)
        case "unusual_score":
            value = score.ood_score
        case "column":
            value = evaluation.row.get(condition.column)
    if value is None:
        return False
    if condition.op in ("is", "is_not"):
        return (value == condition.value) == (condition.op == "is")
    if isinstance(value, bool) or not isinstance(value, int | float):
        return False
    return value > condition.value if condition.op == "over" else value < condition.value


def first_match(rules: Sequence[AutomationRule], evaluation: Evaluation) -> AutomationRule | None:
    return next(
        (
            rule
            for rule in rules
            if rule.is_enabled
            and all(holds(Condition.model_validate(c), evaluation) for c in rule.conditions)
        ),
        None,
    )


def decide(
    evaluation: Evaluation,
    rules: Sequence[AutomationRule],
    policy: Policy,
    is_stopped: bool,
    ceiling_usd: float,
) -> Verdict:
    """The order's execution status and who decided it. `rules` are in their order; the first that holds wins."""
    if not evaluation.is_risky:
        return Verdict("no_action", None)
    if not evaluation.actions:
        return Verdict("no_viable_action", None)
    watching = policy.execution_mode == "shadow"
    if is_stopped:
        return Verdict("shadow_logged" if watching else "awaiting_approval", DecidedBy(by="stop"))
    cost = evaluation.actions[0].total_cost_usd
    rule = first_match(rules, evaluation)
    if rule is not None:
        by_rule = DecidedBy(by="automation", automation_id=rule.id)
        if rule.outcome == "note_only":
            return Verdict("shadow_logged", by_rule)
        if watching:
            return Verdict("shadow_logged", DecidedBy(by="mode"))
        if rule.outcome == "ask_person":
            return Verdict("awaiting_approval", by_rule)
        if cost > ceiling_usd:
            return Verdict("awaiting_approval", DecidedBy(by="limit", limit_usd=ceiling_usd))
        return Verdict("auto_executed", by_rule)
    if watching:
        return Verdict("shadow_logged", DecidedBy(by="mode"))
    if policy.execution_mode != "autonomous":
        return Verdict("awaiting_approval", DecidedBy(by="mode"))
    limit = min(float(policy.auto_approve_max_cost_usd), ceiling_usd)
    status = "auto_executed" if cost <= limit else "awaiting_approval"
    return Verdict(status, DecidedBy(by="limit", limit_usd=limit))


async def rules_of(session: AsyncSession, workspace: Workspace) -> list[AutomationRule]:
    return list(
        await session.scalars(
            select(AutomationRule)
            .where(AutomationRule.workspace_id == workspace.id)
            .order_by(AutomationRule.position, AutomationRule.created_at)
        )
    )


async def save_orders(
    session: AsyncSession,
    actor: Viewer,
    workspace: Workspace,
    policy: Policy,
    orders: list[tuple[Evaluation, str, str | None]],
    ceiling_usd: float,
) -> tuple[list[StreamDecision], list[uuid.UUID]]:
    """Decides and commits checked orders, each with its record line and its deliveries.

    `orders` holds (evaluation, order id, evidence image). Returns the decisions and the delivery ids to
    send. NotFound when the business was removed while its orders were being checked.
    """
    run_trace = current_trace_id()
    workspace_id = workspace.id  # a rollback expires the object
    with recorder.step("check_limits", part="api"):
        # Read now, not before the model was asked: Stop may have been pressed meanwhile.
        is_stopped = await session.scalar(select(Workspace.is_stopped).where(Workspace.id == workspace_id))
        if is_stopped is None:
            raise NotFound(f"The business {workspace.slug!r} was removed.")
        rules = await rules_of(session, workspace)
        # The mode and the limit may have been changed meanwhile too.
        current = await active_policy(session, workspace)
        decisions = []
        for evaluation, order, image in orders:
            verdict = decide(evaluation, rules, current, is_stopped, ceiling_usd)
            decision = to_decision(evaluation, workspace, policy, order, image, verdict)
            decision.trace_id = run_trace
            decisions.append(decision)
    waiting = []
    with recorder.step("save", part="database"):
        try:
            session.add_all(decisions)
            await session.flush()
            for decision in decisions:
                fix = decision.recommended_action
                record(
                    session,
                    LINE_OF.get(decision.execution_status, "order_checked"),
                    actor,
                    workspace,
                    decision,
                    trace_id=run_trace,
                    problem=decision.predicted_class,
                    at_stake_usd=decision.value_at_risk_usd,
                    cost_usd=fix["total_cost_usd"] if fix else None,
                )
                if decision.execution_status == "auto_executed":
                    waiting += await deliveries.queue(session, actor, workspace, decision)
            await session.commit()
        except IntegrityError:
            await session.rollback()
            if await session.scalar(select(Workspace.id).where(Workspace.id == workspace_id)) is None:
                raise NotFound("The business was removed while its orders were being checked.") from None
            raise
    return decisions, waiting


async def answer(
    session: AsyncSession,
    actor: Viewer,
    decision: StreamDecision,
    workspace: Workspace,
    action_index: int | None,
) -> list[uuid.UUID]:
    """Approves the action at `action_index`, or declines when it is None. Commits.

    Acts once: the second of two answers is a Conflict. Returns the delivery ids to send.
    """
    values = {"execution_status": "declined", "acted_at": datetime.now(UTC)}
    if action_index is not None:
        if await session.scalar(select(Workspace.is_stopped).where(Workspace.id == workspace.id)):
            raise Conflict("Stop is pressed for this business. Release it before approving a fix.")
        actions = [decision.recommended_action, *decision.alternative_actions]
        if decision.execution_status in APPROVABLE and action_index >= len(actions):
            raise Conflict(f"This decision has {len(actions)} action(s); there is no action {action_index}.")
        values |= {"execution_status": "approved"}
        if action_index < len(actions):
            values["executed_action"] = actions[action_index]
    changed = await session.execute(
        update(StreamDecision)
        .where(StreamDecision.id == decision.id, StreamDecision.execution_status.in_(APPROVABLE))
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    if not changed.rowcount:
        status = await session.scalar(
            select(StreamDecision.execution_status).where(StreamDecision.id == decision.id)
        )
        if status is None:
            raise NotFound("The order was removed meanwhile.")
        raise Conflict(
            f"This decision is {status!r}; only one that is awaiting approval "
            "or was logged in shadow mode can be approved or declined."
        )
    await session.refresh(decision)
    waiting = []
    if action_index is None:
        record(session, "fix_declined", actor, workspace, decision, trace_id=current_trace_id())
    else:
        record(
            session,
            "fix_approved",
            actor,
            workspace,
            decision,
            trace_id=current_trace_id(),
            cost_usd=decision.executed_action["total_cost_usd"],
        )
        waiting = await deliveries.queue(session, actor, workspace, decision)
    await session.commit()
    return waiting


def check_values(conditions: list[Condition], workspace: Workspace, policy: Policy) -> None:
    """Rules hold no free text: a word must be a problem of the policy or a value the data holds."""
    profile = SchemaProfile.model_validate(workspace.schema_profile)
    columns = {column.name: column for column in profile.columns}
    outcomes = {policy.target_column, policy.regression_column}
    for condition in conditions:
        if isinstance(condition.value, float) and not math.isfinite(condition.value):
            raise Rejected("A rule compares with a finite number.")
        if condition.field == "problem" and condition.value not in policy.class_definitions:
            raise Rejected(f"A problem must be one of {sorted(policy.class_definitions)}.")
        if condition.field != "column":
            continue
        column = columns.get(condition.column)
        if column is None or column.name in outcomes:
            raise Rejected(f"{condition.column!r} is not a column the orders hold.")
        if isinstance(condition.value, str) and condition.value not in column.values:
            raise Rejected(f"Column {column.name!r} can be compared with: {column.values}.")


async def rules_out(session: AsyncSession, workspace: Workspace) -> list[AutomationOut]:
    stored = await session.scalars(
        select(StreamDecision.decided_by).where(StreamDecision.workspace_id == workspace.id)
    )
    matched = Counter(by["automation_id"] for by in stored if by and by.get("automation_id"))
    return [
        AutomationOut(
            id=rule.id,
            position=rule.position,
            matched=matched[str(rule.id)],
            created_at=utc(rule.created_at),
            conditions=rule.conditions,
            outcome=rule.outcome,
            is_enabled=rule.is_enabled,
        )
        for rule in await rules_of(session, workspace)
    ]


async def rule_out(session: AsyncSession, workspace: Workspace, rule_id: uuid.UUID) -> AutomationOut:
    for out in await rules_out(session, workspace):
        if out.id == rule_id:
            return out
    raise NotFound("The rule was removed meanwhile.")


async def add_rule(
    session: AsyncSession, actor: Viewer, workspace: Workspace, body: AutomationCreate
) -> AutomationRule:
    """At the end of the list. The caller commits."""
    check_values(body.conditions, workspace, await active_policy(session, workspace))
    if len(await rules_of(session, workspace)) >= MAX_RULES:
        raise Conflict(f"A business holds at most {MAX_RULES} rules. Remove one first.")
    last = await session.scalar(
        select(func.max(AutomationRule.position)).where(AutomationRule.workspace_id == workspace.id)
    )
    rule = AutomationRule(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        position=(last or 0) + 1,
        conditions=[condition.model_dump() for condition in body.conditions],
        outcome=body.outcome,
        is_enabled=body.is_enabled,
    )
    session.add(rule)
    record(session, "automation_added", actor, workspace, outcome=body.outcome)
    await session.flush()
    return rule


async def add_first_rule(
    session: AsyncSession, actor: Viewer, workspace: Workspace, body: AutomationCreate
) -> None:
    """Before every other rule, because the first that holds wins. Writes one line. The caller commits."""
    # Or two requests at once both find the rule missing. `key_share`: the caller's rows that name this
    # business already hold a key lock on it, which a plain FOR UPDATE would deadlock on.
    await session.execute(
        select(Workspace.id).where(Workspace.id == workspace.id).with_for_update(key_share=True)
    )
    rules = await rules_of(session, workspace)
    conditions = [condition.model_dump() for condition in body.conditions]
    if any(r.is_enabled and r.outcome == body.outcome and r.conditions == conditions for r in rules):
        raise Conflict("This rule is already there.")
    added = await add_rule(session, actor, workspace, body)
    for position, rule in enumerate([added, *rules], start=1):
        rule.position = position


async def change_rule(
    session: AsyncSession,
    actor: Viewer,
    rule: AutomationRule,
    workspace: Workspace,
    body: AutomationUpdate,
) -> None:
    if body.conditions is not None:
        check_values(body.conditions, workspace, await active_policy(session, workspace))
        rule.conditions = [condition.model_dump() for condition in body.conditions]
    if body.outcome is not None:
        rule.outcome = body.outcome
    if body.is_enabled is not None:
        rule.is_enabled = body.is_enabled
    record(
        session,
        "automation_changed",
        actor,
        workspace,
        outcome=rule.outcome,
        is_enabled=rule.is_enabled,
    )


async def order_rules(
    session: AsyncSession, actor: Viewer, workspace: Workspace, ids: list[uuid.UUID]
) -> None:
    rules = {rule.id: rule for rule in await rules_of(session, workspace)}
    if sorted(ids) != sorted(rules):
        raise Rejected("Send every rule of this business exactly once, in the new order.")
    for position, rule_id in enumerate(ids, start=1):
        rules[rule_id].position = position
    record(session, "automation_changed", actor, workspace, reordered=len(ids))


def stored_evaluation(decision: StreamDecision) -> Evaluation:
    """A stored order that has a fix, as it looked when it was decided."""
    return Evaluation(
        row=decision.masked_payload,
        score=GPURowScore(
            predicted_class=decision.predicted_class,
            class_probabilities=decision.class_probabilities,
            p_safe=decision.p_safe,
            ood_score=decision.ood_score,
        ),
        value_at_risk=decision.value_at_risk_usd,
        is_risky=True,
        is_ood=decision.is_ood,
        actions=[RescueAction.model_validate(decision.recommended_action)],
    )


async def preview(
    session: AsyncSession, workspace: Workspace, body: AutomationTry, ceiling_usd: float
) -> AutomationPreview:
    """What adding this rule at the end would change over the newest stored orders that have a fix."""
    policy = await active_policy(session, workspace)
    check_values(body.conditions, workspace, policy)
    # Copies with the conditions parsed once, not once for every order.
    rules = [
        AutomationRule(
            id=rule.id,
            conditions=[Condition.model_validate(c) for c in rule.conditions],
            outcome=rule.outcome,
            is_enabled=rule.is_enabled,
        )
        for rule in await rules_of(session, workspace)
    ]
    tried = AutomationRule(id=uuid.uuid4(), conditions=body.conditions, outcome=body.outcome, is_enabled=True)
    with_tried = [*rules, tried]
    stored = await session.scalars(
        select(StreamDecision)
        .where(
            StreamDecision.workspace_id == workspace.id,
            StreamDecision.execution_status.not_in(("no_action", "no_viable_action")),
        )
        .order_by(StreamDecision.created_at.desc())
        .limit(PREVIEWED)
    )
    before = dict.fromkeys(get_args(AutomationOutcome), 0)
    after = dict(before)
    orders, matched, changed, cost, worth = 0, [], set(), 0.0, 0.0
    for decision in stored:
        orders += 1
        if not orders % 100:
            await asyncio.sleep(0)  # other requests and the live streams go on
        evaluation = stored_evaluation(decision)
        old, _ = decide(evaluation, rules, policy, workspace.is_stopped, ceiling_usd)
        new, by = decide(evaluation, with_tried, policy, workspace.is_stopped, ceiling_usd)
        before[OUTCOME_OF[old]] += 1
        after[OUTCOME_OF[new]] += 1
        # A cap or the mode may overrule the tried rule, so ask which rule held rather than who decided.
        if first_match(with_tried, evaluation) is tried and not (by and by.by == "stop"):
            matched.append(decision.id)
            if old != new:
                changed.add(decision.id)
        if new == "auto_executed" and old != new:
            cost += evaluation.actions[0].total_cost_usd
            worth += evaluation.actions[0].delta_ev_usd
    return AutomationPreview(
        orders=orders,
        matched=len(matched),
        before=before,
        after=after,
        started_cost_usd=cost,
        started_worth_usd=worth,
        example_ids=sorted(matched, key=lambda found: found not in changed)[:EXAMPLES],
    )
