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
    GeneratedView,
    MeasureEffect,
    MonitorConfig,
    Project,
    RecordedDataSpec,
    Specification,
    SpecStatement,
    StageExpertReview,
)
from app.schemas.stage8 import (
    ApprovalRemarkCreate,
    ApprovalRemarkOut,
    ApprovalRemarkUpdate,
    AutoCheckReportOut,
    GeneratedViewOut,
    MeasureEffectCreate,
    MeasureEffectOut,
    MeasureEffectUpdate,
    MetricOut,
    MonitorConfigCreate,
    MonitorConfigOut,
    MonitorConfigUpdate,
    MonitorGenerateOut,
    RecordedDataCreate,
    RecordedDataOut,
    RecordedDataUpdate,
    SpecificationCompareOut,
    SpecificationCreate,
    SpecificationCreatedOut,
    SpecificationOut,
    SpecificationUpdate,
    SpecStatementCreate,
    SpecStatementOut,
    SpecStatementUpdate,
    Stage8ApproveOut,
    Stage8SummaryOut,
    ViewGenerateIn,
)
from app.services.audit import write_audit
from app.services.spec_checks import (
    Stage8Error,
    clean_text,
    load_ontology,
    next_spec_version,
    run_auto_checks,
    statement_to_dict,
)
from app.services.stage8 import (
    add_statement,
    check_change_kind,
    compare_specifications,
    create_draft,
    latest_report,
    latest_specification,
    list_specifications,
    publish_specification,
    report_to_dict,
    spec_content,
    specification_to_dict,
    stage8_summary,
    touch,
    validate_metadata,
    validate_statement_payload,
)
from app.services.stage8_monitor import (
    approve_stage8,
    compare_spec_versions,
    compute_metrics_for_spec,
    create_approval_remark,
    create_measure_effect,
    create_monitor,
    create_recorded_data,
    generate_monitor_configs,
    generate_view,
    list_approval_remarks,
    list_metrics,
    list_monitor,
    list_recorded_data,
    list_views,
    measure_to_dict,
    metric_to_dict,
    monitor_to_dict,
    recorded_to_dict,
    remark_to_dict,
    stage8_approve_result,
    stage8_approved,
    update_approval_remark,
    update_measure_effect,
    update_monitor,
    update_recorded_data,
    view_to_dict,
)

router = APIRouter(tags=["stage8"])

EDIT_MESSAGE = "Изменять данные этапа 8 могут владелец, руководитель и аналитик"
PUBLISH_MESSAGE = "Публиковать спецификацию могут владелец и руководитель проекта"
CONTRIBUTE_MESSAGE = "Оставлять замечания согласования могут владелец, руководитель, аналитик, эксперт и рецензент"
APPROVE_MESSAGE = "Утверждать этап 8 могут владелец и руководитель проекта"
BASE = "/projects/{project_id}/stage8"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _require_spec(db: Session, spec_id: int, project: Project) -> Specification:
    spec = db.get(Specification, spec_id)
    if spec is None or spec.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Спецификация не найдена")
    return spec


def _require_statement(db: Session, statement_id: int, project: Project) -> SpecStatement:
    statement = db.get(SpecStatement, statement_id)
    if statement is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Утверждение не найдено")
    spec = db.get(Specification, statement.specification_id)
    if spec is None or spec.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Утверждение не найдено")
    return statement


def _ensure_draft(spec: Specification) -> None:
    if spec.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Версия {spec.version} уже выпущена и не редактируется. Создайте новый черновик",
        )


def _spec_out(db: Session, spec: Specification, with_statements: bool = True) -> SpecificationOut:
    return SpecificationOut(**specification_to_dict(db, spec, with_statements))


# ---------------------------------------------------------------------------
# Спецификация (формы 8.1 и 8.2)
# ---------------------------------------------------------------------------


@router.get(BASE + "/specification", response_model=SpecificationOut | None)
def get_specification(project_id: int, db: DbSession, user: CurrentUser) -> SpecificationOut | None:
    project, _ = get_project_access(db, project_id, user)
    spec = latest_specification(db, project.id)
    if spec is None:
        return None
    return _spec_out(db, spec)


