from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    Checklist,
    ChecklistItem,
    Classification,
    ExpertRound,
    ExpertScore,
    HazardousCondition,
    Parameter,
    Project,
    User,
)
from app.schemas.stage1 import (
    ChecklistCreate,
    ChecklistItemIn,
    ChecklistItemOut,
    ChecklistItemUpdate,
    ChecklistOut,
    ChecklistUpdate,
    ExpertRoundCloseOut,
    ExpertRoundDetailOut,
    ExpertRoundExpertOut,
    ExpertRoundOut,
    ExpertScoreOut,
    ExpertScoresIn,
    ExtensionRuleIn,
    HazardousConditionCreate,
    HazardousConditionOut,
    HazardousConditionUpdate,
    Stage1OverviewOut,
    StageProgressOut,
)
from app.services.audit import write_audit
from app.services.stage1 import (
    CHECKLIST_ANSWERS,
    Stage1Error,
    approve_stage1,
    close_expert_round,
    effective_settings,
    export_checklist,
    parse_checklist_import,
    round_parameters,
    stage1_overview,
    validate_hazardous_conditions,
    validate_item_answer,
)

router = APIRouter(tags=["stage1"])

EDIT_MESSAGE = "Изменять данные этапа 1 могут владелец, руководитель и аналитик"
CONTRIBUTE_MESSAGE = (
    "Экспертные оценки могут оставлять владелец, руководитель, аналитик, эксперт и рецензент"
)
MANAGE_MESSAGE = "Утверждать этап могут владелец и руководитель"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _get_classification(db: Session, classification_id: int) -> Classification:
    classification = db.get(Classification, classification_id)
    if classification is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Классификация не найдена"
        )
    return classification


def _classification_access(
    db: Session, classification_id: int, user: User
) -> tuple[Classification, str]:
    classification = _get_classification(db, classification_id)
    _, role = get_project_access(db, classification.project_id, user)
    return classification, role


def _project_classification(
    db: Session, project: Project, classification_id: int | None
) -> Classification | None:
    if classification_id is not None:
        classification = db.get(Classification, classification_id)
        if classification is None or classification.project_id != project.id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Классификация не найдена в проекте",
            )
        return classification
    return (
        db.query(Classification)
        .filter(Classification.project_id == project.id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .first()
    )


def _get_checklist(db: Session, checklist_id: int, user: User) -> tuple[Checklist, str]:
    checklist = db.get(Checklist, checklist_id)
    if checklist is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Контрольный список не найден"
        )
    _, role = get_project_access(db, checklist.project_id, user)
    return checklist, role


def _get_item(db: Session, item_id: int, user: User) -> tuple[ChecklistItem, Checklist, str]:
    item = db.get(ChecklistItem, item_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Пункт контрольного списка не найден"
        )
    checklist, role = _get_checklist(db, item.checklist_id, user)
    return item, checklist, role


def _get_hazardous(
    db: Session, hazardous_id: int, user: User
) -> tuple[HazardousCondition, str]:
    record = db.get(HazardousCondition, hazardous_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Опасное сочетание не найдено"
        )
    _, role = _classification_access(db, record.classification_id, user)
    return record, role


def _get_round(db: Session, round_id: int, user: User) -> tuple[ExpertRound, str]:
    round_obj = db.get(ExpertRound, round_id)
    if round_obj is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Тур экспертной оценки не найден"
        )
    _, role = _classification_access(db, round_obj.classification_id, user)
    return round_obj, role


def _checklist_out(db: Session, checklist: Checklist) -> ChecklistOut:
    items = (
        db.query(ChecklistItem)
        .filter(ChecklistItem.checklist_id == checklist.id)
        .order_by(ChecklistItem.number, ChecklistItem.id)
        .all()
    )
    return ChecklistOut(
        id=checklist.id,
        classification_id=checklist.classification_id,
        project_id=checklist.project_id,
        title=checklist.title,
        source=checklist.source,
        sort_order=checklist.sort_order,
        created_at=checklist.created_at,
        items=[ChecklistItemOut.model_validate(item) for item in items],
    )


def _round_out(round_obj: ExpertRound) -> ExpertRoundOut:
    return ExpertRoundOut(
        id=round_obj.id,
        classification_id=round_obj.classification_id,
        round_number=round_obj.round_number,
        status=round_obj.status,
        m=round_obj.m,
        n=round_obj.n,
        kendall_w=round_obj.kendall_w,
        chi_square=round_obj.chi_square,
        p_value=round_obj.p_value,
        decision=round_obj.decision,
        closed_at=round_obj.closed_at,
        created_by_id=round_obj.created_by_id,
        created_at=round_obj.created_at,
    )


