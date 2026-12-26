from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
)
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    AutomatonTransition,
    BoundaryPair,
    ExpansionMeasure,
    FallbackState,
    FormalCheckReport,
    OaShareResult,
    OddMapCell,
    Project,
    PueCell,
    RequestPoint,
    Stage7Requirement,
    StageExpertReview,
    TmrMeasurement,
)
from app.schemas.stage7 import (
    AutomatonTransitionCreate,
    AutomatonTransitionOut,
    AutomatonTransitionUpdate,
    CommCheckOut,
    ExpansionMeasureCreate,
    ExpansionMeasureOut,
    ExpansionMeasureUpdate,
    FallbackCheckOut,
    FallbackStateCreate,
    FallbackStateOut,
    FallbackStateUpdate,
    FormalCheckManualIn,
    FormalCheckReportOut,
    KsrStatesOut,
    MapBuildIn,
    MapBuildOut,
    MapCellOut,
    MapCellUpdate,
    MapSettingsOut,
    MapSettingsUpdate,
    OaShareComputeIn,
    OaShareOut,
    PueCellCreate,
    PueCellOut,
    PueCellUpdate,
    PueComposeOut,
    RequestPointComputedOut,
    RequestPointComputeIn,
    RequestPointCreate,
    RequestPointOut,
    RequestPointUpdate,
    Stage7ApproveOut,
    Stage7RequirementCreate,
    Stage7RequirementOut,
    Stage7RequirementUpdate,
    Stage7ReviewCreate,
    Stage7ReviewOut,
    Stage7ReviewUpdate,
    Stage7SummaryOut,
    TmrMeasurementCreate,
    TmrMeasurementOut,
    TmrMeasurementUpdate,
    TmrModelOut,
    TmrModelUpdate,
    TransitionValidateOut,
)
from app.services.audit import write_audit
from app.services.project_settings import SettingsValidationError, validate_stage7_settings
from app.services.stage4 import project_phase_codes
from app.services.stage7 import (
    Stage7Error,
    apply_request_point_calculation,
    apply_tmr_calculation,
    approve_stage7,
    build_odd_map,
    check_automaton,
    check_fallback_catalog,
    clean_text,
    comm_narrowing_check,
    compose_pue,
    compute_request_point,
    conditions_overview,
    expand_measures,
    fallback_to_dict,
    formal_report_to_dict,
    ksr_for_project,
    list_map_cells,
    list_reviews7,
    map_cell_to_dict,
    map_condition_keys,
    measure_to_dict,
    next_fallback_code,
    next_requirement_number,
    next_transition_number,
    project_mvr_delta7,
    project_stage7_settings,
    pue_cell_to_dict,
    request_point_to_dict,
    requirement_to_dict,
    review7_to_dict,
    save_oa_share,
    save_stage7_settings,
    stage7_approve_result,
    stage7_approved,
    stage7_summary,
    tmr_to_dict,
    transition_to_dict,
    update_map_cell,
    validate_fallback_state,
    validate_measure,
    validate_pue_cell,
    validate_requirement,
    validate_review7,
    validate_tmr_model,
    validate_transition_payload,
    validate_transitions,
)

router = APIRouter(tags=["stage7"])

EDIT_MESSAGE = "Изменять данные этапа 7 могут владелец, руководитель и аналитик"
CONTRIBUTE_MESSAGE = (
    "Добавлять и закрывать замечания экспертов могут владелец, руководитель, аналитик, "
    "эксперт и рецензент"
)
MANAGE_MESSAGE = "Утверждать этап 7 могут владелец и руководитель проекта"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _require_cell(db: Session, cell_id: int, project: Project) -> PueCell:
    cell = db.get(PueCell, cell_id)
    if cell is None or cell.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Клетка ПУЭ не найдена")
    return cell


def _require_tmr(db: Session, record_id: int, project: Project) -> TmrMeasurement:
    record = db.get(TmrMeasurement, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Замер МВР не найден")
    return record


def _require_fallback(db: Session, state_id: int, project: Project) -> FallbackState:
    state = db.get(FallbackState, state_id)
    if state is None or state.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Резервное состояние не найдено"
        )
    return state


def _require_transition(
    db: Session, transition_id: int, project: Project
) -> AutomatonTransition:
    transition = db.get(AutomatonTransition, transition_id)
    if transition is None or transition.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Переход не найден")
    return transition


def _require_point(db: Session, point_id: int, project: Project) -> RequestPoint:
    point = db.get(RequestPoint, point_id)
    if point is None or point.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Точка запроса не найдена")
    return point


def _require_map_cell(db: Session, cell_id: int, project: Project) -> OddMapCell:
    cell = db.get(OddMapCell, cell_id)
    if cell is None or cell.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ячейка карты не найдена")
    return cell


def _require_measure(db: Session, measure_id: int, project: Project) -> ExpansionMeasure:
    record = db.get(ExpansionMeasure, measure_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Мера расширения ОЭП не найдена"
        )
    return record


