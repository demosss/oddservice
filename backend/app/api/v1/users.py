from fastapi import APIRouter, HTTPException, status
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.core.security import generate_temporary_password, hash_password
from app.db.models import Project, User, UserSession
from app.schemas.auth import UserCreateIn, UserOut, UserUpdateIn
from app.services.audit import write_audit
from app.services.email import EmailDeliveryError, send_registration_email

router = APIRouter(prefix="/users", tags=["users"])


def _ensure_admin(user: User) -> None:
    if user.global_role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Управлять пользователями может только администратор",
        )


@router.get("", response_model=list[UserOut])
def list_users(db: DbSession, user: CurrentUser) -> list[User]:
    _ensure_admin(user)
    return db.query(User).order_by(User.id).all()


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreateIn, db: DbSession, user: CurrentUser) -> User:
    _ensure_admin(user)
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже зарегистрирован",
        )

    temporary_password = generate_temporary_password()
    created = User(
        email=email,
        full_name=payload.full_name,
        password_hash=hash_password(temporary_password),
        global_role="user",
    )
    db.add(created)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже зарегистрирован",
        ) from None

    try:
        send_registration_email(
            to=email,
            full_name=created.full_name,
            temporary_password=temporary_password,
        )
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Не удалось отправить регистрационные данные на указанную почту. Пользователь не создан. {exc}",
        ) from exc

    write_audit(
        db,
        entity_type="user",
        entity_id=str(created.id),
        action="create",
        user_id=user.id,
        payload={"email": created.email, "full_name": created.full_name},
    )
    db.commit()
    db.refresh(created)
    return created


def _get_user(db: DbSession, user_id: int) -> User:
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден")
    return target


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int, payload: UserUpdateIn, db: DbSession, user: CurrentUser
) -> User:
    _ensure_admin(user)
    target = _get_user(db, user_id)
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    if changes.get("is_active") is False and target.id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нельзя деактивировать собственную учётную запись",
        )
    if not changes:
        return target

    if "full_name" in changes:
        target.full_name = changes["full_name"]
    if "is_active" in changes:
        target.is_active = changes["is_active"]
    if changes.get("is_active") is False:
        db.query(UserSession).filter(UserSession.user_id == target.id).delete(
            synchronize_session=False
        )
    write_audit(
        db,
        entity_type="user",
        entity_id=str(target.id),
        action="update",
        user_id=user.id,
        payload=changes,
    )
    db.commit()
    db.refresh(target)
    return target


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, db: DbSession, user: CurrentUser) -> None:
    _ensure_admin(user)
    target = _get_user(db, user_id)
    if target.id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нельзя удалить собственную учётную запись",
        )
    owned_project = db.query(Project).filter(Project.owner_id == target.id).first()
    if owned_project is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Нельзя удалить владельца проекта. Сначала передайте проект другому "
                "пользователю или деактивируйте учётную запись."
            ),
        )

    db.query(UserSession).filter(UserSession.user_id == target.id).delete(
        synchronize_session=False
    )
    write_audit(
        db,
        entity_type="user",
        entity_id=str(target.id),
        action="delete",
        user_id=user.id,
        payload={"email": target.email, "full_name": target.full_name},
    )
    db.delete(target)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Нельзя удалить пользователя, с которым связаны данные проектов. "
                "Деактивируйте учётную запись."
            ),
        ) from None