def _round_detail(db: Session, round_obj: ExpertRound) -> ExpertRoundDetailOut:
    parameters = round_parameters(db, round_obj.classification_id)
    parameter_order = {parameter.code: index for index, parameter in enumerate(parameters)}
    scores = (
        db.query(ExpertScore)
        .filter(ExpertScore.round_id == round_obj.id)
        .order_by(ExpertScore.expert_name, ExpertScore.parameter_code)
        .all()
    )
    grouped: dict[str, list[ExpertScore]] = {}
    for score in scores:
        grouped.setdefault(score.expert_name, []).append(score)
    parameter_codes = set(parameter_order)
    experts: list[ExpertRoundExpertOut] = []
    for expert_name in sorted(grouped):
        expert_scores = sorted(
            grouped[expert_name],
            key=lambda item: parameter_order.get(item.parameter_code, 10**6),
        )
        completed = parameter_codes.issubset({item.parameter_code for item in expert_scores})
        experts.append(
            ExpertRoundExpertOut(
                expert_name=expert_name,
                scores=[ExpertScoreOut.model_validate(item) for item in expert_scores],
                completed=completed,
            )
        )
    classification = _get_classification(db, round_obj.classification_id)
    settings = effective_settings(classification.project)
    base = _round_out(round_obj)
    return ExpertRoundDetailOut(
        **base.model_dump(),
        parameters=[
            {
                "code": parameter.code,
                "name": parameter.name,
                "definition": parameter.definition,
                "data_type": parameter.data_type,
                "unit": parameter.unit,
            }
            for parameter in parameters
        ],
        experts=experts,
        progress={
            "experts_total": len(experts),
            "experts_completed": sum(1 for item in experts if item.completed),
            "experts_min": int(settings.get("experts_min", 5)),
            "parameters_total": len(parameters),
        },
    )


@router.get("/projects/{project_id}/stages/1", response_model=Stage1OverviewOut)
def get_stage1_overview(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    classification_id: int | None = Query(default=None),
) -> Stage1OverviewOut:
    project, _ = get_project_access(db, project_id, user)
    classification = _project_classification(db, project, classification_id)
    overview = stage1_overview(db, project, classification)
    return Stage1OverviewOut(**overview)


@router.post(
    "/projects/{project_id}/stages/1/approve", response_model=StageProgressOut
)
def approve_stage1_route(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    classification_id: int | None = Query(default=None),
) -> StageProgressOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    classification = _project_classification(db, project, classification_id)
    if classification is None:
        raise _validation_error(["Создайте классификацию"])
    try:
        progress = approve_stage1(db, project, classification, user)
    except Stage1Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "1", "classification_id": classification.id},
    )
    db.commit()
    db.refresh(progress)
    return StageProgressOut(
        stage=progress.stage,
        status=progress.status,
        criteria=progress.criteria,
        approved_by_id=progress.approved_by_id,
        approved_at=progress.approved_at,
        updated_at=progress.updated_at,
    )


@router.get(
    "/classifications/{classification_id}/checklists", response_model=list[ChecklistOut]
)
def list_checklists(
    classification_id: int, db: DbSession, user: CurrentUser
) -> list[ChecklistOut]:
    classification, _ = _classification_access(db, classification_id, user)
    checklists = (
        db.query(Checklist)
        .filter(Checklist.classification_id == classification.id)
        .order_by(Checklist.sort_order, Checklist.id)
        .all()
    )
    return [_checklist_out(db, checklist) for checklist in checklists]