@router.get(BASE + "/specifications", response_model=list[SpecificationOut])
def list_specification_versions(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[SpecificationOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        _spec_out(db, item, with_statements=False)
        for item in list_specifications(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.get(BASE + "/specifications/compare", response_model=SpecificationCompareOut)
def compare_versions(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    from_version: str = Query(..., min_length=1),
    to_version: str = Query(..., min_length=1),
) -> SpecificationCompareOut:
    project, _ = get_project_access(db, project_id, user)
    by_version = {item.version: item for item in list_specifications(db, project.id)}
    first = by_version.get(from_version)
    second = by_version.get(to_version)
    if first is None or second is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Версия спецификации не найдена")
    try:
        return SpecificationCompareOut(**compare_specifications(first, second))
    except Stage8Error as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=exc.errors[0]) from exc


@router.post(
    BASE + "/specification",
    response_model=SpecificationCreatedOut,
    status_code=status.HTTP_201_CREATED,
)
def create_specification(
    project_id: int, payload: SpecificationCreate, db: DbSession, user: CurrentUser
) -> SpecificationCreatedOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        spec, warnings = create_draft(
            db,
            project,
            user,
            ontology_version=payload.ontology_version,
            assignment_method=payload.assignment_method,
            change_kind=payload.change_kind,
            change_note=payload.change_note,
            generate_from_stages=payload.generate_from_stages,
        )
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="specification",
        entity_id=str(spec.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "generated": payload.generate_from_stages,
        },
    )
    db.commit()
    db.refresh(spec)
    return SpecificationCreatedOut(**specification_to_dict(db, spec, True), warnings=warnings)


@router.patch(BASE + "/specification/{spec_id}", response_model=SpecificationOut)
def update_specification(
    project_id: int,
    spec_id: int,
    payload: SpecificationUpdate,
    db: DbSession,
    user: CurrentUser,
) -> SpecificationOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    _ensure_draft(spec)
    updates = payload.model_dump(exclude_unset=True)
    try:
        validate_metadata(updates.get("assignment_method"), updates.get("change_kind"))
        if updates.get("assignment_method") is not None:
            spec.assignment_method = updates["assignment_method"]
        if updates.get("change_note") is not None:
            spec.change_note = clean_text(updates["change_note"])
        if updates.get("ontology_version") is not None:
            spec.ontology_version, _ = load_ontology(db, project.id, updates["ontology_version"])
        if updates.get("change_kind") is not None:
            spec.change_kind = updates["change_kind"]
            spec.version = next_spec_version(db, project.id, spec.change_kind)
        check_change_kind(db, spec)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    touch(spec)
    write_audit(
        db,
        entity_type="specification",
        entity_id=str(spec.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"version": spec.version, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(spec)
    return _spec_out(db, spec)


@router.delete(BASE + "/specification/{spec_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_specification_draft(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    _ensure_draft(spec)
    write_audit(
        db,
        entity_type="specification",
        entity_id=str(spec.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"version": spec.version},
    )
    db.delete(spec)
    db.commit()


# ---------------------------------------------------------------------------
# Утверждения (форма 8.2)
# ---------------------------------------------------------------------------


def _statement_out(statement: SpecStatement) -> SpecStatementOut:
    return SpecStatementOut(**statement_to_dict(statement))


@router.post(
    BASE + "/specification/{spec_id}/statements",
    response_model=SpecStatementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_statement(
    project_id: int,
    spec_id: int,
    payload: SpecStatementCreate,
    db: DbSession,
    user: CurrentUser,
) -> SpecStatementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    _ensure_draft(spec)
    data = payload.model_dump()
    code = clean_text(data.pop("code", None)) or None
    if code is not None and any(item.code == code for item in spec.statements):
        raise _validation_error([f"Утверждение с кодом {code} уже существует"])
    try:
        fields = validate_statement_payload(db, spec, data)
    except Stage8Error as exc:
        raise _validation_error(exc.errors) from exc
    statement = add_statement(db, spec, fields, code=code)
    touch(spec)
    write_audit(
        db,
        entity_type="spec_statement",
        entity_id=str(statement.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": statement.code, "kind": statement.kind, "version": spec.version},
    )
    db.commit()
    db.refresh(statement)
    return _statement_out(statement)


@router.patch(BASE + "/spec-statements/{statement_id}", response_model=SpecStatementOut)
def update_statement(
    project_id: int,
    statement_id: int,
    payload: SpecStatementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> SpecStatementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    statement = _require_statement(db, statement_id, project)
    spec = db.get(Specification, statement.specification_id)
    assert spec is not None
    _ensure_draft(spec)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "function_code": statement.function_code,
        "phase_code": statement.phase_code,
        "kind": statement.kind,
        "mode": statement.mode,
        "expression": statement.expression,
        "boundary_class": statement.boundary_class,
        "strategy": statement.strategy,
        "control_method": statement.control_method,
        "source_ref": statement.source_ref,
        "justification": statement.justification,
    }
    new_code = updates.pop("code", None)
    merged.update(updates)
    if new_code is not None:
        new_code = clean_text(new_code)
        if not new_code:
            raise _validation_error(["Код утверждения не может быть пустым"])
        if any(item.code == new_code and item.id != statement.id for item in spec.statements):
            raise _validation_error([f"Утверждение с кодом {new_code} уже существует"])
    try:
        fields = validate_statement_payload(db, spec, merged)
    except Stage8Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(statement, key, value)
    if new_code is not None:
        statement.code = new_code
    statement.updated_at = utcnow()
    touch(spec)
    write_audit(
        db,
        entity_type="spec_statement",
        entity_id=str(statement.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": statement.code, "fields": sorted(list(updates) + (["code"] if new_code else []))},
    )
    db.commit()
    db.refresh(statement)
    return _statement_out(statement)


@router.delete(BASE + "/spec-statements/{statement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_statement(project_id: int, statement_id: int, db: DbSession, user: CurrentUser) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    statement = _require_statement(db, statement_id, project)
    spec = db.get(Specification, statement.specification_id)
    assert spec is not None
    _ensure_draft(spec)
    write_audit(
        db,
        entity_type="spec_statement",
        entity_id=str(statement.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": statement.code, "version": spec.version},
    )
    db.delete(statement)
    touch(spec)
    db.commit()


# ---------------------------------------------------------------------------
# Автоматические проверки (шаг 8.3 и проверка 8.3а, форма 8.3)
# ---------------------------------------------------------------------------


@router.post(BASE + "/specification/{spec_id}/checks/run", response_model=AutoCheckReportOut)
def run_checks_route(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> AutoCheckReportOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        report = run_auto_checks(db, spec, user)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="auto_check_report",
        entity_id=str(report.id),
        action="run",
        user_id=user.id,
        project_id=project.id,
        payload={
            "version": spec.version,
            "passed": report.passed,
            "open_count": report.summary.get("open_count", 0),
        },
    )
    db.commit()
    db.refresh(report)
    return AutoCheckReportOut(**report_to_dict(db, spec, report))


@router.get(BASE + "/specification/{spec_id}/checks", response_model=AutoCheckReportOut | None)
def get_checks(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> AutoCheckReportOut | None:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    report = latest_report(db, spec)
    if report is None:
        return None
    return AutoCheckReportOut(**report_to_dict(db, spec, report))


# ---------------------------------------------------------------------------
# Публикация и экспорт
# ---------------------------------------------------------------------------


@router.post(BASE + "/specification/{spec_id}/publish", response_model=SpecificationOut)
def publish_route(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> SpecificationOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, PUBLISH_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        publish_specification(db, spec, user)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="specification",
        entity_id=str(spec.id),
        action="publish",
        user_id=user.id,
        project_id=project.id,
        payload={"version": spec.version, "status": spec.status, "change_kind": spec.change_kind},
    )
    db.commit()
    db.refresh(spec)
    return _spec_out(db, spec)


@router.get(BASE + "/specification/{spec_id}/content")
def get_content(project_id: int, spec_id: int, db: DbSession, user: CurrentUser) -> dict[str, Any]:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    return spec_content(db, spec)


# ---------------------------------------------------------------------------
# Монитор ОЭП (шаг 8.4, форма 8.4)
# ---------------------------------------------------------------------------


def _require_monitor(db: Session, monitor_id: int, project: Project) -> MonitorConfig:
    record = db.get(MonitorConfig, monitor_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись монитора не найдена")
    return record


def _monitor_out(db: Session, record: MonitorConfig) -> MonitorConfigOut:
    return MonitorConfigOut(**monitor_to_dict(db, record))


@router.get(BASE + "/specification/{spec_id}/monitor", response_model=list[MonitorConfigOut])
def get_monitor(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[MonitorConfigOut]:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    return [_monitor_out(db, item) for item in list_monitor(db, spec)]


@router.post(BASE + "/specification/{spec_id}/monitor/generate", response_model=MonitorGenerateOut)
def generate_monitor(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> MonitorGenerateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        result = generate_monitor_configs(db, project, spec)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="monitor_config",
        entity_id=str(spec.id),
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"specification_version": spec.version, "created": len(result["created"])},
    )
    db.commit()
    return MonitorGenerateOut(
        created=[_monitor_out(db, item) for item in result["created"]],
        skipped=result["skipped"],
        warnings=result["warnings"],
        monitor=[_monitor_out(db, item) for item in result["monitor"]],
    )


@router.post(BASE + "/monitor", response_model=MonitorConfigOut, status_code=status.HTTP_201_CREATED)
def create_monitor_route(
    project_id: int,
    payload: MonitorConfigCreate,
    db: DbSession,
    user: CurrentUser,
    spec_id: int = Query(..., ge=1),
) -> MonitorConfigOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        record = create_monitor(db, project, spec, payload.model_dump())
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="monitor_config",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"parameter_code": record.parameter_code, "specification_version": spec.version},
    )
    db.commit()
    db.refresh(record)
    return _monitor_out(db, record)


@router.patch(BASE + "/monitor/{monitor_id}", response_model=MonitorConfigOut)
def update_monitor_route(
    project_id: int,
    monitor_id: int,
    payload: MonitorConfigUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MonitorConfigOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_monitor(db, monitor_id, project)
    spec = _require_spec(db, record.specification_id, project)
    try:
        record = update_monitor(db, project, spec, record, payload.model_dump(exclude_unset=True))
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="monitor_config",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"parameter_code": record.parameter_code},
    )
    db.commit()
    db.refresh(record)
    return _monitor_out(db, record)


@router.delete(BASE + "/monitor/{monitor_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_monitor_route(
    project_id: int, monitor_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_monitor(db, monitor_id, project)
    write_audit(
        db,
        entity_type="monitor_config",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"parameter_code": record.parameter_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Регистрация данных (шаг 8.5, форма 8.5)
# ---------------------------------------------------------------------------


def _require_recorded(db: Session, record_id: int, project: Project) -> RecordedDataSpec:
    record = db.get(RecordedDataSpec, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Группа данных не найдена")
    return record


@router.get(BASE + "/specification/{spec_id}/recorded-data", response_model=list[RecordedDataOut])
def get_recorded_data(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[RecordedDataOut]:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    return [RecordedDataOut(**recorded_to_dict(item)) for item in list_recorded_data(db, spec)]


@router.post(
    BASE + "/specification/{spec_id}/recorded-data",
    response_model=RecordedDataOut,
    status_code=status.HTTP_201_CREATED,
)
def create_recorded_data_route(
    project_id: int,
    spec_id: int,
    payload: RecordedDataCreate,
    db: DbSession,
    user: CurrentUser,
) -> RecordedDataOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        record = create_recorded_data(db, project, spec, payload.model_dump())
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="recorded_data_spec",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"group": record.group, "specification_version": spec.version},
    )
    db.commit()
    db.refresh(record)
    return RecordedDataOut(**recorded_to_dict(record))


@router.patch(BASE + "/recorded-data/{record_id}", response_model=RecordedDataOut)
def update_recorded_data_route(
    project_id: int,
    record_id: int,
    payload: RecordedDataUpdate,
    db: DbSession,
    user: CurrentUser,
) -> RecordedDataOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_recorded(db, record_id, project)
    spec = _require_spec(db, record.specification_id, project)
    try:
        record = update_recorded_data(db, project, spec, record, payload.model_dump(exclude_unset=True))
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="recorded_data_spec",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"group": record.group},
    )
    db.commit()
    db.refresh(record)
    return RecordedDataOut(**recorded_to_dict(record))


@router.delete(BASE + "/recorded-data/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recorded_data_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_recorded(db, record_id, project)
    write_audit(
        db,
        entity_type="recorded_data_spec",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"group": record.group},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Представления (шаг 8.6, форма 8.6)
# ---------------------------------------------------------------------------


@router.get(BASE + "/specification/{spec_id}/views", response_model=list[GeneratedViewOut])
def get_views(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[GeneratedViewOut]:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    return [GeneratedViewOut(**view_to_dict(item)) for item in list_views(db, spec)]


@router.post(
    BASE + "/specification/{spec_id}/views/generate",
    response_model=GeneratedViewOut,
    status_code=status.HTTP_201_CREATED,
)
def generate_view_route(
    project_id: int,
    spec_id: int,
    payload: ViewGenerateIn,
    db: DbSession,
    user: CurrentUser,
) -> GeneratedViewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        view = generate_view(
            db, project, spec, payload.view_type, payload.side, payload.template, payload.note
        )
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="generated_view",
        entity_id=str(view.id),
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"view_type": view.view_type, "side": view.side, "specification_version": spec.version},
    )
    db.commit()
    db.refresh(view)
    return GeneratedViewOut(**view_to_dict(view))


@router.get(BASE + "/views/{view_id}", response_model=GeneratedViewOut)
def get_view(project_id: int, view_id: int, db: DbSession, user: CurrentUser) -> GeneratedViewOut:
    project, _ = get_project_access(db, project_id, user)
    view = db.get(GeneratedView, view_id)
    if view is None or view.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Представление не найдено")
    return GeneratedViewOut(**view_to_dict(view))


# ---------------------------------------------------------------------------
# Метрики ПУЭ (шаг 8.7, форма 8.7)
# ---------------------------------------------------------------------------


@router.get(BASE + "/specification/{spec_id}/metrics", response_model=list[MetricOut])
def get_metrics(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[MetricOut]:
    project, _ = get_project_access(db, project_id, user)
    spec = _require_spec(db, spec_id, project)
    return [MetricOut(**metric_to_dict(item, spec)) for item in list_metrics(db, spec)]


@router.post(BASE + "/specification/{spec_id}/metrics/compute", response_model=list[MetricOut])
def compute_metrics_route(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[MetricOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    spec = _require_spec(db, spec_id, project)
    try:
        records = compute_metrics_for_spec(db, project, spec)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="metric_record",
        entity_id=str(spec.id),
        action="compute",
        user_id=user.id,
        project_id=project.id,
        payload={"specification_version": spec.version, "conditions": len(records)},
    )
    db.commit()
    return [MetricOut(**metric_to_dict(item, spec)) for item in list_metrics(db, spec)]


# ---------------------------------------------------------------------------
# Сравнение версий и эффект мер (шаг 8.8, проверка 8.8а)
# ---------------------------------------------------------------------------


@router.get(BASE + "/specification/{spec_id}/compare")
def compare_spec_versions_route(
    project_id: int,
    spec_id: int,
    db: DbSession,
    user: CurrentUser,
    other: int = Query(..., ge=1),
) -> dict[str, Any]:
    project, _ = get_project_access(db, project_id, user)
    first = _require_spec(db, spec_id, project)
    second = _require_spec(db, other, project)
    try:
        return compare_spec_versions(db, first, second)
    except Stage8Error as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=exc.errors[0]) from exc


@router.get(BASE + "/measure-effects", response_model=list[MeasureEffectOut])
def list_measure_effects(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[MeasureEffectOut]:
    project, _ = get_project_access(db, project_id, user)
    records = (
        db.query(MeasureEffect)
        .filter(MeasureEffect.project_id == project.id)
        .order_by(MeasureEffect.id)
        .all()
    )
    return [MeasureEffectOut(**measure_to_dict(item)) for item in records]


@router.post(
    BASE + "/specification/{spec_id}/measure-effects",
    response_model=MeasureEffectOut,
    status_code=status.HTTP_201_CREATED,
)
def create_measure_effect_route(
    project_id: int,
    spec_id: int,
    payload: MeasureEffectCreate,
    db: DbSession,
    user: CurrentUser,
) -> MeasureEffectOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _require_spec(db, spec_id, project)
    try:
        record = create_measure_effect(db, project, payload.model_dump())
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="measure_effect",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"name": record.name, "eta": record.eta},
    )
    db.commit()
    db.refresh(record)
    return MeasureEffectOut(**measure_to_dict(record))


@router.patch(BASE + "/measure-effects/{effect_id}", response_model=MeasureEffectOut)
def update_measure_effect_route(
    project_id: int,
    effect_id: int,
    payload: MeasureEffectUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MeasureEffectOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = db.get(MeasureEffect, effect_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Мера не найдена")
    try:
        record = update_measure_effect(db, record, payload.model_dump(exclude_unset=True))
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="measure_effect",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"name": record.name, "eta": record.eta},
    )
    db.commit()
    db.refresh(record)
    return MeasureEffectOut(**measure_to_dict(record))


@router.delete(BASE + "/measure-effects/{effect_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_measure_effect_route(
    project_id: int, effect_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = db.get(MeasureEffect, effect_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Мера не найдена")
    write_audit(
        db,
        entity_type="measure_effect",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"name": record.name},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Согласование представлений (шаг 8.9, форма 8.8)
# ---------------------------------------------------------------------------


@router.get(BASE + "/specification/{spec_id}/approval-remarks", response_model=list[ApprovalRemarkOut])
def get_approval_remarks(
    project_id: int, spec_id: int, db: DbSession, user: CurrentUser
) -> list[ApprovalRemarkOut]:
    project, _ = get_project_access(db, project_id, user)
    _require_spec(db, spec_id, project)
    return [ApprovalRemarkOut(**remark_to_dict(item)) for item in list_approval_remarks(db, project.id)]


@router.post(
    BASE + "/specification/{spec_id}/approval-remarks",
    response_model=ApprovalRemarkOut,
    status_code=status.HTTP_201_CREATED,
)
def create_approval_remark_route(
    project_id: int,
    spec_id: int,
    payload: ApprovalRemarkCreate,
    db: DbSession,
    user: CurrentUser,
) -> ApprovalRemarkOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    _require_spec(db, spec_id, project)
    try:
        remark = create_approval_remark(db, project, payload.model_dump())
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(remark.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "8", "side": remark.expert, "remark_type": remark.remark_type},
    )
    db.commit()
    db.refresh(remark)
    return ApprovalRemarkOut(**remark_to_dict(remark))


@router.patch(BASE + "/approval-remarks/{remark_id}", response_model=ApprovalRemarkOut)
def update_approval_remark_route(
    project_id: int,
    remark_id: int,
    payload: ApprovalRemarkUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ApprovalRemarkOut:
    project, role = get_project_access(db, project_id, user)
    remark = db.get(StageExpertReview, remark_id)
    if remark is None or remark.project_id != project.id or remark.stage != "8":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Замечание согласования не найдено"
        )
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    try:
        remark = update_approval_remark(db, remark, payload.model_dump(exclude_unset=True))
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(remark.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "8", "side": remark.expert, "status": remark.status},
    )
    db.commit()
    db.refresh(remark)
    return ApprovalRemarkOut(**remark_to_dict(remark))


# ---------------------------------------------------------------------------
# Утверждение этапа 8
# ---------------------------------------------------------------------------


@router.post(BASE + "/approve", response_model=Stage8ApproveOut)
def approve_stage8_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage8ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, APPROVE_MESSAGE)
    if stage8_approved(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Этап 8 уже утверждён версией 1.0.0",
        )
    spec = latest_specification(db, project.id)
    try:
        progress = approve_stage8(db, project, spec, user)
    except Stage8Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "8", "version": "1.0.0", "specification_version": spec.version if spec else None},
    )
    db.commit()
    db.refresh(progress)
    return Stage8ApproveOut(**stage8_approve_result(progress))


@router.get(BASE + "/summary", response_model=Stage8SummaryOut)
def get_summary(project_id: int, db: DbSession, user: CurrentUser) -> Stage8SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage8SummaryOut(**stage8_summary(db, project))
