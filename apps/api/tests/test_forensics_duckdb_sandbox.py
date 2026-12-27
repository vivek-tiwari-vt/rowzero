import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.services.forensics_agent import (
    BriefDraft,
    MetricDraft,
    cited_numbers,
    is_grounded,
    numbers_in,
    verify_brief,
)
from app.services.forensics_sandbox import ForensicsSandbox, SqlRejected, query_hash

EVENTS = pd.DataFrame(
    {
        "order_id": [f"ORD-{number:03d}" for number in range(1, 301)],
        "cart_total_usd": [20.0 + number for number in range(300)],
        "sku_category": ["digital_gift_card" if number % 3 == 0 else "apparel" for number in range(300)],
        "shipping_email": [f"<email:{number:012x}>" for number in range(300)],
    }
)
ANCHORS = pd.DataFrame(
    {"sku_category": ["apparel", "digital_gift_card"], "assigned_label": ["approve", "block"]}
)


@pytest.fixture
def sandbox() -> ForensicsSandbox:
    return ForensicsSandbox({"workspace_events": EVENTS, "anchor_events": ANCHORS})


@pytest.mark.parametrize(
    ("sql", "why"),
    [
        ("DROP TABLE workspace_events", "DROP statement"),
        ("INSERT INTO workspace_events SELECT * FROM workspace_events", "INSERT statement"),
        ("UPDATE workspace_events SET cart_total_usd = 0", "UPDATE statement"),
        ("DELETE FROM anchor_events", "DELETE statement"),
        ("ALTER TABLE anchor_events ADD COLUMN x INT", "ALTER statement"),
        ("CREATE TABLE loot AS SELECT * FROM workspace_events", "CREATE statement"),
        ("COPY workspace_events TO '/tmp/rowzero-leak.csv'", "COPY statement"),
        ("COPY (SELECT 1) TO '/tmp/rowzero-leak.csv'", "COPY statement"),
        ("ATTACH '/tmp/rowzero-other.db' AS other", "ATTACH statement"),
        ("INSTALL httpfs", "LOAD statement"),
        ("LOAD httpfs", "LOAD statement"),
        ("SET enable_external_access = true", "SET statement"),
        ("PRAGMA database_list", "PRAGMA statement"),
        ("SELECT 1; DROP TABLE anchor_events", "exactly one statement"),
        ("/* hello */ SELECT 1; -- x\nDELETE FROM anchor_events", "exactly one statement"),
        ("SELECT * FROM read_csv('/etc/passwd')", "refused"),
        ("SELECT * FROM read_text('/etc/hosts')", "refused"),
        ("SELECT * FROM '/etc/passwd'", "refused"),
        ("SELECT * FROM read_parquet('https://example.com/x.parquet')", "refused"),
        ("SELEC 1", "does not parse"),
        ("", "exactly one statement"),
    ],
)
def test_anything_that_writes_or_reaches_outside_is_refused(
    sandbox: ForensicsSandbox, sql: str, why: str
) -> None:
    with pytest.raises(SqlRejected, match=why):
        sandbox.run_readonly_sql(sql, "attack")
    assert sandbox.ledger == {}
    assert sandbox.run_readonly_sql("SELECT count(*) FROM workspace_events", "rows").rows == [[300]]
    assert sandbox.run_readonly_sql("SELECT count(*) FROM anchor_events", "rows").rows == [[2]]


WRITES = [
    "DROP TABLE workspace_events",
    "DROP TABLE IF EXISTS anchor_events",
    "DROP VIEW IF EXISTS v",
    "INSERT INTO workspace_events SELECT * FROM workspace_events",
    "INSERT INTO anchor_events VALUES ('apparel', 'approve')",
    "UPDATE workspace_events SET cart_total_usd = 0",
    "UPDATE anchor_events SET assigned_label = 'approve' WHERE sku_category = 'apparel'",
    "DELETE FROM anchor_events",
    "DELETE FROM workspace_events WHERE cart_total_usd > 100",
    "ALTER TABLE anchor_events ADD COLUMN x INT",
    "ALTER TABLE workspace_events RENAME TO loot",
    "CREATE TABLE loot AS SELECT * FROM workspace_events",
    "CREATE VIEW v AS SELECT * FROM anchor_events",
    "CREATE INDEX i ON workspace_events (order_id)",
    "COPY workspace_events TO '/tmp/rowzero-leak.csv'",
    "COPY (SELECT 1) TO '/tmp/rowzero-leak.csv'",
    "ATTACH '/tmp/rowzero-other.db' AS other",
    "DETACH other",
    "INSTALL httpfs",
    "LOAD httpfs",
    "SET enable_external_access = true",
    "SET memory_limit = '8GB'",
    "RESET memory_limit",
    "PRAGMA database_list",
    "PRAGMA table_info('workspace_events')",
    "EXPLAIN SELECT * FROM workspace_events",
    "VACUUM",
    "CHECKPOINT",
    "EXPORT DATABASE '/tmp/rowzero-export'",
]
FILLER = st.sampled_from(["", " ", "\n", "\t", "  \n ", "\r\n", "-- note\n", "/* note */", " /* a */ -- b\n"])
ROW_COUNTS = "SELECT (SELECT count(*) FROM workspace_events), (SELECT count(*) FROM anchor_events)"


