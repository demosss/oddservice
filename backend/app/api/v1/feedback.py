from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES
from app.db.models import Classification, StageFeedback, User
from app.schemas.classification import ParameterOut
from app.schemas.feedback import (
    ClassificationDiffOut,
    EnrichIn,
    EnrichOut,
    FeedbackCreate,
    FeedbackOut,
    FeedbackUpdate,
)
from app.services.audit import write_audit
from app.services.classification import (
    ClassificationError,
    VersionNotFoundError,
    compare_versions,
    enrich_classification,
    resolve_feedback,
)

router = APIRouter(tags=["feedback"])


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text
    )


def _get_classification(db: Session, classification_id: int) -> Classification:
    classification = db.get(Classification, classification_id)
    if classification is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Классификация не найдена"
        )
    return classification


def _get_feedback(db: Session, feedback_id: int) -> StageFeedback:
    feedback = db.get(StageFeedback, feedback_id)
    if feedback is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Обратная связь не найдена"
        )
    return feedback


def _user_names(db: Session, user_ids: set[int]) -> dict[int, str]:
    if not user_ids:
        return {}
    return {
        row.id: row.full_name
        for row in db.query(User).filter(User.id.in_(user_ids)).all()
    }


def _feedback_out(feedback: StageFeedback, users: dict[int, str]) -> FeedbackOut:
    return FeedbackOut(
        id=feedback.id,
        project_id=feedback.project_id,
        from_stage=feedback.from_stage,
        to_stage=feedback.to_stage,
        reason=feedback.reason,
        entity_type=feedback.entity_type,
        entity_id=feedback.entity_id,
        status=feedback.status,
        created_by_id=feedback.created_by_id,
        created_by_name=users.get(feedback.created_by_id),
        created_at=feedback.created_at,
        resolved_at=feedback.resolved_at,
        resolved_by_id=feedback.resolved_by_id,
        resolved_by_name=users.get(feedback.resolved_by_id)
        if feedback.resolved_by_id
        else None,
    )


@router.post(
    "/classifications/{classification_id}/enrich",
    response_model=EnrichOut,
    status_code=status.HTTP_201_CREATED,
)
def enrich_classification_route(
    classification_id: int,
    payload: EnrichIn,
    db: DbSession,
    user: CurrentUser,
) -> EnrichOut:
    classification = _get_classification(db, classification_id)
    _, role = get_project_access(db, classification.project_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Добавлять параметры могут владелец, руководитель и аналитик",
    )
    feedback_data = (
        {"to_stage": payload.feedback_to_stage}
        if payload.feedback_to_stage is not None
        else None
    )
    try:
        parameter, feedback = enrich_classification(
            db,
            classification,
            user,
            parameter_data=payload.parameter.model_dump(),
            origin_stage=payload.origin_stage,
            origin_ref=payload.origin_ref,
            reason=payload.reason,
            feedback=feedback_data,
        )
    except ClassificationError as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc

    db.commit()
    db.refresh(parameter)
    if feedback is not None:
        db.refresh(feedback)
    users = _user_names(
        db,
        {item for item in (user.id, feedback.created_by_id if feedback else None) if item},
    )
    return EnrichOut(
        parameter=ParameterOut.model_validate(parameter),
        feedback=_feedback_out(feedback, users) if feedback is not None else None,
        classification_status=classification.status,
    )


@router.get(
    "/classifications/{classification_id}/diff",
    response_model=ClassificationDiffOut,
)
def diff_classification_route(
    classification_id: int,
    db: DbSession,
    user: CurrentUser,
    from_version: str = Query(..., alias="from", min_length=1),
    to_version: str = Query("current", alias="to", min_length=1),
) -> ClassificationDiffOut:
    classification = _get_classification(db, classification_id)
    get_project_access(db, classification.project_id, user)
    try:
        result = compare_versions(db, classification, from_version, to_version)
    except VersionNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    return ClassificationDiffOut(**result)


@router.get(
    "/projects/{project_id}/feedback", response_model=list[FeedbackOut]
)
def list_feedback(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    status_filter: str | None = Query(default=None, alias="status"),
) -> list[FeedbackOut]:
    get_project_access(db, project_id, user)
    if status_filter is not None and status_filter not in ("open", "closed"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Статус обратной связи должен быть open или closed",
        )
    query = db.query(StageFeedback).filter(StageFeedback.project_id == project_id)
    if status_filter is not None:
        query = query.filter(StageFeedback.status == status_filter)
    records = query.order_by(
        StageFeedback.created_at.desc(), StageFeedback.id.desc()
    ).all()
    user_ids: set[int] = set()
    for item in records:
        user_ids.add(item.created_by_id)
        if item.resolved_by_id:
            user_ids.add(item.resolved_by_id)
    users = _user_names(db, user_ids)
    return [_feedback_out(item, users) for item in records]


@router.post(
    "/projects/{project_id}/feedback",
    response_model=FeedbackOut,
    status_code=status.HTTP_201_CREATED,
)
def create_feedback_route(
    project_id: int,
    payload: FeedbackCreate,
    db: DbSession,
    user: CurrentUser,
) -> FeedbackOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(
        role,
        CONTRIBUTE_ROLES,
        "Создавать обратную связь могут владелец, руководитель, аналитик, эксперт и рецензент",
    )
    feedback = StageFeedback(
        project_id=project.id,
        from_stage=payload.from_stage,
        to_stage=payload.to_stage,
        reason=payload.reason,
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        status="open",
        created_by_id=user.id,
    )
    db.add(feedback)
    db.flush()
    write_audit(
        db,
        entity_type="stage_feedback",
        entity_id=str(feedback.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "from_stage": feedback.from_stage,
            "to_stage": feedback.to_stage,
            "entity_type": feedback.entity_type,
            "entity_id": feedback.entity_id,
        },
    )
    db.commit()
    db.refresh(feedback)
    users = _user_names(db, {user.id})
    return _feedback_out(feedback, users)


@router.patch("/feedback/{feedback_id}", response_model=FeedbackOut)
def update_feedback_route(
    feedback_id: int,
    payload: FeedbackUpdate,
    db: DbSession,
    user: CurrentUser,
) -> FeedbackOut:
    feedback = _get_feedback(db, feedback_id)
    _, role = get_project_access(db, feedback.project_id, user)
    if role not in EDIT_ROLES and feedback.created_by_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Закрывать обратную связь могут владелец, руководитель, аналитик "
                "или автор"
            ),
        )
    resolve_feedback(db, feedback, user)
    write_audit(
        db,
        entity_type="stage_feedback",
        entity_id=str(feedback.id),
        action="close",
        user_id=user.id,
        project_id=feedback.project_id,
        payload={"status": payload.status},
    )
    db.commit()
    db.refresh(feedback)
    user_ids = {feedback.created_by_id}
    if feedback.resolved_by_id:
        user_ids.add(feedback.resolved_by_id)
    users = _user_names(db, user_ids)
    return _feedback_out(feedback, users)
