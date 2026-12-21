import hashlib
import hmac
import io
import math
import re
from typing import Any

import pandas as pd

from app.schemas.profile import ColumnKind, ColumnProfile, PiiKind, SchemaProfile

MAX_ROWS = 100_000
MAX_LEVER_OPTIONS = 8
MAX_LISTED_VALUES = 10
MAX_CATEGORIES = 50
FREE_TEXT_MIN_WORDS = 3
PII_MATCH_RATE = 0.5
TIMESTAMP_MATCH_RATE = 0.9
TIMESTAMP_SAMPLE = 500

EMAIL = r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"
SSN = r"\d{3}-\d{2}-\d{4}"
CARD = r"\d(?:[ -]?\d){12,18}"
PHONE = r"(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}"
PHONE_DIGITS = r"\+?\d{10,12}"
ID_VALUE = r"[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*"
ID_NAME = re.compile(r"(?:^|_)id$", re.IGNORECASE)
NAME_HINTS: dict[PiiKind, re.Pattern[str]] = {
    "phone": re.compile(r"phone|mobile|tel", re.IGNORECASE),
    "ssn": re.compile(r"ssn|social", re.IGNORECASE),
}
INLINE_PII = re.compile(rf"(?P<email>{EMAIL})|(?P<ssn>\b{SSN}\b)|(?P<card>\b{CARD}\b)|(?P<phone>{PHONE})")


def luhn_valid(digits: str) -> bool:
    total = 0
    for index, char in enumerate(reversed(digits)):
        digit = int(char)
        if index % 2:
            digit = digit * 2 - 9 if digit > 4 else digit * 2
        total += digit
    return total % 10 == 0


def is_card(value: str) -> bool:
    digits = re.sub(r"[ -]", "", value)
    return digits.isdigit() and 13 <= len(digits) <= 19 and luhn_valid(digits)


def read_table(data: bytes, filename: str) -> pd.DataFrame:
    if filename.lower().endswith(".parquet"):
        frame = pd.read_parquet(io.BytesIO(data))
    elif filename.lower().endswith(".csv"):
        frame = pd.read_csv(io.BytesIO(data))
    else:
        raise ValueError(f"Unsupported file type for {filename!r}: upload a .csv or .parquet file.")
    if len(frame) > MAX_ROWS:
        raise ValueError(f"{filename!r} has {len(frame)} rows; the limit is {MAX_ROWS}.")
    return frame


def as_text(present: pd.Series) -> pd.Series:
    """Non-null cells as strings. A blank cell turns an integer column into floats, so 4111.0 reads as 4111."""
    if pd.api.types.is_float_dtype(present) and (present % 1 == 0).all():
        return present.astype("int64").astype(str)
    return present.astype(str)


def detect_pii(name: str, values: pd.Series) -> PiiKind | None:
    """`values` are the non-null cells as strings."""
    if values.empty:
        return None

    def rate(pattern: str) -> float:
        return float(values.str.fullmatch(pattern).mean())

    if rate(EMAIL) >= PII_MATCH_RATE:
        return "email"
    if rate(SSN) >= PII_MATCH_RATE or (NAME_HINTS["ssn"].search(name) and rate(r"\d{9}") >= PII_MATCH_RATE):
        return "ssn"
    card_shaped = values[values.str.fullmatch(CARD)]
    if len(card_shaped) >= PII_MATCH_RATE * len(values) and card_shaped.map(is_card).mean() >= PII_MATCH_RATE:
        return "card"
    if rate(PHONE) >= PII_MATCH_RATE or (
        NAME_HINTS["phone"].search(name) and rate(PHONE_DIGITS) >= PII_MATCH_RATE
    ):
        return "phone"
    return None


def looks_like_timestamps(values: pd.Series) -> bool:
    sample = values.head(TIMESTAMP_SAMPLE)
    if sample.str.len().mean() < 8:
        return False
    parsed = pd.to_datetime(sample, errors="coerce", format="ISO8601", utc=True)
    return bool(parsed.notna().mean() >= TIMESTAMP_MATCH_RATE)


def infer_kind(name: str, column: pd.Series, values: pd.Series, cardinality: int, is_pii: bool) -> ColumnKind:
    if pd.api.types.is_datetime64_any_dtype(column):
        return "timestamp"
    all_unique = cardinality == len(values) > 1
    if pd.api.types.is_bool_dtype(column):
        return "categorical"
    if pd.api.types.is_numeric_dtype(column):
        return (
            "id"
            if all_unique and ID_NAME.search(name) and pd.api.types.is_integer_dtype(column)
            else "numeric"
        )
    if values.empty:
        return "categorical"
    if not is_pii and all_unique and values.str.fullmatch(ID_VALUE).all():
        return "id"
    if looks_like_timestamps(values):
        return "timestamp"
    if values.str.split().str.len().mean() >= FREE_TEXT_MIN_WORDS or cardinality > MAX_CATEGORIES:
        return "free_text"
    return "categorical"


def listed_values(present: pd.Series) -> list[str | int | float]:
    """Distinct values, most frequent first, as plain JSON scalars."""
    values: list[str | int | float] = []
    for value in present.value_counts().index.tolist():
        if isinstance(value, float) and value.is_integer():
            value = int(value)
        values.append(value if isinstance(value, int | float) and not isinstance(value, bool) else str(value))
    return values


def profile_frame(frame: pd.DataFrame, target_column: str | None = None) -> SchemaProfile:
    columns = []
    for name in frame.columns:
        column = frame[name]
        present = column.dropna()
        values = as_text(present)
        cardinality = int(present.nunique())
        pii_kind = detect_pii(name, values)
        kind = infer_kind(name, column, values, cardinality, pii_kind is not None)
        columns.append(
            ColumnProfile(
                name=name,
                kind=kind,
                null_rate=float(column.isna().mean()) if len(column) else 0.0,
                cardinality=cardinality,
                pii_kind=pii_kind,
                pii_masked=pii_kind is not None,
                values=listed_values(present)
                if pii_kind is None and cardinality <= MAX_LISTED_VALUES
                else [],
                lever_candidate=(
                    name != target_column
                    and pii_kind is None
                    and kind in ("categorical", "numeric")
                    and 2 <= cardinality <= MAX_LEVER_OPTIONS
                    and cardinality < len(present)
                ),
            )
        )
    return SchemaProfile(row_count=len(frame), columns=columns)


def mask_value(value: Any, kind: PiiKind, key: bytes) -> str:
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    digest = hmac.new(key, str(value).encode(), hashlib.sha256).hexdigest()[:12]
    return f"<{kind}:{digest}>"


def scrub_text(text: str, key: bytes) -> str:
    def replace(match: re.Match[str]) -> str:
        kind = match.lastgroup
        if kind == "card" and not is_card(match.group()):
            return match.group()
        return mask_value(match.group(), kind, key)

    return INLINE_PII.sub(replace, text)


def redact_row(row: dict[str, Any], profile: SchemaProfile, key: bytes) -> dict[str, Any]:
    """Mask PII columns and scrub PII written inside other text cells. Blank cells (None or NaN) become None."""
    pii_kinds = {column.name: column.pii_kind for column in profile.columns if column.pii_kind}
    redacted = {}
    for name, value in row.items():
        if value is None or (isinstance(value, float) and math.isnan(value)):
            redacted[name] = None
        elif name in pii_kinds:
            redacted[name] = mask_value(value, pii_kinds[name], key)
        elif isinstance(value, str):
            redacted[name] = scrub_text(value, key)
        else:
            redacted[name] = value
    return redacted
