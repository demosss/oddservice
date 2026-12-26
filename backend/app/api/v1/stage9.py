from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
    slice_page,
)
from app.core.roles import EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    BoundaryCheckPoint,
    ChangeLogEntry,
    CoverageAssessment,
    OperationalDataCheck,
    Project,
    ScenarioFamily,
    TestPlanItem,
    TestProtocol,
)
from app.schemas.stage9 import (
    BoundaryCheckPointCreate,
    BoundaryCheckPointOut,
    BoundaryCheckPointUpdate,
    BoundaryPointGenerateIn,
    ChangeLogEntryCreate,
    ChangeLogEntryOut,
    ChangeLogEntryUpdate,
    ConvergenceComputeIn,
    ConvergenceOut,
    CoverageAssessmentCreate,
    CoverageAssessmentOut,
    CoverageComputeOut,
    FamilyCellsUpdate,
    OperationalDataCheckCreate,
    OperationalDataCheckOut,
    OperationalDataCheckUpdate,
    ProtocolStatsOut,
    ScenarioFamilyCreate,
    ScenarioFamilyOut,
    ScenarioFamilyUpdate,
    Stage9ApproveOut,
    Stage9SummaryOut,
    TestPlanItemCreate,
    TestPlanItemOut,
    TestPlanItemUpdate,
    TestProtocolCreate,
    TestProtocolOut,
    TestProtocolUpdate,
)
from app.services.audit import write_audit
from app.services.stage9 import (
    Stage9Error,
    approve_stage9,
    change_log_to_dict,
    compute_and_save_coverage,
    compute_convergence,
    convergence_from_db,
    coverage_to_dict,
    create_change_log_entry,
    create_family,
    create_operational_check,
    create_plan_item,
    create_point,
    create_protocol,
    family_to_dict,
    generate_points,
    latest_coverage_assessment,
    list_change_log,
    list_check_points,
    list_coverage_assessments,
    list_families,
    list_operational_checks,
    list_plan_items,
    list_protocols,
    operational_check_to_dict,
    operational_gaps,
    plan_item_to_dict,
    point_to_dict,
    project_stage9_settings,
    protocol_stats,
    protocol_to_dict,
    save_convergence,
    stage9_approve_result,
    stage9_approved,
    stage9_summary,
    update_change_log_entry,
    update_family,
    update_family_cells,
    update_operational_check,
    update_plan_item,
    update_point,
    update_protocol,
)

router = APIRouter(tags=["stage9"])

