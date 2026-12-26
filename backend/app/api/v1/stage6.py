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
    DegradationEvent,
    DegradedCharacteristic,
    Detector,
    LimitedFunctionalityIndicator,
    Project,
    RecoveryCondition,
    RodAssessment,
    StageExpertReview,
    StageProgress,
)
from app.schemas.stage6 import (
    CoverageOut,
    DegradationEventCreate,
    DegradationEventOut,
    DegradationEventUpdate,
    DegradedCharacteristicCreate,
    DegradedCharacteristicOut,
    DegradedCharacteristicUpdate,
    DetectorCreate,
    DetectorOut,
    DetectorUpdate,
    IndicatorCreate,
    IndicatorOut,
    IndicatorUpdate,
    MarkovOut,
    RecoveryConditionCreate,
    RecoveryConditionOut,
    RecoveryConditionUpdate,
    RodAssessmentCreate,
    RodAssessmentOut,
    RodAssessmentUpdate,
    RodCheckOut,
    Stage6ApproveOut,
    Stage6ReviewCreate,
    Stage6ReviewOut,
    Stage6ReviewUpdate,
    Stage6SummaryOut,
)
from app.services.audit import write_audit
from app.services.stage6 import (
    BOUNDARY_CLASSES,
    MARKOV_TRANSITIONS,
    MODES,
    REACTIONS,
    Stage6Error,
    approve_stage6,
    characteristic_to_dict,
    check_rod_consistency,
    clean_text,
    compute_detector,
    compute_markov,
    detector_to_dict,
    evaluate_characteristic_significance,
    event_coverage,
    event_to_dict,
    indicator_to_dict,
    list_reviews6,
    markov_intensities,
    next_detector_code,
    next_event_code,
    project_mvr_delta,
    project_stage6_settings,
    recovery_to_dict,
    review6_to_dict,
    rod_to_dict,
    stage6_approve_result,
    stage6_summary,
    validate_event_payload,
    validate_review6,
)

router = APIRouter(tags=["stage6"])

EDIT_MESSAGE = "Изменять данные этапа 6 могут владелец, руководитель и аналитик"
CONTRIBUTE_MESSAGE = (
    "Добавлять и закрывать замечания экспертов могут владелец, руководитель, аналитик, эксперт и рецензент"
)
MANAGE_MESSAGE = "Утверждать этап 6 могут владелец и руководитель проекта"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _require_event(db: Session, event_id: int, project: Project) -> DegradationEvent:
    event = db.get(DegradationEvent, event_id)
    if event is None or event.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Событие деградации не найдено")
    return event


def _require_characteristic(
    db: Session, record_id: int, project: Project
) -> DegradedCharacteristic:
    record = db.get(DegradedCharacteristic, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ухудшенная характеристика не найдена"
        )
    return record


