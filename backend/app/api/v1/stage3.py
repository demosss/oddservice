from typing import Annotated, Any

from fastapi import APIRouter, Body, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
)
from app.core.roles import EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    OperationExposure,
    OperationStage,
    PhaseHierarchyNode,
    RouteGraphEdge,
    RouteGraphNode,
    RouteProfileCell,
    RouteSection,
    SectionGrouping,
    StageExpertReview,
    TodDescription,
    TripPhase,
    User,
)
from app.schemas.stage3 import (
    CoverageOut,
    ExposureCheckOut,
    GroupingComputeIn,
    GroupingComputeOut,
    HierarchyNodeCreate,
    HierarchyNodeOut,
    HierarchyNodeUpdate,
    OperationExposureCreate,
    OperationExposureOut,
    OperationExposureUpdate,
    OperationStageCreate,
    OperationStageOut,
    OperationStageUpdate,
    RouteGraphEdgeCreate,
    RouteGraphEdgeOut,
    RouteGraphEdgeUpdate,
    RouteGraphNodeCreate,
    RouteGraphNodeOut,
    RouteGraphNodeUpdate,
    RouteProfileCellCreate,
    RouteProfileCellOut,
    RouteProfileCellUpdate,
    RouteSectionCreate,
    RouteSectionOut,
    RouteSectionUpdate,
    SectionCheckOut,
    SectionCoverageOut,
    SectionGroupingCreate,
    SectionGroupingOut,
    SectionGroupingUpdate,
    SectionHomogeneityOut,
    Stage3ApproveOut,
    Stage3SummaryOut,
    StageExpertReviewCreate,
    StageExpertReviewOut,
    StageExpertReviewUpdate,
    TodIn,
    TodOut,
    TripPhaseCreate,
    TripPhaseOut,
    TripPhaseUpdate,
)
from app.services.audit import write_audit
from app.services.stage2_statements import active_parameters
from app.services.stage3 import (
    DEFAULT_FACTOR,
    DEFAULT_K_MAX,
    DEFAULT_OMEGA,
    Stage3Error,
    approve_stage3,
    cell_to_dict,
    check_homogeneity,
    clean_text,
    coverage_check,
    edge_to_dict,
    exposure_check,
    exposure_to_dict,
    grouping_to_dict,
    hierarchy_to_dict,
    node_to_dict,
    operation_stage_to_dict,
    phase_to_dict,
    project_settings,
    review_to_dict,
    section_to_dict,
    silhouette_grouping,
    stage3_summary,
    tod_to_dict,
    tod_validation,
    validate_cell,
    validate_exposure,
    validate_hierarchy,
    validate_operation_stage,
    validate_phase,
    validate_review,
    validate_route_edge,
    validate_route_node,
    validate_section,
)

router = APIRouter(tags=["stage3"])

EDIT_MESSAGE = "Изменять данные этапа 3 могут владелец, руководитель и аналитик"
MANAGE_MESSAGE = "Утверждать этап 3 могут владелец и руководитель"

HIERARCHY_FIELDS = (
    "code",
    "level",
    "parent_id",
    "name",
    "interval_start",
    "interval_end",
    "interval_unit",
    "tasks",
    "phase_kind",
    "planning_level",
    "managed_constraints",
    "unmanaged_constraints",
    "sort_order",
)
STAGE_FIELDS = ("code", "name", "stage_order", "functions", "notes")
CELL_FIELDS = (
    "cell_number",
    "start_pos",
    "end_pos",
    "factor",
    "attribute_code",
    "reference_value",
    "transfer_coefficient",
    "design_value",
    "mandatory_point",
    "source",
    "source_date",
    "interpolation",
)
SECTION_FIELDS = (
    "code",
    "section_order",
    "first_cell",
    "last_cell",
    "length",
    "attributes",
    "mandatory_boundary_points",
    "design_factor",
    "homogeneous",
    "notes",
)
NODE_FIELDS = (
    "code",
    "kind",
    "node_type",
    "name",
    "attributes",
    "obstacle_basis",
    "source",
    "source_date",
)
EDGE_FIELDS = (
    "code",
    "from_node_id",
    "to_node_id",
    "section_id",
    "edge_type",
    "attributes",
    "design_factor",
    "length",
)
PHASE_FIELDS = (
    "code",
    "name",
    "phase_order",
    "is_new_attribute",
    "tasks",
    "allowed_section_types",
    "allowed_node_types",
    "parameter_ranges",
    "modifiers",
    "normative_conditions",
    "source_group",
    "notes",
)
EXPOSURE_FIELDS = (
    "phase_code",
    "path_share",
    "time_share",
    "condition_text",
    "repeatability",
    "exposure",
    "joint_series",
    "source_period",
    "uncertainty",
    "notes",
)
REVIEW_FIELDS = ("expert", "remark", "remark_type", "action", "return_step", "status")


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _as_date(value: Any) -> Any:
    return value


def _get_entity(
    db: Session, model: type, entity_id: int, user: User, not_found: str
) -> tuple[Any, str]:
    entity = db.get(model, entity_id)
    if entity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=not_found)
    _, role = get_project_access(db, entity.project_id, user)
    return entity, role


