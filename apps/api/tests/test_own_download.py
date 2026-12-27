"""A portable version belongs to its trainer and must reproduce the checked sorter offline."""

import asyncio
import json
import sys
from io import BytesIO
from pathlib import Path
from uuid import UUID
from zipfile import ZipFile

import httpx
import pytest
from sqlalchemy import select
from test_access import browser, member, sign_up
from test_own_live import V1, make, train, until

from app.models.entities import OwnAi, OwnExample, OwnModel
from app.services.own_ai import ways
from conftest import Api


async def evaluate(client: httpx.AsyncClient, own: str, *, can_open: bool = True) -> dict:
    run = await train(client, own, ways=["simple"])
    run = await until(client, run["id"], "needs_you", "failed", "done")
    assert run["status"] == ("needs_you" if can_open else "done"), run
    return (await client.get(f"{V1}/own-ai/{own}")).json()


async def test_owned_sorter_runs_offline_like_the_live_version(api: Api, tmp_path: Path) -> None:
    owner = browser(api)
    own = await make(owner)
    seen = await evaluate(owner, own)
    version = seen["models"][0]
    assert version["can_download"] and version["status"] == "tested"
    started = await owner.post(f"{V1}/workflow-runs/{seen['run_id']}/answer", json={"go": True})
    assert started.status_code == 200
    assert (await until(owner, seen["run_id"], "done", "failed"))["status"] == "done"

    async with api.app.state.sessions() as session:
        model = await session.get(OwnModel, UUID(version["id"]))
        clean = ways.load(model.recipe["model"]).dump()
        extra = json.loads(clean) | {"token": "no-secret-in-export"}
        model.recipe = model.recipe | {"model": json.dumps(extra), "notes": "no-secret-in-export"}
        model.weights_path = "../../no-secret-in-export"
        await session.commit()

    path = f"{V1}/own-models/{version['id']}/download"
    assert (await browser(api).get(path)).status_code == 404
    reply = await owner.get(path)
    assert reply.status_code == 200, reply.text
    assert reply.headers["content-type"] == "application/zip"
    assert reply.headers["content-disposition"] == 'attachment; filename="rowzero-sorter.zip"'
    assert reply.headers["cache-control"] == "private, no-store"
    with ZipFile(BytesIO(reply.content)) as archive:
        assert sorted(archive.namelist()) == ["README.md", "model.json", "predict.py", "report.json"]
        assert archive.read("model.json").decode() == clean
        assert json.loads(archive.read("report.json")) == {
            "model_number": version["number"],
            "exam_rows": version["exam"]["rows"],
            "macro_f1": pytest.approx(version["exam"]["after"]),
            "verification": version["referee"]["outcome"],
            "credits": [],
        }
        contents = b"".join(archive.read(name) for name in archive.namelist())
        assert b"no-secret-in-export" not in contents
        assert all(row["question"].encode() not in contents for row in model.exam_answers)
        assert all(text.encode() not in contents for text in model.recipe["learned"])
        archive.extractall(tmp_path)

    for question in ("I lost my debit card", "????"):
        answer = await owner.post(f"{V1}/own-ai/{seen['slug']}/ask", json={"question": question})
        assert answer.status_code == 200, answer.text
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            "-I",
            "-S",
            "predict.py",
            question,
            cwd=tmp_path,
            env={},
            stdout=asyncio.subprocess.PIPE,
        )
        stdout, _ = await process.communicate()
        assert process.returncode == 0
        result = json.loads(stdout)
        assert result["label"] == answer.json()["answer"]
        assert result["scores"] == pytest.approx(answer.json()["chances"])
        assert result["review"] is not answer.json()["is_clear"]


async def test_download_needs_training_permission_and_an_owned_project(api: Api) -> None:
    admin = browser(api)
    await sign_up(admin, "owner@shop.test")
    own = await make(admin)
    version = (await evaluate(admin, own))["models"][0]
    path = f"{V1}/own-models/{version['id']}/download"
    assert (await admin.get(path)).status_code == 200
    approver = await member(api, admin, "approver")
    assert (await approver.get(path)).status_code == 403

    async with api.app.state.sessions() as session:
        (await session.get(OwnAi, UUID(own))).owner_team_id = None
        await session.commit()
    assert not (await admin.get(f"{V1}/own-ai/{own}")).json()["models"][0]["can_download"]
    assert (await admin.get(path)).status_code == 403


async def test_unfinished_unsupported_or_unverifiable_versions_cannot_leave(api: Api) -> None:
    owner = browser(api)
    own = await make(owner)
    version = (await evaluate(owner, own))["models"][0]
    path = f"{V1}/own-models/{version['id']}/download"
    async with api.app.state.sessions() as session:
        model = await session.get(OwnModel, UUID(version["id"]))
        # A model trained before source snapshots is exportable only while its data can be accounted for.
        legacy = {k: v for k, v in model.recipe.items() if k != "sources"}
        model.recipe = legacy
        await session.commit()
        assert (await owner.get(path)).status_code == 200
        bad_weights = json.loads(model.recipe["model"])
        bad_weights["bias"][0] += 1000
        for key, value in (
            ("way", "trained"),
            ("way", "instructions"),
            ("status", "training"),
            ("referee", None),
            ("referee", model.referee | {"outcome": "blocked"}),
            ("exam_answers", []),
            ("exam_seal", "tampered"),
            ("recipe", legacy | {"learned": [*legacy["learned"], "missing original"]}),
            ("recipe", legacy | {"licence_use": "not_for_business"}),
            ("recipe", model.recipe | {"model": json.dumps(bad_weights)}),
            ("recipe", model.recipe | {"model": "not json"}),
        ):
            original = getattr(model, key)
            setattr(model, key, value)
            await session.commit()
            denied = await owner.get(path)
            assert denied.status_code == 422, (key, denied.status_code)
            setattr(model, key, original)
            await session.commit()


@pytest.mark.parametrize("licence", ["cc-by-4.0", "cc-by-nc-4.0", None])
async def test_removing_a_dataset_cannot_remove_its_restrictions_or_credit(
    api: Api, licence: str | None
) -> None:
    owner = browser(api)
    own = await make(owner)
    credit = {
        "title": "example/messages",
        "address": "https://huggingface.co/datasets/example/messages",
        "licence": licence,
    }
    async with api.app.state.sessions() as session:
        row = await session.scalar(select(OwnExample).where(OwnExample.own_ai_id == UUID(own)))
        row.source = "hugging_face"
        row.credit = credit | {"may_use": True, "private": "never share"}
        await session.commit()
    # The workflow itself skips opening a non-commercial dataset.
    can_open = licence != "cc-by-nc-4.0"
    seen = await evaluate(owner, own, can_open=can_open)
    version = seen["models"][0]
    assert version["can_download"] == (licence == "cc-by-4.0")
    if can_open:
        stopped = await owner.post(f"{V1}/workflow-runs/{seen['run_id']}/answer", json={"go": False})
        assert stopped.json()["status"] == "stopped", stopped.text
    removed = await owner.delete(f"{V1}/own-examples/{row.id}")
    assert removed.status_code == 204, removed.text
    reply = await owner.get(f"{V1}/own-models/{version['id']}/download")
    if licence == "cc-by-4.0":
        assert reply.status_code == 200
        with ZipFile(BytesIO(reply.content)) as archive:
            assert json.loads(archive.read("report.json"))["credits"] == [credit]
    else:
        assert reply.status_code == 422
