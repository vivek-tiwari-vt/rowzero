import io
import json
import time

import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.schemas.seed import SeedTemplate
from app.services.profiler import (
    MAX_ROWS,
    is_card,
    profile_frame,
    read_table,
    redact_row,
    scrub_text,
)
from tests.conftest import DATASETS_DIR, PII_KEY

SLUGS = [
    "fintech_checkout",
    "supply_chain_tariff",
    "clinical_readmission",
    "saas_churn_guard",
    "nebius_gpu_finops",
    "cnc_yield_guard",
]
CARDS = ["4111 1111 1111 1111", "5555-5555-5555-4444", "4012888888881881", "378282246310005"]
SSNS = ["078-05-1120", "219-09-9999", "457-55-5462", "123-45-6789"]
PHONES = ["312-555-0141", "(415) 555-0199", "+1 646 555 0123", "202.555.0170"]
EMAILS = ["ana@example.com", "li.wei+ops@mail.example.org", "sam_42@corp.example.co.uk", "q@x.io"]


def stream_csv(slug: str) -> bytes:
    return (DATASETS_DIR / "templates" / "generated" / f"{slug}_stream.csv").read_bytes()


def as_parquet(frame: pd.DataFrame) -> bytes:
    buffer = io.BytesIO()
    frame.to_parquet(buffer)
    return buffer.getvalue()


def by_slug(templates: list[SeedTemplate], slug: str) -> SeedTemplate:
    return next(template for template in templates if template.slug == slug)


def digit_card(prefix: str) -> str:
    """Complete a 15-digit prefix with its Luhn check digit."""
    return next(prefix + check for check in "0123456789" if is_card(prefix + check))


@pytest.mark.parametrize("slug", SLUGS)
@pytest.mark.parametrize("file_type", ["csv", "parquet"])
def test_seed_schemas_profile_from_csv_and_parquet(
    templates: list[SeedTemplate], slug: str, file_type: str
) -> None:
    template = by_slug(templates, slug)
    frame = read_table(stream_csv(slug), f"{slug}.csv")
    if file_type == "parquet":
        frame = read_table(as_parquet(frame), f"{slug}.parquet")
    profile = profile_frame(frame, target_column=template.target_column)

    assert profile.row_count == 200
    assert [column.name for column in profile.columns] == list(frame.columns)
    assert profile.column(template.id_column).kind == "id"
    assert profile.column(template.free_text_column).kind == "free_text"
    assert profile.column(template.value_at_risk_column).kind == "numeric"
    assert all(column.null_rate == 0 for column in profile.columns)

    masked = {column.name for column in profile.columns if column.pii_masked}
    assert masked == set(template.pii_columns)

    candidates = {column.name for column in profile.columns if column.lever_candidate}
    assert {lever.column for lever in template.controllable_levers} <= candidates
    assert template.target_column not in candidates
    assert template.id_column not in candidates
    assert template.free_text_column not in candidates


@pytest.mark.parametrize("slug", SLUGS)
def test_redacted_seed_rows_never_contain_raw_pii(templates: list[SeedTemplate], slug: str) -> None:
    template = by_slug(templates, slug)
    frame = read_table(stream_csv(slug), f"{slug}.csv")
    profile = profile_frame(frame, target_column=template.target_column)
    for row in template.stream:
        redacted = redact_row(row, profile, PII_KEY)
        for column in template.pii_columns:
            assert str(row[column]) not in json.dumps(redacted)
        untouched = [name for name in row if name not in template.pii_columns]
        assert {name: redacted[name] for name in untouched} == {name: row[name] for name in untouched}


