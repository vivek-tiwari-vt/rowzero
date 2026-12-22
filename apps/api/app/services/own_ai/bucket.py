"""Nebius Object Storage, where a training run's files go: `runs/<id>/in/…` and `runs/<id>/out/…`."""

import asyncio
import json
from collections.abc import Collection
from dataclasses import dataclass
from typing import Any

import boto3
from botocore.exceptions import ClientError

from app.config import Settings


@dataclass(frozen=True)
class Question:
    """What the machine is asked. It has no answer field, so an exam answer cannot be sent by mistake."""

    id: str
    question: str


@dataclass(frozen=True)
class Pair:
    """A question with its answer, for learning and tuning only."""

    id: str
    question: str
    answer: str


def _lines(rows: list[dict[str, str]]) -> bytes:
    return "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows).encode()


def _pair(row: Pair) -> dict[str, str]:
    return {"id": row.id, "question": row.question, "answer": row.answer}


class Bucket:
    def __init__(self, s3: Any, name: str) -> None:
        self._s3 = s3
        self._name = name

    @classmethod
    def connect(cls, settings: Settings) -> "Bucket":
        s3 = boto3.client(
            "s3",
            endpoint_url=f"https://storage.{settings.nebius_region}.nebius.cloud",
            region_name=settings.nebius_region,
            aws_access_key_id=settings.nebius_s3_key_id,
            aws_secret_access_key=settings.nebius_s3_secret.get_secret_value(),
        )
        return cls(s3, settings.nebius_bucket_name)

    async def put_run(
        self,
        run: str,
        recipe: dict[str, Any],
        learn: list[Pair],
        tune: list[Pair],
        questions: list[Question],
        script: bytes,
    ) -> None:
        """`questions` are the tune and exam rows. An asked question among the learning rows is refused."""
        if {row.id for row in learn} & {row.id for row in questions}:
            raise ValueError("A question to be asked is among the learning examples")
        files = {
            "recipe.json": json.dumps(recipe).encode(),
            "learn.jsonl": _lines([_pair(row) for row in learn]),
            "tune.jsonl": _lines([_pair(row) for row in tune]),
            # Named field by field: a subclass with an answer must not carry it along.
            "questions.jsonl": _lines([{"id": row.id, "question": row.question} for row in questions]),
            "train.py": script,
        }
        for name, body in files.items():
            await asyncio.to_thread(
                self._s3.put_object, Bucket=self._name, Key=f"runs/{run}/in/{name}", Body=body
            )

    async def read_new(self, run: str, seen: Collection[str]) -> dict[str, bytes]:
        """Files under `out/` whose names (such as `progress/000010.json`) are not in `seen`.

        The adapter is left where it is: the endpoint mounts it, and it is large.
        """
        prefix = f"runs/{run}/out/"
        return await asyncio.to_thread(self._read_new, prefix, seen)

    def _read_new(self, prefix: str, seen: Collection[str]) -> dict[str, bytes]:
        found = {}
        for key in self._keys(prefix):
            name = key.removeprefix(prefix)
            # A name ending in .tmp is still being written.
            if name not in seen and not name.startswith("adapter/") and not name.endswith(".tmp"):
                found[name] = self._s3.get_object(Bucket=self._name, Key=key)["Body"].read()
        return found

    def _keys(self, prefix: str) -> list[str]:
        pages = self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._name, Prefix=prefix)
        return [item["Key"] for page in pages for item in page.get("Contents", [])]

    async def read_json(self, run: str, path: str) -> Any | None:
        """`path` is relative to the run, such as `out/done.json`. None when it is not there."""
        try:
            reply = await asyncio.to_thread(self._s3.get_object, Bucket=self._name, Key=f"runs/{run}/{path}")
        except ClientError as error:
            if error.response["Error"]["Code"] == "NoSuchKey":
                return None
            raise
        return json.loads(await asyncio.to_thread(reply["Body"].read))

    async def delete_run(self, run: str) -> None:
        await asyncio.to_thread(self._delete, f"runs/{run}/")

    def _delete(self, prefix: str) -> None:
        for key in self._keys(prefix):
            self._s3.delete_object(Bucket=self._name, Key=key)
