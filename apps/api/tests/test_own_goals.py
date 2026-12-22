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
    ],
)
def test_allowed(goal):
    assert refuse_goal(goal) is None
