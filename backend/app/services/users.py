import logging

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import User

logger = logging.getLogger(__name__)


def ensure_initial_admin(db: Session) -> User | None:
    if db.query(User).filter(User.global_role == "admin").first() is not None:
        return None

    settings = get_settings()
    email = settings.initial_admin_email.strip().lower()
    password = settings.initial_admin_password
    if not email or not password:
        logger.warning(
            "В базе нет администратора. Задайте INITIAL_ADMIN_EMAIL и INITIAL_ADMIN_PASSWORD "
            "для создания начальной учётной записи администратора."
        )
        return None

    if db.query(User).filter(User.email == email).first() is not None:
        logger.warning(
            "Начальный администратор не создан: пользователь с email %s уже существует.", email
        )
        return None

    full_name = settings.initial_admin_full_name.strip() or "Администратор"
    user = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password(password),
        global_role="admin",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Создана учётная запись начального администратора %s", email)
    return user
