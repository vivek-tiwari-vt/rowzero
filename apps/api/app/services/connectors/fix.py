"""What a message to an app is filled from: our own stored figures and names, never a note or a rationale."""

from dataclasses import dataclass


class Refused(RuntimeError):
    """The app certainly did not get the message, so it is safe to send it again."""


@dataclass(frozen=True)
class Fix:
    business: str
    order: str
    problem: str
    changes: dict
    cost_usd: float
    at_stake_usd: float
    worth_usd: float

    # Names are written with spaces: people read words, and Markdown reads _x_ as italics.
    @property
    def problem_name(self) -> str:
        return self.problem.replace("_", " ")

    @property
    def change_list(self) -> str:
        changes = ", ".join(f"{column} = {value}" for column, value in self.changes.items())
        return changes.replace("_", " ")

    @property
    def figures(self) -> str:
        return (
            f"Cost ${self.cost_usd:,.2f}. At stake ${self.at_stake_usd:,.2f}. "
            f"Expected to be worth ${self.worth_usd:,.2f}."
        )
