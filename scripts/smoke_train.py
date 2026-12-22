"""The first real run on Nebius, by hand only: a 30-step job on the smallest model (docs/09, 9.10).

    make smoke-train TEAM=<id> SMOKE_ARGS='--approve-usd 2'

It spends real money. The team must have been allowed to rent, and the settings must be there.
"""

import argparse
import asyncio
import json
import os
import sys
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select

from app.config import REPO_ROOT, Settings, get_settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import Rental, Team, User
from app.services.access import Viewer
from app.services.own_ai.bucket import Bucket, Pair, Question
from app.services.own_ai.rentals import JobSpec, Rentals, connect

BASE = "HuggingFaceTB/SmolLM2-360M-Instruct"
# L40S is $1.548 an hour (docs.nebius.com, read 2026-12-21); the rest is a dear allowance for a 100 GiB disk.
USD_PER_HOUR = Decimal("1.57")
# The job's own time limit at Nebius is then one hour, so this is the most it can cost.
AT_MOST_USD = USD_PER_HOUR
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


async def follow(rentals: Rentals, bucket: Bucket, run: str, rental_id: uuid.UUID) -> tuple[Rental, dict]:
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
        await asyncio.sleep(30)


def report(rental: Rental, files: dict, asked: int) -> None:
    used = json.loads(files.get("used.json", b"{}"))
    answered = len(files.get("answers_before.jsonl", b"").splitlines())
    rows = [
        ("Ended as", f"{rental.state} {rental.error or ''}".strip()),
        ("Finished cleanly", "yes" if "done.json" in files else files.get("failed.json", b"no").decode()),
        ("Is getting ready billed?", "compare the two times below with the Nebius bill"),
        ("  asked at", str(rental.started_at)),
        ("  first seen running", str(files["running_at"])),
        ("Did the image read the family?", f"{answered} of {asked} questions answered untrained"),
        ("Does the endpoint load the LoRA and answer alike?", "not checked by this script"),
        ("Does an endpoint whose container ends stop costing?", "not checked by this script"),
        ("Estimate, at most", f"${AT_MOST_USD}"),
        ("Counted by us", f"${rental.spent_usd} (the bill is the truth)"),
        ("Seconds per stage", json.dumps(used.get("seconds"))),
        ("GPU, peak memory", f"{used.get('gpu')}, {used.get('peak_memory_bytes')}"),
        ("Versions", json.dumps(used.get("versions"))),
    ]
    for name, value in rows:
        print(f"{name:52} {value}")


async def main() -> None:
    arguments = argparse.ArgumentParser(description=__doc__)
    arguments.add_argument("--approve-usd", type=Decimal, help="the most you agree to spend")
    approved = arguments.parse_args().approve_usd
    config = get_settings()
    if missing := missing_settings(config):
        sys.exit("Set these first: " + ", ".join(missing))
    print(f"Estimate: one L40S for at most one hour at ${USD_PER_HOUR} = at most ${AT_MOST_USD}.")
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
    bucket = Bucket.connect(config)
    run = uuid.uuid4()
    learn = [Pair(f"l{i}", q, a) for i, (q, a) in enumerate(examples(THINGS[:16]))]
    tune = [Pair(f"t{i}", q, a) for i, (q, a) in enumerate(examples(THINGS[16:18]))]
    exam = [Question(f"e{i}", q) for i, (q, _) in enumerate(examples(THINGS[18:20]))]
    questions = [Question(row.id, row.question) for row in tune] + exam
    recipe = {
        "base": BASE,
        "revision": "main",
        "prompt": f"Sort the customer message. Answer with one word: {', '.join(TOPICS)}.",
        "max_new_tokens": 8,
        "rounds": 10,
        "max_steps": 30,
    }
    script = (REPO_ROOT / "services" / "trainer" / "train.py").read_bytes()
    await bucket.put_run(str(run), recipe, learn, tune, questions, script)
    rental = await rentals.start(
        datetime.now(UTC),
        Viewer("member", user=user, team=team),
        own_ai_id=run,
        own_ai_name="Smoke test",
        own_model_id=None,
        machine=JobSpec(gpu="l40s", run=str(run), disk_gb=100),
        usd_per_hour=USD_PER_HOUR,
        limit_usd=AT_MOST_USD,
    )
    try:
        rental, files = await follow(rentals, bucket, str(run), rental.id)
        report(rental, files, len(questions))
    finally:
        # Also on Ctrl-C: nothing of this run may be left running.
        if left := await rentals.stop_all(datetime.now(UTC), own_ai_ids=[run]):
            print(f"NOT CONFIRMED STOPPED: {left[0].name}. Look in the Nebius console now.")
        print(f"The run's files are in the bucket under runs/{run}/.")
        await rentals.cloud.aclose()
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
