"""The first real run on Nebius, by hand only: a 30-step job on the smallest model, then an endpoint that
serves what it learned (docs/09, 9.10). Nebius ends the job by itself but not the endpoint: if this script
is killed, delete the endpoint in the console.

    make smoke-train TEAM=<id> SMOKE_ARGS='--approve-usd 3'

It spends real money. The team must have been allowed to rent, and the settings must be there.
"""

import argparse
import asyncio
import json
import os
import secrets
import sys
import uuid
from datetime import UTC, datetime
from decimal import Decimal

import httpx
from pydantic import SecretStr
from sqlalchemy import select

from app.config import REPO_ROOT, Settings, get_settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import Rental, Team, User
from app.services.access import Viewer
from app.services.own_ai.bucket import Bucket, Pair, Question
from app.services.own_ai.rentals import EndpointSpec, JobSpec, Rentals, connect, holds_a_machine
from app.services.workspaces import Rejected

BASE = "HuggingFaceTB/SmolLM2-360M-Instruct"
# L40S is $1.548 an hour (docs.nebius.com, read 2026-12-21); the rest is a dear allowance for a 100 GiB disk.
USD_PER_HOUR = Decimal("1.57")
# The job's own time limit at Nebius is then one hour, so this is the most it can cost.
JOB_USD = USD_PER_HOUR
# About half an hour of the endpoint that serves what the job trained; it is stopped when this is reached.
ENDPOINT_USD = Decimal("0.75")
AT_MOST_USD = JOB_USD + ENDPOINT_USD
TOPICS = {
    "billing": "I was charged twice for",
    "delivery": "Where is the parcel with",
    "returns": "I want to send back",
    "account": "I cannot sign in to see",
}
THINGS = [
    f"{colour} {thing}"
    for colour in ("red", "blue", "green", "black", "white")
    for thing in ("chair", "lamp", "desk", "shelf", "rug")
]


def missing_settings(config: Settings) -> list[str]:
    return config.nebius_missing + ([] if config.gpu_spend_limit_usd > 0 else ["GPU_SPEND_LIMIT_USD"])


def examples(things: list[str]) -> list[tuple[str, str]]:
    return [(f"{start} my {thing}.", topic) for thing in things for topic, start in TOPICS.items()]


async def follow(
    rentals: Rentals, bucket: Bucket, run: str, rental_id: uuid.UUID, pause_s: float
) -> tuple[Rental, dict]:
    files: dict[str, bytes] = {}
    running_at = None
    while True:
        now = datetime.now(UTC)
        await rentals.beat(now)
        async with rentals.sessions() as session:
            rental = await session.get(Rental, rental_id)
        running_at = running_at or (now if rental.state == "running" else None)
        new = await bucket.read_new(run, files.keys())
        files |= new
        for name in sorted(new):
            if name.startswith("progress/"):
                print(new[name].decode())
        print(f"{now:%H:%M:%S} UTC  {rental.state}  ${rental.spent_usd}")
        if rental.stopped_at:
            return rental, files | {"running_at": running_at}
        await asyncio.sleep(pause_s)


async def ask(http: httpx.AsyncClient, address: str, token: str, prompt: str, question: str) -> str:
    """One question to the endpoint, under the conditions train.py answered in."""
    url = address if "://" in address else f"http://{address}"
    response = await http.post(
        f"{url}/v1/chat/completions",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "model": "own",
            "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": question}],
            "temperature": 0,
            "max_tokens": 8,
            "chat_template_kwargs": {"enable_thinking": False},
        },
    )
    response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"].strip()


async def replay(
    rentals: Rentals,
    rental_id: uuid.UUID,
    http: httpx.AsyncClient,
    token: str,
    prompt: str,
    questions: list[Question],
    trained: dict[str, str],
    pause_s: float,
) -> str:
    """Ask the endpoint what the job was asked and say how many answers are the same."""
    while True:
        now = datetime.now(UTC)
        await rentals.beat(now)
        async with rentals.sessions() as session:
            rental = await session.get(Rental, rental_id)
        if rental.stopped_at:
            return f"NO: it ended first ({rental.error or rental.used.get('stopped_because')})"
        if rental.state == "running" and rental.address:
            await rentals.touch(now, rental_id)
            try:
                answers = [await ask(http, rental.address, token, prompt, row.question) for row in questions]
            except (httpx.HTTPError, KeyError, ValueError) as error:
                # The server inside takes a while to load the model.
                print(f"{now:%H:%M:%S} UTC  no answer yet: {type(error).__name__}")
            else:
                same = sum(a == trained.get(q.id) for q, a in zip(questions, answers, strict=True))
                return f"{same} of {len(questions)} answered as the training job did"
        await asyncio.sleep(pause_s)


def report(rental: Rental, files: dict, asked: int, served: str) -> None:
    used = json.loads(files.get("used.json", b"{}"))
    answered = len(files.get("answers_before.jsonl", b"").splitlines())
    rows = [
        ("Ended as", f"{rental.state} {rental.error or ''}".strip()),
        ("Finished cleanly", "yes" if "done.json" in files else files.get("failed.json", b"no").decode()),
        ("Is getting ready billed?", "compare the two times below with the Nebius bill"),
        ("  asked at", str(rental.started_at)),
        ("  first seen running", str(files["running_at"])),
        ("Did the image read the family?", f"{answered} of {asked} questions answered untrained"),
        ("Does the endpoint load the LoRA and answer alike?", served),
        ("Does an endpoint whose container ends stop costing?", "NOT CHECKED: a pass does not cover this"),
        ("Estimate, at most", f"${AT_MOST_USD}"),
        ("Training counted by us", f"${rental.spent_usd} (the bill is the truth)"),
        ("Seconds per stage", json.dumps(used.get("seconds"))),
        ("GPU, peak memory", f"{used.get('gpu')}, {used.get('peak_memory_bytes')}"),
        ("Versions", json.dumps(used.get("versions"))),
    ]
    for name, value in rows:
        print(f"{name:52} {value}")


