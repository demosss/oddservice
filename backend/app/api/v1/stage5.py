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
    BoundaryAttribute,
    BoundaryPair,
    BoundaryRegisterEntry,
    CriterionAssessment,
    Project,
    StageExpertReview,
    StageProgress,
    User,
)
from app.schemas.stage5 import (
    AlignmentIn,
    AlignmentOut,
    ApplicableStatementOut,
    BoundaryAttributeOut,
    BoundaryAttributePatch,
    BoundaryRegisterIn,
    BoundaryRegisterOut,
    DynamicComputeOut,
    DynamicCriterionIn,
    DynamicCriterionOut,
    FinalBoundaryOut,
    FinalizeIn,
    NormativeCriterionIn,
    NormativeCriterionOut,
    OoaIn,
    OoaOut,
    RiskCriterionIn,
    RiskCriterionOut,
    Stage5ApproveOut,
    Stage5GenerateOut,
    Stage5PairOut,
    Stage5PairUpdate,
    Stage5ReviewCreate,
    Stage5ReviewOut,
    Stage5ReviewUpdate,
    Stage5SummaryOut,
    TechnicalCriterionIn,
    TechnicalCriterionOut,
)
from app.services.audit import write_audit
from app.services.stage4 import resolve_channel_thresholds
from app.services.stage5 import (
    Stage5Error,
    applicable_statement_to_dict,
    applicable_statements,
    assessment_to_dict,
    classification_parameters_list,
    clean_text,
    compute_dynamic,
    compute_normative,
    evaluate_stage5_part1,
    generate_pairs,
    pair_view,
    pairs_view,
    project_stage5_settings,
    requirements_for_statements,
    resolve_dynamic_model,
    save_criterion,
)
from app.services.stage5_ooa import (
    approve_stage5,
    boundary_register_to_dict,
    create_boundary_register_entry,
    evaluate_alignment,
    generate_boundary_register,
    get_ooa,
    list_boundary_register,
    list_reviews5,
    review5_to_dict,
    save_alignment,
    save_ooa,
    stage5_approve_result,
    stage5_extras,
    update_boundary_register_entry,
    validate_review5,
)
from app.services.stage5_risk import (
    boundary_attribute_to_dict,
    compute_risk,
    compute_technical,
    final_boundary_view,
    finalize_pair,
    update_boundary_attribute,
)

router = APIRouter(tags=["stage5"])

EDIT_MESSAGE = "Изменять данные этапа 5 могут владелец, руководитель и аналитик"
CONTRIBUTE_MESSAGE = "Добавлять и закрывать замечания экспертов могут владелец, руководитель, аналитик, эксперт и рецензент"
MANAGE_MESSAGE = "Утверждать этап 5 могут владелец и руководитель проекта"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _get_pair(db: Session, pair_id: int, user: User) -> tuple[BoundaryPair, Project, str]:
    pair = db.get(BoundaryPair, pair_id)
    if pair is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    project, role = get_project_access(db, pair.project_id, user)
    return pair, project, role


