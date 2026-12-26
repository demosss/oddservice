import json
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import (
    ArgumentNode,
    BoundaryAttribute,
    BoundaryPair,
    Classification,
    DegradationEvent,
    FallbackState,
    Function,
    NormativeRequirement,
    NormativeStatement,
    Parameter,
    RouteSection,
    Specification,
    SpecStatement,
    TripPhase,
)

MAX_RESULTS_PER_TYPE_FACTOR = 8


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    except (TypeError, ValueError):
        return str(value)


def _matches(query: str, *values: Any) -> bool:
    return any(query in _text(value).lower() for value in values if value is not None)


def _item(
    entity_type: str,
    entity_id: int,
    code: str,
    title: str,
    subtitle: str,
    route: str,
) -> dict[str, Any]:
    return {
        "entity_type": entity_type,
        "id": entity_id,
        "code": code,
        "title": title,
        "subtitle": subtitle,
        "route": route,
    }


def _append(
    results: list[dict[str, Any]],
    query: str,
    limit: int,
    values: list[tuple[int, str, str, str, str, tuple[Any, ...]]],
    entity_type: str,
    route: str,
) -> None:
    """Добавляет совпадения одного типа, не превышая limit для типа."""
    added = 0
    for entity_id, code, title, subtitle, item_route, fields in values:
        if added >= limit:
            break
        if not _matches(query, *fields):
            continue
        results.append(
            _item(entity_type, entity_id, code, title, subtitle, item_route or route)
        )
        added += 1


def search_project(
    db: Session, project_id: int, q: str | None, limit: int = 10
) -> list[dict[str, Any]]:
    """Поиск без учёта регистра по подстрокам в сущностях проекта."""
    query = (q or "").strip().lower()
    if len(query) < 2:
        return []
    limit = max(1, limit)
    max_total = limit * MAX_RESULTS_PER_TYPE_FACTOR
    base = f"/projects/{project_id}/stages"
    results: list[dict[str, Any]] = []

    def stop() -> bool:
        return len(results) >= max_total

    # Параметры классификаций проекта.
    parameters = (
        db.query(Parameter)
        .join(Classification, Parameter.classification_id == Classification.id)
        .filter(Classification.project_id == project_id)
        .order_by(Parameter.code, Parameter.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                item.name,
                item.definition or item.layer_code,
                f"/projects/{project_id}/classification/parameters/{item.id}",
                (item.code, item.name, item.definition),
            )
            for item in parameters
        ],
        "parameter",
        f"/projects/{project_id}/classification",
    )
    if stop():
        return results[:max_total]

    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .order_by(NormativeRequirement.code, NormativeRequirement.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                item.action or item.code,
                item.condition_text or "",
                f"{base}/2",
                (item.code, item.action, item.condition_text),
            )
            for item in requirements
        ],
        "normative_requirement",
        f"{base}/2",
    )
    if stop():
        return results[:max_total]

    statements = (
        db.query(NormativeStatement)
        .filter(NormativeStatement.project_id == project_id)
        .order_by(NormativeStatement.code, NormativeStatement.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                item.code,
                _text(item.expression),
                f"{base}/2",
                (item.code, item.expression),
            )
            for item in statements
        ],
        "normative_statement",
        f"{base}/2",
    )
    if stop():
        return results[:max_total]

    phases = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == project_id)
        .order_by(TripPhase.code, TripPhase.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (item.id, item.code, item.name, item.code, f"{base}/3", (item.code, item.name))
            for item in phases
        ],
        "phase",
        f"{base}/3",
    )
    if stop():
        return results[:max_total]

    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.code, Function.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (item.id, item.code, item.name, item.code, f"{base}/4", (item.code, item.name))
            for item in functions
        ],
        "function",
        f"{base}/4",
    )
    if stop():
        return results[:max_total]

    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project_id)
        .order_by(RouteSection.code, RouteSection.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                item.code,
                f"Участок {item.section_order}",
                f"{base}/3",
                (item.code,),
            )
            for item in sections
        ],
        "route_section",
        f"{base}/3",
    )
    if stop():
        return results[:max_total]

    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                f"Пара {item.code}",
                f"{item.function_code} / {item.phase_code}",
                f"{base}/5",
                (item.code,),
            )
            for item in pairs
        ],
        "boundary_pair",
        f"{base}/5",
    )
    if stop():
        return results[:max_total]

    attributes = (
        db.query(BoundaryAttribute)
        .join(BoundaryPair, BoundaryAttribute.pair_id == BoundaryPair.id)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryAttribute.attribute_code, BoundaryAttribute.id)
        .all()
    )
    pair_codes = {item.id: item.code for item in pairs}
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.attribute_code,
                item.attribute_code,
                f"Пара {pair_codes.get(item.pair_id, item.pair_id)}",
                f"{base}/5",
                (item.attribute_code,),
            )
            for item in attributes
        ],
        "boundary_attribute",
        f"{base}/5",
    )
    if stop():
        return results[:max_total]

    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project_id)
        .order_by(DegradationEvent.code, DegradationEvent.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (item.id, item.code, item.name, item.code, f"{base}/6", (item.code, item.name))
            for item in events
        ],
        "degradation_event",
        f"{base}/6",
    )
    if stop():
        return results[:max_total]

    fallbacks = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == project_id)
        .order_by(FallbackState.code, FallbackState.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (item.id, item.code, item.name, item.code, f"{base}/7", (item.code, item.name))
            for item in fallbacks
        ],
        "fallback_state",
        f"{base}/7",
    )
    if stop():
        return results[:max_total]

    spec_statements = (
        db.query(SpecStatement)
        .join(Specification, SpecStatement.specification_id == Specification.id)
        .filter(Specification.project_id == project_id)
        .order_by(SpecStatement.code, SpecStatement.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (
                item.id,
                item.code,
                item.code,
                item.justification or item.kind,
                f"{base}/8",
                (item.code, item.justification),
            )
            for item in spec_statements
        ],
        "spec_statement",
        f"{base}/8",
    )
    if stop():
        return results[:max_total]

    nodes = (
        db.query(ArgumentNode)
        .filter(ArgumentNode.project_id == project_id)
        .order_by(ArgumentNode.code, ArgumentNode.id)
        .all()
    )
    _append(
        results,
        query,
        limit,
        [
            (item.id, item.code, item.code, item.statement, f"{base}/10", (item.code, item.statement))
            for item in nodes
        ],
        "argument_node",
        f"{base}/10",
    )
    return results[:max_total]


__all__ = ["search_project"]
