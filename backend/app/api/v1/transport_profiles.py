from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.db.models import TransportProfile, User
from app.schemas.project import (
    TransportProfileCreate,
    TransportProfileOut,
    TransportProfileTemplateOut,
    TransportProfileUpdate,
)
from app.services.audit import write_audit
from app.services.builtin_profiles import builtin_profile_templates, find_builtin_profile
from app.services.transport_profiles import (
    ProfileValidationError,
    create_profile,
    ensure_profile_deletable,
    normalize_code,
    validate_config,
)

router = APIRouter(prefix="/transport-profiles", tags=["transport-profiles"])


def _ensure_admin(user: User) -> None:
    if user.global_role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Управлять видами транспорта может только администратор",
        )


def _get_profile(db: DbSession, profile_id: int) -> TransportProfile:
    profile = db.get(TransportProfile, profile_id)
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Профиль не найден"
        )
    return profile


@router.get("", response_model=list[TransportProfileOut])
def list_transport_profiles(db: DbSession, user: CurrentUser) -> list[TransportProfile]:
    return db.query(TransportProfile).order_by(TransportProfile.id).all()


@router.get("/templates", response_model=list[TransportProfileTemplateOut])
def list_transport_profile_templates(user: CurrentUser) -> list[dict]:
    _ensure_admin(user)
    return [
        {
            "code": item["code"],
            "name": item["name"],
            "description": item["description"],
        }
        for item in builtin_profile_templates()
    ]


@router.post("", response_model=TransportProfileOut, status_code=status.HTTP_201_CREATED)
def create_transport_profile(
    payload: TransportProfileCreate, db: DbSession, user: CurrentUser
) -> TransportProfile:
    _ensure_admin(user)
    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Укажите название профиля"
        )
    try:
        code = normalize_code(payload.code)
    except ProfileValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    if db.query(TransportProfile).filter(TransportProfile.code == code).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Профиль с таким кодом уже существует"
        )
    base = db.query(TransportProfile).filter(TransportProfile.code == payload.base_code).first()
    if base is not None:
        base_config = base.config or {}
        base_code = base.code
    else:
        template = find_builtin_profile(payload.base_code)
        if template is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Базовый профиль не найден"
            )
        base_config = template["config"]
        base_code = template["code"]
    try:
        profile = create_profile(
            db,
            name=name,
            code=code,
            description=payload.description,
            base_config=base_config,
            terms=payload.terms,
        )
    except ProfileValidationError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    write_audit(
        db,
        entity_type="transport_profile",
        entity_id=str(profile.id),
        action="create",
        user_id=user.id,
        payload={"code": profile.code, "base_code": base_code},
    )
    db.commit()
    db.refresh(profile)
    return profile


@router.patch("/{profile_id}", response_model=TransportProfileOut)
def update_transport_profile(
    profile_id: int, payload: TransportProfileUpdate, db: DbSession, user: CurrentUser
) -> TransportProfile:
    _ensure_admin(user)
    profile = _get_profile(db, profile_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("name") is not None:
        name = data["name"].strip()
        if not name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Укажите название профиля",
            )
        profile.name = name
    if data.get("description") is not None:
        profile.description = data["description"].strip()
    if data.get("config") is not None:
        try:
            profile.config = validate_config(data["config"])
        except ProfileValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
            ) from exc
    write_audit(
        db,
        entity_type="transport_profile",
        entity_id=str(profile.id),
        action="update",
        user_id=user.id,
        payload={"fields": sorted(data)},
    )
    db.commit()
    db.refresh(profile)
    return profile


@router.delete("/{profile_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transport_profile(profile_id: int, db: DbSession, user: CurrentUser) -> None:
    _ensure_admin(user)
    profile = _get_profile(db, profile_id)
    try:
        ensure_profile_deletable(db, profile)
    except ProfileValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc
    write_audit(
        db,
        entity_type="transport_profile",
        entity_id=str(profile.id),
        action="delete",
        user_id=user.id,
        payload={"code": profile.code},
    )
    db.delete(profile)
    db.commit()
