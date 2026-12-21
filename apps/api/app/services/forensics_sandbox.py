import hashlib
import math
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import duckdb
import pandas as pd

ROW_LIMIT = 200
TIMEOUT_S = 5.0
MEMORY_LIMIT = "256MB"


class SqlRejected(ValueError):
    pass


@dataclass
class LedgerEntry:
    query_hash: str
    metric_label: str
    sql: str
    columns: list[str]
    rows: list[list[Any]]
    truncated: bool
    elapsed_ms: float


def query_hash(sql: str) -> str:
    return hashlib.sha256(sql.encode()).hexdigest()[:10]


def plain(value: Any) -> Any:
    """A JSON-safe cell: numbers, strings, booleans and None pass; anything else becomes text."""
    if value is None or isinstance(value, str | bool | int):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return str(value)


@dataclass
class ForensicsSandbox:
    """An in-memory DuckDB holding copies of a workspace's rows. It can read them and nothing else.

    A statement runs only if DuckDB's own parser says it is exactly one SELECT. File, network and
    extension access are switched off and the configuration is locked, so a SELECT cannot reach out either.
    """

    tables: dict[str, pd.DataFrame]
    row_limit: int = ROW_LIMIT
    timeout_s: float = TIMEOUT_S
    ledger: dict[str, LedgerEntry] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.db = duckdb.connect(":memory:")
        for name, frame in self.tables.items():
            self.db.register("incoming", frame)
            self.db.execute(f'CREATE TABLE "{name}" AS SELECT * FROM incoming')
            self.db.unregister("incoming")
        self.db.execute(f"SET memory_limit = '{MEMORY_LIMIT}'")
        self.db.execute("SET enable_external_access = false")
        self.db.execute("SET autoinstall_known_extensions = false")
        self.db.execute("SET autoload_known_extensions = false")
        self.db.execute("SET lock_configuration = true")

    def schema(self) -> dict[str, dict[str, str]]:
        return {
            name: {column: str(kind) for column, kind in zip(frame.columns, frame.dtypes, strict=True)}
            for name, frame in self.tables.items()
        }

    def check(self, sql: str) -> None:
        try:
            statements = self.db.extract_statements(sql)
        except duckdb.Error as error:
            raise SqlRejected(f"The SQL does not parse: {error}") from error
        if len(statements) != 1:
            raise SqlRejected(f"Send exactly one statement; this text holds {len(statements)}.")
        kind = statements[0].type
        if kind != duckdb.StatementType.SELECT:
            raise SqlRejected(
                f"Only SELECT (or WITH ... SELECT) may run here; this is a {kind.name} statement. "
                "The sandbox is read-only."
            )

    def run_readonly_sql(self, sql: str, metric_label: str) -> LedgerEntry:
        """Run one SELECT, keep at most `row_limit` rows, and record the result under its query_hash."""
        self.check(sql)
        cursor = self.db.cursor()
        timer = threading.Timer(self.timeout_s, cursor.interrupt)
        started = time.perf_counter()
        timer.start()
        try:
            cursor.execute(sql)
            fetched = cursor.fetchmany(self.row_limit + 1)
            columns = [column[0] for column in cursor.description]
        except duckdb.InterruptException as error:
            raise SqlRejected(f"The query ran longer than {self.timeout_s:g} s and was stopped.") from error
        except duckdb.Error as error:
            raise SqlRejected(f"DuckDB refused the query: {error}") from error
        finally:
            timer.cancel()
            cursor.close()
        entry = LedgerEntry(
            query_hash=query_hash(sql),
            metric_label=metric_label,
            sql=sql,
            columns=columns,
            rows=[[plain(cell) for cell in row] for row in fetched[: self.row_limit]],
            truncated=len(fetched) > self.row_limit,
            elapsed_ms=(time.perf_counter() - started) * 1000,
        )
        self.ledger[entry.query_hash] = entry
        return entry

    def close(self) -> None:
        self.db.close()