async def strangers(rentals: Rentals) -> list[str]:
    """Running machines with this installation's name that this database never asked for."""
    async with rentals.sessions() as session:
        known = set(await session.scalars(select(Rental.name)))
    return [
        machine.name
        for machine in await rentals.cloud.list_ours()
        if machine.name.startswith(rentals.prefix) and holds_a_machine(machine) and machine.name not in known
    ]


async def smoke(
    rentals: Rentals, bucket: Bucket, viewer: Viewer, http: httpx.AsyncClient, pause_s: float = 30
) -> None:
    if names := await strangers(rentals):
        # The first beat would stop them, and they may be another server's.
        sys.exit(
            f"Nothing was started. This database does not know {', '.join(names)}. "
            "Is NEBIUS_INSTALLATION also another installation's name?"
        )
    run = uuid.uuid4()
    learn = [Pair(f"l{i}", q, a) for i, (q, a) in enumerate(examples(THINGS[:16]))]
    tune = [Pair(f"t{i}", q, a) for i, (q, a) in enumerate(examples(THINGS[16:18]))]
    exam = [Question(f"e{i}", q) for i, (q, _) in enumerate(examples(THINGS[18:20]))]
    questions = [Question(row.id, row.question) for row in tune] + exam
    prompt = f"Sort the customer message. Answer with one word: {', '.join(TOPICS)}."
    recipe = {
        "base": BASE,
        "revision": "main",
        "prompt": prompt,
        "max_new_tokens": 8,
        "rounds": 10,
        "max_steps": 30,
    }
    script = (REPO_ROOT / "services" / "trainer" / "train.py").read_bytes()
    await bucket.put_run(str(run), recipe, learn, tune, questions, script)

    async def rent(machine: JobSpec | EndpointSpec, limit_usd: Decimal) -> Rental:
        return await rentals.start(
            datetime.now(UTC),
            viewer,
            own_ai_id=run,
            own_ai_name="Smoke test",
            own_model_id=None,
            machine=machine,
            usd_per_hour=USD_PER_HOUR,
            limit_usd=limit_usd,
        )

    try:
        job = await rent(JobSpec(gpu="l40s", run=str(run), disk_gb=100), JOB_USD)
        job, files = await follow(rentals, bucket, str(run), job.id, pause_s)
        served = "NOT CHECKED: the job did not finish"
        if "done.json" in files:
            token = secrets.token_urlsafe(32)
            endpoint = EndpointSpec(
                gpu="l40s",
                run=str(run),
                disk_gb=100,
                base=BASE,
                revision="main",
                token=SecretStr(token),
            )
            lines = files.get("answers_after.jsonl", b"").decode().splitlines()
            trained = {row["id"]: row["answer"] for row in map(json.loads, lines)}
            try:
                rented = await rent(endpoint, ENDPOINT_USD)
            except Rejected as error:
                served = f"NOT CHECKED: {error}"
            else:
                served = await replay(rentals, rented.id, http, token, prompt, questions, trained, pause_s)
        report(job, files, len(questions), served)
    finally:
        # Also on Ctrl-C: nothing of this run may be left running. Nebius takes a moment to confirm.
        for _ in range(10):
            left = await rentals.stop_all(datetime.now(UTC), viewer, own_ai_ids=[run])
            if not left:
                break
            await asyncio.sleep(pause_s / 5)
        if left:
            print(f"NOT CONFIRMED STOPPED: {left[0].name}. Look in the Nebius console now.")
        print(f"The run's files are in the bucket under runs/{run}/.")


async def main() -> None:
    arguments = argparse.ArgumentParser(description=__doc__)
    arguments.add_argument("--approve-usd", type=Decimal, help="the most you agree to spend")
    approved = arguments.parse_args().approve_usd
    config = get_settings()
    if missing := missing_settings(config):
        sys.exit("Set these first: " + ", ".join(missing))
    print(
        f"Estimate, one L40S at ${USD_PER_HOUR} an hour: training at most ${JOB_USD}, "
        f"then an endpoint at most ${ENDPOINT_USD}, together ${AT_MOST_USD}."
    )
    print("Only this script stops the endpoint: if it is killed, look in the Nebius console.")
    if approved is None or approved < AT_MOST_USD:
        sys.exit(f"Nothing was started. To go ahead, add --approve-usd {AT_MOST_USD} or more.")

    engine = make_engine(config.database_url)
    await init_db(engine)
    sessions = make_sessions(engine)
    async with sessions() as session:
        team_id = os.environ.get("TEAM", "")
        try:
            team = await session.get(Team, uuid.UUID(team_id))
        except ValueError:
            sys.exit("Give the team that pays as TEAM=<id>.")
        user = await session.scalar(
            select(User).where(User.team_id == uuid.UUID(team_id), User.role == "admin")
        )
    if team is None or user is None:
        sys.exit("That team does not exist or has no admin.")

    rentals = connect(config, sessions)
    try:
        async with httpx.AsyncClient(timeout=30) as http:
            await smoke(rentals, Bucket.connect(config), Viewer("member", user=user, team=team), http)
    finally:
        await rentals.cloud.aclose()
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
