import ast
import operator
from itertools import combinations
from typing import Any

from app.schemas.api import RescueAction
from app.schemas.profile import ControllableLever, LeverOption

MAX_CANDIDATES = 64
TOP_ACTIONS = 3
COMPARE = {
    ast.Eq: operator.eq,
    ast.NotEq: operator.ne,
    ast.Lt: operator.lt,
    ast.LtE: operator.le,
    ast.Gt: operator.gt,
    ast.GtE: operator.ge,
    ast.In: lambda left, right: left in right,
    ast.NotIn: lambda left, right: left not in right,
}


class ConstraintError(ValueError):
    pass


def _value(node: ast.expr, row: dict[str, Any], expr: str) -> Any:
    match node:
        case ast.Constant(value=value) if value is None or isinstance(value, str | int | float | bool):
            return value
        case ast.Name(id=name):
            return row.get(name)
        case ast.UnaryOp(op=ast.Not(), operand=operand):
            return not _value(operand, row, expr)
        case ast.UnaryOp(op=ast.USub(), operand=ast.Constant(value=value)) if isinstance(value, int | float):
            return -value
        case ast.BoolOp(op=op, values=values):
            results = (_value(value, row, expr) for value in values)
            return all(results) if isinstance(op, ast.And) else any(results)
        case ast.Tuple(elts=items) | ast.List(elts=items):
            return tuple(_value(item, row, expr) for item in items)
        case ast.Compare(left=left, ops=ops, comparators=rights) if all(type(op) in COMPARE for op in ops):
            current = _value(left, row, expr)
            for op, right in zip(ops, rights, strict=True):
                following = _value(right, row, expr)
                if not COMPARE[type(op)](current, following):
                    return False
                current = following
            return True
    raise ConstraintError(
        f"Constraint {expr!r} uses {type(node).__name__}, which is not allowed. Write it with column names, "
        "numbers, quoted strings, the comparisons == != < <= > >= in, and and/or/not."
    )


def parse_constraint(expr: str) -> ast.expr:
    try:
        return ast.parse(expr, mode="eval").body
    except SyntaxError as error:
        raise ConstraintError(f"Constraint {expr!r} is not a valid expression: {error.msg}.") from error


def constraint_columns(expr: str) -> set[str]:
    """The column names a constraint reads. Raises ConstraintError if it uses anything that is not allowed."""
    body = parse_constraint(expr)
    names = {node.id for node in ast.walk(body) if isinstance(node, ast.Name)}
    _value(body, dict.fromkeys(names, 0), expr)
    return names


def constraint_holds(expr: str, row: dict[str, Any]) -> bool:
    """True when the row meets the constraint. A missing or mistyped cell means it does not."""
    try:
        return bool(_value(parse_constraint(expr), row, expr))
    except TypeError:
        return False


def candidates(row: dict[str, Any], levers: list[ControllableLever]) -> list[RescueAction]:
    """Every allowed single-lever change and two-lever combination, cheapest first, at most 64 (spec 3.1)."""
    single: list[tuple[str, LeverOption]] = [
        (lever.column, option)
        for lever in levers
        for option in lever.options
        if option.value != row.get(lever.column)
    ]
    groups = [(change,) for change in single] + [
        pair for pair in combinations(single, 2) if pair[0][0] != pair[1][0]
    ]
    allowed = []
    for group in groups:
        changes = {column: option.value for column, option in group}
        if all(constraint_holds(option.constraint_expr, row | changes) for _, option in group):
            allowed.append(
                RescueAction(
                    changes=changes,
                    direct_cost_usd=sum(option.direct_cost_usd for _, option in group),
                    friction_rate=min(1.0, sum(option.friction_rate for _, option in group)),
                )
            )
    return sorted(allowed, key=lambda action: action.direct_cost_usd)[:MAX_CANDIDATES]


def priced(
    action: RescueAction, p_safe_before: float, p_safe_after: float, value_at_risk: float
) -> RescueAction:
    total_cost = action.direct_cost_usd + action.friction_rate * value_at_risk
    delta = p_safe_after - p_safe_before
    return action.model_copy(
        update={
            "p_safe_after": p_safe_after,
            "delta_p_safe": delta,
            "total_cost_usd": total_cost,
            "delta_ev_usd": delta * value_at_risk - total_cost,
        }
    )


def rank(actions: list[RescueAction]) -> list[RescueAction]:
    """The three priced actions with the highest positive Delta-EV; equal to the cent, the lower total cost wins."""
    worthwhile = [action for action in actions if action.delta_ev_usd > 0]
    return sorted(worthwhile, key=lambda action: (-round(action.delta_ev_usd, 2), action.total_cost_usd))[
        :TOP_ACTIONS
    ]
