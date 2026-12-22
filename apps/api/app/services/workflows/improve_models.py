""" "Keep my models fresh": learn from what is new, examine, try on past orders, and ask before going live."""

import asyncio
import uuid
from collections import Counter
from typing import Any

import numpy as np
from sqlalchemy import select

from app.models.entities import DataVersion, StreamDecision, TrainedModel, WorkspaceRow
from app.schemas.workflows import WorkflowSettings
from app.schemas.workshop import GoLive, TrialChange
from app.services.context_bundle import feature_kinds
from app.services.scoring import Meter, score_features
from app.services.workflows.engine import Context, Kind, NeedsYou
from app.services.workshop import made_up, store
from app.services.workshop.checks import JobResult, train_job
from app.services.workshop.clean import clean, exam_copy
from app.services.workshop.exam import (
    answered,
    built_in_answers,
    finish_alone,
    macro_f1,
    sitting,
)
from app.services.workshop.live import live_models, refit, scorer_for
from app.services.workshop.pool import Pool, Task, collect, key, prepare
from app.services.workspaces import Rejected, active_policy

TRIAL_ORDERS = 200
TRIAL_EXAMPLES = 20


async def collect_rows(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        policy = await active_policy(session, workspace)
        pool = await collect(session, workspace, policy)
    context.memory["pool"] = pool
    job = context.args.get("job")
    if job:
        default = policy.regression_column if job == "amount" else policy.target_column
        context.memory["jobs"] = [(job, context.args.get("target") or default)]
    else:
        amount = [("amount", policy.regression_column)] if policy.regression_column else []
        context.memory["jobs"] = [
            ("problem", policy.target_column),
            *amount,
            ("new_kind", policy.target_column),
        ]
    origins = Counter(row.origin for row in pool.rows)
    return {name: origins[name] for name in ("example", "correction", "known_outcome")} | {
        "exam": len(pool.exam)
    }


async def clean_rows(context: Context) -> dict[str, Any]:
    """The first job's checks, shown; each job's training applies its own."""
    task = prepare(context.memory["pool"], *context.memory["jobs"][0])
    kept, answers, findings = await asyncio.to_thread(clean, task)
    context.memory["cleaned"] = task, kept, answers
    return {
        "kept": len(kept),
        "removed": sum(f.rows for f in findings if f.action == "removed"),
        "flagged": sum(f.rows for f in findings if f.action == "flagged"),
        "by_check": {f.check: f.rows for f in findings},
    }


async def make_rows(context: Context) -> dict[str, Any]:
    task, kept, answers = context.memory["cleaned"]
    facts = {"rows": 0, "method": "pattern", "told_apart": None, "used": False}
    most = 0
    if task.job != "new_kind" and kept:
        most = min(made_up.most_per_problem(answers, task.numeric), context.settings.made_up_per_problem)
    if most:
        real = [row.values for row in kept]
        more, _ = await asyncio.to_thread(
            made_up.make, task.kinds, real, answers, task.numeric, exam_copy(task), most
        )
        if more:
            apart = await asyncio.to_thread(made_up.told_apart, task.trained_kinds, real, more)
            # `used` is known once the models have been checked with and without them.
            facts |= {"rows": len(more), "told_apart": apart, "used": None}
    return facts


async def live_answers(context: Context, pool: Pool, task: Task) -> list[Any] | None:
    """What answers this job now, on the exam rows: the live model, else the built-in one. None for nothing."""
    if not pool.exam or task.job == "new_kind":
        return None
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        live = await live_models(session, workspace)
        rows = [row.masked_payload for row in pool.exam]
        if task.job == "column":
            current = next((m for m in live if m.job == "column" and m.target == task.target), None)
            if current is None:
                return None
            found, _, _ = await refit(session, pool, current, context.engine.gpu)
            return answered(found.task, await found.model.answers(rows))
        if not live:
            return await built_in_answers(context.engine.gpu, pool, task.numeric)
        scorer, bundle = await scorer_for(session, workspace, pool.policy, context.engine.gpu)
    # A name of its own: trying the live model must not replace what the worker holds for live orders.
    bundle = bundle.model_copy(update={"workspace_id": f"workshop:{workspace.slug}"})
    scores = await score_features(scorer, bundle, rows, Meter(), persist=False)
    if not task.numeric:
        return [score.predicted_class for score in scores]
    if any(score.quantiles is None for score in scores):
        return await built_in_answers(context.engine.gpu, pool, task.numeric)
    return [score.quantiles["p50"] for score in scores]


async def train_models(context: Context) -> dict[str, Any]:
    pool = context.memory["pool"]
    jobs = context.memory["jobs"]
    results: list[JobResult] = []
    live: dict[tuple[str, str], list[Any] | None] = {}
    facts: dict[str, Any] = {"jobs": [], "families": [], "fits": 0, "done": 0, "total": 0}

    def progress(done: int, total: int, family: str, job: str) -> None:
        facts["done"], facts["total"] = facts["fits"] + done, facts["fits"] + total
        context.progress(facts)

    async with context.engine.training:
        for job, target in jobs:
            try:
                said = await live_answers(context, pool, prepare(pool, job, target))
                result = await train_job(
                    pool,
                    job,
                    target,
                    context.engine.gpu,
                    live=said,
                    progress=progress,
                    per_problem=context.settings.made_up_per_problem,
                )
            except Rejected:
                # Without a named job, one the data cannot carry is left out; the first is the point of the run.
                if context.args.get("job") or (job, target) == jobs[0]:
                    raise
                continue
            results.append(result)
            live[job, target] = said
            facts["fits"] = facts["done"] = facts["total"]
            facts["jobs"].append(job)
            facts["families"] += [f.family for f in result.families if f.family not in facts["families"]]
    context.memory["results"], context.memory["live"] = results, live
    context.facts("make_rows")["used"] = results[0].uses_made_up
    return facts


async def compare_models(context: Context) -> dict[str, Any]:
    picked = []
    for result in context.memory["results"]:
        others = sorted(
            (f for f in result.families if f.family != result.family), key=lambda f: -f.check.value
        )
        picked.append(
            {
                "job": result.job,
                "target": result.target,
                "family": result.family,
                "score": result.check.value,
                "runner_up": others[0].family if others else None,
                "runner_up_score": others[0].check.value if others else None,
                "families": [
                    {
                        "family": entry.family,
                        "score": entry.check.value,
                        "low": entry.check.low,
                        "high": entry.check.high,
                        "used_made_up": entry.uses_made_up,
                    }
                    for entry in sorted(result.families, key=lambda f: -f.check.value)
                ],
            }
        )
    return {"picked": picked}


def live_score(pool: Pool, result: JobResult, said: list[Any] | None) -> float | None:
    """The live model's score on the rows the new one sat, on the same scale."""
    task = prepare(pool, result.job, result.target)
    rows, truth = sitting(task)
    if said is None or result.exam is None:
        return None
    theirs = [said[i] for i in rows]
    if not task.numeric:
        return macro_f1(truth, theirs)
    usual = np.mean(np.abs(np.array(truth) - np.median(result.answers)))
    miss = np.mean(np.abs(np.array(truth) - theirs))
    return max(0.0, float(100 * (1 - miss / usual))) if usual else 0.0


def unjudged(exam: Any) -> str:
    """Why a model has no verdict: it sat no exam, or nothing is at work to hold it against."""
    return "nothing_live" if exam else "no_exam"


async def final_exam(context: Context) -> dict[str, Any]:
    """Shows each new model beside the live one, and stores them all as tested."""
    pool = context.memory["pool"]
    facts = []
    for result in context.memory["results"]:
        said = context.memory["live"][result.job, result.target]
        judged = result.verdict
        facts.append(
            {
                "job": result.job,
                "target": result.target,
                "new": result.exam.score if result.exam else None,
                "live": live_score(pool, result, said),
                "outcome": judged.outcome if judged else unjudged(result.exam),
                "chance_better": judged.chance_better if judged else None,
            }
        )
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        models = await store.save_run(session, workspace, pool, context.memory["results"])
        await session.commit()
    context.state["models"] = [str(model.id) for model in models]
    context.state["data_version"] = str(models[0].data_version_id)
    return {"results": facts}


async def new_models(context: Context, session: Any) -> list[TrainedModel]:
    ids = [uuid.UUID(model_id) for model_id in context.state["models"]]
    found = {m.id: m for m in await session.scalars(select(TrainedModel).where(TrainedModel.id.in_(ids)))}
    return [found[model_id] for model_id in ids if model_id in found]


async def trial_run(context: Context) -> dict[str, Any]:
    """The new models on orders already answered that they did not learn from, against what was answered then.

    A model is not tried on a row it was trained on: it would be right about nearly every one."""
    facts: dict[str, Any] = {"orders": 0, "same": 0, "changed": [], "right_before": 0, "right_after": 0}
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        models = await new_models(context, session)
        problem = next((m for m in models if m.job == "problem"), None)
        if problem is None:
            return facts
        decisions = list(
            await session.scalars(
                select(StreamDecision)
                .where(StreamDecision.workspace_id == workspace.id)
                .order_by(StreamDecision.created_at.desc())
                .limit(TRIAL_ORDERS)
            )
        )
        policy = await active_policy(session, workspace)
        kinds = feature_kinds(workspace, policy)
        data = await session.get(DataVersion, problem.data_version_id)
        learned = {key(data.rows[i]["values"], kinds) for i in problem.recipe["kept"]}
        decisions = [d for d in decisions if key(d.masked_payload, kinds) not in learned]
        if not decisions:
            return facts
        outcomes = dict(
            (
                await session.execute(
                    select(WorkspaceRow.external_row_id, WorkspaceRow.ground_truth_label).where(
                        WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == "stream"
                    )
                )
            ).all()
        )
        scorer, bundle = await scorer_for(session, workspace, policy, context.engine.gpu, trial=models)
    bundle = bundle.model_copy(update={"workspace_id": f"workshop:{workspace.slug}"})
    rows = [decision.masked_payload for decision in decisions]
    scores = await score_features(scorer, bundle, rows, Meter(), persist=False)
    for decision, score in zip(decisions, scores, strict=True):
        truth = decision.ground_truth_label or outcomes.get(decision.external_row_id)
        before, after = decision.predicted_class, score.predicted_class
        facts["orders"] += 1
        facts["right_before"] += before == truth
        facts["right_after"] += after == truth
        if before == after:
            facts["same"] += 1
        elif len(facts["changed"]) < TRIAL_EXAMPLES:
            change = TrialChange(
                decision_id=decision.id,
                external_row_id=decision.external_row_id,
                before=before,
                after=after,
                right=None if truth is None else {before: "before", after: "after"}.get(truth, "neither"),
            )
            facts["changed"].append(change.model_dump(mode="json"))
    return facts


async def go_live(context: Context) -> dict[str, Any]:
    """Offers every new model that is not worse and loses no problem. A yes puts the offered ones live.

    A run that may finish alone does so only for models that are better on the exam.
    """
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        offered, kept, judged, unsure = [], [], [], {}
        for model in await new_models(context, session):
            verdict = model.results["verdict"]
            entry = {"job": model.job, "target": model.target}
            if verdict and (verdict["outcome"] == "worse" or verdict["lost_problems"]):
                reason = "loses_problems" if verdict["lost_problems"] else "worse"
                kept.append(entry | {"reason": reason})
                continue
            offer = entry | {"model_id": str(model.id), "family": model.family, "number": model.number}
            offered.append(offer)
            unsure[offer["model_id"]] = unjudged(model.results["exam"])
            if model.results["verdict"]:
                judged.append((offer, store.model_out(model, 0).verdict))
        if not offered:
            return {"live": [], "kept": kept}
        ask = NeedsYou({"live": offered, "kept": kept})
        if workspace.is_stopped:
            raise ask
        if not context.approved():
            better = [offer for offer, verdict in judged if finish_alone(verdict)]
            if not (context.settings.finish_alone and better and len(better) == len(judged)):
                raise ask
            kept += [
                {"job": o["job"], "target": o["target"], "reason": unsure[o["model_id"]]}
                for o in offered
                if o not in better
            ]
            offered = better
        for offer in offered:
            body = GoLive(job=offer["job"], target=offer["target"], model_id=uuid.UUID(offer["model_id"]))
            await store.go_live(session, context.actor, workspace, body)
        await session.commit()
    return {"live": offered, "kept": kept}


async def report(context: Context) -> dict[str, Any]:
    return {
        "ms": sum(step.ms or 0 for step in context.steps),
        "summary": {
            "models": len(context.state["models"]),
            "live": len(context.facts("go_live")["live"]),
            "data_version": context.state["data_version"],
        },
    }


KIND = Kind(
    steps={
        "collect_rows": collect_rows,
        "clean_rows": clean_rows,
        "make_rows": make_rows,
        "train_models": train_models,
        "compare_models": compare_models,
        "final_exam": final_exam,
        "trial_run": trial_run,
        "go_live": go_live,
        "report": report,
    },
    permission="train_models",
    defaults=WorkflowSettings(after_corrections=10),
)
