"""One JSON object per line on standard output: time, level, message, trace id and, for a request, route, status, ms.

An exception is logged by its type, a safe message and the lines it passed through, never by its full text.
"""

import json
import logging
import sys
import traceback
from datetime import UTC, datetime

from app.services.tracing import current_trace_id, describe


class JsonLine(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        line = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname.lower(),
            "message": record.getMessage(),
            "trace_id": current_trace_id(),
        }
        line |= {key: getattr(record, key) for key in ("route", "status", "ms") if key in record.__dict__}
        if record.exc_info and record.exc_info[1]:
            line["error"] = describe(record.exc_info[1])
            line["traceback"] = [
                f"{frame.filename}:{frame.lineno} {frame.name}"
                for frame in traceback.extract_tb(record.exc_info[2])
            ]
        return json.dumps(line, default=str)


def setup() -> None:
    """Sends every log through one handler and replaces uvicorn's access log, which prints addresses."""
    root = logging.getLogger()
    for handler in [known for known in root.handlers if isinstance(known.formatter, JsonLine)]:
        root.removeHandler(handler)
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonLine())
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    for name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(name)
        logger.handlers, logger.propagate = [], True
    logging.getLogger("uvicorn.access").disabled = True
    # httpx logs every address it calls, query string included.
    logging.getLogger("httpx").setLevel(logging.WARNING)