@pytest.mark.parametrize(
    ("name", "values", "kind"),
    [
        ("contact", EMAILS, "email"),
        ("callback", PHONES, "phone"),
        ("tax_ref", SSNS, "ssn"),
        ("payment_ref", CARDS, "card"),
        ("payment_ref", [int(card.replace(" ", "").replace("-", "")) for card in CARDS], "card"),
        ("patient_phone", [3125550141, 4155550199, 6465550123, 2025550170], "phone"),
        ("member_ssn", [123456789, 219099999, 457555462, 987654321], "ssn"),
        ("payment_ref", [4111111111111111, None, 4012888888881881, 378282246310005], "card"),
        ("patient_phone", [3125550141, 4155550199, None, 2025550170], "phone"),
        ("member_ssn", [None, 219099999, 457555462, 987654321], "ssn"),
        ("contact", [EMAILS[0], None, EMAILS[2], EMAILS[3]], "email"),
    ],
)
def test_pii_columns_are_flagged_and_masked(name: str, values: list, kind: str) -> None:
    frame = pd.DataFrame({"amount": [10.5, 20.0, 31.25, 44.0], name: values})
    profile = profile_frame(frame)
    column = profile.column(name)
    assert (column.pii_kind, column.pii_masked, column.lever_candidate) == (kind, True, False)
    assert not profile.column("amount").pii_masked

    for row in frame.to_dict(orient="records"):
        redacted = redact_row(row, profile, PII_KEY)
        assert redacted["amount"] == row["amount"]
        if pd.isna(row[name]):
            assert redacted[name] is None
            continue
        assert redacted[name].startswith(f"<{kind}:")
        assert str(row[name]) not in json.dumps(redacted)
        assert str(row[name]).removesuffix(".0") not in json.dumps(redacted)


def test_integer_pii_with_a_blank_csv_cell_is_still_masked() -> None:
    csv = b"order,card_on_file\n1,4111111111111111\n2,\n3,4012888888881881\n4,378282246310005\n"
    frame = read_table(csv, "orders.csv")
    assert frame["card_on_file"].dtype == "float64"
    profile = profile_frame(frame)
    assert profile.column("card_on_file").pii_kind == "card"
    redacted = json.dumps([redact_row(row, profile, PII_KEY) for row in frame.to_dict(orient="records")])
    for digits in ("4111111111111111", "4012888888881881", "378282246310005"):
        assert digits not in redacted
    whole = redact_row({"card_on_file": 4111111111111111}, profile, PII_KEY)
    blank_neighbour = redact_row({"card_on_file": 4111111111111111.0}, profile, PII_KEY)
    assert whole == blank_neighbour


def test_ordinary_numbers_are_not_mistaken_for_pii() -> None:
    frame = pd.DataFrame(
        {
            "order_total_cents": [1234567890123456, 2234567890123456, 3234567890123456, 4234567890123456],
            "population": [3125550141, 4155550199, 6465550123, 2025550170],
            "sku": ["AB-100", "AB-200", "AB-300", "AB-400"],
        }
    )
    assert not any(column.pii_masked for column in profile_frame(frame).columns)


def test_masking_is_stable_per_key_and_differs_across_keys() -> None:
    frame = pd.DataFrame({"contact": EMAILS})
    profile = profile_frame(frame)
    row = {"contact": EMAILS[0]}
    assert redact_row(row, profile, PII_KEY) == redact_row(row, profile, PII_KEY)
    assert redact_row(row, profile, PII_KEY) != redact_row(row, profile, b"another-key")


def test_column_kinds_cover_timestamps_booleans_and_empty_columns() -> None:
    frame = pd.DataFrame(
        {
            "seen_at": ["2027-03-01T10:00:00Z", "2027-03-01T10:05:00Z", "2027-03-02T08:30:00Z", None],
            "is_vip": [True, False, True, False],
            "blank": [None, None, None, None],
            "reading": [0.11, 0.52, 0.93, 0.34],
        }
    )
    profile = profile_frame(frame)
    assert profile.column("seen_at").kind == "timestamp"
    assert profile.column("seen_at").null_rate == 0.25
    assert profile.column("is_vip").kind == "categorical"
    assert profile.column("is_vip").lever_candidate
    assert (profile.column("blank").null_rate, profile.column("blank").cardinality) == (1.0, 0)
    assert profile.column("reading").kind == "numeric"
    assert not profile.column("reading").lever_candidate


