from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.roles import MANAGE_ROLES
from app.core.security import hash_session_token
from app.db.base import utcnow
from app.db.models import Project, ProjectMember, User, UserSession
from app.db.session import SessionLocal


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DbSession = Annotated[Session, Depends(get_db)]


def get_current_user(request: Request, db: DbSession) -> User:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Требуется аутентификация")
    session = (
        db.query(UserSession).filter(UserSession.token_hash == hash_session_token(token)).first()
    )
    if session is None or session.expires_at <= utcnow() or not session.user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Сессия недействительна или истекла"
        )
    return session.user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_project_access(db: Session, project_id: int, user: User) -> tuple[Project, str]:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Проект не найден")
    if user.global_role == "admin":
        return project, "owner"
    member = (
        db.query(ProjectMember)
        .filter(ProjectMember.project_id == project_id, ProjectMember.user_id == user.id)
        .first()
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Нет доступа к проекту")
    return project, member.role


def ensure_role(role: str, allowed: tuple[str, ...], message: str = "Недостаточно прав") -> None:
    if role not in allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=message)


__all__ = [
    "CurrentUser",
    "DbSession",
    "MANAGE_ROLES",
    "ensure_role",
    "get_current_user",
    "get_db",
    "get_project_access",
]
