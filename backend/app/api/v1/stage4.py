from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
    slice_page,
)
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    ChannelAdmissibility,
    Classification,
    ControlLink,
    ExternalSystem,
    Function,
    FunctionalMappingCell,
    OperationModeRequirement,
    Parameter,
    PathSet,
    StageExpertReview,
    SystemElement,
    User,
    WorkloadPhase,
)
from app.schemas.stage4 import (
    ChannelAdmissibilityCreate,
    ChannelAdmissibilityOut,
    ChannelAdmissibilityUpdate,
    ControlLinkCreate,
    ControlLinkOut,
    ControlLinkUpdate,
    ExternalSystemCreate,
    ExternalSystemOut,
    ExternalSystemUpdate,
    FoCellOut,
    FoCellUpdate,
    FoGenerateOut,
    FoValidateOut,
    FunctionCreate,
    FunctionOut,
    FunctionUpdate,
    MeasurementItemOut,
    MeasurementUpdate,
    OperationModeCreate,
    OperationModeOut,
    OperationModeUpdate,
    PathSetCheckOut,
    PathSetCreate,
    PathSetOut,
    PathSetUpdate,
    Stage4ApproveOut,
    Stage4ReviewCreate,
    Stage4ReviewOut,
    Stage4ReviewUpdate,
    Stage4SummaryOut,
    SystemElementCreate,
    SystemElementOut,
    SystemElementUpdate,
    WorkloadPhaseCreate,
    WorkloadPhaseOut,
    WorkloadPhaseUpdate,
    WorkloadSettingsUpdate,
    WorkloadSummaryOut,
)
from app.services.audit import write_audit
from app.services.fo import (
    Stage4Error,
    approve_stage4,
    da_for_mode,
    external_system_to_dict,
    fo_cell_to_dict,
    fo_cells_view,
    generate_cells,
    is_f6_function,
    merge_workload_settings,
    operation_mode_to_dict,
    review4_to_dict,
    validate_cell_payload,
    validate_cells,
    validate_external_system,
    validate_operation_mode,
    validate_review4,
    validate_workload_phase,
    workload_summary,
    workload_to_dict,
)
from app.services.stage4 import (
    _merge,
    admissibility_to_dict,
    classification_parameters,
    compute_channel_admissibility,
    compute_common_elements,
    element_to_dict,
    evaluate_channel_flags,
    function_to_dict,
    link_to_dict,
    measurement_to_dict,
    normalize_measurement_update,
    path_set_check_result,
    path_set_to_dict,
    project_phase_codes,
    resolve_channel_thresholds,
    stage4_summary,
    validate_admissibility,
    validate_control_link,
    validate_element,
    validate_function,
    validate_path_set,
)
from app.services.stage4_expert import significant_parameter_codes

router = APIRouter(tags=["stage4"])

EDIT_MESSAGE = "Изменять данные этапа 4 могут владелец, руководитель и аналитик"
MANAGE_MESSAGE = "Утверждать этап 4 могут владелец и руководитель"
CONTRIBUTE_MESSAGE = (
    "Оставлять экспертные замечания могут владелец, руководитель, аналитик, эксперт и рецензент"
)

FUNCTION_FIELDS = (
    "code",
    "name",
    "tasks",
    "norm_requirement_code",
    "is_critical",
    "phase_codes",
    "implementation_stages",
    "supervision",
    "mode",
    "depends_on",
    "typical_function",
    "notes",
    "sort_order",
)
ELEMENT_FIELDS = (
    "code",
    "name",
    "kind",
    "is_external",
    "power_source",
    "comm_channel",
    "notes",
)
PATH_SET_FIELDS = (
    "function_code",
    "agent",
    "set_number",
    "elements",
    "common_element",
    "redundancy",
    "stability_method",
    "designer_requirement",
    "notes",
)
LINK_FIELDS = (
    "number",
    "kind",
    "from_agent",
    "to_agent",
    "content",
    "channel",
    "l95_sec",
    "bandwidth_mbps",
    "availability_eta",
)
ADMISSIBILITY_FIELDS = (
    "phase_code",
    "channel",
    "l95_sec",
    "bandwidth_mbps",
    "availability_eta",
    "nu_from_center_allowed",
    "ku_with_center_supervision_allowed",
    "backup_channel",
    "notes",
)


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _get_entity(
    db: Session, model: type, entity_id: int, user: User, not_found: str
) -> tuple[Any, str]:
    entity = db.get(model, entity_id)
    if entity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=not_found)
    _, role = get_project_access(db, entity.project_id, user)
    return entity, role