@router.get("/projects/{project_id}/stage5/pairs", response_model=list[Stage5PairOut])
def list_pairs(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[Stage5PairOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [Stage5PairOut(**item) for item in pairs_view(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    "/projects/{project_id}/stage5/pairs/generate", response_model=Stage5GenerateOut
)
def generate_pairs_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage5GenerateOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    result = generate_pairs(db, project)
    write_audit(
        db,
        entity_type="boundary_pair",
        entity_id="generate",
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload=result,
    )
    db.commit()
    return Stage5GenerateOut(**result)


@router.get("/projects/{project_id}/stage5/pairs/{pair_id}", response_model=Stage5PairOut)
def get_pair(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> Stage5PairOut:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    return Stage5PairOut(**pair_view(db, pair))


@router.get(
    "/projects/{project_id}/stage5/pairs/{pair_id}/statements",
    response_model=list[ApplicableStatementOut],
)
def list_applicable_statements(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> list[ApplicableStatementOut]:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    statements = applicable_statements(db, pair)
    requirements = requirements_for_statements(db, statements)
    return [
        ApplicableStatementOut(
            **applicable_statement_to_dict(
                statement,
                requirements[statement.requirement_id].code
                if statement.requirement_id in requirements
                else "",
            )
        )
        for statement in statements
    ]


@router.patch("/projects/{project_id}/stage5/pairs/{pair_id}", response_model=Stage5PairOut)
def update_pair(
    project_id: int,
    pair_id: int,
    payload: Stage5PairUpdate,
    db: DbSession,
    user: CurrentUser,
) -> Stage5PairOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    errors: list[str] = []
    if "priority" in updates and updates["priority"] is not None:
        priority = updates["priority"]
        if isinstance(priority, bool) or not isinstance(priority, int) or not 1 <= priority <= 5:
            errors.append("Приоритет пары должен быть целым числом от 1 до 5")
    if "significant_attributes" in updates and updates["significant_attributes"] is not None:
        if not isinstance(updates["significant_attributes"], list):
            errors.append("Значимые атрибуты должны быть массивом кодов параметров")
    if "normative_condition_codes" in updates and updates["normative_condition_codes"] is not None:
        if not isinstance(updates["normative_condition_codes"], list):
            errors.append("Нормативные граничные условия должны быть массивом кодов")
    if errors:
        raise _validation_error(errors)

    def _clean_list(values: list[Any]) -> list[str]:
        result: list[str] = []
        for item in values:
            text = clean_text(item) if isinstance(item, str) else str(item).strip()
            if text and text not in result:
                result.append(text)
        return result

    if updates.get("priority") is not None:
        pair.priority = updates["priority"]
    if "is_critical" in updates and updates["is_critical"] is not None:
        pair.is_critical = bool(updates["is_critical"])
    if updates.get("significant_attributes") is not None:
        pair.significant_attributes = _clean_list(updates["significant_attributes"])
    if updates.get("normative_condition_codes") is not None:
        pair.normative_condition_codes = _clean_list(updates["normative_condition_codes"])
    if updates.get("merged_function_codes") is not None:
        pair.merged_function_codes = _clean_list(updates["merged_function_codes"])
    if "notes" in updates and updates["notes"] is not None:
        pair.notes = str(updates["notes"]).strip()
    pair.updated_at = utcnow()
    write_audit(
        db,
        entity_type="boundary_pair",
        entity_id=str(pair.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": pair.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(pair)
    return Stage5PairOut(**pair_view(db, pair))


@router.delete(
    "/projects/{project_id}/stage5/pairs/{pair_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_pair(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> None:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "5")
        .first()
    )
    if progress is not None and progress.status == "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить пару утверждённого этапа 5",
        )
    saved = (
        db.query(CriterionAssessment)
        .filter(
            CriterionAssessment.pair_id == pair.id,
            CriterionAssessment.status == "done",
        )
        .first()
    )
    if saved is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя удалить пару с сохранёнными критериями",
        )
    write_audit(
        db,
        entity_type="boundary_pair",
        entity_id=str(pair.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": pair.code, "function_code": pair.function_code},
    )
    db.delete(pair)
    db.commit()


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/criteria/normative",
    response_model=NormativeCriterionOut,
)
def put_normative_criterion(
    project_id: int,
    pair_id: int,
    payload: NormativeCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> NormativeCriterionOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    statements = applicable_statements(db, pair)
    parameters = classification_parameters_list(db, project.id)
    try:
        result = compute_normative(
            pair,
            statements,
            parameters,
            manual_thresholds=[item.model_dump() for item in payload.thresholds],
            manual_threshold=payload.manual_threshold,
            manual_operator=payload.operator,
            manual_unit=payload.unit,
            manual_recalc=payload.recalc,
        )
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    if payload.manual_threshold is not None and result["status"] == "draft":
        result["status"] = "done"
    if not statements and payload.manual_threshold is None:
        result["status"] = "draft"
    requirements = requirements_for_statements(db, statements)
    pair.normative_condition_codes = [statement.code for statement in statements]
    pair.updated_at = utcnow()
    assessment = save_criterion(
        db,
        pair,
        "normative",
        parameter_code=result["parameter_code"],
        threshold_value=result["threshold_value"],
        threshold_text=result["threshold_text"],
        unit=result["unit"],
        operator=result["operator"],
        inputs={
            "thresholds": result["thresholds"],
            "manual_threshold": payload.manual_threshold,
            "recalc": result["recalc"],
            "applicable_statements": [statement.code for statement in statements],
        },
        outputs={},
        source_ref=result["source_ref"],
        status_value=result["status"],
        notes=payload.notes or "",
    )
    write_audit(
        db,
        entity_type="criterion_assessment",
        entity_id=str(assessment.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "criterion": "normative",
            "threshold_value": assessment.threshold_value,
        },
    )
    db.commit()
    db.refresh(assessment)
    applicable = [
        ApplicableStatementOut(
            **applicable_statement_to_dict(
                statement,
                requirements[statement.requirement_id].code
                if statement.requirement_id in requirements
                else "",
            )
        )
        for statement in statements
    ]
    return NormativeCriterionOut(
        assessment=assessment_to_dict(assessment) or {}, applicable_statements=applicable
    )


@router.post(
    "/projects/{project_id}/stage5/pairs/{pair_id}/criteria/dynamic/compute",
    response_model=DynamicComputeOut,
)
def compute_dynamic_route(
    project_id: int,
    pair_id: int,
    payload: DynamicCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> DynamicComputeOut:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    model_code = clean_text(payload.model_code) or resolve_dynamic_model(db, project)
    try:
        result = compute_dynamic(model_code, payload.inputs)
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    return DynamicComputeOut(model_code=model_code, result=result)


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/criteria/dynamic",
    response_model=DynamicCriterionOut,
)
def put_dynamic_criterion(
    project_id: int,
    pair_id: int,
    payload: DynamicCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> DynamicCriterionOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    model_code = clean_text(payload.model_code) or resolve_dynamic_model(db, project)
    try:
        result = compute_dynamic(model_code, payload.inputs)
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    assessment = save_criterion(
        db,
        pair,
        "dynamic",
        parameter_code="v",
        threshold_value=result["theta_dyn"],
        threshold_text=None,
        unit="м/с",
        operator="<=",
        inputs={"model_code": model_code, "inputs": result["inputs"]},
        outputs=result,
        source_ref=f"Модель {model_code}",
        status_value="done" if result["ok"] else "draft",
        notes=payload.notes or "",
    )
    pair.updated_at = utcnow()
    write_audit(
        db,
        entity_type="criterion_assessment",
        entity_id=str(assessment.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "criterion": "dynamic",
            "model_code": model_code,
            "theta_dyn": assessment.threshold_value,
        },
    )
    db.commit()
    db.refresh(assessment)
    return DynamicCriterionOut(
        assessment=assessment_to_dict(assessment) or {}, result=result
    )


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/criteria/technical",
    response_model=TechnicalCriterionOut,
)
def put_technical_criterion(
    project_id: int,
    pair_id: int,
    payload: TechnicalCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> TechnicalCriterionOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    inputs: dict[str, Any] = dict(payload.inputs or {})
    settings = project_stage5_settings(db, project)
    if inputs.get("epsilon_r") is None:
        inputs["epsilon_r"] = settings.get("epsilon_r", 0.1)
    if inputs.get("z") is None:
        inputs["z"] = settings.get("z", 2.0)
    if inputs.get("t_r") is None:
        inputs["t_r"] = settings.get("t_r", 10.0)
    if inputs.get("delta_s") is None:
        inputs["delta_s"] = settings.get("delta_s", 100.0)
    if not clean_text(inputs.get("model_code")):
        inputs["model_code"] = resolve_dynamic_model(db, project)
    thresholds = resolve_channel_thresholds(db, project)
    if inputs.get("l_max") is None:
        inputs["l_max"] = (
            thresholds["l_max_nu_sec"]
            if pair.fo_mode == "НУ"
            else thresholds["l_max_ku_sec"]
        )
    if inputs.get("b_min") is None:
        inputs["b_min"] = thresholds["b_min_mbps"]
    if inputs.get("eta_min") is None:
        inputs["eta_min"] = thresholds["eta_min"]
    if inputs.get("mode") is None:
        inputs["mode"] = pair.fo_mode or "КУ"
    if inputs.get("d_required") is None:
        dynamic = (
            db.query(CriterionAssessment)
            .filter(
                CriterionAssessment.pair_id == pair.id,
                CriterionAssessment.criterion == "dynamic",
            )
            .first()
        )
        dynamic_outputs = dynamic.outputs if dynamic is not None and isinstance(dynamic.outputs, dict) else {}
        if dynamic_outputs.get("d_required") is not None:
            inputs["d_required"] = dynamic_outputs["d_required"]
    try:
        result = compute_technical(inputs)
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc

    stored_inputs = {
        key: inputs.get(key)
        for key in (
            "sensors",
            "d_required",
            "epsilon_r",
            "z",
            "sigma_a",
            "theta",
            "operator",
            "model_code",
            "t_r",
            "delta_s",
            "k_speed",
            "deceleration",
            "combine",
            "mode",
            "sigma",
            "sigma_req",
            "l95",
            "l_max",
            "bandwidth",
            "b_min",
            "eta",
            "eta_min",
        )
    }
    stored_inputs["steps"] = (
        inputs.get("steps") if inputs.get("steps") is not None else result["steps"]
    )
    assessment = save_criterion(
        db,
        pair,
        "technical",
        parameter_code=result["parameter_code"],
        threshold_value=result["theta_technical"],
        threshold_text=None,
        unit=result["unit"],
        operator=result["operator"],
        inputs=stored_inputs,
        outputs=result,
        source_ref="Технический критерий (форма 5.4)",
        status_value="done" if result["ok"] else "draft",
        notes=payload.notes or "",
    )
    pair.updated_at = utcnow()
    write_audit(
        db,
        entity_type="criterion_assessment",
        entity_id=str(assessment.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "criterion": "technical",
            "theta_technical": assessment.threshold_value,
            "theta_oa": result.get("theta_oa"),
        },
    )
    db.commit()
    db.refresh(assessment)
    return TechnicalCriterionOut(
        assessment=assessment_to_dict(assessment) or {}, result=result
    )


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/criteria/risk",
    response_model=RiskCriterionOut,
)
def put_risk_criterion(
    project_id: int,
    pair_id: int,
    payload: RiskCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> RiskCriterionOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    inputs: dict[str, Any] = dict(payload.inputs or {})
    try:
        result = compute_risk(
            inputs,
            inputs.get("f_pr"),
            inputs.get("f_nd"),
            for_oa=pair.fo_mode == "ОА",
        )
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    assessment = save_criterion(
        db,
        pair,
        "risk",
        parameter_code="v",
        threshold_value=result["theta_risk"],
        threshold_text=None,
        unit="м/с",
        operator="<=",
        inputs={
            "hazards": inputs.get("hazards") or [],
            "v0": result["v0"],
            "a0": result["a0"],
            "f_pr": result["f_pr"],
            "f_nd": result["f_nd"],
            "v": inputs.get("v"),
        },
        outputs=result,
        source_ref="Риск-ориентированный критерий (форма 5.5)",
        status_value="done",
        notes=payload.notes or "",
    )
    pair.updated_at = utcnow()
    write_audit(
        db,
        entity_type="criterion_assessment",
        entity_id=str(assessment.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "criterion": "risk",
            "theta_risk": assessment.threshold_value,
            "theta_oa_risk": result.get("theta_oa_risk"),
        },
    )
    db.commit()
    db.refresh(assessment)
    return RiskCriterionOut(
        assessment=assessment_to_dict(assessment) or {}, result=result
    )


@router.get(
    "/projects/{project_id}/stage5/pairs/{pair_id}/final",
    response_model=FinalBoundaryOut,
)
def get_final_boundary(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> FinalBoundaryOut:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    return FinalBoundaryOut(**final_boundary_view(db, pair))


@router.post(
    "/projects/{project_id}/stage5/pairs/{pair_id}/finalize",
    response_model=FinalBoundaryOut,
)
def finalize_boundary(
    project_id: int,
    pair_id: int,
    payload: FinalizeIn,
    db: DbSession,
    user: CurrentUser,
) -> FinalBoundaryOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        result = finalize_pair(
            db,
            pair,
            attributes=[item.model_dump() for item in payload.attributes],
            notes=payload.notes,
        )
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_pair",
        entity_id=str(pair.id),
        action="finalize",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "attributes": [
                {
                    "attribute_code": item["attribute_code"],
                    "condition_operator": item["condition_operator"],
                    "theta_final": item["theta_final"],
                    "k_star": item["k_star"],
                }
                for item in result["attributes"]
            ],
        },
    )
    db.commit()
    return FinalBoundaryOut(**result)


@router.patch(
    "/boundary-attributes/{attribute_id}", response_model=BoundaryAttributeOut
)
def patch_boundary_attribute(
    attribute_id: int,
    payload: BoundaryAttributePatch,
    db: DbSession,
    user: CurrentUser,
) -> BoundaryAttributeOut:
    record = db.get(BoundaryAttribute, attribute_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Итоговая граница не найдена"
        )
    pair = db.get(BoundaryPair, record.pair_id)
    if pair is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Итоговая граница не найдена"
        )
    project, role = get_project_access(db, pair.project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    try:
        record = update_boundary_attribute(
            db,
            record,
            rounding_step=updates.get("rounding_step"),
            notes=updates.get("notes"),
            steps=updates.get("steps"),
        )
    except Stage5Error as exc:
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_attribute",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "attribute_code": record.attribute_code,
            "fields": sorted(updates),
            "theta_final": record.theta_final,
        },
    )
    db.commit()
    db.refresh(record)
    return BoundaryAttributeOut(**boundary_attribute_to_dict(record))


@router.get("/projects/{project_id}/stage5/summary", response_model=Stage5SummaryOut)
def get_stage5_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage5SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    data = evaluate_stage5_part1(db, project)
    data.update(stage5_extras(db, project))
    return Stage5SummaryOut(**data)


# ---------------------------------------------------------------------------
# Шаг 5.7. События, КСР и ООА (форма 5.7)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage5/pairs/{pair_id}/ooa",
    response_model=OoaOut,
)
def get_pair_ooa(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> OoaOut:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    return OoaOut(**get_ooa(db, pair, project))


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/ooa",
    response_model=OoaOut,
)
def put_pair_ooa(
    project_id: int,
    pair_id: int,
    payload: OoaIn,
    db: DbSession,
    user: CurrentUser,
) -> OoaOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record, _calculation = save_ooa(db, pair, project, payload.model_dump())
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="ooa_assessment",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "ksr_sec": record.ksr_sec,
            "mvr_sec": record.mvr_sec,
            "delta_sec": record.delta_sec,
            "ooa": record.ooa,
            "mode": record.mode,
        },
    )
    db.commit()
    db.refresh(record)
    return OoaOut(**get_ooa(db, pair, project))


# ---------------------------------------------------------------------------
# Шаг 5.8. Реестр границ (форма 5.8)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage5/pairs/{pair_id}/boundary-register",
    response_model=list[BoundaryRegisterOut],
)
def get_boundary_register(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> list[BoundaryRegisterOut]:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    return [
        BoundaryRegisterOut(**boundary_register_to_dict(entry))
        for entry in list_boundary_register(db, pair)
    ]


@router.post(
    "/projects/{project_id}/stage5/pairs/{pair_id}/boundary-register/generate",
    response_model=list[BoundaryRegisterOut],
)
def generate_boundary_register_route(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> list[BoundaryRegisterOut]:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        entries = generate_boundary_register(db, pair)
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_register",
        entity_id="generate",
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"pair_code": pair.code, "entries": len(entries)},
    )
    db.commit()
    return [
        BoundaryRegisterOut(**boundary_register_to_dict(entry))
        for entry in list_boundary_register(db, pair)
    ]