def _require_rod(db: Session, record_id: int, project: Project) -> RodAssessment:
    record = db.get(RodAssessment, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Оценка СОЭП не найдена")
    return record


def _require_recovery(db: Session, record_id: int, project: Project) -> RecoveryCondition:
    record = db.get(RecoveryCondition, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Условие восстановления не найдено"
        )
    return record


def _require_detector(db: Session, record_id: int, project: Project) -> Detector:
    record = db.get(Detector, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Детектор не найден")
    return record


def _require_indicator(
    db: Session, record_id: int, project: Project
) -> LimitedFunctionalityIndicator:
    record = db.get(LimitedFunctionalityIndicator, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Показатель не найден")
    return record


def _approved_stage6(db: Session, project_id: int) -> bool:
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "6")
        .first()
    )
    return progress is not None and progress.status == "approved"


# ---------------------------------------------------------------------------
# Шаг 6.1. События деградации (форма 6.1)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage6/events/coverage", response_model=CoverageOut)
def get_event_coverage(project_id: int, db: DbSession, user: CurrentUser) -> CoverageOut:
    project, _ = get_project_access(db, project_id, user)
    return CoverageOut(**event_coverage(db, project))


@router.get("/projects/{project_id}/stage6/events", response_model=list[DegradationEventOut])
def list_events(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    group: str | None = Query(default=None),
    function_code: str | None = Query(default=None),
    phase_code: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[DegradationEventOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(DegradationEvent).filter(DegradationEvent.project_id == project.id)
    if group:
        query = query.filter(DegradationEvent.group == group)
    events = query.order_by(DegradationEvent.code, DegradationEvent.id).all()
    if function_code:
        events = [
            event
            for event in events
            if function_code in (event.affected_functions or [])
        ]
    if phase_code:
        events = [event for event in events if phase_code in (event.phase_codes or [])]
    items = [DegradationEventOut(**event_to_dict(event)) for event in events]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    "/projects/{project_id}/stage6/events",
    response_model=DegradationEventOut,
    status_code=status.HTTP_201_CREATED,
)
def create_event(
    project_id: int,
    payload: DegradationEventCreate,
    db: DbSession,
    user: CurrentUser,
) -> DegradationEventOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    code = clean_text(data.get("code")) or next_event_code(db, project.id)
    existing = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id, DegradationEvent.code == code)
        .first()
    )
    if existing is not None:
        raise _validation_error([f"Событие с кодом {code} уже существует"])
    try:
        fields = validate_event_payload(data)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    event = DegradationEvent(project_id=project.id, code=code, **fields)
    db.add(event)
    db.flush()
    write_audit(
        db,
        entity_type="degradation_event",
        entity_id=str(event.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": event.code, "group": event.group, "rpn": event.rpn},
    )
    db.commit()
    db.refresh(event)
    return DegradationEventOut(**event_to_dict(event))


@router.patch(
    "/projects/{project_id}/stage6/events/{event_id}", response_model=DegradationEventOut
)
def update_event(
    project_id: int,
    event_id: int,
    payload: DegradationEventUpdate,
    db: DbSession,
    user: CurrentUser,
) -> DegradationEventOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    event = _require_event(db, event_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "group": event.group,
        "name": event.name,
        "failed_elements": list(event.failed_elements or []),
        "detection_method": event.detection_method,
        "affected_functions": list(event.affected_functions or []),
        "phase_codes": list(event.phase_codes or []),
        "consequence_cascade": event.consequence_cascade,
        "severity_s": event.severity_s,
        "occurrence_o": event.occurrence_o,
        "detection_d": event.detection_d,
        "nud_type": event.nud_type,
        "nud_agent": event.nud_agent,
        "reaction": event.reaction,
        "event_class": event.event_class,
        "notes": event.notes,
    }
    for key, value in updates.items():
        if key == "code":
            continue
        if key in ("nud_type", "nud_agent", "reaction", "event_class"):
            merged[key] = value
        elif value is not None:
            merged[key] = value
    if "code" in updates and updates["code"] is not None:
        new_code = clean_text(updates["code"])
        if not new_code:
            raise _validation_error(["Код события не может быть пустым"])
        duplicate = (
            db.query(DegradationEvent)
            .filter(
                DegradationEvent.project_id == project.id,
                DegradationEvent.code == new_code,
                DegradationEvent.id != event.id,
            )
            .first()
        )
        if duplicate is not None:
            raise _validation_error([f"Событие с кодом {new_code} уже существует"])
        old_code = event.code
        event.code = new_code
        for rod in (
            db.query(RodAssessment).filter(RodAssessment.project_id == project.id).all()
        ):
            if old_code in (rod.event_codes or []):
                rod.event_codes = [
                    new_code if item == old_code else item for item in (rod.event_codes or [])
                ]
        for recovery in (
            db.query(RecoveryCondition)
            .filter(
                RecoveryCondition.project_id == project.id,
                RecoveryCondition.event_code == old_code,
            )
            .all()
        ):
            recovery.event_code = new_code
        for char in (
            db.query(DegradedCharacteristic)
            .filter(DegradedCharacteristic.project_id == project.id)
            .all()
        ):
            if old_code in (char.event_codes or []):
                char.event_codes = [
                    new_code if item == old_code else item for item in (char.event_codes or [])
                ]
    try:
        fields = validate_event_payload(merged)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(event, key, value)
    event.updated_at = utcnow()
    write_audit(
        db,
        entity_type="degradation_event",
        entity_id=str(event.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": event.code, "fields": sorted(updates), "rpn": event.rpn},
    )
    db.commit()
    db.refresh(event)
    return DegradationEventOut(**event_to_dict(event))


@router.delete(
    "/projects/{project_id}/stage6/events/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_event(
    project_id: int, event_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    event = _require_event(db, event_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить событие утверждённого этапа 6",
        )
    code = event.code
    for recovery in (
        db.query(RecoveryCondition)
        .filter(
            RecoveryCondition.project_id == project.id,
            RecoveryCondition.event_code == code,
        )
        .all()
    ):
        db.delete(recovery)
    for rod in db.query(RodAssessment).filter(RodAssessment.project_id == project.id).all():
        if code in (rod.event_codes or []):
            rod.event_codes = [item for item in (rod.event_codes or []) if item != code]
    write_audit(
        db,
        entity_type="degradation_event",
        entity_id=str(event.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": code},
    )
    db.delete(event)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 6.3. Ухудшенные характеристики (форма 6.3)
# ---------------------------------------------------------------------------


def _characteristic_numbers(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    numbers: dict[str, Any] = {}
    for key, label in (
        ("range_value", "Дальность"),
        ("accuracy_value", "Точность"),
        ("delay_value", "Задержка"),
        ("single_sensor_factor", "Коэффициент одиночного датчика"),
        ("lambda_i", "Интенсивность λ_i"),
        ("lambda_j", "Интенсивность λ_j"),
        ("t_operation", "Время операции T"),
        ("p_star", "Порог p*"),
    ):
        raw = data.get(key)
        if raw is None or raw == "":
            numbers[key] = None if key not in ("single_sensor_factor",) else 1.0
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            errors.append(f"Поле «{label}» должно быть числом")
            numbers[key] = None
            continue
        value = float(raw)
        if key == "single_sensor_factor" and value <= 0:
            errors.append("Коэффициент одиночного датчика должен быть положительным числом")
        if value < 0:
            errors.append(f"Поле «{label}» должно быть неотрицательным числом")
        numbers[key] = value
    if errors:
        raise Stage6Error(errors)
    return numbers


@router.get(
    "/projects/{project_id}/stage6/degraded-characteristics",
    response_model=list[DegradedCharacteristicOut],
)
def list_characteristics(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    state_code: str | None = Query(default=None),
    function_code: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[DegradedCharacteristicOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(DegradedCharacteristic).filter(
        DegradedCharacteristic.project_id == project.id
    )
    if state_code:
        query = query.filter(DegradedCharacteristic.state_code == state_code)
    if function_code:
        query = query.filter(DegradedCharacteristic.function_code == function_code)
    set_total_count(response, query.count())
    records = (
        query.order_by(DegradedCharacteristic.state_code, DegradedCharacteristic.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [DegradedCharacteristicOut(**characteristic_to_dict(record)) for record in records]


def _validate_characteristic(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    state_code = clean_text(data.get("state_code"))
    if not state_code:
        errors.append("Укажите код состояния z")
    function_code = clean_text(data.get("function_code"))
    if not function_code:
        errors.append("Укажите функцию")
    if errors:
        raise Stage6Error(errors)
    numbers = _characteristic_numbers(data)
    return {
        "state_code": state_code,
        "event_codes": _clean_codes(data.get("event_codes")),
        "function_code": function_code,
        "remaining_path_set": clean_text(data.get("remaining_path_set")),
        "range_value": numbers["range_value"],
        "accuracy_value": numbers["accuracy_value"],
        "delay_value": numbers["delay_value"],
        "single_sensor_factor": numbers["single_sensor_factor"] or 1.0,
        "double_failure_common_cause": bool(data.get("double_failure_common_cause")),
        "is_significant": bool(data.get("is_significant")),
        "lambda_i": numbers["lambda_i"],
        "lambda_j": numbers["lambda_j"],
        "t_operation": numbers["t_operation"],
        "p_star": numbers["p_star"],
        "notes": clean_text(data.get("notes")),
    }


def _clean_codes(value: Any) -> list[str]:
    result: list[str] = []
    if not isinstance(value, list):
        return result
    for item in value:
        text = clean_text(item)
        if text and text not in result:
            result.append(text)
    return result


def _apply_significance(
    db: Session, project: Project, record: DegradedCharacteristic
) -> None:
    settings = project_stage6_settings(db, project)
    probability, significant = evaluate_characteristic_significance(
        lambda_i=record.lambda_i,
        lambda_j=record.lambda_j,
        t_operation=record.t_operation,
        p_star=record.p_star,
        common_cause=record.double_failure_common_cause,
        manual_significant=record.is_significant,
        default_p_star=settings["double_failure_p_star"],
    )
    record.double_failure_prob = probability
    record.is_significant = significant


@router.post(
    "/projects/{project_id}/stage6/degraded-characteristics",
    response_model=DegradedCharacteristicOut,
    status_code=status.HTTP_201_CREATED,
)
def create_characteristic(
    project_id: int,
    payload: DegradedCharacteristicCreate,
    db: DbSession,
    user: CurrentUser,
) -> DegradedCharacteristicOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        fields = _validate_characteristic(payload.model_dump())
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    record = DegradedCharacteristic(project_id=project.id, **fields)
    _apply_significance(db, project, record)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="degraded_characteristic",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "state_code": record.state_code,
            "function_code": record.function_code,
            "is_significant": record.is_significant,
        },
    )
    db.commit()
    db.refresh(record)
    return DegradedCharacteristicOut(**characteristic_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage6/degraded-characteristics/{record_id}",
    response_model=DegradedCharacteristicOut,
)
def update_characteristic(
    project_id: int,
    record_id: int,
    payload: DegradedCharacteristicUpdate,
    db: DbSession,
    user: CurrentUser,
) -> DegradedCharacteristicOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_characteristic(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "state_code": record.state_code,
        "event_codes": list(record.event_codes or []),
        "function_code": record.function_code,
        "remaining_path_set": record.remaining_path_set,
        "range_value": record.range_value,
        "accuracy_value": record.accuracy_value,
        "delay_value": record.delay_value,
        "single_sensor_factor": record.single_sensor_factor,
        "double_failure_common_cause": record.double_failure_common_cause,
        "is_significant": record.is_significant,
        "lambda_i": record.lambda_i,
        "lambda_j": record.lambda_j,
        "t_operation": record.t_operation,
        "p_star": record.p_star,
        "notes": record.notes,
    }
    for key, value in updates.items():
        if key == "double_failure_common_cause":
            merged[key] = bool(value)
        elif value is not None:
            merged[key] = value
    try:
        fields = _validate_characteristic(merged)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(record, key, value)
    _apply_significance(db, project, record)
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="degraded_characteristic",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"state_code": record.state_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return DegradedCharacteristicOut(**characteristic_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage6/degraded-characteristics/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_characteristic(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_characteristic(db, record_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить характеристику утверждённого этапа 6",
        )
    write_audit(
        db,
        entity_type="degraded_characteristic",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"state_code": record.state_code, "function_code": record.function_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 6.4 и 6.5. Правила сужения и СОЭП (формы 6.4 и 6.5)
# ---------------------------------------------------------------------------


def _validate_rod(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    state_code = clean_text(data.get("state_code"))
    if not state_code:
        errors.append("Укажите код состояния z")
    function_code = clean_text(data.get("function_code"))
    if not function_code:
        errors.append("Укажите функцию")
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите фазу")
    mode = clean_text(data.get("mode")) or "КУ"
    if mode not in MODES:
        errors.append("Режим должен быть одним из: " + ", ".join(MODES))
    reaction = clean_text(data.get("reaction")) or "continue_rod"
    if reaction not in REACTIONS:
        errors.append("Реакция должна быть одной из: " + ", ".join(REACTIONS))
    boundary_class = clean_text(data.get("boundary_class"))
    if boundary_class and boundary_class not in BOUNDARY_CLASSES:
        errors.append("Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES))
    threshold_raw = data.get("recalculated_threshold")
    threshold: float | None = None
    if threshold_raw not in (None, ""):
        if isinstance(threshold_raw, bool) or not isinstance(threshold_raw, int | float):
            errors.append("Пересчитанный порог должен быть числом")
        else:
            threshold = float(threshold_raw)
    rule_expression = data.get("rule_expression")
    if rule_expression is not None and not isinstance(rule_expression, dict):
        errors.append("Правило сужения должно быть объектом условия")
        rule_expression = None
    if errors:
        raise Stage6Error(errors)
    return {
        "state_code": state_code,
        "event_codes": _clean_codes(data.get("event_codes")),
        "function_code": function_code,
        "phase_code": phase_code,
        "recalculated_threshold": threshold,
        "rule_expression": rule_expression,
        "mode": mode,
        "ooa_in_rod": bool(data.get("ooa_in_rod")),
        "boundary_class": boundary_class,
        "strategy": clean_text(data.get("strategy")),
        "rod_empty": bool(data.get("rod_empty")),
        "reaction": reaction,
        "required_fallback": clean_text(data.get("required_fallback")),
        "functioning_functions": _clean_codes(data.get("functioning_functions")),
        "requirement_ref": clean_text(data.get("requirement_ref")),
        "notes": clean_text(data.get("notes")),
    }


@router.get(
    "/projects/{project_id}/stage6/rod-assessments",
    response_model=list[RodAssessmentOut],
)
def list_rods(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    state_code: str | None = Query(default=None),
    event_code: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RodAssessmentOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RodAssessment).filter(RodAssessment.project_id == project.id)
    if state_code:
        query = query.filter(RodAssessment.state_code == state_code)
    records = query.order_by(
        RodAssessment.state_code,
        RodAssessment.function_code,
        RodAssessment.phase_code,
        RodAssessment.id,
    ).all()
    if event_code:
        records = [record for record in records if event_code in (record.event_codes or [])]
    items = [RodAssessmentOut(**rod_to_dict(record)) for record in records]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    "/projects/{project_id}/stage6/rod-assessments",
    response_model=RodAssessmentOut,
    status_code=status.HTTP_201_CREATED,
)
def create_rod(
    project_id: int,
    payload: RodAssessmentCreate,
    db: DbSession,
    user: CurrentUser,
) -> RodAssessmentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        fields = _validate_rod(payload.model_dump())
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    record = RodAssessment(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="rod_assessment",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "state_code": record.state_code,
            "function_code": record.function_code,
            "phase_code": record.phase_code,
        },
    )
    db.commit()
    db.refresh(record)
    return RodAssessmentOut(**rod_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage6/rod-assessments/{record_id}",
    response_model=RodAssessmentOut,
)
def update_rod(
    project_id: int,
    record_id: int,
    payload: RodAssessmentUpdate,
    db: DbSession,
    user: CurrentUser,
) -> RodAssessmentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_rod(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "state_code": record.state_code,
        "event_codes": list(record.event_codes or []),
        "function_code": record.function_code,
        "phase_code": record.phase_code,
        "recalculated_threshold": record.recalculated_threshold,
        "rule_expression": record.rule_expression,
        "mode": record.mode,
        "ooa_in_rod": record.ooa_in_rod,
        "boundary_class": record.boundary_class,
        "strategy": record.strategy,
        "rod_empty": record.rod_empty,
        "reaction": record.reaction,
        "required_fallback": record.required_fallback,
        "functioning_functions": list(record.functioning_functions or []),
        "requirement_ref": record.requirement_ref,
        "notes": record.notes,
    }
    for key, value in updates.items():
        if key in ("ooa_in_rod", "rod_empty"):
            merged[key] = bool(value)
        elif key in ("rule_expression", "recalculated_threshold"):
            merged[key] = value
        elif value is not None:
            merged[key] = value
    try:
        fields = _validate_rod(merged)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="rod_assessment",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"state_code": record.state_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return RodAssessmentOut(**rod_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage6/rod-assessments/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_rod(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_rod(db, record_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить оценку СОЭП утверждённого этапа 6",
        )
    write_audit(
        db,
        entity_type="rod_assessment",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"state_code": record.state_code},
    )
    db.delete(record)
    db.commit()


@router.post(
    "/projects/{project_id}/stage6/rod-assessments/check", response_model=RodCheckOut
)
def check_rods(project_id: int, db: DbSession, user: CurrentUser) -> RodCheckOut:
    project, _ = get_project_access(db, project_id, user)
    result = check_rod_consistency(db, project)
    for record in (
        db.query(RodAssessment).filter(RodAssessment.project_id == project.id).all()
    ):
        record.monotonicity_ok = result["monotonicity_ok"]
        record.composition_ok = result["composition_ok"]
    db.commit()
    return RodCheckOut(**result)


# ---------------------------------------------------------------------------
# Шаг 6.6. Условия восстановления (форма 6.6)
# ---------------------------------------------------------------------------


def _validate_recovery(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    event_code = clean_text(data.get("event_code"))
    if not event_code:
        errors.append("Укажите код события")
    t_raw = data.get("t_rec_sec")
    if isinstance(t_raw, bool) or not isinstance(t_raw, int | float):
        errors.append("Время восстановления t_rec должно быть числом")
        t_rec = 0.0
    else:
        t_rec = float(t_raw)
        if t_rec < 0:
            errors.append("Время восстановления t_rec должно быть неотрицательным числом")
    h_raw = data.get("hysteresis", 0.0)
    if isinstance(h_raw, bool) or not isinstance(h_raw, int | float):
        errors.append("Гистерезис должен быть числом")
        hysteresis = 0.0
    else:
        hysteresis = float(h_raw)
        if hysteresis < 0:
            errors.append("Гистерезис должен быть неотрицательным числом")
    if errors:
        raise Stage6Error(errors)
    return {
        "event_code": event_code,
        "return_condition_text": clean_text(data.get("return_condition_text")),
        "t_rec_sec": t_rec,
        "hysteresis": hysteresis,
        "confirmation_who": clean_text(data.get("confirmation_who")),
        "notes": clean_text(data.get("notes")),
    }


@router.get(
    "/projects/{project_id}/stage6/recovery-conditions",
    response_model=list[RecoveryConditionOut],
)
def list_recovery(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RecoveryConditionOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RecoveryCondition).filter(RecoveryCondition.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(RecoveryCondition.event_code, RecoveryCondition.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [RecoveryConditionOut(**recovery_to_dict(record)) for record in records]


@router.post(
    "/projects/{project_id}/stage6/recovery-conditions",
    response_model=RecoveryConditionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_recovery(
    project_id: int,
    payload: RecoveryConditionCreate,
    db: DbSession,
    user: CurrentUser,
) -> RecoveryConditionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        fields = _validate_recovery(payload.model_dump())
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    existing = (
        db.query(RecoveryCondition)
        .filter(
            RecoveryCondition.project_id == project.id,
            RecoveryCondition.event_code == fields["event_code"],
        )
        .first()
    )
    if existing is not None:
        raise _validation_error(
            [f"Условие восстановления для события {fields['event_code']} уже существует"]
        )
    record = RecoveryCondition(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="recovery_condition",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"event_code": record.event_code, "t_rec_sec": record.t_rec_sec},
    )
    db.commit()
    db.refresh(record)
    return RecoveryConditionOut(**recovery_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage6/recovery-conditions/{record_id}",
    response_model=RecoveryConditionOut,
)
def update_recovery(
    project_id: int,
    record_id: int,
    payload: RecoveryConditionUpdate,
    db: DbSession,
    user: CurrentUser,
) -> RecoveryConditionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_recovery(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "event_code": record.event_code,
        "return_condition_text": record.return_condition_text,
        "t_rec_sec": record.t_rec_sec,
        "hysteresis": record.hysteresis,
        "confirmation_who": record.confirmation_who,
        "notes": record.notes,
    }
    for key, value in updates.items():
        if value is not None:
            merged[key] = value
    try:
        fields = _validate_recovery(merged)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    duplicate = (
        db.query(RecoveryCondition)
        .filter(
            RecoveryCondition.project_id == project.id,
            RecoveryCondition.event_code == fields["event_code"],
            RecoveryCondition.id != record.id,
        )
        .first()
    )
    if duplicate is not None:
        raise _validation_error(
            [f"Условие восстановления для события {fields['event_code']} уже существует"]
        )
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="recovery_condition",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"event_code": record.event_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return RecoveryConditionOut(**recovery_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage6/recovery-conditions/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_recovery(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_recovery(db, record_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить условие восстановления утверждённого этапа 6",
        )
    write_audit(
        db,
        entity_type="recovery_condition",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"event_code": record.event_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 6.7. Детекторы (форма 6.7)
# ---------------------------------------------------------------------------


def _detector_inputs(
    db: Session, project: Project, data: dict[str, Any]
) -> dict[str, Any]:
    settings = project_stage6_settings(db, project)
    mvr_default, delta_default = project_mvr_delta(db, project)
    alpha = data.get("alpha")
    if alpha is None:
        alpha = settings["detector_alpha"]
    alpha_value = float(alpha)
    chi2 = (
        settings["chi2"]
        if abs(alpha_value - float(settings["detector_alpha"])) < 1e-12
        else None
    )
    inputs: dict[str, Any] = {
        "source1_sigma": data.get("source1_sigma"),
        "source2_sigma": data.get("source2_sigma"),
        "alpha": alpha_value,
        "n_consecutive": data.get("n_consecutive")
        if data.get("n_consecutive") is not None
        else settings["n_consecutive"],
        "tick_sec": data.get("tick_sec"),
        "drift_rate": data.get("drift_rate"),
        "width_margin": data.get("width_margin"),
        "mvr_sec": data.get("mvr_sec")
        if data.get("mvr_sec") is not None
        else mvr_default,
        "delta_sec": data.get("delta_sec")
        if data.get("delta_sec") is not None
        else delta_default,
    }
    if chi2 is not None:
        inputs["chi2"] = chi2
    return inputs


def _apply_detector_calculation(
    db: Session, project: Project, record: Detector, data: dict[str, Any]
) -> None:
    inputs = _detector_inputs(db, project, data)
    try:
        result = compute_detector(inputs)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    record.source1_sigma = float(inputs["source1_sigma"])
    record.source2_sigma = float(inputs["source2_sigma"])
    record.alpha = float(result["alpha"])
    record.n_consecutive = int(result["n_consecutive"])
    record.tick_sec = float(result["tick_sec"])
    record.drift_rate = float(result["drift_rate"])
    record.threshold_value = float(result["threshold_value"])
    record.detection_time_sec = float(result["detection_time_sec"])
    record.drift_at_detection = float(result["drift_at_detection"])
    record.width_margin = result["width_margin"]
    record.mvr_sec = float(result["mvr_sec"])
    record.delta_sec = float(result["delta_sec"])


@router.get("/projects/{project_id}/stage6/detectors", response_model=list[DetectorOut])
def list_detectors(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[DetectorOut]:
    project, _ = get_project_access(db, project_id, user)
    defaults = project_mvr_delta(db, project)
    query = db.query(Detector).filter(Detector.project_id == project.id)
    set_total_count(response, query.count())
    records = (
        query.order_by(Detector.code, Detector.id).offset(offset).limit(limit).all()
    )
    return [DetectorOut(**detector_to_dict(record, defaults)) for record in records]


@router.post(
    "/projects/{project_id}/stage6/detectors",
    response_model=DetectorOut,
    status_code=status.HTTP_201_CREATED,
)
def create_detector(
    project_id: int,
    payload: DetectorCreate,
    db: DbSession,
    user: CurrentUser,
) -> DetectorOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    code = clean_text(data.get("code")) or next_detector_code(db, project.id)
    existing = (
        db.query(Detector)
        .filter(Detector.project_id == project.id, Detector.code == code)
        .first()
    )
    if existing is not None:
        raise _validation_error([f"Детектор с кодом {code} уже существует"])
    record = Detector(
        project_id=project.id,
        code=code,
        quantity=clean_text(data.get("quantity")),
        requirement_text=clean_text(data.get("requirement_text")),
        notes=clean_text(data.get("notes")),
    )
    _apply_detector_calculation(db, project, record, data)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="detector",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": record.code, "threshold_value": record.threshold_value},
    )
    db.commit()
    db.refresh(record)
    return DetectorOut(**detector_to_dict(record, project_mvr_delta(db, project)))


@router.patch(
    "/projects/{project_id}/stage6/detectors/{record_id}", response_model=DetectorOut
)
def update_detector(
    project_id: int,
    record_id: int,
    payload: DetectorUpdate,
    db: DbSession,
    user: CurrentUser,
) -> DetectorOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_detector(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "source1_sigma": record.source1_sigma,
        "source2_sigma": record.source2_sigma,
        "alpha": record.alpha,
        "n_consecutive": record.n_consecutive,
        "tick_sec": record.tick_sec,
        "drift_rate": record.drift_rate,
        "width_margin": record.width_margin,
        "mvr_sec": record.mvr_sec,
        "delta_sec": record.delta_sec,
    }
    for key, value in updates.items():
        if key in ("code", "quantity", "requirement_text", "notes"):
            continue
        merged[key] = value
    if "code" in updates and updates["code"] is not None:
        new_code = clean_text(updates["code"])
        if not new_code:
            raise _validation_error(["Код детектора не может быть пустым"])
        duplicate = (
            db.query(Detector)
            .filter(
                Detector.project_id == project.id,
                Detector.code == new_code,
                Detector.id != record.id,
            )
            .first()
        )
        if duplicate is not None:
            raise _validation_error([f"Детектор с кодом {new_code} уже существует"])
        record.code = new_code
    if "quantity" in updates and updates["quantity"] is not None:
        record.quantity = clean_text(updates["quantity"])
    if "requirement_text" in updates and updates["requirement_text"] is not None:
        record.requirement_text = clean_text(updates["requirement_text"])
    if "notes" in updates and updates["notes"] is not None:
        record.notes = clean_text(updates["notes"])
    _apply_detector_calculation(db, project, record, merged)
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="detector",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": record.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return DetectorOut(**detector_to_dict(record, project_mvr_delta(db, project)))


@router.delete(
    "/projects/{project_id}/stage6/detectors/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_detector(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_detector(db, record_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить детектор утверждённого этапа 6",
        )
    write_audit(
        db,
        entity_type="detector",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": record.code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 6.8. Показатели ограниченной функциональности (форма 6.8)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage6/indicators/markov", response_model=MarkovOut
)
def get_markov(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    t_end: float | None = Query(default=None),
) -> MarkovOut:
    project, _ = get_project_access(db, project_id, user)
    settings = project_stage6_settings(db, project)
    horizon = t_end if t_end is not None else settings["t_end_hours"]
    intensities, missing = markov_intensities(db, project)
    if missing:
        raise _validation_error(
            ["Не заданы интенсивности переходов: " + ", ".join(missing)]
        )
    try:
        result = compute_markov(intensities, horizon)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    return MarkovOut(**result)


@router.get(
    "/projects/{project_id}/stage6/indicators", response_model=list[IndicatorOut]
)
def list_indicators(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[IndicatorOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(LimitedFunctionalityIndicator).filter(
        LimitedFunctionalityIndicator.project_id == project.id
    )
    set_total_count(response, query.count())
    records = (
        query.order_by(LimitedFunctionalityIndicator.transition, LimitedFunctionalityIndicator.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [IndicatorOut(**indicator_to_dict(record)) for record in records]


def _validate_indicator(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    transition = clean_text(data.get("transition"))
    if transition not in MARKOV_TRANSITIONS:
        errors.append(
            "Переход должен быть одним из: " + ", ".join(MARKOV_TRANSITIONS)
        )
    intensity = data.get("intensity_per_hour")
    if isinstance(intensity, bool) or not isinstance(intensity, int | float):
        errors.append("Интенсивность перехода должна быть числом")
        intensity_value = 0.0
    else:
        intensity_value = float(intensity)
        if intensity_value < 0:
            errors.append("Интенсивность перехода должна быть неотрицательным числом")
    if errors:
        raise Stage6Error(errors)
    return {
        "transition": transition,
        "intensity_per_hour": intensity_value,
        "source": clean_text(data.get("source")),
        "notes": clean_text(data.get("notes")),
    }


@router.post(
    "/projects/{project_id}/stage6/indicators",
    response_model=IndicatorOut,
    status_code=status.HTTP_201_CREATED,
)
def create_indicator(
    project_id: int,
    payload: IndicatorCreate,
    db: DbSession,
    user: CurrentUser,
) -> IndicatorOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        fields = _validate_indicator(payload.model_dump())
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    existing = (
        db.query(LimitedFunctionalityIndicator)
        .filter(
            LimitedFunctionalityIndicator.project_id == project.id,
            LimitedFunctionalityIndicator.transition == fields["transition"],
        )
        .first()
    )
    if existing is not None:
        raise _validation_error(
            [f"Интенсивность перехода {fields['transition']} уже задана"]
        )
    record = LimitedFunctionalityIndicator(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="limited_functionality_indicator",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"transition": record.transition, "intensity": record.intensity_per_hour},
    )
    db.commit()
    db.refresh(record)
    return IndicatorOut(**indicator_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage6/indicators/{record_id}", response_model=IndicatorOut
)
def update_indicator(
    project_id: int,
    record_id: int,
    payload: IndicatorUpdate,
    db: DbSession,
    user: CurrentUser,
) -> IndicatorOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_indicator(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "transition": record.transition,
        "intensity_per_hour": record.intensity_per_hour,
        "source": record.source,
        "notes": record.notes,
    }
    for key, value in updates.items():
        if value is not None:
            merged[key] = value
    try:
        fields = _validate_indicator(merged)
    except Stage6Error as exc:
        raise _validation_error(exc.errors) from exc
    duplicate = (
        db.query(LimitedFunctionalityIndicator)
        .filter(
            LimitedFunctionalityIndicator.project_id == project.id,
            LimitedFunctionalityIndicator.transition == fields["transition"],
            LimitedFunctionalityIndicator.id != record.id,
        )
        .first()
    )
    if duplicate is not None:
        raise _validation_error(
            [f"Интенсивность перехода {fields['transition']} уже задана"]
        )
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="limited_functionality_indicator",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"transition": record.transition, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(record)
    return IndicatorOut(**indicator_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage6/indicators/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_indicator(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_indicator(db, record_id, project)
    if _approved_stage6(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить показатель утверждённого этапа 6",
        )
    write_audit(
        db,
        entity_type="limited_functionality_indicator",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"transition": record.transition},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 6.9. Экспертиза (форма 6.9)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage6/expert-reviews",
    response_model=list[Stage6ReviewOut],
)
def list_stage6_reviews(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[Stage6ReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    return [
        Stage6ReviewOut(**review6_to_dict(review))
        for review in list_reviews6(db, project.id)
    ]


@router.post(
    "/projects/{project_id}/stage6/expert-reviews",
    response_model=Stage6ReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def create_stage6_review(
    project_id: int,
    payload: Stage6ReviewCreate,
    db: DbSession,
    user: CurrentUser,
) -> Stage6ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    normalized, errors = validate_review6(payload.model_dump())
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
        payload={
            "stage": "6",
            "expert": review.expert,
            "remark_type": review.remark_type,
        },
    )
    db.commit()
    db.refresh(review)
    return Stage6ReviewOut(**review6_to_dict(review))


@router.patch(
    "/projects/{project_id}/stage6/expert-reviews/{review_id}",
    response_model=Stage6ReviewOut,
)
def update_stage6_review(
    project_id: int,
    review_id: int,
    payload: Stage6ReviewUpdate,
    db: DbSession,
    user: CurrentUser,
) -> Stage6ReviewOut:
    project, role = get_project_access(db, project_id, user)
    review = db.get(StageExpertReview, review_id)
    if review is None or review.project_id != project.id or review.stage != "6":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Экспертное замечание этапа 6 не найдено",
        )
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    merged = {
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
    }
    for key in list(merged):
        if key in updates and updates[key] is not None:
            merged[key] = updates[key]
    normalized, errors = validate_review6(merged)
    if errors:
        raise _validation_error(errors)
    for key in ("expert", "remark", "remark_type", "action", "return_step", "status"):
        setattr(review, key, normalized[key])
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
        project_id=project.id,
        payload={"stage": "6", "expert": review.expert, "status": review.status},
    )
    db.commit()
    db.refresh(review)
    return Stage6ReviewOut(**review6_to_dict(review))


# ---------------------------------------------------------------------------
# Сводка и утверждение этапа 6
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage6/summary", response_model=Stage6SummaryOut)
def get_stage6_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage6SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage6SummaryOut(**stage6_summary(db, project))


@router.post("/projects/{project_id}/stage6/approve", response_model=Stage6ApproveOut)
def approve_stage6_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage6ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    try:
        progress = approve_stage6(db, project, user)
    except Stage6Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "6", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    return Stage6ApproveOut(**stage6_approve_result(progress))
