"""Run an exported RowZero text sorter using only the Python standard library."""

import json
import math
import re
import sys
from collections import Counter
from collections.abc import Iterator
from pathlib import Path


def clear_lead(lead: float, margin: float) -> bool:
    """Match boundary decisions when NumPy and the standard library differ by a few ulps."""
    return lead >= margin or math.isclose(lead, margin, rel_tol=0, abs_tol=1e-12)


def ngrams(text: str, name: str) -> Iterator[str]:
    """The two scikit-learn analyzers in RowZero's own_ai/ways.py."""
    if name == "word":
        words = re.findall(r"(?u)\b\w+\b", text.lower())
        yield from words
        yield from (a + " " + b for a, b in zip(words, words[1:], strict=False))
        return
    for word in text.lower().split():
        padded = f" {word} "
        for size in range(3, min(len(padded), 5) + 1):
            for start in range(len(padded) - size + 1):
                yield padded[start : start + size]


class Sorter:
    """Only open a trusted JSON export. Vocabulary entries can contain private words."""

    def __init__(self, filename: Path) -> None:
        model = json.loads(filename.read_text(encoding="utf-8"))
        self.answers = model["answers"]
        self.weights, self.bias = model["weights"], model["bias"]
        self.margin = model["margin"]
        self.features = {}
        offset = 0
        for name in ("word", "char"):
            part = model["vectorizers"][name]
            self.features[name] = {
                t: (offset + i, weight)
                for i, (t, weight) in enumerate(zip(part["terms"], part["idf"], strict=True))
            }
            offset += len(part["terms"])
        if (
            len(set(self.answers)) < 2
            or len(self.bias) != len(self.weights)
            or len(self.answers) != len(self.weights)
            or any(len(row) != offset for row in self.weights)
            or not 0 <= self.margin <= 1
        ):
            raise ValueError("Invalid model dimensions")

    def predict(self, question: str) -> dict:
        if not isinstance(question, str) or not 1 <= len(question) <= 1000 or not question.strip():
            raise ValueError("Expected 1 to 1,000 characters with some text")
        x = {}
        for name, vocabulary in self.features.items():
            counts = Counter(ngrams(question, name))
            part = {}
            for term, count in counts.items():
                if term in vocabulary:
                    index, idf = vocabulary[term]
                    part[index] = count * idf
            if part:
                length = math.sqrt(sum(v * v for v in part.values()))
                x.update((i, v / length) for i, v in part.items())
        scores = [
            b + sum(w[i] * v for i, v in sorted(x.items()))
            for b, w in zip(self.bias, self.weights, strict=True)
        ]
        maximum = max(scores)
        odds = [math.exp(s - maximum) for s in scores]
        total = sum(odds)
        probabilities = dict(zip(self.answers, (o / total for o in odds), strict=True))
        first, second = sorted(probabilities.values(), reverse=True)[:2]
        return {
            "label": max(probabilities, key=probabilities.get),
            "scores": probabilities,
            "review": not clear_lead(first - second, self.margin),
        }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit('Run python3 predict.py "The loading dock is closed"')
    try:
        sorter = Sorter(Path(__file__).with_name("model.json"))
        sys.stdout.write(json.dumps(sorter.predict(sys.argv[1]), allow_nan=False) + "\n")
    except (OSError, KeyError, TypeError, ValueError) as error:
        sys.exit(f"Cannot score this message. {error}")