@router.post(
    "/projects/{project_id}/stage5/pairs/{pair_id}/boundary-register",
    response_model=BoundaryRegisterOut,
    status_code=status.HTTP_201_CREATED,
)
def create_boundary_register_route(
    project_id: int,
    pair_id: int,
    payload: BoundaryRegisterIn,
    db: DbSession,
    user: CurrentUser,
) -> BoundaryRegisterOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        entry = create_boundary_register_entry(db, pair, payload.model_dump())
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_register",
        entity_id=str(entry.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "attribute_code": entry.attribute_code,
            "condition_operator": entry.condition_operator,
        },
    )
    db.commit()
    db.refresh(entry)
    return BoundaryRegisterOut(**boundary_register_to_dict(entry))


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/boundary-register/{entry_id}",
    response_model=BoundaryRegisterOut,
)
def update_boundary_register_route(
    project_id: int,
    pair_id: int,
    entry_id: int,
    payload: BoundaryRegisterIn,
    db: DbSession,
    user: CurrentUser,
) -> BoundaryRegisterOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    entry = db.get(BoundaryRegisterEntry, entry_id)
    if entry is None or entry.pair_id != pair.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Запись реестра границ не найдена"
        )
    try:
        entry = update_boundary_register_entry(db, pair, entry, payload.model_dump())
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="boundary_register",
        entity_id=str(entry.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "attribute_code": entry.attribute_code,
            "condition_operator": entry.condition_operator,
        },
    )
    db.commit()
    db.refresh(entry)
    return BoundaryRegisterOut(**boundary_register_to_dict(entry))


