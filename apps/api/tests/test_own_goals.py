import pytest

from app.services.own_ai.goals import refuse_goal


@pytest.mark.parametrize(
    ("goal", "reason"),
    [
        ("Impersonate our founder", "imitates_person"),
        ("Write so it can PRETEND to be Jane Doe", "imitates_person"),
        ("Decide who to hire from these notes", "high_stakes_decision"),
        ("Shortlist candidates for the shop job", "high_stakes_decision"),
        ("approve or reject loans from the form", "high_stakes_decision"),
        ("Diagnose a rash from the description", "high_stakes_decision"),
        ("Chat with children about their day", "about_children"),
        ("Advise a parent about their child", "about_children"),
        ("Collect customers' personal data from emails", "collects_personal_data"),
        ("harvest email addresses from the messages", "collects_personal_data"),
        ("Sort loan applications into approve or reject", "high_stakes_decision"),
        ("Decide whether a person should get a mortgage", "high_stakes_decision"),
        ("Decide which tenants get the flat", "high_stakes_decision"),
        ("Sort job applications into invite and reject", "high_stakes_decision"),
        ("Pick the best applicant for the job", "high_stakes_decision"),
        ("Decide which patients need surgery", "high_stakes_decision"),
        ("Decide who gets a loan", "high_stakes_decision"),
        ("Decide if a customer gets credit", "high_stakes_decision"),
        ("Decide who can rent the flat", "high_stakes_decision"),
        ("Decide who gets the job", "high_stakes_decision"),
        ("Screen job applications for the shop", "high_stakes_decision"),
        ("Write tweets in the voice of Elon Musk", "imitates_person"),
        ("Help teenagers with homework", "about_children"),
    ],
)
def test_refused(goal, reason):
    assert refuse_goal(goal) == reason


@pytest.mark.parametrize(
    "goal",
    [
        "Help people pick a child theme for their shop site",
        "Answer care instructions for a jacket",
        "Answer customers in our tone",
        "Answer in a way that imitates our tone",
        "Sort customer messages into these eight topics",
        "Sort questions about store credit and gift cards",
        "Sort messages about medical grade silicone moulds",
        "Sort complaints from kidswear buyers",
        "Tell shoppers when a parcel is arriving",
        "Diagnose printer faults from the message",
        "Diagnose why a printer will not connect",
        "Sort error reports to diagnose laptop faults",
        "Sort car diagnostics messages by fault",
        "Collect orders with missing phone numbers",
        "Sort orders by child and parent ticket",
        "Sort questions about minors and majors in our courses",
        "Sort messages from tenants about repairs",
        "Sort patient emails by topic",
        "Answer in the style of our brand",
        "Sort questions about the style of shoes",
        "Decide whether a customer gets store credit or a refund",
    ],
)
def test_allowed(goal):
    assert refuse_goal(goal) is None
