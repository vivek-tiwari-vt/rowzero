"""The ways of answering that need no GPU job here (spec 9.2, 9.6 point 4).

`simple` counts words and character patterns and learns which go with which answer. The other two ways
share the fixed instructions and the reading of a model's answer.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

from app.schemas.own_ai import OwnAiKind
from app.services.own_ai.examples import Row
from app.services.own_ai.portable import clear_lead
from app.services.workspaces import Rejected

FEATURES = 20_000
CLEAR_SHOULD_BE_RIGHT = 0.9
MARGIN_WITHOUT_TUNE = 0.5
QUOTES = "\"'`\u201c\u201d\u2018\u2019"
# Single letters and digits count: a rating such as "5" is a whole question.
SHAPES = {
    "word": {"ngram_range": (1, 2), "token_pattern": r"(?u)\b\w+\b"},
    "char": {"analyzer": "char_wb", "ngram_range": (3, 5)},
}


@dataclass(frozen=True)
class Simple:
    """A fitted `simple` model. `margin` is how far ahead the best chance must be to count as clear."""

    answers: tuple[str, ...]
    vectorizers: dict[str, TfidfVectorizer]
    weights: np.ndarray
    bias: np.ndarray
    margin: float

    def chances_many(self, questions: Sequence[str]) -> list[dict[str, float]]:
        features = hstack([v.transform(questions) for v in self.vectorizers.values()]).tocsr()
        scores = np.asarray(features @ self.weights.T) + self.bias
        odds = np.exp(scores - scores.max(axis=1, keepdims=True))
        odds /= odds.sum(axis=1, keepdims=True)
        return [dict(zip(self.answers, map(float, row), strict=True)) for row in odds]

    def answer_many(self, questions: Sequence[str]) -> list[str]:
        return [max(chances, key=chances.get) for chances in self.chances_many(questions)]

    def answer(self, question: str) -> tuple[str, dict[str, float], bool]:
        """The best answer, the chance of each, and whether it is well ahead of the next."""
        chances = self.chances_many([question])[0]
        return max(chances, key=chances.get), chances, clear_lead(_lead(chances), self.margin)

    def dump(self) -> str:
        """Plain JSON, so reading a stored model can never run code."""
        return json.dumps(
            {
                "answers": self.answers,
                "vectorizers": {
                    name: {"terms": sorted(v.vocabulary_, key=v.vocabulary_.get), "idf": v.idf_.tolist()}
                    for name, v in self.vectorizers.items()
                },
                "weights": self.weights.tolist(),
                "bias": self.bias.tolist(),
                "margin": self.margin,
            }
        )


def _lead(chances: dict[str, float]) -> float:
    best, second = sorted(chances.values(), reverse=True)[:2]
    return best - second


def _vectorizer(name: str, terms: list[str], idf: list[float]) -> TfidfVectorizer:
    vectorizer = TfidfVectorizer(vocabulary={term: i for i, term in enumerate(terms)}, **SHAPES[name])
    vectorizer.idf_ = np.array(idf, dtype=float)
    return vectorizer


def load(stored: str) -> Simple:
    """Reads what `dump` wrote. Anything else is rejected."""
    try:
        data = json.loads(stored)
        model = Simple(
            answers=tuple(str(answer) for answer in data["answers"]),
            vectorizers={
                name: _vectorizer(name, data["vectorizers"][name]["terms"], data["vectorizers"][name]["idf"])
                for name in SHAPES
            },
            weights=np.array(data["weights"], dtype=float),
            bias=np.array(data["bias"], dtype=float),
            margin=float(data["margin"]),
        )
        width = sum(len(v.idf_) for v in model.vectorizers.values())
        fits = model.weights.shape == (len(model.answers), width) and model.bias.shape == (
            len(model.answers),
        )
        if not (fits and len(model.answers) >= 2 and np.isfinite(model.weights).all()):
            raise ValueError("shapes do not fit")
    except (KeyError, TypeError, ValueError) as error:
        raise Rejected("The stored model cannot be read.") from error
    return model


def _margin(model: Simple, tune: Sequence[Row]) -> float:
    """The smallest lead at which nine in ten of the tune answers called clear are right."""
    if not tune:
        return MARGIN_WITHOUT_TUNE
    said = model.chances_many([row.question for row in tune])
    judged = sorted(
        ((_lead(c), max(c, key=c.get) == row.answer) for c, row in zip(said, tune, strict=True)),
        reverse=True,
    )
    margin, right = 1.0, 0
    for count, (lead, correct) in enumerate(judged, start=1):
        right += correct
        level = count == len(judged) or judged[count][0] < lead
        if level and right >= CLEAR_SHOULD_BE_RIGHT * count:
            margin = lead
    return margin


def fit(learn: Sequence[Row], tune: Sequence[Row], answers: Sequence[str]) -> Simple:
    """Learns from `learn` and sets the margin on `tune`. A listed answer with no example gets no chance."""
    listed = tuple(dict.fromkeys(answers))
    used = [row for row in learn if row.answer in listed]
    if len({row.answer for row in used}) < 2:
        raise Rejected("At least two different answers are needed among the learning examples.")
    questions = [row.question for row in used]
    vectorizers = {}
    for name, shape in SHAPES.items():
        try:
            vectorizer = TfidfVectorizer(max_features=FEATURES, **shape).fit(questions)
        except ValueError as error:  # an empty vocabulary
            raise Rejected("The questions hold no words or numbers to learn from.") from error
        terms = sorted(vectorizer.vocabulary_, key=vectorizer.vocabulary_.get)
        vectorizers[name] = _vectorizer(name, terms, vectorizer.idf_.tolist())
    features = hstack([v.transform(questions) for v in vectorizers.values()]).tocsr()
    learned = LogisticRegression(max_iter=1000).fit(features, [row.answer for row in used])
    coef, intercept = learned.coef_, learned.intercept_
    if len(learned.classes_) == 2:  # scikit-learn keeps one line for two classes
        coef = np.vstack([np.zeros_like(coef[0]), coef[0]])
        intercept = np.array([0.0, intercept[0]])
    weights = np.zeros((len(listed), features.shape[1]))
    bias = np.full(len(listed), -1e9)
    at = [listed.index(label) for label in learned.classes_]
    weights[at], bias[at] = coef, intercept
    model = Simple(listed, vectorizers, weights, bias, 1.0)
    return Simple(listed, vectorizers, weights, bias, _margin(model, tune))


def recipe_prompt(
    kind: OwnAiKind, goal: str, answers: Sequence[str], shown_examples: Sequence[Row] = ()
) -> str:
    """The instructions sent before every question: the same in training, on the exam and in use."""
    lines = [goal.strip()]
    if kind == "sort":
        lines.append("Answer with exactly one of these, written as here, and nothing else:")
        lines += [f"- {answer}" for answer in answers]
    else:
        lines.append("Reply with the text of the answer and nothing else.")
    if shown_examples:
        lines.append("Examples:")
        lines += [f"Question: {row.question}\nAnswer: {row.answer}" for row in shown_examples]
    return "\n".join(lines)


def _bare(text: str) -> str:
    previous = None
    while text != previous:
        previous = text
        text = text.strip().strip(QUOTES).removesuffix(".")
    return text.casefold()


def read_answer(text: str, answers: Sequence[str]) -> str | None:
    """The listed answer a model's text is, or None. It never looks for an answer inside a sentence."""
    said = _bare(text)
    return next((answer for answer in answers if _bare(answer) == said), None)