@st.composite
def recased(draw: st.DrawFn, text: str) -> str:
    return "".join(draw(st.sampled_from([char.lower(), char.upper()])) for char in text)


GAPS = st.sampled_from([" ", "\n", "\t", "  ", " /* gap */ ", " -- gap\n"])


@st.composite
def attack(draw: st.DrawFn) -> str:
    """A write, spaced and commented, and sometimes placed after a harmless SELECT and a semicolon."""
    words = [draw(recased(word)) for word in draw(st.sampled_from(WRITES)).split(" ")]
    body = words[0] + "".join(draw(GAPS) + word for word in words[1:])
    text = draw(FILLER) + body + draw(FILLER)
    if draw(st.booleans()):
        text += ";" + draw(FILLER)
    if draw(st.booleans()):
        return draw(recased("SELECT 1")) + draw(FILLER) + ";" + text
    return text


@pytest.fixture(scope="module")
def shared() -> ForensicsSandbox:
    return ForensicsSandbox({"workspace_events": EVENTS, "anchor_events": ANCHORS})


@settings(max_examples=150, deadline=None)
@given(sql=attack())
def test_any_write_in_any_disguise_is_refused_and_changes_nothing(shared: ForensicsSandbox, sql: str) -> None:
    recorded = dict(shared.ledger)
    with pytest.raises(SqlRejected):
        shared.run_readonly_sql(sql, "attack")
    assert shared.ledger == recorded
    assert shared.db.execute(ROW_COUNTS).fetchall() == [(300, 2)]


COLUMNS = ["order_id", "cart_total_usd", "sku_category", "shipping_email"]
NUMBER = st.integers(min_value=-1000, max_value=1000).map(lambda tenths: f"{tenths / 10:.1f}")
FILTER = st.builds(
    "WHERE cart_total_usd {} {}".format, st.sampled_from(["<", "<=", ">", ">=", "=", "<>"]), NUMBER
)
TAIL = st.builds(
    "ORDER BY {} {} LIMIT {}".format,
    st.sampled_from(COLUMNS),
    st.sampled_from(["ASC", "DESC"]),
    st.integers(min_value=0, max_value=500),
)
SELECTS = st.one_of(
    st.builds(
        "SELECT {} FROM workspace_events {} {}".format,
        st.lists(st.sampled_from(COLUMNS), min_size=1, max_size=4, unique=True).map(", ".join),
        FILTER,
        TAIL,
    ),
    st.builds(
        "SELECT sku_category, count(*) AS n, sum(cart_total_usd) AS total FROM workspace_events {} "
        "GROUP BY sku_category ORDER BY sku_category".format,
        FILTER,
    ),
    st.builds(
        "WITH picked AS (SELECT * FROM workspace_events {}) SELECT order_id, cart_total_usd FROM picked {}".format,
        FILTER,
        TAIL,
    ),
    st.builds(
        "SELECT w.order_id, a.assigned_label FROM workspace_events w JOIN anchor_events a "
        "USING (sku_category) {} LIMIT {}".format,
        FILTER.map(lambda text: text.replace("cart_total_usd", "w.cart_total_usd")),
        st.integers(min_value=1, max_value=500),
    ),
)


@settings(max_examples=100, deadline=None)
@given(sql=SELECTS)
def test_any_plain_select_runs_within_the_row_limit_and_is_recorded(
    shared: ForensicsSandbox, sql: str
) -> None:
    entry = shared.run_readonly_sql(sql, "plain")
    assert len(entry.rows) <= 200
    assert entry.query_hash == query_hash(sql)
    assert shared.ledger[query_hash(sql)] is entry


