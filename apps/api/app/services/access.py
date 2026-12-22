"""Who is asking, and what they may see. `can_see` is called by the loaders in workspaces.py and
by the taken-slug check in workspace_builder.py, and nowhere else."""

from dataclasses import dataclass
from typing import Literal

from app.models.entities import Team, User, Workspace
from app.schemas.accounts import PERMISSIONS, Permission


@dataclass(frozen=True)
class Viewer:
    """`system` is the product itself. A guest has a hash only once their browser holds a guest cookie."""

    kind: Literal["system", "guest", "member"]
    user: User | None = None
    team: Team | None = None
    guest_hash: str | None = None

    @property
    def can(self) -> tuple[Permission, ...]:
        if self.kind == "system":
            return PERMISSIONS["admin"]
        return PERMISSIONS[self.user.role if self.user else "guest"]


SYSTEM = Viewer("system")
GUEST = Viewer("guest")


def is_public(workspace: Workspace) -> bool:
    return workspace.owner_team_id is None and workspace.owner_guest_hash is None


def is_owner(workspace: Workspace, viewer: Viewer) -> bool:
    if (
        viewer.team is not None
        and workspace.owner_team_id is not None
        and workspace.owner_team_id == viewer.team.id
    ):
        return True
    return viewer.guest_hash is not None and workspace.owner_guest_hash == viewer.guest_hash


def can_see(workspace: Workspace, viewer: Viewer) -> bool:
    return viewer.kind == "system" or is_public(workspace) or is_owner(workspace, viewer)


class Forbidden(PermissionError):
    pass


def require_member(viewer: Viewer) -> None:
    if viewer.user is None:
        raise Forbidden("Sign in first.")


def require(viewer: Viewer, permission: Permission) -> None:
    """Refuses with a sentence that names the least role holding the permission."""
    if permission in viewer.can:
        return
    role = next(role for role in ("viewer", "approver", "admin") if permission in PERMISSIONS[role])
    own = f"Your role is {viewer.user.role}." if viewer.user else "Sign in to a team first."
    raise Forbidden(f"This needs the {role} role. {own}")