# ---------------------------------------------------------------------------
# Функции (форма 4.1)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/functions", response_model=list[FunctionOut])
def list_functions(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[FunctionOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(Function).filter(Function.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(Function.sort_order, Function.code, Function.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [FunctionOut(**function_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/functions",
    response_model=FunctionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_function(
    project_id: int, payload: FunctionCreate, db: DbSession, user: CurrentUser
) -> FunctionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_function(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    now = utcnow()
    record = Function(project_id=project.id, **normalized, created_at=now, updated_at=now)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="function",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": record.code, "name": record.name},
    )
    db.commit()
    db.refresh(record)
    return FunctionOut(**function_to_dict(record))


@router.patch("/stage4/functions/{function_id}", response_model=FunctionOut)
def update_function(
    function_id: int, payload: FunctionUpdate, db: DbSession, user: CurrentUser
) -> FunctionOut:
    record, role = _get_entity(db, Function, function_id, user, "Функция не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, FUNCTION_FIELDS, updates)
    normalized, errors = validate_function(
        db, record.project_id, data, function_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    old_code = record.code
    for field in FUNCTION_FIELDS:
        setattr(record, field, normalized[field])
    record.updated_at = utcnow()
    if old_code != record.code:
        for other in (
            db.query(Function)
            .filter(Function.project_id == record.project_id, Function.id != record.id)
            .all()
        ):
            if old_code in (other.depends_on or []):
                other.depends_on = [
                    record.code if item == old_code else item
                    for item in (other.depends_on or [])
                ]
        for path_set in (
            db.query(PathSet)
            .filter(PathSet.project_id == record.project_id, PathSet.function_code == old_code)
            .all()
        ):
            path_set.function_code = record.code
    write_audit(
        db,
        entity_type="function",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"code": record.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return FunctionOut(**function_to_dict(record))


@router.delete("/stage4/functions/{function_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_function(function_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(db, Function, function_id, user, "Функция не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    for other in (
        db.query(Function)
        .filter(Function.project_id == record.project_id, Function.id != record.id)
        .all()
    ):
        if record.code in (other.depends_on or []):
            other.depends_on = [item for item in (other.depends_on or []) if item != record.code]
    db.query(PathSet).filter(
        PathSet.project_id == record.project_id, PathSet.function_code == record.code
    ).delete(synchronize_session="fetch")
    write_audit(
        db,
        entity_type="function",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"code": record.code, "name": record.name},
    )
    db.delete(record)
    compute_common_elements(db, record.project_id)
    db.commit()


# ---------------------------------------------------------------------------
# Элементы (форма 4.2)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/elements", response_model=list[SystemElementOut])
def list_elements(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[SystemElementOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(SystemElement).filter(SystemElement.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(SystemElement.code, SystemElement.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [SystemElementOut(**element_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/elements",
    response_model=SystemElementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_element(
    project_id: int, payload: SystemElementCreate, db: DbSession, user: CurrentUser
) -> SystemElementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_element(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = SystemElement(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="system_element",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": record.code, "name": record.name},
    )
    db.commit()
    db.refresh(record)
    return SystemElementOut(**element_to_dict(record))


@router.patch("/stage4/elements/{element_id}", response_model=SystemElementOut)
def update_element(
    element_id: int, payload: SystemElementUpdate, db: DbSession, user: CurrentUser
) -> SystemElementOut:
    record, role = _get_entity(db, SystemElement, element_id, user, "Элемент не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, ELEMENT_FIELDS, updates)
    normalized, errors = validate_element(db, record.project_id, data, element_id=record.id)
    if errors:
        raise _validation_error(errors)
    old_code = record.code
    for field in ELEMENT_FIELDS:
        setattr(record, field, normalized[field])
    if old_code != record.code:
        for path_set in (
            db.query(PathSet)
            .filter(PathSet.project_id == record.project_id)
            .all()
        ):
            if old_code in (path_set.elements or []):
                path_set.elements = [
                    record.code if item == old_code else item
                    for item in (path_set.elements or [])
                ]
        compute_common_elements(db, record.project_id)
    write_audit(
        db,
        entity_type="system_element",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"code": record.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return SystemElementOut(**element_to_dict(record))


@router.delete("/stage4/elements/{element_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_element(element_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(db, SystemElement, element_id, user, "Элемент не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    for path_set in (
        db.query(PathSet).filter(PathSet.project_id == record.project_id).all()
    ):
        if record.code in (path_set.elements or []):
            path_set.elements = [item for item in (path_set.elements or []) if item != record.code]
    write_audit(
        db,
        entity_type="system_element",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"code": record.code, "name": record.name},
    )
    db.delete(record)
    compute_common_elements(db, record.project_id)
    db.commit()


# ---------------------------------------------------------------------------
# Наборы путей (форма 4.3) и проверка 4.2а
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/path-sets", response_model=list[PathSetOut])
def list_path_sets(project_id: int, db: DbSession, user: CurrentUser) -> list[PathSetOut]:
    project, _ = get_project_access(db, project_id, user)
    records = (
        db.query(PathSet)
        .filter(PathSet.project_id == project.id)
        .order_by(PathSet.function_code, PathSet.agent, PathSet.set_number, PathSet.id)
        .all()
    )
    return [PathSetOut(**path_set_to_dict(item)) for item in records]


@router.get("/projects/{project_id}/stage4/path-sets/check", response_model=PathSetCheckOut)
def check_path_sets_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> PathSetCheckOut:
    project, _ = get_project_access(db, project_id, user)
    compute_common_elements(db, project.id)
    db.commit()
    return PathSetCheckOut(**path_set_check_result(db, project))


@router.post(
    "/projects/{project_id}/stage4/path-sets",
    response_model=PathSetOut,
    status_code=status.HTTP_201_CREATED,
)
def create_path_set(
    project_id: int, payload: PathSetCreate, db: DbSession, user: CurrentUser
) -> PathSetOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_path_set(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = PathSet(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    compute_common_elements(db, project.id)
    write_audit(
        db,
        entity_type="path_set",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "function_code": record.function_code,
            "agent": record.agent,
            "set_number": record.set_number,
        },
    )
    db.commit()
    db.refresh(record)
    return PathSetOut(**path_set_to_dict(record))


@router.patch("/stage4/path-sets/{path_set_id}", response_model=PathSetOut)
def update_path_set(
    path_set_id: int, payload: PathSetUpdate, db: DbSession, user: CurrentUser
) -> PathSetOut:
    record, role = _get_entity(db, PathSet, path_set_id, user, "Набор путей не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, PATH_SET_FIELDS, updates)
    normalized, errors = validate_path_set(
        db, record.project_id, data, path_set_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    for field in PATH_SET_FIELDS:
        setattr(record, field, normalized[field])
    compute_common_elements(db, record.project_id)
    write_audit(
        db,
        entity_type="path_set",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"function_code": record.function_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return PathSetOut(**path_set_to_dict(record))


@router.delete("/stage4/path-sets/{path_set_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_path_set(path_set_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(db, PathSet, path_set_id, user, "Набор путей не найден")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    project_id = record.project_id
    write_audit(
        db,
        entity_type="path_set",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project_id,
        payload={
            "function_code": record.function_code,
            "agent": record.agent,
            "set_number": record.set_number,
        },
    )
    db.delete(record)
    db.flush()
    compute_common_elements(db, project_id)
    db.commit()


# ---------------------------------------------------------------------------
# Структура управления (форма 4.4) и допустимость каналов (форма 4.5)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/control-links", response_model=list[ControlLinkOut])
def list_control_links(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[ControlLinkOut]:
    project, _ = get_project_access(db, project_id, user)
    records = (
        db.query(ControlLink)
        .filter(ControlLink.project_id == project.id)
        .order_by(ControlLink.number, ControlLink.id)
        .all()
    )
    return [ControlLinkOut(**link_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/control-links",
    response_model=ControlLinkOut,
    status_code=status.HTTP_201_CREATED,
)
def create_control_link(
    project_id: int, payload: ControlLinkCreate, db: DbSession, user: CurrentUser
) -> ControlLinkOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_control_link(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = ControlLink(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="control_link",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "kind": record.kind},
    )
    db.commit()
    db.refresh(record)
    return ControlLinkOut(**link_to_dict(record))


@router.patch("/stage4/control-links/{link_id}", response_model=ControlLinkOut)
def update_control_link(
    link_id: int, payload: ControlLinkUpdate, db: DbSession, user: CurrentUser
) -> ControlLinkOut:
    record, role = _get_entity(db, ControlLink, link_id, user, "Связь структуры управления не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, LINK_FIELDS, updates)
    normalized, errors = validate_control_link(
        db, record.project_id, data, link_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    for field in LINK_FIELDS:
        setattr(record, field, normalized[field])
    write_audit(
        db,
        entity_type="control_link",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"number": record.number, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return ControlLinkOut(**link_to_dict(record))


@router.delete("/stage4/control-links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_control_link(link_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(db, ControlLink, link_id, user, "Связь структуры управления не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="control_link",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"number": record.number},
    )
    db.delete(record)
    db.commit()


@router.get(
    "/projects/{project_id}/stage4/channel-admissibility",
    response_model=list[ChannelAdmissibilityOut],
)
def list_channel_admissibility(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[ChannelAdmissibilityOut]:
    project, _ = get_project_access(db, project_id, user)
    records = (
        db.query(ChannelAdmissibility)
        .filter(ChannelAdmissibility.project_id == project.id)
        .order_by(
            ChannelAdmissibility.phase_code,
            ChannelAdmissibility.channel,
            ChannelAdmissibility.id,
        )
        .all()
    )
    return [ChannelAdmissibilityOut(**admissibility_to_dict(item)) for item in records]


def _apply_flags(record: ChannelAdmissibility, project: Any, db: Session) -> None:
    thresholds = resolve_channel_thresholds(db, project)
    nu_ok, ku_ok = evaluate_channel_flags(
        record.l95_sec, record.bandwidth_mbps, record.availability_eta, thresholds
    )
    record.nu_from_center_allowed = nu_ok
    record.ku_with_center_supervision_allowed = ku_ok


@router.post(
    "/projects/{project_id}/stage4/channel-admissibility",
    response_model=ChannelAdmissibilityOut,
    status_code=status.HTTP_201_CREATED,
)
def create_channel_admissibility(
    project_id: int, payload: ChannelAdmissibilityCreate, db: DbSession, user: CurrentUser
) -> ChannelAdmissibilityOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_admissibility(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = ChannelAdmissibility(project_id=project.id, **normalized)
    _apply_flags(record, project, db)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="channel_admissibility",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "phase_code": record.phase_code,
            "channel": record.channel,
            "nu_from_center_allowed": record.nu_from_center_allowed,
            "ku_with_center_supervision_allowed": record.ku_with_center_supervision_allowed,
        },
    )
    db.commit()
    db.refresh(record)
    return ChannelAdmissibilityOut(**admissibility_to_dict(record))


@router.patch(
    "/stage4/channel-admissibility/{record_id}", response_model=ChannelAdmissibilityOut
)
def update_channel_admissibility(
    record_id: int,
    payload: ChannelAdmissibilityUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ChannelAdmissibilityOut:
    record, role = _get_entity(
        db, ChannelAdmissibility, record_id, user, "Запись допустимости каналов не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, ADMISSIBILITY_FIELDS, updates)
    normalized, errors = validate_admissibility(
        db, record.project_id, data, record_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    project, _ = get_project_access(db, record.project_id, user)
    for field in ADMISSIBILITY_FIELDS:
        setattr(record, field, normalized[field])
    _apply_flags(record, project, db)
    write_audit(
        db,
        entity_type="channel_admissibility",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return ChannelAdmissibilityOut(**admissibility_to_dict(record))


@router.delete(
    "/stage4/channel-admissibility/{record_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_channel_admissibility(record_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(
        db, ChannelAdmissibility, record_id, user, "Запись допустимости каналов не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="channel_admissibility",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code, "channel": record.channel},
    )
    db.delete(record)
    db.commit()


@router.post(
    "/projects/{project_id}/stage4/channel-admissibility/compute",
    response_model=list[ChannelAdmissibilityOut],
)
def compute_admissibility_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[ChannelAdmissibilityOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    result = compute_channel_admissibility(db, project)
    write_audit(
        db,
        entity_type="channel_admissibility",
        entity_id="compute",
        action="compute",
        user_id=user.id,
        project_id=project.id,
        payload={"count": len(result)},
    )
    db.commit()
    return [ChannelAdmissibilityOut(**item) for item in result]


# ---------------------------------------------------------------------------
# Паспорта измерений (форма 4.6)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/measurement", response_model=list[MeasurementItemOut])
def list_measurement(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[MeasurementItemOut]:
    project, _ = get_project_access(db, project_id, user)
    phase_codes = project_phase_codes(db, project.id)
    return [
        MeasurementItemOut(**measurement_to_dict(
                parameter,
                phase_codes,
                parameter.code in significant_parameter_codes(db, project.id),
            ))
        for parameter in classification_parameters(db, project.id)
    ]


@router.patch("/projects/{project_id}/stage4/measurement/{parameter_id}", response_model=MeasurementItemOut)
def update_measurement(
    project_id: int,
    parameter_id: int,
    payload: MeasurementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MeasurementItemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    parameter = (
        db.query(Parameter)
        .join(Classification, Parameter.classification_id == Classification.id)
        .filter(Parameter.id == parameter_id, Classification.project_id == project.id)
        .first()
    )
    if parameter is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Параметр классификации не найден в проекте",
        )
    updates = payload.model_dump(exclude_unset=True)
    merged, errors = normalize_measurement_update(
        db, project.id, parameter.measurement or {}, updates
    )
    if errors:
        raise _validation_error(errors)
    parameter.measurement = merged
    parameter.updated_at = utcnow()
    write_audit(
        db,
        entity_type="parameter",
        entity_id=str(parameter.id),
        action="update_measurement",
        user_id=user.id,
        project_id=project.id,
        payload={"code": parameter.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(parameter)
    phase_codes = project_phase_codes(db, project.id)
    return MeasurementItemOut(**measurement_to_dict(
                parameter,
                phase_codes,
                parameter.code in significant_parameter_codes(db, project.id),
            ))


@router.get("/projects/{project_id}/stage4/summary", response_model=Stage4SummaryOut)
def get_stage4_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage4SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage4SummaryOut(**stage4_summary(db, project))


# ---------------------------------------------------------------------------
# Матрица ФО₀ (форма 4.7)
# ---------------------------------------------------------------------------

FO_CELL_FIELDS = (
    "agent",
    "mode",
    "backup_agent",
    "max_norm_mode",
    "correction",
    "lnrn",
    "da",
    "notes",
)
WORKLOAD_FIELDS = (
    "phase_code",
    "t_hours",
    "responsible_post",
    "f6_mode",
    "omega",
    "tau_hours",
    "notes",
)
EXTERNAL_SYSTEM_FIELDS = (
    "name",
    "functions",
    "phases",
    "condition_expression",
    "pathset_share",
    "role",
    "notes",
)
OPERATION_MODE_FIELDS = (
    "phase_code",
    "function_modes",
    "lnrn",
    "responsible_for_vehicle",
    "onboard_requirements",
    "external_requirements",
    "compliance_norm",
    "notes",
)
STAGE4_REVIEW_FIELDS = ("expert", "remark", "remark_type", "action", "return_step", "status")


@router.get("/projects/{project_id}/stage4/fo-cells", response_model=list[FoCellOut])
def list_fo_cells(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[FoCellOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [FoCellOut(**item) for item in fo_cells_view(db, project)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    "/projects/{project_id}/stage4/fo-cells/generate", response_model=FoGenerateOut
)
def generate_fo_cells_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> FoGenerateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    created = generate_cells(db, project)
    write_audit(
        db,
        entity_type="fo_cell",
        entity_id="generate",
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"created": created},
    )
    db.commit()
    return FoGenerateOut(created=created)


@router.patch("/stage4/fo-cells/{cell_id}", response_model=FoCellOut)
def update_fo_cell(
    cell_id: int, payload: FoCellUpdate, db: DbSession, user: CurrentUser
) -> FoCellOut:
    record, role = _get_entity(db, FunctionalMappingCell, cell_id, user, "Клетка ФО₀ не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    normalized, errors = validate_cell_payload(db, record.project_id, record, updates)
    if errors:
        raise _validation_error(errors)
    for field, value in normalized.items():
        setattr(record, field, value)
    function = (
        db.query(Function)
        .filter(Function.project_id == record.project_id, Function.code == record.function_code)
        .first()
    )
    if is_f6_function(function) and ("mode" in normalized or "da" in normalized):
        if "da" not in normalized or normalized.get("da") is None:
            record.da = da_for_mode(record.mode)
    record.updated_at = utcnow()
    violations = validate_cells(db, project_from_id(db, record.project_id))
    current = next(
        (
            item
            for item in violations
            if item["function_code"] == record.function_code
            and item["phase_code"] == record.phase_code
        ),
        None,
    )
    codes = current["codes"] if current else []
    messages = current["messages"] if current else []
    write_audit(
        db,
        entity_type="fo_cell",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={
            "function_code": record.function_code,
            "phase_code": record.phase_code,
            "fields": sorted(updates),
        },
    )
    db.commit()
    db.refresh(record)
    return FoCellOut(**fo_cell_to_dict(record, codes, messages))


@router.post("/projects/{project_id}/stage4/fo-cells/validate", response_model=FoValidateOut)
def validate_fo_cells_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> FoValidateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    violations = validate_cells(db, project)
    write_audit(
        db,
        entity_type="fo_cell",
        entity_id="validate",
        action="validate",
        user_id=user.id,
        project_id=project.id,
        payload={"violations": len(violations)},
    )
    db.commit()
    return FoValidateOut(violations=violations, ok=len(violations) == 0)


def project_from_id(db: Session, project_id: int) -> Any:
    from app.db.models import Project

    return db.get(Project, project_id)


# ---------------------------------------------------------------------------
# Нагрузка оператора (форма 4.8)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage4/workload", response_model=list[WorkloadPhaseOut])
def list_workload(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[WorkloadPhaseOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(WorkloadPhase).filter(WorkloadPhase.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(WorkloadPhase.phase_code, WorkloadPhase.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [WorkloadPhaseOut(**workload_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/workload",
    response_model=WorkloadPhaseOut,
    status_code=status.HTTP_201_CREATED,
)
def create_workload(
    project_id: int, payload: WorkloadPhaseCreate, db: DbSession, user: CurrentUser
) -> WorkloadPhaseOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_workload_phase(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = WorkloadPhase(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="workload_phase",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"phase_code": record.phase_code, "t_hours": record.t_hours},
    )
    db.commit()
    db.refresh(record)
    return WorkloadPhaseOut(**workload_to_dict(record))


@router.patch("/stage4/workload/{record_id}", response_model=WorkloadPhaseOut)
def update_workload(
    record_id: int,
    payload: WorkloadPhaseUpdate,
    db: DbSession,
    user: CurrentUser,
) -> WorkloadPhaseOut:
    record, role = _get_entity(db, WorkloadPhase, record_id, user, "Запись нагрузки не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, WORKLOAD_FIELDS, updates)
    normalized, errors = validate_workload_phase(db, record.project_id, data, record_id=record.id)
    if errors:
        raise _validation_error(errors)
    for field in WORKLOAD_FIELDS:
        setattr(record, field, normalized[field])
    write_audit(
        db,
        entity_type="workload_phase",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return WorkloadPhaseOut(**workload_to_dict(record))


@router.delete("/stage4/workload/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workload(record_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(db, WorkloadPhase, record_id, user, "Запись нагрузки не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="workload_phase",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code},
    )
    db.delete(record)
    db.commit()


@router.get("/projects/{project_id}/stage4/workload/summary", response_model=WorkloadSummaryOut)
def get_workload_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> WorkloadSummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return WorkloadSummaryOut(**workload_summary(db, project))


@router.patch("/projects/{project_id}/stage4/workload/settings", response_model=WorkloadSummaryOut)
def update_workload_settings(
    project_id: int,
    payload: WorkloadSettingsUpdate,
    db: DbSession,
    user: CurrentUser,
) -> WorkloadSummaryOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    try:
        merged = merge_workload_settings(db, project, updates)
    except Stage4Error as exc:
        raise _validation_error(exc.errors) from exc
    settings = dict(project.settings or {})
    settings["stage4"] = merged
    project.settings = settings
    project.updated_at = utcnow()
    write_audit(
        db,
        entity_type="project",
        entity_id=str(project.id),
        action="update_stage4_workload_settings",
        user_id=user.id,
        project_id=project.id,
        payload={"fields": sorted(updates)},
    )
    db.commit()
    db.refresh(project)
    return WorkloadSummaryOut(**workload_summary(db, project))


# ---------------------------------------------------------------------------
# Внешние системы ПУЭ (форма 4.9)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage4/external-systems",
    response_model=list[ExternalSystemOut],
)
def list_external_systems(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ExternalSystemOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(ExternalSystem).filter(ExternalSystem.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(ExternalSystem.id).offset(offset).limit(limit).all()
    )
    return [ExternalSystemOut(**external_system_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/external-systems",
    response_model=ExternalSystemOut,
    status_code=status.HTTP_201_CREATED,
)
def create_external_system(
    project_id: int, payload: ExternalSystemCreate, db: DbSession, user: CurrentUser
) -> ExternalSystemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_external_system(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = ExternalSystem(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="external_system",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"name": record.name, "role": record.role},
    )
    db.commit()
    db.refresh(record)
    return ExternalSystemOut(**external_system_to_dict(record))


@router.patch("/stage4/external-systems/{record_id}", response_model=ExternalSystemOut)
def update_external_system(
    record_id: int,
    payload: ExternalSystemUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ExternalSystemOut:
    record, role = _get_entity(
        db, ExternalSystem, record_id, user, "Внешняя система не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, EXTERNAL_SYSTEM_FIELDS, updates)
    normalized, errors = validate_external_system(
        db, record.project_id, data, record_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    for field in EXTERNAL_SYSTEM_FIELDS:
        setattr(record, field, normalized[field])
    write_audit(
        db,
        entity_type="external_system",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"name": record.name, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return ExternalSystemOut(**external_system_to_dict(record))


@router.delete("/stage4/external-systems/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_external_system(record_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(
        db, ExternalSystem, record_id, user, "Внешняя система не найдена"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="external_system",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"name": record.name},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Режим эксплуатации и персонал (форма 4.10)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage4/operation-modes",
    response_model=list[OperationModeOut],
)
def list_operation_modes(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[OperationModeOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(OperationModeRequirement).filter(
        OperationModeRequirement.project_id == project.id
    )
    set_total_count(response, query.count())
    records = (
        query.order_by(OperationModeRequirement.phase_code, OperationModeRequirement.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [OperationModeOut(**operation_mode_to_dict(item)) for item in records]


@router.post(
    "/projects/{project_id}/stage4/operation-modes",
    response_model=OperationModeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_operation_mode(
    project_id: int, payload: OperationModeCreate, db: DbSession, user: CurrentUser
) -> OperationModeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_operation_mode(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    record = OperationModeRequirement(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="operation_mode",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"phase_code": record.phase_code, "lnrn": record.lnrn},
    )
    db.commit()
    db.refresh(record)
    return OperationModeOut(**operation_mode_to_dict(record))


@router.patch("/stage4/operation-modes/{record_id}", response_model=OperationModeOut)
def update_operation_mode(
    record_id: int,
    payload: OperationModeUpdate,
    db: DbSession,
    user: CurrentUser,
) -> OperationModeOut:
    record, role = _get_entity(
        db, OperationModeRequirement, record_id, user, "Режим эксплуатации не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(record, OPERATION_MODE_FIELDS, updates)
    normalized, errors = validate_operation_mode(
        db, record.project_id, data, record_id=record.id
    )
    if errors:
        raise _validation_error(errors)
    for field in OPERATION_MODE_FIELDS:
        setattr(record, field, normalized[field])
    write_audit(
        db,
        entity_type="operation_mode",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return OperationModeOut(**operation_mode_to_dict(record))


@router.delete("/stage4/operation-modes/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_operation_mode(record_id: int, db: DbSession, user: CurrentUser) -> None:
    record, role = _get_entity(
        db, OperationModeRequirement, record_id, user, "Режим эксплуатации не найден"
    )
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="operation_mode",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=record.project_id,
        payload={"phase_code": record.phase_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Экспертная проверка (форма 4.11)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage4/expert-reviews",
    response_model=list[Stage4ReviewOut],
)
def list_stage4_reviews(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[Stage4ReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project.id,
            StageExpertReview.stage == "4",
        )
        .order_by(StageExpertReview.id)
        .all()
    )
    return [Stage4ReviewOut(**review4_to_dict(item)) for item in reviews]


@router.post(
    "/projects/{project_id}/stage4/expert-reviews",
    response_model=Stage4ReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def create_stage4_review(
    project_id: int, payload: Stage4ReviewCreate, db: DbSession, user: CurrentUser
) -> Stage4ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    normalized, errors = validate_review4(payload.model_dump())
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
        payload={"stage": "4", "expert": review.expert, "remark_type": review.remark_type},
    )
    db.commit()
    db.refresh(review)
    return Stage4ReviewOut(**review4_to_dict(review))


@router.patch("/stage4/expert-reviews/{review_id}", response_model=Stage4ReviewOut)
def update_stage4_review(
    review_id: int, payload: Stage4ReviewUpdate, db: DbSession, user: CurrentUser
) -> Stage4ReviewOut:
    review, role = _get_entity(
        db, StageExpertReview, review_id, user, "Экспертное замечание не найдено"
    )
    if review.stage != "4":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Экспертное замечание этапа 4 не найдено",
        )
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data = _merge(review, STAGE4_REVIEW_FIELDS, updates)
    normalized, errors = validate_review4(data)
    if errors:
        raise _validation_error(errors)
    for field in STAGE4_REVIEW_FIELDS:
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
        payload={"stage": "4", "expert": review.expert, "status": review.status, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(review)
    return Stage4ReviewOut(**review4_to_dict(review))


@router.post("/projects/{project_id}/stage4/approve", response_model=Stage4ApproveOut)
def approve_stage4_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage4ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    try:
        progress = approve_stage4(db, project, user)
    except Stage4Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "4", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return Stage4ApproveOut(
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
