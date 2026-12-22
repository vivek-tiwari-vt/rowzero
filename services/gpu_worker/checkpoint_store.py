import os
from collections.abc import Mapping
from typing import Protocol
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from contracts import GPUContextBundle

PREFIX = "contexts/"
TIMEOUT_S = 4


class Objects(Protocol):
    label: str

    def put(self, key: str, body: bytes) -> None: ...

    def get(self, key: str) -> bytes: ...

    def keys(self, prefix: str) -> list[str]: ...

    def delete(self, key: str) -> None:
        """A key that is not there is not an error."""


class MemoryObjects:
    """Used when no S3 endpoint is configured. Nothing survives a restart, and `/health` says so."""

    label = "memory (not durable)"

    def __init__(self) -> None:
        self.blobs: dict[str, bytes] = {}

    def put(self, key: str, body: bytes) -> None:
        self.blobs[key] = body

    def get(self, key: str) -> bytes:
        return self.blobs[key]

    def keys(self, prefix: str) -> list[str]:
        return sorted(key for key in self.blobs if key.startswith(prefix))

    def delete(self, key: str) -> None:
        self.blobs.pop(key, None)


class S3Objects:
    def __init__(self, endpoint_url: str, access_key: str, secret_key: str, bucket: str, region: str) -> None:
        self.label = f"s3://{bucket}"
        self.bucket = bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=endpoint_url,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name=region,
            config=Config(
                s3={"addressing_style": "path"},
                retries={"max_attempts": 2},
                connect_timeout=TIMEOUT_S,
                read_timeout=TIMEOUT_S,
            ),
        )
        try:
            self.client.head_bucket(Bucket=bucket)
        except ClientError as error:
            if error.response["Error"]["Code"] not in ("404", "NoSuchBucket"):
                raise
            self.client.create_bucket(Bucket=bucket)

    def put(self, key: str, body: bytes) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType="application/json")

    def get(self, key: str) -> bytes:
        return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def keys(self, prefix: str) -> list[str]:
        pages = self.client.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix)
        return sorted(item["Key"] for page in pages for item in page.get("Contents", []))

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)


class CheckpointStore:
    """One JSON object per workspace: the context bundle the worker is serving."""

    def __init__(self, objects: Objects) -> None:
        self.objects = objects

    @property
    def label(self) -> str:
        return self.objects.label

    def _key(self, workspace_id: str) -> str:
        return PREFIX + quote(workspace_id, safe="") + ".json"

    def save(self, bundle: GPUContextBundle) -> None:
        self.objects.put(self._key(bundle.workspace_id), bundle.model_dump_json().encode())

    def delete(self, workspace_id: str) -> None:
        self.objects.delete(self._key(workspace_id))

    def load_all(self) -> list[GPUContextBundle]:
        return [
            GPUContextBundle.model_validate_json(self.objects.get(key)) for key in self.objects.keys(PREFIX)
        ]


def store_from_env(env: Mapping[str, str] = os.environ) -> CheckpointStore:
    if not env.get("S3_ENDPOINT_URL"):
        return CheckpointStore(MemoryObjects())
    return CheckpointStore(
        S3Objects(
            endpoint_url=env["S3_ENDPOINT_URL"],
            access_key=env["S3_ACCESS_KEY_ID"],
            secret_key=env["S3_SECRET_ACCESS_KEY"],
            bucket=env["S3_BUCKET_NAME"],
            region=env.get("S3_REGION", "us-east-1"),
        )
    )
