from fastapi import APIRouter, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES
from app.db.models import ExpertRound, ExpertScore, Function, User
from app.schemas.stage4 import (
    ExpertRoundCloseOut,
    ExpertRoundDetailOut,
    ExpertRoundOut,
    ExpertScoreOut,
    ExpertScoresIn,
    FunctionParameterOut,
    FunctionParametersUpdate,
)
from app.services.audit import write_audit
from app.services.stage4 import Stage4Error
from app.services.stage4_expert import (
    close_expert_round,
    create_expert_round,
    expert_round_detail,
    expert_round_out,
    function_parameters_view,
    replace_function_parameters,
    round_parameters,
)

router = APIRouter(tags=["stage4"])

EDIT_MESSAGE = "Изменять данные этапа 4 могут владелец, руководитель и аналитик"
CONTRIBUTE_MESSAGE = (
    "Экспертные оценки могут оставлять владелец, руководитель, аналитик, эксперт и рецензент"
)


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _get_function(db: Session, function_id: int, user: User) -> tuple[Function, str]:
    function = db.get(Function, function_id)
    if function is None:
        raise HTTPException(status_code=404, detail="Функция не найдена")
    _, role = get_project_access(db, function.project_id, user)
    return function, role


def _get_expert_round(db: Session, round_id: int, user: User) -> tuple[ExpertRound, str]:
    round_obj = db.get(ExpertRound, round_id)
    if round_obj is None or round_obj.function_id is None:
        raise HTTPException(status_code=404, detail="Тур экспертной оценки не найден")
    function = db.get(Function, round_obj.function_id)
    if function is None:
        raise HTTPException(status_code=404, detail="Функция не найдена")
    _, role = get_project_access(db, function.project_id, user)
    return round_obj, role


@router.get("/stage4/functions/{function_id}/parameters", response_model=list[FunctionParameterOut])
def list_function_parameters(
    function_id: int, db: DbSession, user: CurrentUser
) -> list[FunctionParameterOut]:
    function, _ = _get_function(db, function_id, user)
    return [FunctionParameterOut(**item) for item in function_parameters_view(db, function)]


@router.put("/stage4/functions/{function_id}/parameters", response_model=list[FunctionParameterOut])
def update_function_parameters(
    function_id: int,
    payload: FunctionParametersUpdate,
    db: DbSession,
    user: CurrentUser,
) -> list[FunctionParameterOut]:
    function, role = _get_function(db, function_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        result = replace_function_parameters(db, function, payload.parameter_codes)
    except Stage4Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="function",
        entity_id=str(function.id),
        action="update_parameters",
        user_id=user.id,
        project_id=function.project_id,
        payload={"parameter_codes": payload.parameter_codes},
    )
    db.commit()
    return [FunctionParameterOut(**item) for item in result]


@router.get("/stage4/functions/{function_id}/expert-rounds", response_model=list[ExpertRoundOut])
def list_function_expert_rounds(
    function_id: int, db: DbSession, user: CurrentUser
) -> list[ExpertRoundOut]:
    function, _ = _get_function(db, function_id, user)
    rounds = (
        db.query(ExpertRound)
        .filter(ExpertRound.function_id == function.id)
        .order_by(ExpertRound.round_number.desc(), ExpertRound.id.desc())
        .all()
    )
    return [ExpertRoundOut(**expert_round_out(item)) for item in rounds]


@router.post(
    "/stage4/functions/{function_id}/expert-rounds",
    response_model=ExpertRoundOut,
    status_code=status.HTTP_201_CREATED,
)
def create_function_expert_round(
    function_id: int, db: DbSession, user: CurrentUser
) -> ExpertRoundOut:
    function, role = _get_function(db, function_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        round_obj = create_expert_round(db, function, user.id)
    except Stage4Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="create",
        user_id=user.id,
        project_id=function.project_id,
        payload={"function_id": function.id, "round_number": round_obj.round_number},
    )
    db.commit()
    db.refresh(round_obj)
    return ExpertRoundOut(**expert_round_out(round_obj))


@router.get("/stage4/expert-rounds/{round_id}", response_model=ExpertRoundDetailOut)
def get_function_expert_round(
    round_id: int, db: DbSession, user: CurrentUser
) -> ExpertRoundDetailOut:
    round_obj, _ = _get_expert_round(db, round_id, user)
    return ExpertRoundDetailOut(**expert_round_detail(db, round_obj))


@router.post("/stage4/expert-rounds/{round_id}/scores", response_model=list[ExpertScoreOut])
def save_function_expert_scores(
    round_id: int,
    payload: ExpertScoresIn,
    db: DbSession,
    user: CurrentUser,
) -> list[ExpertScoreOut]:
    round_obj, role = _get_expert_round(db, round_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    if round_obj.status != "open":
        raise HTTPException(status_code=409, detail="Тур экспертной оценки закрыт")
    errors: list[str] = []
    expert_name = payload.expert_name.strip()
    if not expert_name:
        errors.append("Укажите имя эксперта")
    elif len(expert_name) > 255:
        errors.append("Имя эксперта не должно превышать 255 символов")
    if not payload.scores:
        errors.append("Укажите хотя бы одну оценку")
    allowed_codes = {parameter.code for parameter in round_parameters(db, round_obj)}
    seen_codes: set[str] = set()
    prepared: list[tuple[str, int, str | None]] = []
    for index, item in enumerate(payload.scores, start=1):
        code = item.parameter_code.strip()
        if not code:
            errors.append(f"Оценка {index}: укажите идентификатор параметра")
        elif code not in allowed_codes:
            errors.append(f"Оценка {index}: параметр «{code}» не входит в этот тур")
        elif code in seen_codes:
            errors.append(f"Оценка {index}: параметр «{code}» указан повторно")
        else:
            seen_codes.add(code)
        score = item.score
        if isinstance(score, bool) or not isinstance(score, int) or not 1 <= score <= 5:
            errors.append(f"Оценка {index}: оценка должна быть целым числом от 1 до 5")
        comment = item.comment.strip() if isinstance(item.comment, str) else None
        prepared.append((code, score if isinstance(score, int) else 0, comment or None))
    if errors:
        raise _validation_error(errors)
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
            db.add(
                ExpertScore(
                    round_id=round_obj.id,
                    expert_name=expert_name,
                    parameter_code=code,
                    score=score_value,
                    comment=comment,
                )
            )
        else:
            record.score = score_value
            record.comment = comment
    function = db.get(Function, round_obj.function_id)
    db.flush()
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="score",
        user_id=user.id,
        project_id=function.project_id,
        payload={"round_id": round_obj.id, "expert_name": expert_name, "scores": len(prepared)},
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


@router.post("/stage4/expert-rounds/{round_id}/close", response_model=ExpertRoundCloseOut)
def close_function_expert_round(
    round_id: int, db: DbSession, user: CurrentUser
) -> ExpertRoundCloseOut:
    round_obj, role = _get_expert_round(db, round_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, CONTRIBUTE_MESSAGE)
    if round_obj.status != "open":
        raise HTTPException(status_code=409, detail="Тур экспертной оценки уже закрыт")
    try:
        result = close_expert_round(db, round_obj)
    except Stage4Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    function = db.get(Function, round_obj.function_id)
    write_audit(
        db,
        entity_type="expert_round",
        entity_id=str(round_obj.id),
        action="close",
        user_id=user.id,
        project_id=function.project_id,
        payload={
            "round_id": round_obj.id,
            "function_id": function.id,
            "round_number": round_obj.round_number,
            "decision": result["decision"],
        },
    )
    db.commit()
    return ExpertRoundCloseOut(**result)


__all__ = ["router"]