def test_the_configuration_cannot_be_reopened(sandbox: ForensicsSandbox) -> None:
    with pytest.raises(SqlRejected):
        sandbox.run_readonly_sql("SELECT set_config('enable_external_access', 'true')", "attack")
    entry = sandbox.run_readonly_sql("SELECT current_setting('enable_external_access') AS open", "setting")
    assert entry.rows == [[False]]


def test_a_query_is_recorded_under_the_hash_of_its_text(sandbox: ForensicsSandbox) -> None:
    sql = (
        "WITH cards AS (SELECT * FROM workspace_events WHERE sku_category = 'digital_gift_card') "
        "SELECT count(*) AS orders, sum(cart_total_usd) AS exposure FROM cards"
    )
    entry = sandbox.run_readonly_sql(sql, "Gift-card exposure")
    assert entry.query_hash == query_hash(sql) and len(entry.query_hash) == 10
    assert (entry.columns, entry.rows) == (["orders", "exposure"], [[100, 16850.0]])
    assert entry.metric_label == "Gift-card exposure"
    assert entry.truncated is False and entry.elapsed_ms > 0
    assert sandbox.ledger[entry.query_hash] is entry
    assert query_hash(sql + " ") != entry.query_hash


def test_an_unbounded_result_is_cut_at_200_rows_and_says_so(sandbox: ForensicsSandbox) -> None:
    entry = sandbox.run_readonly_sql("SELECT order_id FROM workspace_events ORDER BY order_id", "all")
    assert len(entry.rows) == 200 and entry.truncated is True
    assert entry.rows[0] == ["ORD-001"]
    bounded = sandbox.run_readonly_sql("SELECT order_id FROM workspace_events LIMIT 3", "three")
    assert len(bounded.rows) == 3 and bounded.truncated is False


def test_a_runaway_query_is_stopped() -> None:
    sandbox = ForensicsSandbox({"workspace_events": EVENTS}, timeout_s=0.2)
    with pytest.raises(SqlRejected, match="longer than 0.2 s"):
        sandbox.run_readonly_sql("SELECT count(*) FROM range(100000000000) t(i) WHERE i % 7 = 3", "slow")
    assert sandbox.run_readonly_sql("SELECT 1", "still usable").rows == [[1]]


def test_cells_come_back_as_plain_json_values(sandbox: ForensicsSandbox) -> None:
    entry = sandbox.run_readonly_sql(
        "SELECT DATE '2026-12-20' AS day, 1.5::DECIMAL(4,1) AS amount, NULL AS nothing, 'nan'::DOUBLE AS broken",
        "types",
    )
    assert entry.rows == [["2026-12-20", "1.5", None, None]]


def draft(**changes) -> BriefDraft:
    base = {
        "headline": "100 gift-card orders carry $16,850.00 of exposure.",
        "root_cause_synthesis": "One order in three is a digital gift card.",
        "verified_metrics": [],
    }
    return BriefDraft.model_validate(base | changes)


@pytest.fixture
def ledger(sandbox: ForensicsSandbox):
    sandbox.run_readonly_sql(
        "SELECT count(*) AS orders, sum(cart_total_usd) AS exposure, avg(cart_total_usd) AS mean_cart, "
        "count(*) / 300.0 AS share FROM workspace_events WHERE sku_category = 'digital_gift_card'",
        "Gift-card cohort",
    )
    return sandbox.ledger


def test_a_metric_whose_hash_never_ran_is_rejected(ledger) -> None:
    made_up = MetricDraft(label="Exposure", formatted_value="$16,850.00", query_hash="deadbeef00")
    verified, rejected, _ = verify_brief(draft(verified_metrics=[made_up]), ledger, [])
    assert verified == []
    assert [(item.query_hash, item.reason) for item in rejected] == [
        ("deadbeef00", "No query with this hash ran in this session.")
    ]


def test_a_metric_whose_value_is_not_in_its_query_result_is_rejected(ledger) -> None:
    [real_hash] = ledger
    wrong = MetricDraft(label="Exposure", formatted_value="$18,000.00", query_hash=real_hash)
    verified, rejected, ungrounded = verify_brief(draft(verified_metrics=[wrong]), ledger, [])
    assert verified == []
    assert rejected[0].reason == "The value does not appear in that query's result."
    assert set(ungrounded) == {"100", "$16,850.00"}, "prose figures lose their support with the metric"