def test_empty_table_profiles_without_error() -> None:
    profile = profile_frame(pd.DataFrame({"a": [], "b": []}))
    assert profile.row_count == 0
    assert [column.null_rate for column in profile.columns] == [0.0, 0.0]


def test_read_table_rejects_other_file_types_and_oversized_files() -> None:
    with pytest.raises(ValueError, match="upload a .csv or .parquet file"):
        read_table(b"{}", "rows.json")
    too_many = pd.DataFrame({"n": range(MAX_ROWS + 1)}).to_csv(index=False).encode()
    with pytest.raises(ValueError, match="the limit is 100,000"):
        read_table(too_many, "big.csv")


def test_profiling_100k_rows_takes_under_three_seconds(templates: list[SeedTemplate]) -> None:
    slug = "fintech_checkout"
    frame = read_table(stream_csv(slug), f"{slug}.csv")
    big = pd.concat([frame] * (MAX_ROWS // len(frame)), ignore_index=True)
    assert len(big) == MAX_ROWS
    started = time.perf_counter()
    profile = profile_frame(big, target_column=by_slug(templates, slug).target_column)
    elapsed = time.perf_counter() - started
    assert profile.row_count == MAX_ROWS
    assert elapsed < 3.0, f"profiling 100k rows took {elapsed:.2f}s"


emails = st.emails()
phones = st.from_regex(r"(\+1 )?\(?[2-9]\d{2}\)?[ .-][2-9]\d{2}[ .-]\d{4}", fullmatch=True).filter(
    lambda phone: phone.count("(") == phone.count(")")
)
ssns = st.from_regex(r"\d{3}-\d{2}-\d{4}", fullmatch=True)
cards = st.from_regex(r"[3-6]\d{14}", fullmatch=True).map(digit_card)


@settings(max_examples=300, deadline=None)
@given(
    values=st.one_of(
        st.lists(emails, min_size=2, max_size=12),
        st.lists(phones, min_size=2, max_size=12),
        st.lists(ssns, min_size=2, max_size=12),
        st.lists(cards, min_size=2, max_size=12),
    )
)
def test_no_generated_pii_value_survives_redaction(values: list[str]) -> None:
    frame = pd.DataFrame({"row": range(len(values)), "secret": values})
    profile = profile_frame(frame)
    assert profile.column("secret").pii_masked
    for row in frame.to_dict(orient="records"):
        assert row["secret"] not in json.dumps(redact_row(row, profile, PII_KEY))


@settings(max_examples=300, deadline=None)
@given(
    email=emails,
    phone=phones,
    ssn=ssns,
    card=cards,
    words=st.lists(st.sampled_from(["call", "re", "order", "by", "at"]), max_size=4),
)
def test_pii_written_inside_a_note_is_scrubbed(
    email: str, phone: str, ssn: str, card: str, words: list[str]
) -> None:
    filler = " ".join(words)
    note = f"{filler} {email} then {phone}, ssn {ssn}; card {card} {filler}"
    scrubbed = scrub_text(note, PII_KEY)
    for secret in (email, phone, ssn, card):
        assert secret not in scrubbed
    assert scrub_text(filler, PII_KEY) == filler


def test_low_cardinality_columns_list_their_values_most_frequent_first() -> None:
    frame = pd.DataFrame(
        {
            "tier": ["pro"] * 3 + ["free"] * 5 + ["team"],
            "email": [f"user{n}@example.com" for n in range(9)],
            "ticket": [f"T-{n}" for n in range(9)],
            "seats": [1.0, 1.0, 2.0, 2.0, 2.0, 5.0, 5.0, 5.0, 5.0],
        }
    )
    columns = {column.name: column for column in profile_frame(frame).columns}
    assert columns["tier"].values == ["free", "pro", "team"]
    assert columns["seats"].values == [5, 2, 1]
    assert columns["email"].pii_kind == "email" and columns["email"].values == []
    wide = pd.DataFrame({"code": [f"c{n}" for n in range(11)] * 2})
    assert profile_frame(wide).columns[0].values == []
    assert profile_frame(wide.head(10)).columns[0].values != []