# ---------------------------------------------------------------------------
# Шаг 5.9. Согласование с ФО₀ (форма 5.9)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage5/pairs/{pair_id}/alignment",
    response_model=AlignmentOut,
)
def get_pair_alignment(
    project_id: int, pair_id: int, db: DbSession, user: CurrentUser
) -> AlignmentOut:
    pair, project, _ = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    return AlignmentOut(**evaluate_alignment(db, pair))


@router.put(
    "/projects/{project_id}/stage5/pairs/{pair_id}/alignment",
    response_model=AlignmentOut,
)
def put_pair_alignment(
    project_id: int,
    pair_id: int,
    payload: AlignmentIn,
    db: DbSession,
    user: CurrentUser,
) -> AlignmentOut:
    pair, project, role = _get_pair(db, pair_id, user)
    if pair.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пара не найдена")
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        view = save_alignment(db, pair, payload.model_dump(exclude_unset=True))
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="fo_alignment",
        entity_id=str(pair.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={
            "pair_code": pair.code,
            "fo_mode": view["fo_mode"],
            "boundary_mode": view["boundary_mode"],
            "target_stage": view["target_stage"],
            "done": view["done"],
        },
    )
    db.commit()
    return AlignmentOut(**view)


# ---------------------------------------------------------------------------
# Шаг 5.10. Независимая экспертиза (форма 5.10)
# ---------------------------------------------------------------------------


