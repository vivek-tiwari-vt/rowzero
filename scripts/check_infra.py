"""Prove from the host that Postgres, Redis and the S3 store answer real requests.

An open port is not proof: Podman's port forwarder accepts the connection even when
nothing behind it replies, so each check waits for a protocol-level answer.
"""

import os
import socket
import struct
import sys
from pathlib import Path
from urllib.parse import urlparse

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from verify_phase0 import load_dotenv_simple

ROOT = Path(__file__).resolve().parent.parent
TIMEOUT_S = 5
POSTGRES_SSL_REQUEST = struct.pack("!II", 8, 80877103)
PROBE_KEY = "infra-check/probe.json"
PROBE_BODY = b'{"ok": true}'
RECOVERY = (
    "Recreate the compose network: `podman compose down` (volumes are kept), "
    "`podman network rm rowzero_default` if it still exists, then `make infra-up`."
)


def exchange(url: str, payload: bytes) -> bytes:
    target = urlparse(url)
    with socket.create_connection((target.hostname, target.port), timeout=TIMEOUT_S) as sock:
        sock.sendall(payload)
        return sock.recv(16)


def check_postgres() -> str:
    reply = exchange(os.environ["DATABASE_URL"], POSTGRES_SSL_REQUEST)
    if reply not in (b"N", b"S"):
        raise RuntimeError(f"unexpected reply {reply!r}")
    return "answered the SSL negotiation request"


def check_redis() -> str:
    reply = exchange(os.environ["REDIS_URL"], b"PING\r\n")
    if not reply.startswith(b"+PONG"):
        raise RuntimeError(f"unexpected reply {reply!r}")
    return "PONG"


def check_object_store() -> str:
    s3 = boto3.client(
        "s3",
        endpoint_url=os.environ["S3_ENDPOINT_URL"],
        aws_access_key_id=os.environ["S3_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["S3_SECRET_ACCESS_KEY"],
        region_name=os.environ["S3_REGION"],
        config=Config(
            s3={"addressing_style": "path"},
            retries={"max_attempts": 1},
            connect_timeout=TIMEOUT_S,
            read_timeout=TIMEOUT_S,
        ),
    )
    bucket = os.environ["S3_BUCKET_NAME"]
    if bucket not in [b["Name"] for b in s3.list_buckets()["Buckets"]]:
        s3.create_bucket(Bucket=bucket)
    s3.put_object(Bucket=bucket, Key=PROBE_KEY, Body=PROBE_BODY)
    stored = s3.get_object(Bucket=bucket, Key=PROBE_KEY)["Body"].read()
    s3.delete_object(Bucket=bucket, Key=PROBE_KEY)
    if stored != PROBE_BODY:
        raise RuntimeError(f"read back {stored!r}")
    return f"put, get and delete in bucket {bucket}"


CHECKS = {
    "postgres (DATABASE_URL)": check_postgres,
    "redis (REDIS_URL)": check_redis,
    "object store (S3_ENDPOINT_URL)": check_object_store,
}


def main() -> int:
    load_dotenv_simple(ROOT / ".env")
    load_dotenv_simple(ROOT / ".env.example")
    failed = False
    for name, check in CHECKS.items():
        try:
            print(f"  [OK]   {name}: {check()}")
        except (OSError, RuntimeError, BotoCoreError, ClientError) as exc:
            failed = True
            print(f"  [FAIL] {name}: {type(exc).__name__}: {exc}")
    if failed:
        print(f"=== infra check FAILED === {RECOVERY}")
        return 1
    print("=== infra check PASSED ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
