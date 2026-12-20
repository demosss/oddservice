from fastapi import APIRouter, HTTPException, status
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.core.security import generate_temporary_password, hash_password
from app.db.models import User
from app.schemas.auth import UserCreateIn, UserOut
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