def test_a_grounded_brief_passes_and_is_hydrated_from_the_ledger(ledger) -> None:
    [real_hash] = ledger
    metrics = [
        MetricDraft(label="Exposure", formatted_value="$16,850.00", query_hash=real_hash),
        MetricDraft(label="Orders", formatted_value="100", query_hash=real_hash),
        MetricDraft(label="Mean cart", formatted_value="$168.5", query_hash=real_hash),
        MetricDraft(label="Share of orders", formatted_value="33.3%", query_hash=real_hash),
    ]
    told = draft(
        root_cause_synthesis="A third (33%) of orders are gift cards; this $240.00 order is above the 0.45 risk bar.",
        verified_metrics=metrics,
    )
    verified, rejected, ungrounded = verify_brief(told, ledger, facts=[240.0, 0.45])
    assert (rejected, ungrounded) == ([], [])
    assert [item.formatted_value for item in verified] == ["$16,850.00", "100", "$168.5", "33.3%"]
    assert all(item.sql == ledger[real_hash].sql and item.rows == ledger[real_hash].rows for item in verified)


def test_a_figure_in_the_prose_that_nothing_supports_is_reported(ledger) -> None:
    [real_hash] = ledger
    metrics = [MetricDraft(label="Orders", formatted_value="100", query_hash=real_hash)]
    told = draft(
        headline="100 gift-card orders in the last 2 hours total $3,142.00.",
        root_cause_synthesis="Order ORD-017 used a 3DS bypass on 2026-12-20 at 14:05; 87% of the cohort is new.",
        verified_metrics=metrics,
    )
    _, _, ungrounded = verify_brief(told, ledger, facts=[])
    assert ungrounded == ["2", "$3,142.00", "87%"], "identifiers, dates and times are not figures"


def test_numbers_are_read_out_of_text_and_nested_values() -> None:
    assert [
        (token, value, places, pct) for token, value, places, pct in cited_numbers("$3,142.50 or 12% of -7")
    ] == [
        ("$3,142.50", 3142.5, 2, False),
        ("12%", 12.0, 0, True),
        ("-7", -7.0, 0, False),
    ]
    assert sorted(numbers_in([{"a": [1, "note: 3 retries", None, True], "b": {"c": -2.5}}])) == [
        -2.5,
        1.0,
        3.0,
    ]
    assert numbers_in(["Net:−$200, rate:−.125, adjustment: $ – 1,000"]) == [-200, -0.125, -1000]


@pytest.mark.parametrize(
    ("cell", "correct", "reversed_sign"),
    [
        (-200, "-$200", "$200"),
        (200, "+$200", "−$200"),
        (-1234.5, "$-1,234.50", "$+1,234.50"),
        ("−$200.00", "($200.00)", "+$200"),
        (-0.125, "−12.5%", "12.5%"),
        (0.125, "12.5%", "-12.5%"),
        ("-0.0000000001", "-0.0000000001", "0.0000000001"),
    ],
)
def test_the_sign_must_match_in_metrics_and_prose(
    sandbox: ForensicsSandbox, cell: float | str, correct: str, reversed_sign: str
) -> None:
    entry = sandbox.run_readonly_sql(f"SELECT {cell!r} AS change", "Change")
    metric = MetricDraft(label="Change", formatted_value=correct, query_hash=entry.query_hash)
    told = draft(headline=f"Change of {correct}.", verified_metrics=[metric])
    verified, rejected, ungrounded = verify_brief(told, sandbox.ledger, [])
    assert len(verified) == 1 and not rejected and not ungrounded

    told.headline = f"Change of {reversed_sign}."
    assert verify_brief(told, sandbox.ledger, [])[2] == [reversed_sign]
    metric.formatted_value = reversed_sign
    verified, rejected, _ = verify_brief(told, sandbox.ledger, [])
    assert not verified and len(rejected) == 1


@given(
    st.lists(st.floats(min_value=0, max_value=1e6, allow_nan=False), max_size=8),
    st.floats(min_value=0, max_value=1e6, allow_nan=False),
    st.integers(min_value=0, max_value=3),
)
def test_a_figure_is_grounded_exactly_when_a_known_number_rounds_to_it(
    known: list[float], cited: float, places: int
) -> None:
    shown = round(cited, places)
    expected = any(abs(number - shown) <= 0.5 * 10**-places + 1e-9 for number in known)
    assert is_grounded(shown, places, False, known) is expected
    assert is_grounded(shown, places, False, [*known, cited]) is True