def _require_requirement(db: Session, requirement_id: int, project: Project) -> Stage7Requirement:
    record = db.get(Stage7Requirement, requirement_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Требование не найдено")
    return record


def _clean_codes(value: Any) -> list[str]:
    result: list[str] = []
    if not isinstance(value, list):
        return result
    for item in value:
        text = clean_text(item)
        if text and text not in result:
            result.append(text)
    return result


# ---------------------------------------------------------------------------
# Шаг 7.1. Композиция ПУЭ (форма 7.1)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage7/pue-cells", response_model=list[PueCellOut])
def list_pue_cells(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    phase_code: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[PueCellOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(PueCell).filter(PueCell.project_id == project.id)
    if phase_code:
        query = query.filter(PueCell.phase_code == phase_code)
    set_total_count(response, query.count())
    cells = (
        query.order_by(PueCell.phase_code, PueCell.situation_text, PueCell.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [PueCellOut(**pue_cell_to_dict(cell)) for cell in cells]


@router.post(
    "/projects/{project_id}/stage7/pue-cells",
    response_model=PueCellOut,
    status_code=status.HTTP_201_CREATED,
)
def create_pue_cell(
    project_id: int,
    payload: PueCellCreate,
    db: DbSession,
    user: CurrentUser,
) -> PueCellOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        fields = validate_pue_cell(payload.model_dump())
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    cell = PueCell(project_id=project.id, **fields)
    db.add(cell)
    db.flush()
    write_audit(
        db,
        entity_type="pue_cell",
        entity_id=str(cell.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "phase_code": cell.phase_code,
            "function_code": cell.function_code,
            "mode_area": cell.mode_area,
        },
    )
    db.commit()
    db.refresh(cell)
    return PueCellOut(**pue_cell_to_dict(cell))


@router.patch(
    "/projects/{project_id}/stage7/pue-cells/{cell_id}", response_model=PueCellOut
)
def update_pue_cell(
    project_id: int,
    cell_id: int,
    payload: PueCellUpdate,
    db: DbSession,
    user: CurrentUser,
) -> PueCellOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    cell = _require_cell(db, cell_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "phase_code": cell.phase_code,
        "situation_text": cell.situation_text,
        "function_code": cell.function_code,
        "agent": cell.agent,
        "mode_area": cell.mode_area,
        "system_mode": cell.system_mode,
        "ksr_system_sec": cell.ksr_system_sec,
        "notes": cell.notes,
    }
    for key, value in updates.items():
        if key == "ksr_system_sec":
            merged[key] = value
        elif value is not None:
            merged[key] = value
    try:
        fields = validate_pue_cell(merged)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(cell, key, value)
    cell.updated_at = utcnow()
    write_audit(
        db,
        entity_type="pue_cell",
        entity_id=str(cell.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"phase_code": cell.phase_code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(cell)
    return PueCellOut(**pue_cell_to_dict(cell))


@router.delete(
    "/projects/{project_id}/stage7/pue-cells/{cell_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_pue_cell(
    project_id: int, cell_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    cell = _require_cell(db, cell_id, project)
    write_audit(
        db,
        entity_type="pue_cell",
        entity_id=str(cell.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"phase_code": cell.phase_code, "function_code": cell.function_code},
    )
    db.delete(cell)
    db.commit()


@router.post("/projects/{project_id}/stage7/pue-cells/compose", response_model=PueComposeOut)
def compose_pue_route(project_id: int, db: DbSession, user: CurrentUser) -> PueComposeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    result = compose_pue(db, project)
    write_audit(
        db,
        entity_type="stage7",
        entity_id=str(project.id),
        action="compose_pue",
        user_id=user.id,
        project_id=project.id,
        payload={
            "cells_count": result["cells_count"],
            "violations": len(result["violations"]),
        },
    )
    db.commit()
    return PueComposeOut(**result)


# ---------------------------------------------------------------------------
# Шаг 7.2. Экспериментальное МВР (форма 7.2)
# ---------------------------------------------------------------------------


def _tmr_model_view(db: Session, project: Project) -> TmrModelOut:
    settings = project_stage7_settings(db, project)
    model = settings["tmr_model"]
    return TmrModelOut(
        beta0=model["beta0"],
        beta1=model["beta1"],
        beta2=model["beta2"],
        beta3=model["beta3"],
        sigma=model["sigma"],
        q=model["q"],
        delta_sec=settings["delta_sec"],
        t_per_sec=settings["t_per_sec"],
        preliminary_mvr_sec=settings["preliminary_mvr_sec"],
        q_hard=settings["q_hard"],
    )


@router.get("/projects/{project_id}/stage7/tmr/model", response_model=TmrModelOut)
def get_tmr_model(project_id: int, db: DbSession, user: CurrentUser) -> TmrModelOut:
    project, _ = get_project_access(db, project_id, user)
    return _tmr_model_view(db, project)


@router.put("/projects/{project_id}/stage7/tmr/model", response_model=TmrModelOut)
def update_tmr_model(
    project_id: int,
    payload: TmrModelUpdate,
    db: DbSession,
    user: CurrentUser,
) -> TmrModelOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    settings = project_stage7_settings(db, project)
    merged = dict(settings["tmr_model"])
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            merged[key] = value
    try:
        model = validate_tmr_model(merged)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    save_stage7_settings(project, {"tmr_model": model})
    write_audit(
        db,
        entity_type="stage7",
        entity_id=str(project.id),
        action="update_tmr_model",
        user_id=user.id,
        project_id=project.id,
        payload={"tmr_model": model},
    )
    db.commit()
    return _tmr_model_view(db, project)


@router.get("/projects/{project_id}/stage7/tmr", response_model=list[TmrMeasurementOut])
def list_tmr(project_id: int, db: DbSession, user: CurrentUser) -> list[TmrMeasurementOut]:
    project, _ = get_project_access(db, project_id, user)
    records = (
        db.query(TmrMeasurement)
        .filter(TmrMeasurement.project_id == project.id)
        .order_by(TmrMeasurement.id)
        .all()
    )
    return [TmrMeasurementOut(**tmr_to_dict(record)) for record in records]


def _validate_tmr_numbers(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    trials_raw = data.get("trials", 0)
    if isinstance(trials_raw, bool) or not isinstance(trials_raw, int) or trials_raw < 0:
        errors.append("Число испытаний должно быть целым неотрицательным числом")
        trials = 0
    else:
        trials = trials_raw
    numbers: dict[str, float | None] = {}
    for key, label in (
        ("median_sec", "Медиана"),
        ("empirical_quantile_sec", "Эмпирический квантиль"),
    ):
        raw = data.get(key)
        if raw in (None, ""):
            numbers[key] = None
            continue
        value = raw if isinstance(raw, int | float) and not isinstance(raw, bool) else None
        if value is None:
            errors.append(f"Поле «{label}» должно быть числом")
        elif value < 0:
            errors.append(f"Поле «{label}» должно быть неотрицательным числом")
        numbers[key] = float(value) if value is not None else None
    if errors:
        raise Stage7Error(errors)
    return {"trials": trials, **numbers}


@router.post(
    "/projects/{project_id}/stage7/tmr",
    response_model=TmrMeasurementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_tmr(
    project_id: int,
    payload: TmrMeasurementCreate,
    db: DbSession,
    user: CurrentUser,
) -> TmrMeasurementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    try:
        numbers = _validate_tmr_numbers(data)
        settings = project_stage7_settings(db, project)
        record = TmrMeasurement(
            project_id=project.id,
            factors={},
            trials=numbers["trials"],
            median_sec=numbers["median_sec"],
            empirical_quantile_sec=numbers["empirical_quantile_sec"],
            notes=clean_text(data.get("notes")),
        )
        apply_tmr_calculation(record, data, settings["tmr_model"], settings)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="tmr_measurement",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "model_mvr_sec": record.model_mvr_sec,
            "accepted_mvr_sec": record.accepted_mvr_sec,
        },
    )
    db.commit()
    db.refresh(record)
    return TmrMeasurementOut(**tmr_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage7/tmr/{record_id}", response_model=TmrMeasurementOut
)
def update_tmr(
    project_id: int,
    record_id: int,
    payload: TmrMeasurementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> TmrMeasurementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_tmr(db, record_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "factors": dict(record.factors or {}),
        "trials": record.trials,
        "median_sec": record.median_sec,
        "empirical_quantile_sec": record.empirical_quantile_sec,
        "accepted_mvr_sec": record.accepted_mvr_sec,
        "delta_sec": record.delta_sec,
        "q": record.q,
        "notes": record.notes,
    }
    for key, value in updates.items():
        if key in ("factors", "median_sec", "empirical_quantile_sec", "accepted_mvr_sec", "delta_sec", "q"):
            merged[key] = value
        elif value is not None:
            merged[key] = value
    try:
        numbers = _validate_tmr_numbers(merged)
        settings = project_stage7_settings(db, project)
        record.trials = numbers["trials"]
        record.median_sec = numbers["median_sec"]
        record.empirical_quantile_sec = numbers["empirical_quantile_sec"]
        record.notes = clean_text(merged.get("notes"))
        apply_tmr_calculation(record, merged, settings["tmr_model"], settings)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    record.updated_at = utcnow()
    write_audit(
        db,
        entity_type="tmr_measurement",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"fields": sorted(updates), "model_mvr_sec": record.model_mvr_sec},
    )
    db.commit()
    db.refresh(record)
    return TmrMeasurementOut(**tmr_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage7/tmr/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_tmr(project_id: int, record_id: int, db: DbSession, user: CurrentUser) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_tmr(db, record_id, project)
    write_audit(
        db,
        entity_type="tmr_measurement",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"model_mvr_sec": record.model_mvr_sec},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 7.3. Каталог резервных состояний (форма 7.3)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage7/fallback-states", response_model=list[FallbackStateOut]
)
def list_fallback_states(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[FallbackStateOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(FallbackState).filter(FallbackState.project_id == project.id)
    set_total_count(response, query.count())
    states = (
        query.order_by(FallbackState.code, FallbackState.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [FallbackStateOut(**fallback_to_dict(state)) for state in states]


@router.get(
    "/projects/{project_id}/stage7/fallback-states/check", response_model=FallbackCheckOut
)
def check_fallback_states(project_id: int, db: DbSession, user: CurrentUser) -> FallbackCheckOut:
    project, _ = get_project_access(db, project_id, user)
    return FallbackCheckOut(**check_fallback_catalog(db, project))


@router.post(
    "/projects/{project_id}/stage7/fallback-states",
    response_model=FallbackStateOut,
    status_code=status.HTTP_201_CREATED,
)
def create_fallback_state(
    project_id: int,
    payload: FallbackStateCreate,
    db: DbSession,
    user: CurrentUser,
) -> FallbackStateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    code = clean_text(data.get("code")) or next_fallback_code(db, project.id)
    duplicate = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == project.id, FallbackState.code == code)
        .first()
    )
    if duplicate is not None:
        raise _validation_error([f"Резервное состояние с кодом {code} уже существует"])
    try:
        fields = validate_fallback_state(data)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    state = FallbackState(project_id=project.id, code=code, **fields)
    db.add(state)
    db.flush()
    write_audit(
        db,
        entity_type="fallback_state",
        entity_id=str(state.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": state.code, "level": state.level},
    )
    db.commit()
    db.refresh(state)
    return FallbackStateOut(**fallback_to_dict(state))


@router.patch(
    "/projects/{project_id}/stage7/fallback-states/{state_id}",
    response_model=FallbackStateOut,
)
def update_fallback_state(
    project_id: int,
    state_id: int,
    payload: FallbackStateUpdate,
    db: DbSession,
    user: CurrentUser,
) -> FallbackStateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    state = _require_fallback(db, state_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "name": state.name,
        "level": state.level,
        "phase_codes": list(state.phase_codes or []),
        "required_functions": list(state.required_functions or []),
        "time_to_reach_sec": state.time_to_reach_sec,
        "hold_time_sec": state.hold_time_sec,
        "next_on_expiry": state.next_on_expiry,
        "independent_functions_ok": state.independent_functions_ok,
        "notes": state.notes,
    }
    for key, value in updates.items():
        if key == "code":
            continue
        if key in ("time_to_reach_sec", "hold_time_sec"):
            merged[key] = value
        elif value is not None:
            merged[key] = value
    if "code" in updates and updates["code"] is not None:
        new_code = clean_text(updates["code"])
        if not new_code:
            raise _validation_error(["Код резервного состояния не может быть пустым"])
        duplicate = (
            db.query(FallbackState)
            .filter(
                FallbackState.project_id == project.id,
                FallbackState.code == new_code,
                FallbackState.id != state.id,
            )
            .first()
        )
        if duplicate is not None:
            raise _validation_error([f"Резервное состояние с кодом {new_code} уже существует"])
        state.code = new_code
    try:
        fields = validate_fallback_state(merged)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(state, key, value)
    state.updated_at = utcnow()
    write_audit(
        db,
        entity_type="fallback_state",
        entity_id=str(state.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": state.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(state)
    return FallbackStateOut(**fallback_to_dict(state))


@router.delete(
    "/projects/{project_id}/stage7/fallback-states/{state_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_fallback_state(
    project_id: int, state_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    state = _require_fallback(db, state_id, project)
    write_audit(
        db,
        entity_type="fallback_state",
        entity_id=str(state.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": state.code},
    )
    db.delete(state)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 7.4. Автомат режимов (форма 7.4)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage7/transitions", response_model=list[AutomatonTransitionOut]
)
def list_transitions(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[AutomatonTransitionOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(AutomatonTransition).filter(AutomatonTransition.project_id == project.id)
    set_total_count(response, query.count())
    transitions = (
        query.order_by(AutomatonTransition.number, AutomatonTransition.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [AutomatonTransitionOut(**transition_to_dict(item)) for item in transitions]


@router.post(
    "/projects/{project_id}/stage7/transitions",
    response_model=AutomatonTransitionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_transition(
    project_id: int,
    payload: AutomatonTransitionCreate,
    db: DbSession,
    user: CurrentUser,
) -> AutomatonTransitionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    number = data.get("number")
    if number is None or number <= 0:
        number = next_transition_number(db, project.id)
    duplicate = (
        db.query(AutomatonTransition)
        .filter(
            AutomatonTransition.project_id == project.id,
            AutomatonTransition.number == number,
        )
        .first()
    )
    if duplicate is not None:
        raise _validation_error([f"Переход с номером {number} уже существует"])
    try:
        fields = validate_transition_payload(data)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    transition = AutomatonTransition(project_id=project.id, number=int(number), **fields)
    db.add(transition)
    db.flush()
    write_audit(
        db,
        entity_type="automaton_transition",
        entity_id=str(transition.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "number": transition.number,
            "from_state": transition.from_state,
            "to_state": transition.to_state,
        },
    )
    db.commit()
    db.refresh(transition)
    return AutomatonTransitionOut(**transition_to_dict(transition))


@router.patch(
    "/projects/{project_id}/stage7/transitions/{transition_id}",
    response_model=AutomatonTransitionOut,
)
def update_transition(
    project_id: int,
    transition_id: int,
    payload: AutomatonTransitionUpdate,
    db: DbSession,
    user: CurrentUser,
) -> AutomatonTransitionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    transition = _require_transition(db, transition_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "from_state": transition.from_state,
        "to_state": transition.to_state,
        "condition_text": transition.condition_text,
        "condition_expr": transition.condition_expr,
        "timer_name": transition.timer_name,
        "min_time_sec": transition.min_time_sec,
        "action": transition.action,
        "human_confirmation": transition.human_confirmation,
        "automaton_scope": transition.automaton_scope,
        "enabled": transition.enabled,
        "notes": transition.notes,
    }
    for key, value in updates.items():
        if key == "number":
            continue
        if key in ("condition_expr", "human_confirmation", "enabled"):
            merged[key] = value
        elif value is not None:
            merged[key] = value
    if "number" in updates and updates["number"] is not None:
        new_number = int(updates["number"])
        if new_number <= 0:
            raise _validation_error(["Номер перехода должен быть положительным числом"])
        duplicate = (
            db.query(AutomatonTransition)
            .filter(
                AutomatonTransition.project_id == project.id,
                AutomatonTransition.number == new_number,
                AutomatonTransition.id != transition.id,
            )
            .first()
        )
        if duplicate is not None:
            raise _validation_error([f"Переход с номером {new_number} уже существует"])
        transition.number = new_number
    try:
        fields = validate_transition_payload(merged)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    for key, value in fields.items():
        setattr(transition, key, value)
    transition.updated_at = utcnow()
    write_audit(
        db,
        entity_type="automaton_transition",
        entity_id=str(transition.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"number": transition.number, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(transition)
    return AutomatonTransitionOut(**transition_to_dict(transition))


@router.delete(
    "/projects/{project_id}/stage7/transitions/{transition_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_transition(
    project_id: int, transition_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    transition = _require_transition(db, transition_id, project)
    write_audit(
        db,
        entity_type="automaton_transition",
        entity_id=str(transition.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"number": transition.number},
    )
    db.delete(transition)
    db.commit()


@router.post(
    "/projects/{project_id}/stage7/transitions/validate",
    response_model=TransitionValidateOut,
)
def validate_transitions_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> TransitionValidateOut:
    project, _ = get_project_access(db, project_id, user)
    return TransitionValidateOut(**validate_transitions(db, project))


# ---------------------------------------------------------------------------
# Шаг 7.5 и проверка 7.5а. КСР и точки запроса (форма 7.5)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage7/ksr-states", response_model=KsrStatesOut)
def get_ksr_states(project_id: int, db: DbSession, user: CurrentUser) -> KsrStatesOut:
    project, _ = get_project_access(db, project_id, user)
    return KsrStatesOut(**ksr_for_project(db, project))


@router.get(
    "/projects/{project_id}/stage7/request-points", response_model=list[RequestPointOut]
)
def list_request_points(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[RequestPointOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(RequestPoint).filter(RequestPoint.project_id == project.id)
    set_total_count(response, query.count())
    points = (
        query.order_by(RequestPoint.id).offset(offset).limit(limit).all()
    )
    return [RequestPointOut(**request_point_to_dict(point)) for point in points]


def _check_pair(db: Session, project: Project, pair_id: int | None) -> None:
    if pair_id is None:
        return
    pair = db.get(BoundaryPair, pair_id)
    if pair is None or pair.project_id != project.id:
        raise _validation_error(["Граница из этапа 5 не найдена"])


@router.post(
    "/projects/{project_id}/stage7/request-points",
    response_model=RequestPointOut,
    status_code=status.HTTP_201_CREATED,
)
def create_request_point(
    project_id: int,
    payload: RequestPointCreate,
    db: DbSession,
    user: CurrentUser,
) -> RequestPointOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    _check_pair(db, project, data.get("pair_id"))
    mvr, delta = project_mvr_delta7(db, project)
    point = RequestPoint(
        project_id=project.id,
        boundary_or_state=clean_text(data.get("boundary_or_state")),
        pair_id=data.get("pair_id"),
        measure=clean_text(data.get("measure")),
        notes=clean_text(data.get("notes")),
        v=0.0,
        d_rs=0.0,
        t_per=0.0,
    )
    try:
        apply_request_point_calculation(point, data, mvr, delta)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    db.add(point)
    db.flush()
    write_audit(
        db,
        entity_type="request_point",
        entity_id=str(point.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_or_state": point.boundary_or_state, "d_req": point.d_req},
    )
    db.commit()
    db.refresh(point)
    return RequestPointOut(**request_point_to_dict(point))


@router.patch(
    "/projects/{project_id}/stage7/request-points/{point_id}",
    response_model=RequestPointOut,
)
def update_request_point(
    project_id: int,
    point_id: int,
    payload: RequestPointUpdate,
    db: DbSession,
    user: CurrentUser,
) -> RequestPointOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    point = _require_point(db, point_id, project)
    updates = payload.model_dump(exclude_unset=True)
    merged: dict[str, Any] = {
        "v": point.v,
        "d_rs": point.d_rs,
        "t_per": point.t_per,
        "ksr_sec": point.ksr_sec,
    }
    for key, value in updates.items():
        if key == "pair_id":
            _check_pair(db, project, value)
            point.pair_id = value
        elif key in ("v", "d_rs", "t_per", "ksr_sec"):
            merged[key] = value
        elif key == "boundary_or_state" and value is not None:
            point.boundary_or_state = clean_text(value)
        elif key == "measure" and value is not None:
            point.measure = clean_text(value)
        elif key == "notes" and value is not None:
            point.notes = clean_text(value)
    mvr, delta = project_mvr_delta7(db, project)
    try:
        apply_request_point_calculation(point, merged, mvr, delta)
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    point.updated_at = utcnow()
    write_audit(
        db,
        entity_type="request_point",
        entity_id=str(point.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"fields": sorted(updates), "d_req": point.d_req},
    )
    db.commit()
    db.refresh(point)
    return RequestPointOut(**request_point_to_dict(point))


@router.delete(
    "/projects/{project_id}/stage7/request-points/{point_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_request_point(
    project_id: int, point_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    point = _require_point(db, point_id, project)
    write_audit(
        db,
        entity_type="request_point",
        entity_id=str(point.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"boundary_or_state": point.boundary_or_state},
    )
    db.delete(point)
    db.commit()


@router.post(
    "/projects/{project_id}/stage7/request-points/compute",
    response_model=RequestPointComputedOut,
)
def compute_request_point_route(
    project_id: int,
    payload: RequestPointComputeIn,
    db: DbSession,
    user: CurrentUser,
) -> RequestPointComputedOut:
    project, _ = get_project_access(db, project_id, user)
    mvr, delta = project_mvr_delta7(db, project)
    data = payload.model_dump()
    if data.get("mvr_sec") is not None:
        mvr = float(data["mvr_sec"])
    if data.get("delta_sec") is not None:
        delta = float(data["delta_sec"])
    try:
        result = compute_request_point(
            data["v"],
            mvr,
            delta,
            data["t_per"],
            data["d_rs"],
            data.get("ksr_sec"),
        )
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc
    return RequestPointComputedOut(**result)


# ---------------------------------------------------------------------------
# Шаг 7.6 и проверка 7.6а. Формальная проверка (форма 7.6)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage7/formal-checks",
    response_model=list[FormalCheckReportOut],
)
def list_formal_checks(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[FormalCheckReportOut]:
    project, _ = get_project_access(db, project_id, user)
    reports = (
        db.query(FormalCheckReport)
        .filter(FormalCheckReport.project_id == project.id)
        .order_by(FormalCheckReport.automaton, FormalCheckReport.property_code, FormalCheckReport.id)
        .all()
    )
    return [FormalCheckReportOut(**formal_report_to_dict(report)) for report in reports]


@router.post(
    "/projects/{project_id}/stage7/formal-checks/run",
    response_model=list[FormalCheckReportOut],
)
def run_formal_checks(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    scope: str | None = Query(default=None),
) -> list[FormalCheckReportOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    reports = check_automaton(db, project, scope)
    write_audit(
        db,
        entity_type="stage7",
        entity_id=str(project.id),
        action="formal_check",
        user_id=user.id,
        project_id=project.id,
        payload={
            "reports": len(reports),
            "failed": len([item for item in reports if not item["result"]]),
        },
    )
    db.commit()
    return [FormalCheckReportOut(**report) for report in reports]


@router.post(
    "/projects/{project_id}/stage7/formal-checks",
    response_model=FormalCheckReportOut,
    status_code=status.HTTP_201_CREATED,
)
def save_formal_check(
    project_id: int,
    payload: FormalCheckManualIn,
    db: DbSession,
    user: CurrentUser,
) -> FormalCheckReportOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    property_code = clean_text(data.get("property_code"))
    if not property_code:
        raise _validation_error(["Укажите код свойства"])
    automaton = clean_text(data.get("automaton")) or "ТС"
    report = (
        db.query(FormalCheckReport)
        .filter(
            FormalCheckReport.project_id == project.id,
            FormalCheckReport.automaton == automaton,
            FormalCheckReport.property_code == property_code,
        )
        .order_by(FormalCheckReport.id.desc())
        .first()
    )
    now = utcnow()
    if report is None:
        report = FormalCheckReport(
            project_id=project.id,
            automaton=automaton,
            property_code=property_code,
            property_text=clean_text(data.get("property_text")),
            result=bool(data.get("result")),
            counterexample=clean_text(data.get("counterexample")),
            fix=clean_text(data.get("fix")),
            rechecked=bool(data.get("rechecked")),
            checked_at=now,
        )
        db.add(report)
        db.flush()
    else:
        report.property_text = clean_text(data.get("property_text")) or report.property_text
        report.result = bool(data.get("result"))
        report.counterexample = clean_text(data.get("counterexample"))
        report.fix = clean_text(data.get("fix"))
        report.rechecked = bool(data.get("rechecked"))
        report.checked_at = now
    write_audit(
        db,
        entity_type="formal_check_report",
        entity_id=str(report.id),
        action="save",
        user_id=user.id,
        project_id=project.id,
        payload={
            "automaton": report.automaton,
            "property_code": report.property_code,
            "result": report.result,
        },
    )
    db.commit()
    db.refresh(report)
    return FormalCheckReportOut(**formal_report_to_dict(report))


# ---------------------------------------------------------------------------
# Шаг 7.7. Карта ОЭП (форма 7.7)
# ---------------------------------------------------------------------------


def _ensure_editable(db: Session, project: Project) -> None:
    if stage7_approved(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Этап 7 утверждён версией 1.0.0. Изменение данных карты, мер и требований недоступно",
        )


def _map_settings_view(db: Session, project: Project) -> MapSettingsOut:
    settings = project_stage7_settings(db, project)
    keys, source = map_condition_keys(db, project)
    return MapSettingsOut(
        map_cell_size=settings["map_cell_size"],
        target_oa_share=settings["target_oa_share"],
        condition_keys=keys,
        condition_keys_source=source,
        l_min=settings["l_min"],
    )


@router.get("/projects/{project_id}/stage7/map/settings", response_model=MapSettingsOut)
def get_map_settings(project_id: int, db: DbSession, user: CurrentUser) -> MapSettingsOut:
    project, _ = get_project_access(db, project_id, user)
    return _map_settings_view(db, project)


@router.put("/projects/{project_id}/stage7/map/settings", response_model=MapSettingsOut)
def update_map_settings(
    project_id: int,
    payload: MapSettingsUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MapSettingsOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    updates = payload.model_dump(exclude_unset=True)
    changes: dict[str, Any] = {}
    for key in ("map_cell_size", "condition_keys"):
        if updates.get(key) is not None:
            changes[key] = updates[key]
    clear_target = "target_oa_share" in updates and updates["target_oa_share"] is None
    if updates.get("target_oa_share") is not None:
        changes["target_oa_share"] = updates["target_oa_share"]
    try:
        normalized = validate_stage7_settings(changes)
    except SettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    save_stage7_settings(project, normalized)
    if clear_target:
        current = dict(project.settings) if isinstance(project.settings, dict) else {}
        nested = dict(current.get("stage7")) if isinstance(current.get("stage7"), dict) else {}
        nested.pop("target_oa_share", None)
        current["stage7"] = nested
        project.settings = current
    write_audit(
        db,
        entity_type="stage7",
        entity_id=str(project.id),
        action="update_map_settings",
        user_id=user.id,
        project_id=project.id,
        payload={**normalized, "target_cleared": clear_target},
    )
    db.commit()
    db.refresh(project)
    return _map_settings_view(db, project)


@router.post("/projects/{project_id}/stage7/map/build", response_model=MapBuildOut)
def build_map_route(
    project_id: int, payload: MapBuildIn, db: DbSession, user: CurrentUser
) -> MapBuildOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    try:
        result = build_odd_map(db, project, payload.condition_key, payload.cell_size)
    except Stage7Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="odd_map",
        entity_id=result["condition_key"],
        action="build",
        user_id=user.id,
        project_id=project.id,
        payload={
            "condition_key": result["condition_key"],
            "cell_size": result["cell_size"],
            "cells": len(result["cells"]),
            "rho_time": result["share"]["rho_time"],
        },
    )
    db.commit()
    return MapBuildOut(**result)


@router.get("/projects/{project_id}/stage7/map", response_model=list[MapCellOut])
def list_map(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    condition_key: str | None = Query(default=None),
) -> list[MapCellOut]:
    project, _ = get_project_access(db, project_id, user)
    key = clean_text(condition_key) if condition_key is not None else None
    return [
        MapCellOut(**map_cell_to_dict(cell)) for cell in list_map_cells(db, project.id, key or None)
    ]


@router.patch("/projects/{project_id}/stage7/map/cells/{cell_id}", response_model=MapCellOut)
def update_map_cell_route(
    project_id: int,
    cell_id: int,
    payload: MapCellUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MapCellOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    cell = _require_map_cell(db, cell_id, project)
    try:
        update_map_cell(db, project, cell, payload.model_dump(exclude_unset=True))
    except Stage7Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="odd_map_cell",
        entity_id=str(cell.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_key": cell.condition_key, "mode": cell.mode, "v_lim": cell.v_lim},
    )
    db.commit()
    db.refresh(cell)
    return MapCellOut(**map_cell_to_dict(cell))


@router.delete("/projects/{project_id}/stage7/map", status_code=status.HTTP_204_NO_CONTENT)
def delete_map(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    condition_key: str = Query(...),
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    key = clean_text(condition_key)
    if not key:
        raise _validation_error(["Укажите расчётное условие карты"])
    deleted = (
        db.query(OddMapCell)
        .filter(OddMapCell.project_id == project.id, OddMapCell.condition_key == key)
        .delete(synchronize_session=False)
    )
    db.query(OaShareResult).filter(
        OaShareResult.project_id == project.id, OaShareResult.condition_key == key
    ).delete(synchronize_session=False)
    write_audit(
        db,
        entity_type="odd_map",
        entity_id=key,
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_key": key, "cells": deleted},
    )
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 7.8. Доля ОА и меры расширения (форма 7.8)
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage7/oa-share", response_model=list[OaShareOut])
def list_oa_share(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    condition_key: str | None = Query(default=None),
) -> list[OaShareOut]:
    project, _ = get_project_access(db, project_id, user)
    overview = conditions_overview(db, project)
    key = clean_text(condition_key) if condition_key is not None else ""
    if key:
        overview = [item for item in overview if item["condition_key"] == key]
    return [OaShareOut(**item) for item in overview]


@router.post("/projects/{project_id}/stage7/oa-share/compute", response_model=list[OaShareOut])
def compute_oa_share_route(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    payload: OaShareComputeIn | None = None,
) -> list[OaShareOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    keys, _ = map_condition_keys(db, project)
    requested = clean_text(payload.condition_key) if payload and payload.condition_key else ""
    if requested:
        keys = [requested]
    for key in keys:
        save_oa_share(db, project, key)
    write_audit(
        db,
        entity_type="oa_share",
        entity_id=requested or "all",
        action="compute",
        user_id=user.id,
        project_id=project.id,
        payload={"conditions": keys},
    )
    db.commit()
    overview = conditions_overview(db, project)
    return [OaShareOut(**item) for item in overview if item["condition_key"] in keys]


@router.get(
    "/projects/{project_id}/stage7/expansion-measures",
    response_model=list[ExpansionMeasureOut],
)
def list_expansion_measures(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    condition_key: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ExpansionMeasureOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(ExpansionMeasure).filter(ExpansionMeasure.project_id == project.id)
    key = clean_text(condition_key) if condition_key is not None else ""
    if key:
        query = query.filter(ExpansionMeasure.condition_key == key)
    set_total_count(response, query.count())
    records = (
        query.order_by(ExpansionMeasure.condition_key, ExpansionMeasure.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [ExpansionMeasureOut(**measure_to_dict(record)) for record in records]


@router.get("/projects/{project_id}/stage7/expansion-measures/suggest")
def suggest_expansion_measures(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    condition_key: str = Query(...),
) -> list[dict[str, Any]]:
    project, _ = get_project_access(db, project_id, user)
    try:
        return expand_measures(db, project, clean_text(condition_key))
    except Stage7Error as exc:
        raise _validation_error(exc.errors) from exc


@router.post(
    "/projects/{project_id}/stage7/expansion-measures",
    response_model=ExpansionMeasureOut,
    status_code=status.HTTP_201_CREATED,
)
def create_expansion_measure(
    project_id: int,
    payload: ExpansionMeasureCreate,
    db: DbSession,
    user: CurrentUser,
) -> ExpansionMeasureOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    keys, _ = map_condition_keys(db, project)
    normalized, errors = validate_measure(payload.model_dump(), keys)
    if errors:
        raise _validation_error(errors)
    record = ExpansionMeasure(project_id=project.id, **normalized)
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="expansion_measure",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_key": record.condition_key, "k_star": record.k_star},
    )
    db.commit()
    db.refresh(record)
    return ExpansionMeasureOut(**measure_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage7/expansion-measures/{measure_id}",
    response_model=ExpansionMeasureOut,
)
def update_expansion_measure(
    project_id: int,
    measure_id: int,
    payload: ExpansionMeasureUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ExpansionMeasureOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    record = _require_measure(db, measure_id, project)
    merged = measure_to_dict(record)
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            merged[key] = value
    keys, _ = map_condition_keys(db, project)
    normalized, errors = validate_measure(merged, keys)
    if errors:
        raise _validation_error(errors)
    for key, value in normalized.items():
        setattr(record, key, value)
    write_audit(
        db,
        entity_type="expansion_measure",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_key": record.condition_key, "status": record.status},
    )
    db.commit()
    db.refresh(record)
    return ExpansionMeasureOut(**measure_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage7/expansion-measures/{measure_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_expansion_measure(
    project_id: int, measure_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    record = _require_measure(db, measure_id, project)
    write_audit(
        db,
        entity_type="expansion_measure",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"condition_key": record.condition_key},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 7.9. Требования к центру управления, ЧМИ и связи (форма 7.9)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage7/requirements",
    response_model=list[Stage7RequirementOut],
)
def list_requirements(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    group: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[Stage7RequirementOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(Stage7Requirement).filter(Stage7Requirement.project_id == project.id)
    if group:
        query = query.filter(Stage7Requirement.group == group)
    set_total_count(response, query.count())
    records = (
        query.order_by(Stage7Requirement.number).offset(offset).limit(limit).all()
    )
    return [Stage7RequirementOut(**requirement_to_dict(record)) for record in records]


@router.get("/projects/{project_id}/stage7/comm-check", response_model=CommCheckOut)
def get_comm_check(project_id: int, db: DbSession, user: CurrentUser) -> CommCheckOut:
    project, _ = get_project_access(db, project_id, user)
    return CommCheckOut(**comm_narrowing_check(db, project))


@router.post(
    "/projects/{project_id}/stage7/requirements",
    response_model=Stage7RequirementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_requirement(
    project_id: int,
    payload: Stage7RequirementCreate,
    db: DbSession,
    user: CurrentUser,
) -> Stage7RequirementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    normalized, errors = validate_requirement(
        payload.model_dump(), project_phase_codes(db, project.id)
    )
    if errors:
        raise _validation_error(errors)
    record = Stage7Requirement(
        project_id=project.id,
        number=next_requirement_number(db, project.id),
        **normalized,
    )
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="stage7_requirement",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "group": record.group},
    )
    db.commit()
    db.refresh(record)
    return Stage7RequirementOut(**requirement_to_dict(record))


@router.patch(
    "/projects/{project_id}/stage7/requirements/{requirement_id}",
    response_model=Stage7RequirementOut,
)
def update_requirement(
    project_id: int,
    requirement_id: int,
    payload: Stage7RequirementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> Stage7RequirementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    record = _require_requirement(db, requirement_id, project)
    merged = requirement_to_dict(record)
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None or key == "comm_quality_level":
            merged[key] = value
    normalized, errors = validate_requirement(merged, project_phase_codes(db, project.id))
    if errors:
        raise _validation_error(errors)
    for key, value in normalized.items():
        setattr(record, key, value)
    write_audit(
        db,
        entity_type="stage7_requirement",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "group": record.group},
    )
    db.commit()
    db.refresh(record)
    return Stage7RequirementOut(**requirement_to_dict(record))


@router.delete(
    "/projects/{project_id}/stage7/requirements/{requirement_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_requirement(
    project_id: int, requirement_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    _ensure_editable(db, project)
    record = _require_requirement(db, requirement_id, project)
    write_audit(
        db,
        entity_type="stage7_requirement",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "group": record.group},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Шаг 7.10. Экспертиза и утверждение этапа (форма 7.10)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage7/expert-reviews",
    response_model=list[Stage7ReviewOut],
)
def list_stage7_reviews(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[Stage7ReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    return [Stage7ReviewOut(**review7_to_dict(item)) for item in list_reviews7(db, project.id)]


@router.post(
    "/projects/{project_id}/stage7/expert-reviews",
    response_model=Stage7ReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def create_stage7_review(
    project_id: int,
    payload: Stage7ReviewCreate,
    db: DbSession,
    user: CurrentUser,
) -> Stage7ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    normalized, errors = validate_review7(payload.model_dump())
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
        payload={"stage": "7", "expert": review.expert, "remark_type": review.remark_type},
    )
    db.commit()
    db.refresh(review)
    return Stage7ReviewOut(**review7_to_dict(review))


@router.patch(
    "/projects/{project_id}/stage7/expert-reviews/{review_id}",
    response_model=Stage7ReviewOut,
)
def update_stage7_review(
    project_id: int,
    review_id: int,
    payload: Stage7ReviewUpdate,
    db: DbSession,
    user: CurrentUser,
) -> Stage7ReviewOut:
    project, role = get_project_access(db, project_id, user)
    review = db.get(StageExpertReview, review_id)
    if review is None or review.project_id != project.id or review.stage != "7":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Экспертное замечание этапа 7 не найдено",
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
    normalized, errors = validate_review7(merged)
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
        payload={"stage": "7", "expert": review.expert, "status": review.status},
    )
    db.commit()
    db.refresh(review)
    return Stage7ReviewOut(**review7_to_dict(review))


@router.post("/projects/{project_id}/stage7/approve", response_model=Stage7ApproveOut)
def approve_stage7_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage7ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    if stage7_approved(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Этап 7 уже утверждён версией 1.0.0",
        )
    try:
        progress = approve_stage7(db, project, user)
    except Stage7Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "7", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    return Stage7ApproveOut(**stage7_approve_result(progress))


# ---------------------------------------------------------------------------
# Сводка этапа 7
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/stage7/summary", response_model=Stage7SummaryOut)
def get_stage7_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage7SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage7SummaryOut(**stage7_summary(db, project))
