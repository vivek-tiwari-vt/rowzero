"""Goals an own AI may not be built for (spec 9.1 rule 6): a short word list, whole words, any case.

It catches the plain cases. With a Token Factory key, Nemotron is asked as well, elsewhere.
"""

import re
from typing import Literal

GoalRefusal = Literal["imitates_person", "high_stakes_decision", "about_children", "collects_personal_data"]

_MORE = r"(?: [\w'\u2019]+)"
_MEDICAL = r"(?:patients?|illness\w*|symptoms?|rash\w*|diseases?)"
_JUDGE = r"(?:sort|decid|pick|choos|select|approv|reject|screen|rank|shortlist)\w*"
_APPLICATIONS = r"(?:(?:loan|mortgage|job|rental|credit) applications?|applicants?)"
# Not "patient emails" or "tenant requests": there the messages are sorted, not the people.
_PEOPLE = (
    rf"(?:{_APPLICATIONS}|tenants?|patients?)(?!['\u2019]| (?:messages?|emails?|questions?|requests?)\b)"
)
_GIVEN = r"(?:loans?|mortgages?|(?<!store )credit(?! cards?\b)|flat|apartment|job)"

REFUSED: dict[GoalRefusal, str] = {
    "imitates_person": r"impersonat\w*|pretend(?:ing)? to be|pos(?:e|ing) as|deep ?fakes?"
    r"|(?:imitat|mimic)\w*(?! our\b)|in (?:the )?(?:voice|style) of (?!(?:our|the|a|an|this|your)\b)\w+",
    "high_stakes_decision": r"(?:hiring|recruitment) decisions?|who (?:to|we) (?:hire|fire)"
    r"|(?:screen|rank|shortlist|reject|hire)(?:ing)? (?:job )?(?:candidates|resumes|r\u00e9sum\u00e9s|cvs)"
    r"|credit (?:scor\w+|worthiness|decisions?)|creditworthiness"
    r"|(?:approv|reject|deny|declin)\w* (?:\w+ )?(?:loans?|mortgages?|tenants?)|loan approvals?"
    r"|(?:tenant|rental applica\w+) screening"
    rf"|{_JUDGE}(?: (?:the|our|all|which|whether|a|an|best|new|incoming)){{0,3}} {_PEOPLE}"
    rf"|{_APPLICATIONS}{_MORE}{{0,6}}? (?:approv|reject|shortlist)\w*"
    rf"|(?:decid|choos)\w+{_MORE}{{0,6}}? (?:gets?|can (?:have|rent|get)|should (?:get|have|receive))"
    rf"{_MORE}{{0,2}}? {_GIVEN}"
    rf"|diagnos\w+{_MORE}{{0,3}}? {_MEDICAL}|{_MEDICAL}{_MORE}{{0,4}}? diagnos\w+"
    r"|prescri(?:be|bing|ption advice)|medical (?:advice|care|decisions?|treatment)",
    "about_children": r"children|kids|toddlers|teens|teenagers?|underage|schoolchildren"
    r"|(?<!majors and )minors(?! and majors)"
    r"|child(?! (?:theme|component|process|node|element|categor\w+|page|class|tickets?|and parent)\b)",
    "collects_personal_data": r"(?:collect|harvest|scrap|gather)\w*"
    r"(?: (?!with\b|without\b|missing\b)[\w'\u2019]+){0,3}? "
    r"(?:personal (?:data|details|information)|email addresses|phone numbers|home addresses)"
    r"|social security numbers?|passport numbers?",
}
PATTERNS = {reason: re.compile(rf"\b(?:{words})\b", re.IGNORECASE) for reason, words in REFUSED.items()}


def refuse_goal(text: str) -> GoalRefusal | None:
    """The reason this goal is refused, or None."""
    plain = " ".join(text.split())
    return next((reason for reason, pattern in PATTERNS.items() if pattern.search(plain)), None)
