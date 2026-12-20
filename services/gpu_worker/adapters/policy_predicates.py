"""Turns the checkable parts of a plain-English policy into 0/1 feature columns.

Used by the two tiers whose model cannot read text. Only three forms are read:
`column <comparison> number`, category values named in the text, and phrases that
follow "mentions" or "<text column> flags" (looked up in the free-text columns). Everything else is
returned as a clause that was not applied.
"""

import operator
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass

import pandas as pd

PREFIX = "policy::"
COMPARISONS: dict[str, Callable] = {
    ">=": operator.ge,
    "<=": operator.le,
    ">": operator.gt,
    "<": operator.lt,
    "==": operator.eq,
}
WORDS = {
    "at least": ">=",
    "at most": "<=",
    "exceeds": ">",
    "above": ">",
    "over": ">",
    "below": "<",
    "under": "<",
    "=": "==",
}
OPERATOR = "|".join(re.escape(token) for token in sorted([*COMPARISONS, *WORDS], key=len, reverse=True))
NUMBER = r"\$?(-?\d+(?:\.\d+)?)"
MENTION_STOP = re.compile(r"\s(?:within|unless|when|before|after)\s", re.IGNORECASE)
PHRASE_SPLIT = re.compile(r",\s*(?:or\s+|and\s+)?|\s+or\s+", re.IGNORECASE)
CLAUSE_SPLIT = re.compile(r"[;.]\s+|,?\s+(?:EXCEPT|unless)\s+")
MIN_TOKEN = 3


@dataclass(frozen=True)
class Predicate:
    kind: str
    column: str
    value: float | str
    op: str = "=="

    @property
    def name(self) -> str:
        if self.kind == "mention":
            return f"{PREFIX}{self.column} mentions {self.value}"
        return (
            f"{PREFIX}{self.column}{self.op}{self.value:g}"
            if self.kind == "compare"
            else (f"{PREFIX}{self.column}=={self.value}")
        )

    def evaluate(self, rows: pd.DataFrame) -> pd.Series:
        if self.column not in rows:
            return pd.Series(False, index=rows.index)
        cells = rows[self.column]
        if self.kind == "compare":
            numbers = pd.to_numeric(cells, errors="coerce")
            return COMPARISONS[self.op](numbers, self.value).fillna(False).astype(bool)
        if self.kind == "category":
            return cells.astype(str) == self.value
        return cells.fillna("").astype(str).str.contains(str(self.value), case=False, regex=False)


def parse_policy(
    text: str, column_kinds: Mapping[str, str], anchor_rows: pd.DataFrame
) -> tuple[list[Predicate], list[str]]:
    """Returns the predicates found and the clauses of `text` in which none was found."""
    found: dict[Predicate, int] = {}
    for column, kind in column_kinds.items():
        if kind == "numeric":
            pattern = rf"(?<![\w-]){re.escape(column)}\s*({OPERATOR})\s*{NUMBER}"
            for match in re.finditer(pattern, text):
                op = WORDS.get(match.group(1), match.group(1))
                found.setdefault(Predicate("compare", column, float(match.group(2)), op), match.start())
        elif kind == "categorical" and column in anchor_rows:
            for value in sorted(set(anchor_rows[column].dropna().astype(str))):
                if len(value) < MIN_TOKEN:
                    continue
                match = re.search(rf"(?<![\w-]){re.escape(value)}(?![\w-])", text)
                if match:
                    found.setdefault(Predicate("category", column, value), match.start())
    text_columns = [column for column, kind in column_kinds.items() if kind == "free_text"]
    named_flags = "|".join(rf"{re.escape(column)}\s+flags" for column in text_columns)
    mention = re.compile(
        rf"(?:\bmentions?{'|' + named_flags if named_flags else ''})\s+([^.;]+)", re.IGNORECASE
    )
    for match in mention.finditer(text):
        phrases = MENTION_STOP.split(match.group(1))[0]
        named = [
            column for column in text_columns if column in text[max(0, match.start() - 60) : match.end(0)]
        ]
        for phrase in PHRASE_SPLIT.split(phrases):
            phrase = phrase.strip(" \"'")
            if len(phrase) >= MIN_TOKEN:
                for column in named or text_columns:
                    found.setdefault(Predicate("mention", column, phrase), match.start())

    not_applied = []
    position = 0
    for clause in CLAUSE_SPLIT.split(text):
        start = text.find(clause, position)
        position = start + len(clause)
        if clause.strip() and not any(start <= at < position for at in found.values()):
            not_applied.append(clause.strip())
    return sorted(found, key=lambda predicate: (found[predicate], predicate.name)), not_applied


def predicate_columns(predicates: list[Predicate], rows: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(
        {predicate.name: predicate.evaluate(rows).map({True: "1", False: "0"}) for predicate in predicates},
        index=rows.index,
    )