@router.post(
    "/classifications/{classification_id}/checklists",
    response_model=ChecklistOut,
    status_code=status.HTTP_201_CREATED,
)
def create_checklist(
    classification_id: int,
    payload: ChecklistCreate,
    db: DbSession,
    user: CurrentUser,
) -> ChecklistOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    errors: list[str] = []
    title = payload.title.strip()
    if not title:
        errors.append("Укажите название контрольного списка")
    elif len(title) > 255:
        errors.append("Название контрольного списка не должно превышать 255 символов")
    if not payload.items:
        errors.append("Добавьте хотя бы один пункт контрольного списка")
    parameter_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == classification.id)
        .all()
    }
    used_numbers: set[int] = set()
    prepared: list[dict] = []
    for index, item in enumerate(payload.items, start=1):
        text = item.text.strip()
        if not text:
            errors.append(f"Пункт {index}: укажите текст пункта")
        number = item.number
        if number is not None:
            if isinstance(number, bool) or not isinstance(number, int) or number <= 0:
                errors.append(f"Пункт {index}: номер пункта должен быть положительным целым числом")
                number = None
            elif number in used_numbers:
                errors.append(f"Номер пункта {number} повторяется")
            else:
                used_numbers.add(number)
        answer = item.answer.strip() if item.answer else None
        parameter_code = item.parameter_code.strip() if item.parameter_code else None
        justification = item.justification.strip() if item.justification else None
        expert = item.expert.strip() if item.expert else None
        if expert and len(expert) > 255:
            errors.append(f"Пункт {index}: имя эксперта не должно превышать 255 символов")
        answer_errors = validate_item_answer(answer, parameter_code, justification, parameter_codes)
        errors.extend(f"Пункт {index}: {message}" for message in answer_errors)
        prepared.append(
            {
                "number": number,
                "text": text,
                "answer": answer,
                "parameter_code": parameter_code if answer == "covered" else None,
                "justification": justification if answer == "not_applicable" else None,
                "expert": expert,
            }
        )
    if errors:
        raise _validation_error(errors)

    sort_order = (
        db.query(func.max(Checklist.sort_order))
        .filter(Checklist.classification_id == classification.id)
        .scalar()
        or 0
    ) + 1
    checklist = Checklist(
        classification_id=classification.id,
        project_id=classification.project_id,
        title=title,
        source=payload.source.strip(),
        sort_order=sort_order,
    )
    db.add(checklist)
    db.flush()
    next_auto = 1
    for item in prepared:
        number = item["number"]
        if number is None:
            while next_auto in used_numbers:
                next_auto += 1
            number = next_auto
            used_numbers.add(number)
        db.add(
            ChecklistItem(
                checklist_id=checklist.id,
                number=number,
                text=item["text"],
                answer=item["answer"],
                parameter_code=item["parameter_code"],
                justification=item["justification"],
                expert=item["expert"],
            )
        )
    db.flush()
    write_audit(
        db,
        entity_type="checklist",
        entity_id=str(checklist.id),
        action="create",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "classification_id": classification.id,
            "title": checklist.title,
            "items": len(prepared),
        },
    )
    db.commit()
    db.refresh(checklist)
    return _checklist_out(db, checklist)


@router.post(
    "/classifications/{classification_id}/checklists/import",
    response_model=ChecklistOut,
    status_code=status.HTTP_201_CREATED,
)
def import_checklist_route(
    classification_id: int,
    payload: dict,
    db: DbSession,
    user: CurrentUser,
) -> ChecklistOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    parameter_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == classification.id)
        .all()
    }
    prepared, errors = parse_checklist_import(payload, parameter_codes)
    if errors:
        raise _validation_error(errors)
    return create_checklist(
        classification_id,
        ChecklistCreate.model_validate(prepared),
        db,
        user,
    )