EDIT_MESSAGE = "Изменять данные этапа 9 могут владелец, руководитель и аналитик"
APPROVE_MESSAGE = "Утверждать этап 9 могут владелец и руководитель проекта"
BASE = "/projects/{project_id}/stage9"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _require_family(db: Session, family_id: int, project: Project) -> ScenarioFamily:
    record = db.get(ScenarioFamily, family_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Семейство сценариев не найдено")
    return record


def _require_point(db: Session, point_id: int, project: Project) -> BoundaryCheckPoint:
    record = db.get(BoundaryCheckPoint, point_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Точка проверки границы не найдена")
    return record


def _require_plan_item(db: Session, item_id: int, project: Project) -> TestPlanItem:
    record = db.get(TestPlanItem, item_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пункт плана испытаний не найден")
    return record


def _require_protocol(db: Session, protocol_id: int, project: Project) -> TestProtocol:
    record = db.get(TestProtocol, protocol_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Протокол испытаний не найден")
    return record


def _require_change_entry(db: Session, entry_id: int, project: Project) -> ChangeLogEntry:
    record = db.get(ChangeLogEntry, entry_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись журнала изменений не найдена")
    return record


def _require_operational_check(
    db: Session, check_id: int, project: Project
) -> OperationalDataCheck:
    record = db.get(OperationalDataCheck, check_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ячейка данных эксплуатации не найдена")
    return record


# ---------------------------------------------------------------------------
# Сценарии и матрица (шаг 9.1, форма 9.1)
# ---------------------------------------------------------------------------


@router.get(BASE + "/families", response_model=list[ScenarioFamilyOut])
def get_families(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ScenarioFamilyOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [ScenarioFamilyOut(**family_to_dict(item)) for item in list_families(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/families", response_model=ScenarioFamilyOut, status_code=status.HTTP_201_CREATED)
def create_family_route(
    project_id: int, payload: ScenarioFamilyCreate, db: DbSession, user: CurrentUser
) -> ScenarioFamilyOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        family = create_family(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="scenario_family",
        entity_id=str(family.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": family.code, "mode": family.mode},
    )
    db.commit()
    db.refresh(family)
    return ScenarioFamilyOut(**family_to_dict(family))


@router.patch(BASE + "/families/{family_id}", response_model=ScenarioFamilyOut)
def update_family_route(
    project_id: int,
    family_id: int,
    payload: ScenarioFamilyUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ScenarioFamilyOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    family = _require_family(db, family_id, project)
    try:
        family = update_family(db, project, family, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="scenario_family",
        entity_id=str(family.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": family.code, "fields": sorted(payload.model_dump(exclude_unset=True))},
    )
    db.commit()
    db.refresh(family)
    return ScenarioFamilyOut(**family_to_dict(family))


@router.patch(BASE + "/families/{family_id}/cells", response_model=ScenarioFamilyOut)
def update_family_cells_route(
    project_id: int,
    family_id: int,
    payload: FamilyCellsUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ScenarioFamilyOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    family = _require_family(db, family_id, project)
    try:
        family = update_family_cells(db, family, payload.cells)
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="scenario_family",
        entity_id=str(family.id),
        action="update_cells",
        user_id=user.id,
        project_id=project.id,
        payload={"code": family.code},
    )
    db.commit()
    db.refresh(family)
    return ScenarioFamilyOut(**family_to_dict(family))


@router.delete(BASE + "/families/{family_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_family_route(project_id: int, family_id: int, db: DbSession, user: CurrentUser) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    family = _require_family(db, family_id, project)
    write_audit(
        db,
        entity_type="scenario_family",
        entity_id=str(family.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": family.code},
    )
    db.delete(family)
    db.commit()


# ---------------------------------------------------------------------------
# Точки проверки границ (шаг 9.2, форма 9.2)
# ---------------------------------------------------------------------------


@router.get(BASE + "/check-points", response_model=list[BoundaryCheckPointOut])
def get_check_points(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[BoundaryCheckPointOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [BoundaryCheckPointOut(**point_to_dict(item)) for item in list_check_points(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/check-points/generate", response_model=list[BoundaryCheckPointOut], status_code=status.HTTP_201_CREATED)
def generate_check_points_route(
    project_id: int,
    payload: BoundaryPointGenerateIn,
    db: DbSession,
    user: CurrentUser,
) -> list[BoundaryCheckPointOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        created = generate_points(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_check_point",
        entity_id=str(project.id),
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_ref": payload.boundary_ref, "created": len(created)},
    )
    db.commit()
    for point in created:
        db.refresh(point)
    return [BoundaryCheckPointOut(**point_to_dict(item)) for item in created]


@router.post(BASE + "/check-points", response_model=BoundaryCheckPointOut, status_code=status.HTTP_201_CREATED)
def create_check_point_route(
    project_id: int,
    payload: BoundaryCheckPointCreate,
    db: DbSession,
    user: CurrentUser,
) -> BoundaryCheckPointOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        point = create_point(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_check_point",
        entity_id=str(point.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_ref": point.boundary_ref, "group": point.group},
    )
    db.commit()
    db.refresh(point)
    return BoundaryCheckPointOut(**point_to_dict(point))


@router.patch(BASE + "/check-points/{point_id}", response_model=BoundaryCheckPointOut)
def update_check_point_route(
    project_id: int,
    point_id: int,
    payload: BoundaryCheckPointUpdate,
    db: DbSession,
    user: CurrentUser,
) -> BoundaryCheckPointOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    point = _require_point(db, point_id, project)
    try:
        point = update_point(db, point, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_check_point",
        entity_id=str(point.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_ref": point.boundary_ref, "result": point.result},
    )
    db.commit()
    db.refresh(point)
    return BoundaryCheckPointOut(**point_to_dict(point))


@router.delete(BASE + "/check-points/{point_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_check_point_route(
    project_id: int, point_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    point = _require_point(db, point_id, project)
    write_audit(
        db,
        entity_type="boundary_check_point",
        entity_id=str(point.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_ref": point.boundary_ref},
    )
    db.delete(point)
    db.commit()


# ---------------------------------------------------------------------------
# План испытаний (шаг 9.3, форма 9.3)
# ---------------------------------------------------------------------------


@router.get(BASE + "/plan-items", response_model=list[TestPlanItemOut])
def get_plan_items(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[TestPlanItemOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [TestPlanItemOut(**plan_item_to_dict(item)) for item in list_plan_items(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/plan-items", response_model=TestPlanItemOut, status_code=status.HTTP_201_CREATED)
def create_plan_item_route(
    project_id: int, payload: TestPlanItemCreate, db: DbSession, user: CurrentUser
) -> TestPlanItemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        item = create_plan_item(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="test_plan_item",
        entity_id=str(item.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"family_or_point": item.family_or_point, "level": item.level},
    )
    db.commit()
    db.refresh(item)
    return TestPlanItemOut(**plan_item_to_dict(item))


@router.patch(BASE + "/plan-items/{item_id}", response_model=TestPlanItemOut)
def update_plan_item_route(
    project_id: int,
    item_id: int,
    payload: TestPlanItemUpdate,
    db: DbSession,
    user: CurrentUser,
) -> TestPlanItemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    item = _require_plan_item(db, item_id, project)
    try:
        item = update_plan_item(db, item, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="test_plan_item",
        entity_id=str(item.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"family_or_point": item.family_or_point, "level": item.level},
    )
    db.commit()
    db.refresh(item)
    return TestPlanItemOut(**plan_item_to_dict(item))


@router.delete(BASE + "/plan-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan_item_route(
    project_id: int, item_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    item = _require_plan_item(db, item_id, project)
    write_audit(
        db,
        entity_type="test_plan_item",
        entity_id=str(item.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"family_or_point": item.family_or_point},
    )
    db.delete(item)
    db.commit()


# ---------------------------------------------------------------------------
# Протоколы испытаний (шаг 9.4, форма 9.4)
# ---------------------------------------------------------------------------


@router.get(BASE + "/protocols", response_model=list[TestProtocolOut])
def get_protocols(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[TestProtocolOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [TestProtocolOut(**protocol_to_dict(item)) for item in list_protocols(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.get(BASE + "/protocols/stats", response_model=ProtocolStatsOut)
def get_protocol_stats(project_id: int, db: DbSession, user: CurrentUser) -> ProtocolStatsOut:
    project, _ = get_project_access(db, project_id, user)
    return ProtocolStatsOut(**protocol_stats(db, project.id))


@router.post(BASE + "/protocols", response_model=TestProtocolOut, status_code=status.HTTP_201_CREATED)
def create_protocol_route(
    project_id: int, payload: TestProtocolCreate, db: DbSession, user: CurrentUser
) -> TestProtocolOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        protocol = create_protocol(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="test_protocol",
        entity_id=str(protocol.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"scenario": protocol.scenario, "result": protocol.result, "zone": protocol.zone},
    )
    db.commit()
    db.refresh(protocol)
    return TestProtocolOut(**protocol_to_dict(protocol))


@router.patch(BASE + "/protocols/{protocol_id}", response_model=TestProtocolOut)
def update_protocol_route(
    project_id: int,
    protocol_id: int,
    payload: TestProtocolUpdate,
    db: DbSession,
    user: CurrentUser,
) -> TestProtocolOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    protocol = _require_protocol(db, protocol_id, project)
    try:
        protocol = update_protocol(db, protocol, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="test_protocol",
        entity_id=str(protocol.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"scenario": protocol.scenario, "result": protocol.result},
    )
    db.commit()
    db.refresh(protocol)
    return TestProtocolOut(**protocol_to_dict(protocol))


@router.delete(BASE + "/protocols/{protocol_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_protocol_route(
    project_id: int, protocol_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    protocol = _require_protocol(db, protocol_id, project)
    write_audit(
        db,
        entity_type="test_protocol",
        entity_id=str(protocol.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"scenario": protocol.scenario},
    )
    db.delete(protocol)
    db.commit()


# ---------------------------------------------------------------------------
# Журнал изменений (шаг 9.5, форма 9.5)
# ---------------------------------------------------------------------------


@router.get(BASE + "/change-log", response_model=list[ChangeLogEntryOut])
def get_change_log(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ChangeLogEntryOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        ChangeLogEntryOut(**change_log_to_dict(item)) for item in list_change_log(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/change-log", response_model=ChangeLogEntryOut, status_code=status.HTTP_201_CREATED)
def create_change_log_route(
    project_id: int, payload: ChangeLogEntryCreate, db: DbSession, user: CurrentUser
) -> ChangeLogEntryOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        entry = create_change_log_entry(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="change_log_entry",
        entity_id=str(entry.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"iteration": entry.iteration, "cause": entry.cause, "new_version": entry.new_version},
    )
    db.commit()
    db.refresh(entry)
    return ChangeLogEntryOut(**change_log_to_dict(entry))


@router.patch(BASE + "/change-log/{entry_id}", response_model=ChangeLogEntryOut)
def update_change_log_route(
    project_id: int,
    entry_id: int,
    payload: ChangeLogEntryUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ChangeLogEntryOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    entry = _require_change_entry(db, entry_id, project)
    try:
        entry = update_change_log_entry(db, entry, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="change_log_entry",
        entity_id=str(entry.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"iteration": entry.iteration, "cause": entry.cause},
    )
    db.commit()
    db.refresh(entry)
    return ChangeLogEntryOut(**change_log_to_dict(entry))


@router.delete(BASE + "/change-log/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_change_log_route(
    project_id: int, entry_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    entry = _require_change_entry(db, entry_id, project)
    write_audit(
        db,
        entity_type="change_log_entry",
        entity_id=str(entry.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"iteration": entry.iteration},
    )
    db.delete(entry)
    db.commit()


# ---------------------------------------------------------------------------
# Данные эксплуатации и пробелы (шаг 9.6, форма 9.6)
# ---------------------------------------------------------------------------


@router.get(BASE + "/operational-checks", response_model=list[OperationalDataCheckOut])
def get_operational_checks(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[OperationalDataCheckOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        OperationalDataCheckOut(**operational_check_to_dict(item))
        for item in list_operational_checks(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.get(BASE + "/operational-checks/gaps", response_model=list[OperationalDataCheckOut])
def get_operational_gaps(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[OperationalDataCheckOut]:
    project, _ = get_project_access(db, project_id, user)
    return [OperationalDataCheckOut(**item) for item in operational_gaps(db, project)]


@router.post(BASE + "/operational-checks", response_model=OperationalDataCheckOut, status_code=status.HTTP_201_CREATED)
def create_operational_check_route(
    project_id: int,
    payload: OperationalDataCheckCreate,
    db: DbSession,
    user: CurrentUser,
) -> OperationalDataCheckOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_operational_check(db, project, payload.model_dump())
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="operational_data_check",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_cell": record.condition_cell, "nc": record.nc},
    )
    db.commit()
    db.refresh(record)
    return OperationalDataCheckOut(**operational_check_to_dict(record))


@router.patch(BASE + "/operational-checks/{check_id}", response_model=OperationalDataCheckOut)
def update_operational_check_route(
    project_id: int,
    check_id: int,
    payload: OperationalDataCheckUpdate,
    db: DbSession,
    user: CurrentUser,
) -> OperationalDataCheckOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_operational_check(db, check_id, project)
    try:
        record = update_operational_check(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="operational_data_check",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_cell": record.condition_cell, "nc": record.nc},
    )
    db.commit()
    db.refresh(record)
    return OperationalDataCheckOut(**operational_check_to_dict(record))


@router.delete(BASE + "/operational-checks/{check_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_operational_check_route(
    project_id: int, check_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_operational_check(db, check_id, project)
    write_audit(
        db,
        entity_type="operational_data_check",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_cell": record.condition_cell},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Покрытие и сходимость (шаги 9.7–9.9)
# ---------------------------------------------------------------------------


@router.get(BASE + "/coverage", response_model=list[CoverageAssessmentOut])
def get_coverage_list(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[CoverageAssessmentOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        CoverageAssessmentOut(**coverage_to_dict(item))
        for item in list_coverage_assessments(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/coverage", response_model=CoverageAssessmentOut, status_code=status.HTTP_201_CREATED)
def create_coverage_route(
    project_id: int, payload: CoverageAssessmentCreate, db: DbSession, user: CurrentUser
) -> CoverageAssessmentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    for key in ("cov2", "covw", "cov_target", "p_fail", "cl", "p_unseen", "p_unseen_max"):
        if data[key] < 0 or data[key] > 1:
            raise _validation_error([f"Поле «{key}» должно быть числом от 0 до 1"])
    if data["n_required"] < 0 or data["observations_total"] < 0 or data["delta_k"] < 0 or data["f1"] < 0:
        raise _validation_error(["Числовые счётчики покрытия не могут быть отрицательными"])
    record = CoverageAssessment(project_id=project.id, computed_at=utcnow(), **data)
    db.add(record)
    write_audit(
        db,
        entity_type="coverage_assessment",
        entity_id=str(project.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"cov2": record.cov2, "covw": record.covw},
    )
    db.commit()
    db.refresh(record)
    return CoverageAssessmentOut(**coverage_to_dict(record))


@router.post(BASE + "/coverage/compute", response_model=CoverageComputeOut)
def compute_coverage_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> CoverageComputeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record, coverage, convergence = compute_and_save_coverage(db, project)
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="coverage_assessment",
        entity_id=str(record.id),
        action="compute",
        user_id=user.id,
        project_id=project.id,
        payload={"cov2": record.cov2, "covw": record.covw, "converged": record.converged},
    )
    db.commit()
    db.refresh(record)
    return CoverageComputeOut(
        assessment=CoverageAssessmentOut(**coverage_to_dict(record)),
        coverage=coverage,
        convergence=convergence,
    )


@router.get(BASE + "/convergence", response_model=ConvergenceOut)
def get_convergence(project_id: int, db: DbSession, user: CurrentUser) -> ConvergenceOut:
    project, _ = get_project_access(db, project_id, user)
    record = latest_coverage_assessment(db, project.id)
    if record is not None:
        return ConvergenceOut(
            delta_k=record.delta_k,
            f1=record.f1,
            N=record.observations_total,
            p_unseen=record.p_unseen,
            p_unseen_max=record.p_unseen_max,
            converged=record.converged,
        )
    settings = project_stage9_settings(db, project)
    return ConvergenceOut(**convergence_from_db(db, project, settings))


@router.post(BASE + "/convergence/compute", response_model=ConvergenceOut)
def compute_convergence_route(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    payload: ConvergenceComputeIn | None = None,
) -> ConvergenceOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    settings = project_stage9_settings(db, project)
    if payload is not None and payload.iterations:
        convergence = compute_convergence(payload.iterations)
    elif payload is not None and any(
        value is not None
        for value in (payload.N, payload.delta_k, payload.f1, payload.p_unseen_max, payload.unseen_situations)
    ):
        row = {
            "iteration": 1,
            "delta_k": payload.delta_k or 0,
            "f1": payload.f1 or 0,
            "N": payload.N if payload.N is not None else 0,
            "p_unseen_max": payload.p_unseen_max
            if payload.p_unseen_max is not None
            else settings["p_unseen_max"],
            "unseen_situations": payload.unseen_situations or 0,
        }
        convergence = compute_convergence([row])
    else:
        convergence = convergence_from_db(db, project, settings)
    record = save_convergence(db, project, convergence)
    write_audit(
        db,
        entity_type="coverage_assessment",
        entity_id=str(record.id),
        action="compute_convergence",
        user_id=user.id,
        project_id=project.id,
        payload={
            "delta_k": convergence["delta_k"],
            "p_unseen": convergence["p_unseen"],
            "converged": convergence["converged"],
        },
    )
    db.commit()
    return ConvergenceOut(**convergence)


# ---------------------------------------------------------------------------
# Сводка и утверждение этапа 9
# ---------------------------------------------------------------------------


@router.get(BASE + "/summary", response_model=Stage9SummaryOut)
def get_summary(project_id: int, db: DbSession, user: CurrentUser) -> Stage9SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage9SummaryOut(**stage9_summary(db, project))


@router.post(BASE + "/approve", response_model=Stage9ApproveOut)
def approve_stage9_route(project_id: int, db: DbSession, user: CurrentUser) -> Stage9ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, APPROVE_MESSAGE)
    if stage9_approved(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Этап 9 уже утверждён версией 1.0.0",
        )
    try:
        progress = approve_stage9(db, project, user)
    except Stage9Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "9", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    return Stage9ApproveOut(**stage9_approve_result(progress))
