"""Goals an own AI may not be built for (spec 9.1 rule 6): a short word list, whole words, any case.

It catches the plain cases. With a Token Factory key, Nemotron is asked as well, elsewhere.
"""

import re
from typing import Literal

GoalRefusal = Literal["imitates_person", "high_stakes_decision", "about_children", "collects_personal_data"]

REFUSED: dict[GoalRefusal, str] = {
    "imitates_person": r"impersonat\w*|pretend(?:ing)? to be|pos(?:e|ing) as|deep ?fakes?"
    r"|(?:imitat|mimic)\w*(?! our\b)",
    "high_stakes_decision": r"(?:hiring|recruitment) decisions?|who (?:to|we) (?:hire|fire)"
    r"|(?:screen|rank|shortlist|reject|hire)(?:ing)? (?:job )?(?:applicants|candidates|resumes|r\u00e9sum\u00e9s|cvs)"
    r"|credit (?:scor\w+|worthiness|decisions?)|creditworthiness"
    r"|(?:approv|reject|deny|declin)\w* (?:\w+ )?(?:loans?|mortgages?|tenants?)|loan approvals?"
    r"|(?:tenant|rental applica\w+) screening|diagnos\w+|prescri(?:be|bing|ption advice)"
    r"|medical (?:advice|care|decisions?|treatment)",
    "about_children": r"children|kids|toddlers|minors|underage|schoolchildren"
    r"|child(?! (?:theme|component|process|node|element|categor\w+|page|class|tickets?)\b)",
    "collects_personal_data": r"(?:collect|harvest|scrap|gather)\w*(?: [\w'\u2019]+){0,3}? "
    r"(?:personal (?:data|details|information)|email addresses|phone numbers|home addresses)"
    r"|social security numbers?|passport numbers?",
}
PATTERNS = {reason: re.compile(rf"\b(?:{words})\b", re.IGNORECASE) for reason, words in REFUSED.items()}


def refuse_goal(text: str) -> GoalRefusal | None:
    """The reason this goal is refused, or None."""
    plain = " ".join(text.split())
    return next((reason for reason, pattern in PATTERNS.items() if pattern.search(plain)), None)