@router.get("/checklists/{checklist_id}/export")
def export_checklist_route(
    checklist_id: int, db: DbSession, user: CurrentUser
) -> JSONResponse:
    checklist, _ = _get_checklist(db, checklist_id, user)
    filename = f"checklist_{checklist.id}.json"
    return JSONResponse(
        content=export_checklist(db, checklist),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.patch("/checklists/{checklist_id}", response_model=ChecklistOut)
def update_checklist(
    checklist_id: int,
    payload: ChecklistUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ChecklistOut:
    checklist, role = _get_checklist(db, checklist_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is not None:
        title = data["title"].strip()
        if not title:
            raise _validation_error(["Укажите название контрольного списка"])
        if len(title) > 255:
            raise _validation_error(
                ["Название контрольного списка не должно превышать 255 символов"]
            )
        checklist.title = title
    if "source" in data and data["source"] is not None:
        checklist.source = data["source"].strip()
    write_audit(
        db,
        entity_type="checklist",
        entity_id=str(checklist.id),
        action="update",
        user_id=user.id,
        project_id=checklist.project_id,
        payload={"fields": sorted(data)},
    )
    db.commit()
    db.refresh(checklist)
    return _checklist_out(db, checklist)


@router.delete("/checklists/{checklist_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_checklist(checklist_id: int, db: DbSession, user: CurrentUser) -> None:
    checklist, role = _get_checklist(db, checklist_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="checklist",
        entity_id=str(checklist.id),
        action="delete",
        user_id=user.id,
        project_id=checklist.project_id,
        payload={"title": checklist.title},
    )
    db.delete(checklist)
    db.commit()


@router.post(
    "/checklists/{checklist_id}/items",
    response_model=ChecklistItemOut,
    status_code=status.HTTP_201_CREATED,
)
def create_checklist_item(
    checklist_id: int,
    payload: ChecklistItemIn,
    db: DbSession,
    user: CurrentUser,
) -> ChecklistItemOut:
    checklist, role = _get_checklist(db, checklist_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    errors: list[str] = []
    text = payload.text.strip()
    if not text:
        errors.append("Укажите текст пункта контрольного списка")

    number = payload.number
    if number is None:
        number = (
            db.query(func.max(ChecklistItem.number))
            .filter(ChecklistItem.checklist_id == checklist.id)
            .scalar()
            or 0
        ) + 1
    elif isinstance(number, bool) or not isinstance(number, int) or number <= 0:
        errors.append("Номер пункта должен быть положительным целым числом")
    else:
        duplicate = (
            db.query(ChecklistItem.id)
            .filter(ChecklistItem.checklist_id == checklist.id, ChecklistItem.number == number)
            .first()
        )
        if duplicate is not None:
            errors.append(f"Пункт с номером {number} уже существует")

    parameter_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == checklist.classification_id)
        .all()
    }
    answer = payload.answer.strip() if payload.answer else None
    parameter_code = payload.parameter_code.strip() if payload.parameter_code else None
    justification = payload.justification.strip() if payload.justification else None
    expert = payload.expert.strip() if payload.expert else None
    if expert and len(expert) > 255:
        errors.append("Имя эксперта не должно превышать 255 символов")
    errors.extend(validate_item_answer(answer, parameter_code, justification, parameter_codes))
    if errors:
        raise _validation_error(errors)

    item = ChecklistItem(
        checklist_id=checklist.id,
        number=number,
        text=text,
        answer=answer,
        parameter_code=parameter_code if answer == "covered" else None,
        justification=justification if answer == "not_applicable" else None,
        expert=expert,
    )
    db.add(item)
    db.flush()
    write_audit(
        db,
        entity_type="checklist_item",
        entity_id=str(item.id),
        action="create",
        user_id=user.id,
        project_id=checklist.project_id,
        payload={"checklist_id": checklist.id, "number": item.number},
    )
    db.commit()
    db.refresh(item)
    return ChecklistItemOut.model_validate(item)


@router.patch("/checklist-items/{item_id}", response_model=ChecklistItemOut)
def update_checklist_item(
    item_id: int,
    payload: ChecklistItemUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ChecklistItemOut:
    item, checklist, role = _get_item(db, item_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump(exclude_unset=True)
    errors: list[str] = []

    if "number" in data:
        number = data["number"]
        if isinstance(number, bool) or not isinstance(number, int) or number <= 0:
            errors.append("Номер пункта должен быть положительным целым числом")
        else:
            duplicate = (
                db.query(ChecklistItem.id)
                .filter(
                    ChecklistItem.checklist_id == checklist.id,
                    ChecklistItem.number == number,
                    ChecklistItem.id != item.id,
                )
                .first()
            )
            if duplicate is not None:
                errors.append(f"Пункт с номером {number} уже существует")
            else:
                item.number = number
    if "text" in data:
        text = data["text"].strip() if isinstance(data["text"], str) else ""
        if not text:
            errors.append("Укажите текст пункта контрольного списка")
        else:
            item.text = text

    parameter_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == checklist.classification_id)
        .all()
    }

    answer = data["answer"] if "answer" in data else item.answer
    if isinstance(answer, str):
        answer = answer.strip() or None
    if answer is not None and answer not in CHECKLIST_ANSWERS:
        errors.append("Ответ должен быть covered или not_applicable")

    parameter_code = (
        data["parameter_code"] if "parameter_code" in data else item.parameter_code
    )
    if isinstance(parameter_code, str):
        parameter_code = parameter_code.strip() or None
    if parameter_code is not None and parameter_code not in parameter_codes:
        errors.append(f"Параметр «{parameter_code}» не найден в классификации")

    justification = (
        data["justification"] if "justification" in data else item.justification
    )
    if isinstance(justification, str):
        justification = justification.strip() or None

    errors.extend(validate_item_answer(answer, parameter_code, justification, parameter_codes))
    if "expert" in data:
        expert = data["expert"]
        expert = expert.strip() if isinstance(expert, str) and expert.strip() else None
        if expert and len(expert) > 255:
            errors.append("Имя эксперта не должно превышать 255 символов")
        else:
            item.expert = expert
    if errors:
        db.rollback()
        raise _validation_error(errors)

    item.answer = answer
    item.parameter_code = parameter_code if answer == "covered" else None
    item.justification = justification if answer == "not_applicable" else None
    item.updated_at = utcnow()
    write_audit(
        db,
        entity_type="checklist_item",
        entity_id=str(item.id),
        action="update",
        user_id=user.id,
        project_id=checklist.project_id,
        payload={
            "fields": sorted(data),
            "answer": item.answer,
            "parameter_code": item.parameter_code,
        },
    )
    db.commit()
    db.refresh(item)
    return ChecklistItemOut.model_validate(item)


@router.delete("/checklist-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_checklist_item(item_id: int, db: DbSession, user: CurrentUser) -> None:
    item, checklist, role = _get_item(db, item_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="checklist_item",
        entity_id=str(item.id),
        action="delete",
        user_id=user.id,
        project_id=checklist.project_id,
        payload={"checklist_id": checklist.id, "number": item.number},
    )
    db.delete(item)
    db.commit()


@router.get(
    "/classifications/{classification_id}/hazardous-conditions",
    response_model=list[HazardousConditionOut],
)
def list_hazardous_conditions(
    classification_id: int, db: DbSession, user: CurrentUser
) -> list[HazardousConditionOut]:
    classification, _ = _classification_access(db, classification_id, user)
    records = (
        db.query(HazardousCondition)
        .filter(HazardousCondition.classification_id == classification.id)
        .order_by(HazardousCondition.number, HazardousCondition.id)
        .all()
    )
    return [HazardousConditionOut.model_validate(item) for item in records]


@router.post(
    "/classifications/{classification_id}/hazardous-conditions",
    response_model=HazardousConditionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_hazardous_condition(
    classification_id: int,
    payload: HazardousConditionCreate,
    db: DbSession,
    user: CurrentUser,
) -> HazardousConditionOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    errors: list[str] = []
    conditions, condition_errors = validate_hazardous_conditions(
        db, classification.id, payload.conditions
    )
    errors.extend(condition_errors)
    constraint_text = payload.constraint_text.strip()
    if not constraint_text:
        errors.append("Укажите ограничение опасного сочетания")
    mechanism = payload.mechanism.strip()
    justification = payload.justification.strip()
    if not mechanism and not justification:
        errors.append("Укажите обоснование (механизм) опасного сочетания")
    number = payload.number
    if number is None:
        number = (
            db.query(func.max(HazardousCondition.number))
            .filter(HazardousCondition.classification_id == classification.id)
            .scalar()
            or 0
        ) + 1
    elif isinstance(number, bool) or not isinstance(number, int) or number <= 0:
        errors.append("Номер опасного сочетания должен быть положительным целым числом")
    else:
        exists = (
            db.query(HazardousCondition.id)
            .filter(
                HazardousCondition.classification_id == classification.id,
                HazardousCondition.number == number,
            )
            .first()
        )
        if exists is not None:
            errors.append(f"Опасное сочетание с номером {number} уже существует")
    if errors:
        raise _validation_error(errors)
    record = HazardousCondition(
        classification_id=classification.id,
        number=number,
        conditions=conditions,
        constraint_text=constraint_text,
        mechanism=mechanism,
        justification=justification,
        source=payload.source.strip(),
    )
    db.add(record)
    db.flush()
    write_audit(
        db,
        entity_type="hazardous_condition",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": classification.id, "number": record.number},
    )
    db.commit()
    db.refresh(record)
    return HazardousConditionOut.model_validate(record)


@router.patch(
    "/hazardous-conditions/{hazardous_id}", response_model=HazardousConditionOut
)
def update_hazardous_condition(
    hazardous_id: int,
    payload: HazardousConditionUpdate,
    db: DbSession,
    user: CurrentUser,
) -> HazardousConditionOut:
    record, role = _get_hazardous(db, hazardous_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump(exclude_unset=True)
    errors: list[str] = []
    if "conditions" in data and data["conditions"] is not None:
        conditions, condition_errors = validate_hazardous_conditions(
            db, record.classification_id, data["conditions"]
        )
        errors.extend(condition_errors)
        if not condition_errors:
            record.conditions = conditions
    elif "conditions" in data:
        errors.append("Укажите хотя бы одно условие опасного сочетания")
    if "constraint_text" in data:
        value = data["constraint_text"]
        text = value.strip() if isinstance(value, str) else ""
        if not text:
            errors.append("Укажите ограничение опасного сочетания")
        else:
            record.constraint_text = text
    if "mechanism" in data:
        record.mechanism = data["mechanism"].strip() if isinstance(data["mechanism"], str) else ""
    if "justification" in data:
        record.justification = (
            data["justification"].strip()
            if isinstance(data["justification"], str)
            else ""
        )
    if "source" in data:
        record.source = data["source"].strip() if isinstance(data["source"], str) else ""
    if "number" in data:
        number = data["number"]
        if isinstance(number, bool) or not isinstance(number, int) or number <= 0:
            errors.append("Номер опасного сочетания должен быть положительным целым числом")
        else:
            exists = (
                db.query(HazardousCondition.id)
                .filter(
                    HazardousCondition.classification_id == record.classification_id,
                    HazardousCondition.number == number,
                    HazardousCondition.id != record.id,
                )
                .first()
            )
            if exists is not None:
                errors.append(f"Опасное сочетание с номером {number} уже существует")
            else:
                record.number = number
    if not record.mechanism and not record.justification:
        errors.append("Укажите обоснование (механизм) опасного сочетания")
    if errors:
        raise _validation_error(errors)
    record.updated_at = utcnow()
    classification = _get_classification(db, record.classification_id)
    write_audit(
        db,
        entity_type="hazardous_condition",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": record.classification_id, "fields": sorted(data)},
    )
    db.commit()
    db.refresh(record)
    return HazardousConditionOut.model_validate(record)


@router.delete(
    "/hazardous-conditions/{hazardous_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_hazardous_condition(
    hazardous_id: int, db: DbSession, user: CurrentUser
) -> None:
    record, role = _get_hazardous(db, hazardous_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    classification = _get_classification(db, record.classification_id)
    write_audit(
        db,
        entity_type="hazardous_condition",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": record.classification_id, "number": record.number},
    )
    db.delete(record)
    db.commit()


@router.get(
    "/classifications/{classification_id}/expert-rounds",
    response_model=list[ExpertRoundOut],
)
def list_expert_rounds(
    classification_id: int, db: DbSession, user: CurrentUser
) -> list[ExpertRoundOut]:
    classification, _ = _classification_access(db, classification_id, user)
    rounds = (
        db.query(ExpertRound)
        .filter(ExpertRound.classification_id == classification.id)
        .order_by(ExpertRound.round_number.desc(), ExpertRound.id.desc())
        .all()
    )
    return [_round_out(item) for item in rounds]


@router.post(
    "/classifications/{classification_id}/expert-rounds",
    response_model=ExpertRoundOut,
    status_code=status.HTTP_201_CREATED,
)
def create_expert_round(
    classification_id: int,
    db: DbSession,
    user: CurrentUser,
) -> ExpertRoundOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    parameters = round_parameters(db, classification.id)
    if len(parameters) < 5:
        raise _validation_error(["Для экспертной оценки нужно не менее 5 параметров"])
    next_number = (
        db.query(func.max(ExpertRound.round_number))
        .filter(ExpertRound.classification_id == classification.id)
        .scalar()
        or 0
    ) + 1
    round_obj = ExpertRound(
        classification_id=classification.id,
        round_number=next_number,
        status="open",
        m=0,
        n=len(parameters),
        created_by_id=user.id,
    )
    db.add(round_obj)
    db.flush()
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="create",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": classification.id, "round_number": next_number},
    )
    db.commit()
    db.refresh(round_obj)
    return _round_out(round_obj)


@router.get("/expert-rounds/{round_id}", response_model=ExpertRoundDetailOut)
def get_expert_round(round_id: int, db: DbSession, user: CurrentUser) -> ExpertRoundDetailOut:
    round_obj, _ = _get_round(db, round_id, user)
    return _round_detail(db, round_obj)


@router.post(
    "/expert-rounds/{round_id}/scores", response_model=list[ExpertScoreOut]
)
def save_expert_scores(
    round_id: int,
    payload: ExpertScoresIn,
    db: DbSession,
    user: CurrentUser,
) -> list[ExpertScoreOut]:
    round_obj, role = _get_round(db, round_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    if round_obj.status != "open":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Тур экспертной оценки закрыт",
        )
    errors: list[str] = []
    expert_name = payload.expert_name.strip()
    if not expert_name:
        errors.append("Укажите имя эксперта")
    elif len(expert_name) > 255:
        errors.append("Имя эксперта не должно превышать 255 символов")
    if not payload.scores:
        errors.append("Укажите хотя бы одну оценку")
    parameters = round_parameters(db, round_obj.classification_id)
    allowed_codes = {parameter.code for parameter in parameters}
    seen_codes: set[str] = set()
    prepared: list[tuple[str, int, str | None]] = []
    for index, item in enumerate(payload.scores, start=1):
        code = item.parameter_code.strip()
        if not code:
            errors.append(f"Оценка {index}: укажите идентификатор параметра")
        elif code not in allowed_codes:
            errors.append(f"Оценка {index}: параметр «{code}» не найден в классификации")
        elif code in seen_codes:
            errors.append(f"Оценка {index}: параметр «{code}» указан повторно")
        else:
            seen_codes.add(code)
        score = item.score
        if (
            isinstance(score, bool)
            or not isinstance(score, int)
            or score < 1
            or score > 5
        ):
            errors.append(f"Оценка {index}: оценка должна быть целым числом от 1 до 5")
        comment = item.comment.strip() if isinstance(item.comment, str) else None
        prepared.append((code, score if isinstance(score, int) else 0, comment or None))
    if errors:
        raise _validation_error(errors)

    classification = _get_classification(db, round_obj.classification_id)
    existing = {
        (score.expert_name, score.parameter_code): score
        for score in db.query(ExpertScore)
        .filter(
            ExpertScore.round_id == round_obj.id,
            ExpertScore.expert_name == expert_name,
        )
        .all()
    }
    for code, score_value, comment in prepared:
        record = existing.get((expert_name, code))
        if record is None:
            record = ExpertScore(
                round_id=round_obj.id,
                expert_name=expert_name,
                parameter_code=code,
                score=score_value,
                comment=comment,
            )
            db.add(record)
        else:
            record.score = score_value
            record.comment = comment
    db.flush()
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="score",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "round_id": round_obj.id,
            "expert_name": expert_name,
            "scores": len(prepared),
        },
    )
    db.commit()
    saved = (
        db.query(ExpertScore)
        .filter(
            ExpertScore.round_id == round_obj.id,
            ExpertScore.expert_name == expert_name,
        )
        .order_by(ExpertScore.parameter_code)
        .all()
    )
    return [ExpertScoreOut.model_validate(item) for item in saved]


@router.post("/expert-rounds/{round_id}/close", response_model=ExpertRoundCloseOut)
def close_expert_round_route(
    round_id: int, db: DbSession, user: CurrentUser
) -> ExpertRoundCloseOut:
    round_obj, role = _get_round(db, round_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    if round_obj.status != "open":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Тур экспертной оценки уже закрыт",
        )
    classification = _get_classification(db, round_obj.classification_id)
    settings = effective_settings(classification.project)
    try:
        result = close_expert_round(db, round_obj, settings)
    except Stage1Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="close",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "round_id": round_obj.id,
            "round_number": round_obj.round_number,
            "m": result["m"],
            "n": result["n"],
            "kendall_w": result["kendall_w"],
            "chi_square": result["chi_square"],
            "p_value": result["p_value"],
            "decision": result["decision"],
        },
    )
    db.commit()
    db.refresh(round_obj)
    return ExpertRoundCloseOut(**result)


@router.patch("/classifications/{classification_id}/extension-rule")
def update_extension_rule(
    classification_id: int,
    payload: ExtensionRuleIn,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    rule = payload.extension_rule.strip()
    if len(rule) > 5000:
        raise _validation_error(
            ["Правило расширения классификации не должно превышать 5000 символов"]
        )
    classification.extension_rule = rule or None
    write_audit(
        db,
        entity_type="classification",
        entity_id=str(classification.id),
        action="update_extension_rule",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": classification.id},
    )
    db.commit()
    db.refresh(classification)
    return {"extension_rule": classification.extension_rule}


__all__ = ["router"]