def _merge(existing: Any, fields: tuple[str, ...], updates: dict[str, Any]) -> dict[str, Any]:
    data = {field: getattr(existing, field) for field in fields}
    for field, value in updates.items():
        if field in data:
            data[field] = value
    return data


def _parameter_tolerances(db: Session, project_id: int, settings: dict[str, Any]) -> dict[str, float]:
    """Допуск по умолчанию: доля tolerance_ratio от диапазона области значений параметра."""
    ratio = settings.get("tolerance_ratio")
    if not isinstance(ratio, int | float) or isinstance(ratio, bool):
        return {}
    tolerances: dict[str, float] = {}
    for parameter in active_parameters(db, project_id).values():
        if parameter.data_type != "num":
            continue
        domain = parameter.value_domain if isinstance(parameter.value_domain, dict) else {}
        low = domain.get("min")
        high = domain.get("max")
        if (
            isinstance(low, int | float)
            and not isinstance(low, bool)
            and isinstance(high, int | float)
            and not isinstance(high, bool)
            and high > low
        ):
            tolerances[parameter.code] = float(ratio) * (float(high) - float(low))
    return tolerances


def _section_coverage(
    sections: list[RouteSection], cells: list[RouteProfileCell], factors: list[str]
) -> list[dict[str, Any]]:
    report: list[dict[str, Any]] = []
    for factor in factors:
        cell_numbers = sorted(
            {
                cell.cell_number
                for cell in cells
                if (clean_text(cell.factor) or DEFAULT_FACTOR) == factor
            }
        )
        factor_sections = [
            section
            for section in sections
            if (clean_text(section.design_factor) or DEFAULT_FACTOR) == factor
        ]
        covered: list[int] = []
        for section in factor_sections:
            if section.first_cell <= section.last_cell:
                covered.extend(range(section.first_cell, section.last_cell + 1))
        overlap = sorted({number for number in covered if covered.count(number) > 1})
        uncovered = sorted(set(cell_numbers) - set(covered))
        extra = sorted(set(covered) - set(cell_numbers))
        ok = bool(factor_sections) and not overlap and not uncovered and not extra
        report.append(
            {
                "factor": factor,
                "cell_numbers": cell_numbers,
                "covered_cells": sorted(set(covered)),
                "uncovered_cells": uncovered,
                "overlap_cells": overlap,
                "extra_cells": extra,
                "ok": ok,
            }
        )
    return report


def _clear_selected_groupings(db: Session, project_id: int, exclude_id: int | None = None) -> None:
    query = db.query(SectionGrouping).filter(
        SectionGrouping.project_id == project_id, SectionGrouping.selected.is_(True)
    )
    if exclude_id is not None:
        query = query.filter(SectionGrouping.id != exclude_id)
    for item in query.all():
        item.selected = False


@router.get("/projects/{project_id}/stage3/tod", response_model=TodOut)
def get_tod(project_id: int, db: DbSession, user: CurrentUser) -> TodOut:
    project, _ = get_project_access(db, project_id, user)
    tod = db.query(TodDescription).filter(TodDescription.project_id == project.id).first()
    return TodOut(**tod_to_dict(tod, project.id))


@router.put("/projects/{project_id}/stage3/tod", response_model=TodOut)
def save_tod(
    project_id: int, payload: TodIn, db: DbSession, user: CurrentUser
) -> TodOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = tod_validation(payload.model_dump())
    if errors:
        raise _validation_error(errors)
    tod = db.query(TodDescription).filter(TodDescription.project_id == project.id).first()
    if tod is None:
        tod = TodDescription(project_id=project.id)
        db.add(tod)
    for field, value in normalized.items():
        setattr(tod, field, value)
    tod.updated_at = utcnow()
    db.flush()
    write_audit(
        db,
        entity_type="tod_description",
        entity_id=str(tod.id),
        action="upsert",
        user_id=user.id,
        project_id=project.id,
        payload={"concept_agreed": tod.concept_agreed},
    )
    db.commit()
    db.refresh(tod)
    return TodOut(**tod_to_dict(tod, project.id))


