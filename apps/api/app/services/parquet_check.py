"""Looks through an uploaded Parquet file in a process of its own, before the API reads it.

A few hundred bytes of Parquet can unpack to gigabytes, and the sizes the file states about itself are
written by whoever sends it. So the whole file is first read here, in small batches that are thrown away,
under a memory limit that ends this process and not the API.

Run as `python -m app.services.parquet_check <bytes of memory it may take>` with the file on standard input.
"""

import io
import os
import resource
import sys
import threading

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from app.schemas.profile import MAX_CELL_CHARS, MAX_COLUMNS

MAX_ROWS = 100_000
MAX_TEXT_CHARS = MAX_CELL_CHARS
# What a table may take in memory once its packing is undone.
MAX_UNPACKED_BYTES = 200 * 1024 * 1024
BATCH_ROWS = 100
# Exit codes: the file is refused with the sentence on standard output; it took too much memory.
REFUSED, TOO_MUCH_MEMORY = 3, 4


class TableRefused(ValueError):
    """A table that is too large or cannot be read. The message is for the person who uploaded it."""


def check_size(rows: int, columns: int) -> None:
    if rows > MAX_ROWS:
        raise TableRefused(f"The table has {rows:,} rows or more; the limit is {MAX_ROWS:,}.")
    if columns > MAX_COLUMNS:
        raise TableRefused(f"The table has more than {MAX_COLUMNS} columns.")


def too_much_text() -> TableRefused:
    return TableRefused(f"A text in the table is longer than {MAX_TEXT_CHARS:,} characters.")


def too_large() -> TableRefused:
    return TableRefused(f"Unpacked, the table is larger than {MAX_UNPACKED_BYTES // (1024 * 1024)} MB.")


def is_text(kind: pa.DataType) -> bool:
    if pa.types.is_dictionary(kind):
        kind = kind.value_type
    return (
        pa.types.is_string(kind)
        or pa.types.is_large_string(kind)
        or pa.types.is_binary(kind)
        or pa.types.is_large_binary(kind)
    )


def inspect(data: bytes) -> None:
    """Raises TableRefused for a file that is over a limit."""
    described = pq.ParquetFile(io.BytesIO(data))
    meta, schema = described.metadata, described.schema_arrow
    check_size(meta.num_rows, len(schema))
    if len(set(schema.names)) < len(schema.names):
        raise TableRefused("Two columns of the table have the same name.")
    groups = [meta.row_group(index) for index in range(meta.num_row_groups)]
    if sum(group.total_byte_size for group in groups) > MAX_UNPACKED_BYTES:
        raise too_large()
    if any(pa.types.is_nested(field.type) for field in schema):
        raise TableRefused("A column of the table holds lists or structures. Give each value its own column.")
    wide = [field.type.byte_width for field in schema if pa.types.is_fixed_size_binary(field.type)]
    if sum(wide) * meta.num_rows > MAX_UNPACKED_BYTES:
        raise too_large()
    # This packing stores a text as "the start of the one before, plus", which hides its real size.
    if any(
        "DELTA_BYTE_ARRAY" in group.column(column).encodings
        for group in groups
        for column in range(group.num_columns)
    ):
        raise TableRefused("This way of packing a Parquet file is not read. Save it again, or send a CSV.")
    texts = [field.name for field in schema if is_text(field.type)]
    rows, unpacked = 0, 0
    reader = pq.ParquetFile(io.BytesIO(data), read_dictionary=texts)
    for batch in reader.iter_batches(batch_size=BATCH_ROWS, use_threads=False):
        rows += batch.num_rows
        check_size(rows, batch.num_columns)
        for column in batch.columns:
            if not (pa.types.is_dictionary(column.type) and is_text(column.type)):
                unpacked += column.nbytes
                continue
            is_string = column.type.value_type in (pa.string(), pa.large_string())
            lengths = (pc.utf8_length if is_string else pc.binary_length)(column.dictionary)
            if (pc.max(lengths).as_py() or 0) > MAX_TEXT_CHARS:
                raise too_much_text()
            unpacked += pc.sum(lengths.take(column.indices)).as_py() or 0
        if unpacked > MAX_UNPACKED_BYTES:
            raise too_large()


def resident() -> int:
    """The memory this process holds, in bytes."""
    try:
        with open("/proc/self/statm") as statm:
            return int(statm.read().split()[1]) * resource.getpagesize()
    except OSError:  # macOS has no /proc; its peak figure, in bytes, is this process's own
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


def main() -> int:
    data = sys.stdin.buffer.read()
    limit = resident() + int(sys.argv[1])

    pause = threading.Event()

    def watch() -> None:
        while resident() <= limit:
            pause.wait(0.005)
        os._exit(TOO_MUCH_MEMORY)

    threading.Thread(target=watch, daemon=True).start()
    try:
        inspect(data)
    except TableRefused as error:
        sys.stdout.write(str(error))
        return REFUSED
    return 0


if __name__ == "__main__":
    sys.exit(main())