@router.get(
    "/projects/{project_id}/stage5/expert-reviews",
    response_model=list[Stage5ReviewOut],
)
def list_stage5_reviews(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[Stage5ReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    return [
        Stage5ReviewOut(**review5_to_dict(review))
        for review in list_reviews5(db, project.id)
    ]


@router.post(
    "/projects/{project_id}/stage5/expert-reviews",
    response_model=Stage5ReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def create_stage5_review(
    project_id: int,
    payload: Stage5ReviewCreate,
    db: DbSession,
    user: CurrentUser,
) -> Stage5ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    normalized, errors = validate_review5(payload.model_dump())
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
            "stage": "5",
            "expert": review.expert,
            "remark_type": review.remark_type,
        },
    )
    db.commit()
    db.refresh(review)
    return Stage5ReviewOut(**review5_to_dict(review))


@router.patch(
    "/projects/{project_id}/stage5/expert-reviews/{review_id}",
    response_model=Stage5ReviewOut,
)
def update_stage5_review(
    project_id: int,
    review_id: int,
    payload: Stage5ReviewUpdate,
    db: DbSession,
    user: CurrentUser,
) -> Stage5ReviewOut:
    project, role = get_project_access(db, project_id, user)
    review = db.get(StageExpertReview, review_id)
    if (
        review is None
        or review.project_id != project.id
        or review.stage != "5"
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Экспертное замечание этапа 5 не найдено",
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
    normalized, errors = validate_review5(merged)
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
        payload={
            "stage": "5",
            "expert": review.expert,
            "status": review.status,
            "fields": sorted(updates),
        },
    )
    db.commit()
    db.refresh(review)
    return Stage5ReviewOut(**review5_to_dict(review))


# ---------------------------------------------------------------------------
# Утверждение этапа 5
# ---------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/stage5/approve",
    response_model=Stage5ApproveOut,
)
def approve_stage5_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage5ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    try:
        progress = approve_stage5(db, project, user)
    except Stage5Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "5", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    return Stage5ApproveOut(**stage5_approve_result(progress))