@router.get(
    "/projects/{project_id}/stage3/operation-stages",
    response_model=list[OperationStageOut],
)
def list_operation_stages(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[OperationStageOut]:
    project, _ = get_project_access(db, project_id, user)
    stages = (
        db.query(OperationStage)
        .filter(OperationStage.project_id == project.id)
        .order_by(OperationStage.stage_order, OperationStage.id)
        .all()
    )
    return [OperationStageOut(**operation_stage_to_dict(item)) for item in stages]


@router.post(
    "/projects/{project_id}/stage3/operation-stages",
    response_model=OperationStageOut,
    status_code=status.HTTP_201_CREATED,
)
def create_operation_stage(
    project_id: int, payload: OperationStageCreate, db: DbSession, user: CurrentUser
) -> OperationStageOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_operation_stage(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    stage = OperationStage(project_id=project.id, **normalized)
    db.add(stage)
    db.flush()
    write_audit(
        db,
        entity_type="operation_stage",
        entity_id=str(stage.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": stage.code, "name": stage.name},
    )
    db.commit()
    db.refresh(stage)
    return OperationStageOut(**operation_stage_to_dict(stage))


@router.patch("/stage3/operation-stages/{stage_id}", response_model=OperationStageOut)
def update_operation_stage(
    stage_id: int, payload: OperationStageUpdate, db: DbSession, user: CurrentUser
) -> OperationStageOut:
    stage, role = _get_entity(
        db, OperationStage, stage_id, user, "Стадия эксплуатации не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(stage, STAGE_FIELDS, updates)
    normalized, errors = validate_operation_stage(
        db, stage.project_id, data, stage_id=stage.id
    )
    if errors:
        raise _validation_error(errors)
    for field in STAGE_FIELDS:
        setattr(stage, field, normalized[field])
    write_audit(
        db,
        entity_type="operation_stage",
        entity_id=str(stage.id),
        action="update",
        user_id=user.id,
        project_id=stage.project_id,
        payload={"code": stage.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(stage)
    return OperationStageOut(**operation_stage_to_dict(stage))


@router.delete(
    "/stage3/operation-stages/{stage_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_operation_stage(stage_id: int, db: DbSession, user: CurrentUser) -> None:
    stage, role = _get_entity(
        db, OperationStage, stage_id, user, "Стадия эксплуатации не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="operation_stage",
        entity_id=str(stage.id),
        action="delete",
        user_id=user.id,
        project_id=stage.project_id,
        payload={"code": stage.code, "name": stage.name},
    )
    db.delete(stage)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/hierarchy",
    response_model=list[HierarchyNodeOut],
)
def list_hierarchy(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[HierarchyNodeOut]:
    project, _ = get_project_access(db, project_id, user)
    nodes = (
        db.query(PhaseHierarchyNode)
        .filter(PhaseHierarchyNode.project_id == project.id)
        .order_by(PhaseHierarchyNode.sort_order, PhaseHierarchyNode.id)
        .all()
    )
    return [HierarchyNodeOut(**hierarchy_to_dict(item)) for item in nodes]


@router.post(
    "/projects/{project_id}/stage3/hierarchy",
    response_model=HierarchyNodeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_hierarchy_node(
    project_id: int, payload: HierarchyNodeCreate, db: DbSession, user: CurrentUser
) -> HierarchyNodeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_hierarchy(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    node = PhaseHierarchyNode(project_id=project.id, **normalized)
    db.add(node)
    db.flush()
    write_audit(
        db,
        entity_type="phase_hierarchy",
        entity_id=str(node.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": node.code, "level": node.level, "name": node.name},
    )
    db.commit()
    db.refresh(node)
    return HierarchyNodeOut(**hierarchy_to_dict(node))


@router.patch("/stage3/hierarchy/{node_id}", response_model=HierarchyNodeOut)
def update_hierarchy_node(
    node_id: int, payload: HierarchyNodeUpdate, db: DbSession, user: CurrentUser
) -> HierarchyNodeOut:
    node, role = _get_entity(
        db, PhaseHierarchyNode, node_id, user, "Элемент иерархии не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(node, HIERARCHY_FIELDS, updates)
    normalized, errors = validate_hierarchy(db, node.project_id, data, node_id=node.id)
    if errors:
        raise _validation_error(errors)
    for field in HIERARCHY_FIELDS:
        setattr(node, field, normalized[field])
    write_audit(
        db,
        entity_type="phase_hierarchy",
        entity_id=str(node.id),
        action="update",
        user_id=user.id,
        project_id=node.project_id,
        payload={"code": node.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(node)
    return HierarchyNodeOut(**hierarchy_to_dict(node))


@router.delete("/stage3/hierarchy/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_hierarchy_node(node_id: int, db: DbSession, user: CurrentUser) -> None:
    node, role = _get_entity(
        db, PhaseHierarchyNode, node_id, user, "Элемент иерархии не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    db.query(PhaseHierarchyNode).filter(
        PhaseHierarchyNode.parent_id == node.id
    ).update({PhaseHierarchyNode.parent_id: None}, synchronize_session="fetch")
    write_audit(
        db,
        entity_type="phase_hierarchy",
        entity_id=str(node.id),
        action="delete",
        user_id=user.id,
        project_id=node.project_id,
        payload={"code": node.code, "name": node.name},
    )
    db.delete(node)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/route-profile",
    response_model=list[RouteProfileCellOut],
)
def list_route_profile(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[RouteProfileCellOut]:
    project, _ = get_project_access(db, project_id, user)
    cells = (
        db.query(RouteProfileCell)
        .filter(RouteProfileCell.project_id == project.id)
        .order_by(RouteProfileCell.factor, RouteProfileCell.cell_number, RouteProfileCell.id)
        .all()
    )
    return [RouteProfileCellOut(**cell_to_dict(item)) for item in cells]


@router.post(
    "/projects/{project_id}/stage3/route-profile",
    response_model=list[RouteProfileCellOut],
    status_code=status.HTTP_201_CREATED,
)
def create_route_profile_cells(
    project_id: int,
    payload: Annotated[list[RouteProfileCellCreate], Body()],
    db: DbSession,
    user: CurrentUser,
) -> list[RouteProfileCellOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    if not payload:
        raise _validation_error(["Передайте хотя бы одну ячейку профиля"])
    all_errors: list[str] = []
    normalized_items: list[dict[str, Any]] = []
    seen_keys: set[tuple[int, str, str]] = set()
    for index, item in enumerate(payload, start=1):
        normalized, errors = validate_cell(db, project.id, item.model_dump())
        key = (
            normalized["cell_number"],
            normalized["factor"],
            normalized["attribute_code"],
        )
        if key in seen_keys:
            errors.append(
                f"Ячейка {normalized['cell_number']}: атрибут «{normalized['attribute_code']}» "
                "указан в пакете повторно"
            )
        seen_keys.add(key)
        all_errors.extend(f"Запись {index}: {error}" for error in errors)
        normalized_items.append(normalized)
    if all_errors:
        raise _validation_error(all_errors)
    created: list[RouteProfileCell] = []
    for item in normalized_items:
        cell = RouteProfileCell(project_id=project.id, **item)
        db.add(cell)
        created.append(cell)
    db.flush()
    write_audit(
        db,
        entity_type="route_profile_cell",
        entity_id="batch",
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"count": len(created)},
    )
    db.commit()
    for cell in created:
        db.refresh(cell)
    return [RouteProfileCellOut(**cell_to_dict(item)) for item in created]


@router.patch("/stage3/route-profile/{cell_id}", response_model=RouteProfileCellOut)
def update_route_profile_cell(
    cell_id: int, payload: RouteProfileCellUpdate, db: DbSession, user: CurrentUser
) -> RouteProfileCellOut:
    cell, role = _get_entity(
        db, RouteProfileCell, cell_id, user, "Ячейка профиля не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(cell, CELL_FIELDS, updates)
    normalized, errors = validate_cell(db, cell.project_id, data, cell_id=cell.id)
    if errors:
        raise _validation_error(errors)
    for field in CELL_FIELDS:
        setattr(cell, field, normalized[field])
    write_audit(
        db,
        entity_type="route_profile_cell",
        entity_id=str(cell.id),
        action="update",
        user_id=user.id,
        project_id=cell.project_id,
        payload={"cell_number": cell.cell_number, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(cell)
    return RouteProfileCellOut(**cell_to_dict(cell))


@router.delete(
    "/stage3/route-profile/{cell_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_route_profile_cell(cell_id: int, db: DbSession, user: CurrentUser) -> None:
    cell, role = _get_entity(
        db, RouteProfileCell, cell_id, user, "Ячейка профиля не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="route_profile_cell",
        entity_id=str(cell.id),
        action="delete",
        user_id=user.id,
        project_id=cell.project_id,
        payload={"cell_number": cell.cell_number, "attribute_code": cell.attribute_code},
    )
    db.delete(cell)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/sections", response_model=list[RouteSectionOut]
)
def list_sections(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RouteSectionOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RouteSection).filter(RouteSection.project_id == project.id)
    set_total_count(response, query.count())
    sections = (
        query.order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [RouteSectionOut(**section_to_dict(item)) for item in sections]


@router.post(
    "/projects/{project_id}/stage3/sections",
    response_model=RouteSectionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_section(
    project_id: int, payload: RouteSectionCreate, db: DbSession, user: CurrentUser
) -> RouteSectionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_section(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    section = RouteSection(project_id=project.id, **normalized, updated_at=utcnow())
    db.add(section)
    db.flush()
    write_audit(
        db,
        entity_type="route_section",
        entity_id=str(section.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "code": section.code,
            "first_cell": section.first_cell,
            "last_cell": section.last_cell,
        },
    )
    db.commit()
    db.refresh(section)
    return RouteSectionOut(**section_to_dict(section))


@router.patch("/stage3/sections/{section_id}", response_model=RouteSectionOut)
def update_section(
    section_id: int, payload: RouteSectionUpdate, db: DbSession, user: CurrentUser
) -> RouteSectionOut:
    section, role = _get_entity(db, RouteSection, section_id, user, "Участок не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(section, SECTION_FIELDS, updates)
    normalized, errors = validate_section(
        db, section.project_id, data, section_id=section.id
    )
    if errors:
        raise _validation_error(errors)
    for field in SECTION_FIELDS:
        setattr(section, field, normalized[field])
    section.updated_at = utcnow()
    write_audit(
        db,
        entity_type="route_section",
        entity_id=str(section.id),
        action="update",
        user_id=user.id,
        project_id=section.project_id,
        payload={"code": section.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(section)
    return RouteSectionOut(**section_to_dict(section))


@router.delete("/stage3/sections/{section_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_section(section_id: int, db: DbSession, user: CurrentUser) -> None:
    section, role = _get_entity(db, RouteSection, section_id, user, "Участок не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    db.query(RouteGraphEdge).filter(RouteGraphEdge.section_id == section.id).update(
        {RouteGraphEdge.section_id: None}, synchronize_session="fetch"
    )
    write_audit(
        db,
        entity_type="route_section",
        entity_id=str(section.id),
        action="delete",
        user_id=user.id,
        project_id=section.project_id,
        payload={"code": section.code},
    )
    db.delete(section)
    db.commit()


@router.post(
    "/projects/{project_id}/stage3/sections/check", response_model=SectionCheckOut
)
def check_sections(project_id: int, db: DbSession, user: CurrentUser) -> SectionCheckOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    settings = project_settings(db, project)
    settings = {
        **settings,
        "parameter_tolerances": _parameter_tolerances(db, project.id, settings),
    }
    cells = (
        db.query(RouteProfileCell)
        .filter(RouteProfileCell.project_id == project.id)
        .order_by(RouteProfileCell.cell_number, RouteProfileCell.id)
        .all()
    )
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project.id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    factors = sorted({(clean_text(cell.factor) or DEFAULT_FACTOR) for cell in cells})
    protocol: list[SectionHomogeneityOut] = []
    for section in sections:
        result = check_homogeneity(section, cells, settings)
        section.homogeneous = result["homogeneous"]
        section.updated_at = utcnow()
        ratios: dict[str, float | None] = {}
        categorical: dict[str, bool] = {}
        for code, info in result["attributes"].items():
            if info.get("categorical"):
                categorical[code] = bool(info.get("categorical_constant"))
            else:
                ratio = info.get("ratio")
                ratios[code] = (
                    round(float(ratio), 4)
                    if isinstance(ratio, int | float) and ratio != float("inf")
                    else None
                )
        protocol.append(
            SectionHomogeneityOut(
                code=section.code,
                first_cell=section.first_cell,
                last_cell=section.last_cell,
                length=section.length,
                design_factor=section.design_factor,
                mandatory_boundary_points=section.mandatory_boundary_points,
                attributes=result["attributes"],
                homogeneous=result["homogeneous"],
                reasons=result["reasons"],
                ratios=ratios,
                categorical=categorical,
            )
        )
    k = len(sections)
    k_max = int(settings.get("k_max", DEFAULT_K_MAX) or DEFAULT_K_MAX)
    coverage_report = _section_coverage(sections, cells, factors)
    write_audit(
        db,
        entity_type="route_section",
        entity_id="check",
        action="check_homogeneity",
        user_id=user.id,
        project_id=project.id,
        payload={"k": k, "homogeneous": sum(1 for item in protocol if item.homogeneous)},
    )
    db.commit()
    return SectionCheckOut(
        sections=protocol,
        k=k,
        k_max=k_max,
        k_ok=k <= k_max,
        homogeneous_all=bool(protocol) and all(item.homogeneous for item in protocol),
        coverage=[SectionCoverageOut(**item) for item in coverage_report],
        coverage_ok=bool(coverage_report) and all(item["ok"] for item in coverage_report),
    )


@router.get(
    "/projects/{project_id}/stage3/route-nodes", response_model=list[RouteGraphNodeOut]
)
def list_route_nodes(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RouteGraphNodeOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RouteGraphNode).filter(RouteGraphNode.project_id == project.id)
    set_total_count(response, query.count())
    nodes = (
        query.order_by(RouteGraphNode.code, RouteGraphNode.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [RouteGraphNodeOut(**node_to_dict(item)) for item in nodes]


@router.post(
    "/projects/{project_id}/stage3/route-nodes",
    response_model=RouteGraphNodeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_route_node(
    project_id: int, payload: RouteGraphNodeCreate, db: DbSession, user: CurrentUser
) -> RouteGraphNodeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_route_node(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    node = RouteGraphNode(project_id=project.id, **normalized)
    db.add(node)
    db.flush()
    write_audit(
        db,
        entity_type="route_graph_node",
        entity_id=str(node.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": node.code, "kind": node.kind, "node_type": node.node_type},
    )
    db.commit()
    db.refresh(node)
    return RouteGraphNodeOut(**node_to_dict(node))


@router.patch("/stage3/route-nodes/{node_id}", response_model=RouteGraphNodeOut)
def update_route_node(
    node_id: int, payload: RouteGraphNodeUpdate, db: DbSession, user: CurrentUser
) -> RouteGraphNodeOut:
    node, role = _get_entity(
        db, RouteGraphNode, node_id, user, "Узел графа не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(node, NODE_FIELDS, updates)
    normalized, errors = validate_route_node(db, node.project_id, data, node_id=node.id)
    if errors:
        raise _validation_error(errors)
    for field in NODE_FIELDS:
        setattr(node, field, normalized[field])
    write_audit(
        db,
        entity_type="route_graph_node",
        entity_id=str(node.id),
        action="update",
        user_id=user.id,
        project_id=node.project_id,
        payload={"code": node.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(node)
    return RouteGraphNodeOut(**node_to_dict(node))


@router.delete("/stage3/route-nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_route_node(node_id: int, db: DbSession, user: CurrentUser) -> None:
    node, role = _get_entity(
        db, RouteGraphNode, node_id, user, "Узел графа не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    db.query(RouteGraphEdge).filter(
        (RouteGraphEdge.from_node_id == node.id)
        | (RouteGraphEdge.to_node_id == node.id)
    ).delete(synchronize_session="fetch")
    write_audit(
        db,
        entity_type="route_graph_node",
        entity_id=str(node.id),
        action="delete",
        user_id=user.id,
        project_id=node.project_id,
        payload={"code": node.code},
    )
    db.delete(node)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/route-edges", response_model=list[RouteGraphEdgeOut]
)
def list_route_edges(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RouteGraphEdgeOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RouteGraphEdge).filter(RouteGraphEdge.project_id == project.id)
    set_total_count(response, query.count())
    edges = (
        query.order_by(RouteGraphEdge.code, RouteGraphEdge.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [RouteGraphEdgeOut(**edge_to_dict(item)) for item in edges]


@router.post(
    "/projects/{project_id}/stage3/route-edges",
    response_model=RouteGraphEdgeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_route_edge(
    project_id: int, payload: RouteGraphEdgeCreate, db: DbSession, user: CurrentUser
) -> RouteGraphEdgeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_route_edge(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    edge = RouteGraphEdge(project_id=project.id, **normalized)
    db.add(edge)
    db.flush()
    write_audit(
        db,
        entity_type="route_graph_edge",
        entity_id=str(edge.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "code": edge.code,
            "from_node_id": edge.from_node_id,
            "to_node_id": edge.to_node_id,
            "edge_type": edge.edge_type,
        },
    )
    db.commit()
    db.refresh(edge)
    return RouteGraphEdgeOut(**edge_to_dict(edge))


@router.patch("/stage3/route-edges/{edge_id}", response_model=RouteGraphEdgeOut)
def update_route_edge(
    edge_id: int, payload: RouteGraphEdgeUpdate, db: DbSession, user: CurrentUser
) -> RouteGraphEdgeOut:
    edge, role = _get_entity(
        db, RouteGraphEdge, edge_id, user, "Ребро графа не найдено"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(edge, EDGE_FIELDS, updates)
    normalized, errors = validate_route_edge(
        db, edge.project_id, data, edge_id=edge.id
    )
    if errors:
        raise _validation_error(errors)
    for field in EDGE_FIELDS:
        setattr(edge, field, normalized[field])
    write_audit(
        db,
        entity_type="route_graph_edge",
        entity_id=str(edge.id),
        action="update",
        user_id=user.id,
        project_id=edge.project_id,
        payload={"code": edge.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(edge)
    return RouteGraphEdgeOut(**edge_to_dict(edge))


@router.delete("/stage3/route-edges/{edge_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_route_edge(edge_id: int, db: DbSession, user: CurrentUser) -> None:
    edge, role = _get_entity(
        db, RouteGraphEdge, edge_id, user, "Ребро графа не найдено"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="route_graph_edge",
        entity_id=str(edge.id),
        action="delete",
        user_id=user.id,
        project_id=edge.project_id,
        payload={"code": edge.code},
    )
    db.delete(edge)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/section-groupings",
    response_model=list[SectionGroupingOut],
)
def list_section_groupings(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[SectionGroupingOut]:
    project, _ = get_project_access(db, project_id, user)
    groupings = (
        db.query(SectionGrouping)
        .filter(SectionGrouping.project_id == project.id)
        .order_by(SectionGrouping.id)
        .all()
    )
    return [SectionGroupingOut(**grouping_to_dict(item)) for item in groupings]


@router.post(
    "/projects/{project_id}/stage3/section-groupings",
    response_model=SectionGroupingOut,
    status_code=status.HTTP_201_CREATED,
)
def create_section_grouping(
    project_id: int, payload: SectionGroupingCreate, db: DbSession, user: CurrentUser
) -> SectionGroupingOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    if payload.k < 1:
        raise _validation_error(["Число групп k должно быть положительным целым числом"])
    if payload.selected:
        _clear_selected_groupings(db, project.id)
    grouping = SectionGrouping(
        project_id=project.id,
        k=payload.k,
        labels=list(payload.labels),
        mean_silhouette=payload.mean_silhouette,
        type_mixing=payload.type_mixing,
        stability_interval=payload.stability_interval,
        selected=payload.selected,
        details=payload.details,
        created_at=utcnow(),
    )
    db.add(grouping)
    db.flush()
    write_audit(
        db,
        entity_type="section_grouping",
        entity_id=str(grouping.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"k": grouping.k, "mean_silhouette": grouping.mean_silhouette},
    )
    db.commit()
    db.refresh(grouping)
    return SectionGroupingOut(**grouping_to_dict(grouping))


@router.patch("/stage3/section-groupings/{grouping_id}", response_model=SectionGroupingOut)
def update_section_grouping(
    grouping_id: int, payload: SectionGroupingUpdate, db: DbSession, user: CurrentUser
) -> SectionGroupingOut:
    grouping, role = _get_entity(
        db, SectionGrouping, grouping_id, user, "Вариант обобщения не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    if updates.get("selected") is True:
        _clear_selected_groupings(db, grouping.project_id, exclude_id=grouping.id)
        grouping.selected = True
    elif "selected" in updates and updates["selected"] is False:
        grouping.selected = False
    if "stability_interval" in updates and updates["stability_interval"] is not None:
        grouping.stability_interval = clean_text(updates["stability_interval"])
    if "details" in updates and isinstance(updates["details"], dict):
        grouping.details = updates["details"]
    write_audit(
        db,
        entity_type="section_grouping",
        entity_id=str(grouping.id),
        action="update",
        user_id=user.id,
        project_id=grouping.project_id,
        payload={"k": grouping.k, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(grouping)
    return SectionGroupingOut(**grouping_to_dict(grouping))


@router.delete(
    "/stage3/section-groupings/{grouping_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_section_grouping(grouping_id: int, db: DbSession, user: CurrentUser) -> None:
    grouping, role = _get_entity(
        db, SectionGrouping, grouping_id, user, "Вариант обобщения не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="section_grouping",
        entity_id=str(grouping.id),
        action="delete",
        user_id=user.id,
        project_id=grouping.project_id,
        payload={"k": grouping.k},
    )
    db.delete(grouping)
    db.commit()


@router.post(
    "/projects/{project_id}/stage3/section-groupings/compute",
    response_model=GroupingComputeOut,
)
def compute_section_grouping(
    project_id: int, payload: GroupingComputeIn, db: DbSession, user: CurrentUser
) -> GroupingComputeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project.id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    if not sections:
        raise _validation_error(["Сначала задайте однородные участки"])
    settings = project_settings(db, project)
    omega = settings.get("grouping_omega")
    omega_value = float(omega) if isinstance(omega, int | float) and not isinstance(omega, bool) else DEFAULT_OMEGA
    try:
        result = silhouette_grouping(
            sections,
            payload.features,
            payload.weights,
            payload.k,
            omega=omega_value,
        )
    except Stage3Error as exc:
        raise _validation_error(exc.errors) from exc
    saved_payload: dict[str, Any] | None = None
    if payload.save:
        if payload.selected:
            _clear_selected_groupings(db, project.id)
        grouping = SectionGrouping(
            project_id=project.id,
            k=result["k"],
            labels=result["labels"],
            mean_silhouette=result["mean_silhouette"],
            type_mixing=result["type_mixing"],
            stability_interval=result["stability_interval"],
            selected=payload.selected,
            details=result["details"],
            created_at=utcnow(),
        )
        db.add(grouping)
        db.flush()
        write_audit(
            db,
            entity_type="section_grouping",
            entity_id=str(grouping.id),
            action="compute",
            user_id=user.id,
            project_id=project.id,
            payload={
                "k": grouping.k,
                "mean_silhouette": grouping.mean_silhouette,
                "type_mixing": grouping.type_mixing,
            },
        )
        db.commit()
        db.refresh(grouping)
        saved_payload = grouping_to_dict(grouping)
    return GroupingComputeOut(**result, saved=saved_payload)


@router.get("/projects/{project_id}/stage3/phases", response_model=list[TripPhaseOut])
def list_phases(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[TripPhaseOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(TripPhase).filter(TripPhase.project_id == project.id)
    set_total_count(response, query.count())
    phases = (
        query.order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [TripPhaseOut(**phase_to_dict(item)) for item in phases]


@router.post(
    "/projects/{project_id}/stage3/phases",
    response_model=TripPhaseOut,
    status_code=status.HTTP_201_CREATED,
)
def create_phase(
    project_id: int, payload: TripPhaseCreate, db: DbSession, user: CurrentUser
) -> TripPhaseOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_phase(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    phase = TripPhase(project_id=project.id, **normalized, updated_at=utcnow())
    db.add(phase)
    db.flush()
    write_audit(
        db,
        entity_type="trip_phase",
        entity_id=str(phase.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": phase.code, "name": phase.name},
    )
    db.commit()
    db.refresh(phase)
    return TripPhaseOut(**phase_to_dict(phase))


@router.patch("/stage3/phases/{phase_id}", response_model=TripPhaseOut)
def update_phase(
    phase_id: int, payload: TripPhaseUpdate, db: DbSession, user: CurrentUser
) -> TripPhaseOut:
    phase, role = _get_entity(db, TripPhase, phase_id, user, "Фаза не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(phase, PHASE_FIELDS, updates)
    normalized, errors = validate_phase(db, phase.project_id, data, phase_id=phase.id)
    if errors:
        raise _validation_error(errors)
    for field in PHASE_FIELDS:
        setattr(phase, field, normalized[field])
    phase.updated_at = utcnow()
    write_audit(
        db,
        entity_type="trip_phase",
        entity_id=str(phase.id),
        action="update",
        user_id=user.id,
        project_id=phase.project_id,
        payload={"code": phase.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(phase)
    return TripPhaseOut(**phase_to_dict(phase))


@router.delete("/stage3/phases/{phase_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_phase(phase_id: int, db: DbSession, user: CurrentUser) -> None:
    phase, role = _get_entity(db, TripPhase, phase_id, user, "Фаза не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="trip_phase",
        entity_id=str(phase.id),
        action="delete",
        user_id=user.id,
        project_id=phase.project_id,
        payload={"code": phase.code},
    )
    db.delete(phase)
    db.commit()


@router.get("/projects/{project_id}/stage3/coverage", response_model=CoverageOut)
def get_coverage(project_id: int, db: DbSession, user: CurrentUser) -> CoverageOut:
    project, _ = get_project_access(db, project_id, user)
    return CoverageOut(**coverage_check(db, project))


@router.get(
    "/projects/{project_id}/stage3/expert-reviews",
    response_model=list[StageExpertReviewOut],
)
def list_expert_reviews(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[StageExpertReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project.id,
            StageExpertReview.stage == "3",
        )
        .order_by(StageExpertReview.id)
        .all()
    )
    return [StageExpertReviewOut(**review_to_dict(item)) for item in reviews]


@router.post(
    "/projects/{project_id}/stage3/expert-reviews",
    response_model=StageExpertReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def create_expert_review(
    project_id: int, payload: StageExpertReviewCreate, db: DbSession, user: CurrentUser
) -> StageExpertReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    data["stage"] = "3"
    normalized, errors = validate_review(db, project.id, data)
    if errors:
        raise _validation_error(errors)
    now = utcnow()
    review = StageExpertReview(
        project_id=project.id,
        **normalized,
        created_at=now,
        closed_at=now if normalized["status"] == "closed" else None,
    )
    db.add(review)
    db.flush()
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(review.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"expert": review.expert, "remark_type": review.remark_type},
    )
    db.commit()
    db.refresh(review)
    return StageExpertReviewOut(**review_to_dict(review))


@router.patch("/stage3/expert-reviews/{review_id}", response_model=StageExpertReviewOut)
def update_expert_review(
    review_id: int, payload: StageExpertReviewUpdate, db: DbSession, user: CurrentUser
) -> StageExpertReviewOut:
    review, role = _get_entity(
        db, StageExpertReview, review_id, user, "Экспертное замечание не найдено"
    )
    if review.stage != "3":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Экспертное замечание этапа 3 не найдено",
        )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(review, REVIEW_FIELDS, updates)
    data["stage"] = "3"
    normalized, errors = validate_review(db, review.project_id, data, review_id=review.id)
    if errors:
        raise _validation_error(errors)
    for field in REVIEW_FIELDS:
        setattr(review, field, normalized[field])
    if normalized["status"] == "closed":
        if review.closed_at is None:
            review.closed_at = utcnow()
    else:
        review.closed_at = None
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(review.id),
        action="update",
        user_id=user.id,
        project_id=review.project_id,
        payload={"expert": review.expert, "status": review.status, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(review)
    return StageExpertReviewOut(**review_to_dict(review))


@router.get(
    "/projects/{project_id}/stage3/exposure", response_model=list[OperationExposureOut]
)
def list_exposure(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[OperationExposureOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(OperationExposure).filter(OperationExposure.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(OperationExposure.id).offset(offset).limit(limit).all()
    )
    return [OperationExposureOut(**exposure_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage3/exposure",
    response_model=OperationExposureOut,
    status_code=status.HTTP_201_CREATED,
)
def create_exposure(
    project_id: int, payload: OperationExposureCreate, db: DbSession, user: CurrentUser
) -> OperationExposureOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_exposure(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = OperationExposure(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="operation_exposure",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"phase_code": record.phase_code, "exposure": record.exposure},
    )
    db.commit()
    db.refresh(record)
    return OperationExposureOut(**exposure_to_dict(record))


@router.patch("/stage3/exposure/{exposure_id}", response_model=OperationExposureOut)
def update_exposure(
    exposure_id: int, payload: OperationExposureUpdate, db: DbSession, user: CurrentUser
) -> OperationExposureOut:
    record, role = _get_entity(
        db, OperationExposure, exposure_id, user, "Запись экспозиции не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, EXPOSURE_FIELDS, updates)
    if "exposure" not in updates and (
        "time_share" in updates or "repeatability" in updates
    ):
        data["exposure"] = None
    normalized, errors = validate_exposure(
        db, record.project_id, data, exposure_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    for field in EXPOSURE_FIELDS:
        setattr(record, field, normalized[field])
    write_audit(
        db,
        entity_type="operation_exposure",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return OperationExposureOut(**exposure_to_dict(record))


@router.delete(
    "/stage3/exposure/{exposure_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_exposure(exposure_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(
        db, OperationExposure, exposure_id, user, "Запись экспозиции не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="operation_exposure",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code},
    )
    db.delete(record)
    db.commit()


@router.get(
    "/projects/{project_id}/stage3/exposure/check", response_model=ExposureCheckOut
)
def get_exposure_check(
    project_id: int, db: DbSession, user: CurrentUser
) -> ExposureCheckOut:
    project, _ = get_project_access(db, project_id, user)
    return ExposureCheckOut(**exposure_check(db, project))


@router.get("/projects/{project_id}/stage3/summary", response_model=Stage3SummaryOut)
def get_stage3_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage3SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage3SummaryOut(**stage3_summary(db, project))


@router.post(
    "/projects/{project_id}/stage3/approve", response_model=Stage3ApproveOut
)
def approve_stage3_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage3ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    try:
        progress = approve_stage3(db, project, user)
    except Stage3Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "3", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return Stage3ApproveOut(
        stage=progress.stage,
        status=progress.status,
        version=stored.get("version"),
        criteria=stored.get("criteria", []),
        snapshot=stored.get("snapshot"),
        approved_by_id=progress.approved_by_id,
        approved_at=progress.approved_at,
        updated_at=progress.updated_at,
    )


__all__ = ["router"]
