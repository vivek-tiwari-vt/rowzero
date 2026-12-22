"""Accounts, teams and roles. A visitor with no account is a guest and can use every demo business."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from app.schemas.profile import Contract, Name

Role = Literal["admin", "approver", "viewer"]
Permission = Literal[
    "approve", "change_rules", "train_models", "connect_apps", "add_data", "manage_team", "spend_money"
]
PERMISSIONS: dict[str, tuple[Permission, ...]] = {
    "guest": ("approve", "change_rules", "train_models", "connect_apps", "add_data"),
    "viewer": (),
    "approver": ("approve",),
    "admin": (
        "approve",
        "change_rules",
        "train_models",
        "connect_apps",
        "add_data",
        "manage_team",
        "spend_money",
    ),
}
EMAIL = r"^[^@\s]{1,64}@[^@\s.]+(\.[^@\s.]+)+$"


class Credentials(Contract):
    email: Annotated[
        str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=EMAIL, max_length=254)
    ]
    password: str = Field(min_length=10, max_length=200)


class SignIn(Contract):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class SignUp(Credentials):
    name: str = Field(min_length=1, max_length=60)
    team_name: str = Field(min_length=1, max_length=60)


class JoinTeam(Credentials):
    token: str = Field(max_length=100)
    name: str = Field(min_length=1, max_length=60)


class UserOut(Contract):
    id: UUID
    name: str
    email: str
    role: Role
    muted_kinds: list[str]


class TeamSummary(Contract):
    id: UUID
    name: str
    is_demo: bool


class Me(Contract):
    """Who is asking. `can` is what the buttons follow; the API checks it again on every call."""

    kind: Literal["guest", "member"]
    user: UserOut | None
    team: TeamSummary | None
    can: list[Permission]


class ProfileUpdate(Contract):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    muted_kinds: list[Name] | None = Field(default=None, max_length=40)


class PasswordChange(Contract):
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


class AccountDelete(Contract):
    password: str = Field(max_length=200)


class SessionOut(Contract):
    id: UUID
    device: str
    created_at: datetime
    last_seen_at: datetime
    is_current: bool


class MemberOut(Contract):
    id: UUID
    name: str
    email: str
    role: Role
    joined_at: datetime
    is_you: bool


class InviteOut(Contract):
    id: UUID
    role: Role
    created_at: datetime
    expires_at: datetime


class InviteCreated(InviteOut):
    """`token` is shown once. The link is <site>/join/<token>."""

    token: str


class TeamOut(TeamSummary):
    members: list[MemberOut]
    invites: list[InviteOut]


class TeamUpdate(Contract):
    name: str = Field(min_length=1, max_length=60)


class InviteCreate(Contract):
    role: Role


class InvitePreview(Contract):
    team_name: str
    role: Role
    expires_at: datetime


class RoleChange(Contract):
    role: Role


class DemoSwitch(Contract):
    """Demo teams only: become another member of the same team, to see what their role allows."""

    member_id: UUID
