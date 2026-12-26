from collections.abc import Callable

from fastapi import Request
from sqlalchemy.orm import Session

from app.api.deps import DbSession
from app.core.config import get_settings
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    ChannelAdmissibility,
    Checklist,
    ChecklistItem,
    Classification,
    ControlLink,
    DoubleCodingEntry,
    ExpertRound,
    ExternalSystem,
    Function,
    FunctionalMappingCell,
    HazardousCondition,
    NormativeDocument,
    NormativeGap,
    NormativeRequirement,
    NormativeStatement,
    OperationExposure,
    OperationModeRequirement,
    OperationStage,
    PathSet,
    PhaseHierarchyNode,
    Project,
    RouteGraphEdge,
    RouteGraphNode,
    RouteProfileCell,
    RouteSection,
    SectionGrouping,
    StageExpertReview,
    Stakeholder,
    SystemElement,
    TripPhase,
    WorkloadPhase,
)
from app.services.stage_progress import mark_stage_in_progress

MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

# Коллекции этапов 2–4, у которых маршрут изменения не содержит project_id.
COLLECTION_MODELS: dict[str, dict[str, type]] = {
    "stage2": {
        "documents": NormativeDocument,
        "requirements": NormativeRequirement,
        "coding": DoubleCodingEntry,
        "statements": NormativeStatement,
        "gaps": NormativeGap,
        "stakeholders": Stakeholder,
    },
    "stage3": {
        "expert-reviews": StageExpertReview,
        "exposure": OperationExposure,
        "hierarchy": PhaseHierarchyNode,
        "operation-stages": OperationStage,
        "phases": TripPhase,
        "route-edges": RouteGraphEdge,
        "route-nodes": RouteGraphNode,
        "route-profile": RouteProfileCell,
        "section-groupings": SectionGrouping,
        "sections": RouteSection,
    },
    "stage4": {
        "channel-admissibility": ChannelAdmissibility,
        "control-links": ControlLink,
        "elements": SystemElement,
        "expert-reviews": StageExpertReview,
        "external-systems": ExternalSystem,
        "fo-cells": FunctionalMappingCell,
        "functions": Function,
        "operation-modes": OperationModeRequirement,
        "path-sets": PathSet,
        "workload": WorkloadPhase,
    },
}


def _as_int(value: str | None) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _classification_project_id(db: Session, classification_id: int | None) -> int | None:
    if classification_id is None:
        return None
    record = db.get(Classification, classification_id)
    return record.project_id if record is not None else None


def _resolve_project_id(db: Session, parts: list[str]) -> int | None:
    first = parts[0]
    if first == "projects":
        return _as_int(parts[1]) if len(parts) > 1 else None

    entity_id = _as_int(parts[1]) if len(parts) > 1 else None
    if first == "classifications":
        return _classification_project_id(db, entity_id)
    if first == "checklists":
        record = db.get(Checklist, entity_id) if entity_id is not None else None
        return record.project_id if record is not None else None
    if first == "checklist-items":
        item = db.get(ChecklistItem, entity_id) if entity_id is not None else None
        if item is None:
            return None
        checklist = db.get(Checklist, item.checklist_id)
        return checklist.project_id if checklist is not None else None
    if first == "hazardous-conditions":
        record = db.get(HazardousCondition, entity_id) if entity_id is not None else None
        return (
            _classification_project_id(db, record.classification_id)
            if record is not None
            else None
        )
    if first == "expert-rounds":
        record = db.get(ExpertRound, entity_id) if entity_id is not None else None
        return (
            _classification_project_id(db, record.classification_id)
            if record is not None
            else None
        )
    if first == "boundary-attributes":
        attribute = db.get(BoundaryAttribute, entity_id) if entity_id is not None else None
        if attribute is None:
            return None
        pair = db.get(BoundaryPair, attribute.pair_id)
        return pair.project_id if pair is not None else None
    if first in COLLECTION_MODELS and len(parts) > 2:
        model = COLLECTION_MODELS[first].get(parts[1])
        record_id = _as_int(parts[2])
        if model is None or record_id is None:
            return None
        record = db.get(model, record_id)
        if record is None:
            return None
        return getattr(record, "project_id", None)
    return None


def stage_activity_dependency(stage: str) -> Callable[..., None]:
    """Зависимость роутера этапа: отмечает этап как выполняемый при изменении данных."""

    def dependency(request: Request, db: DbSession) -> None:
        if request.method not in MUTATING_METHODS:
            return
        prefix = get_settings().api_prefix
        path = request.url.path
        if not path.startswith(prefix):
            return
        parts = [part for part in path[len(prefix) :].split("/") if part]
        if not parts:
            return
        project_id = _resolve_project_id(db, parts)
        if project_id is None or db.get(Project, project_id) is None:
            return
        mark_stage_in_progress(db, project_id, stage)

    return dependency


__all__ = ["stage_activity_dependency"]
