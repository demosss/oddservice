import copy
import re
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import Classification, Project, TransportProfile

CODE_PATTERN = re.compile(r"^[a-z][a-z0-9_]{1,49}$")
TERM_VALUE_MAX_LENGTH = 200


class ProfileValidationError(ValueError):
    """Ошибка проверки данных профиля вида транспорта."""


def normalize_code(code: str) -> str:
    """Проверяет и нормализует код профиля."""
    value = code.strip()
    if not CODE_PATTERN.match(value):
        raise ProfileValidationError(
            "Код должен начинаться со строчной латинской буквы и содержать только строчные "
            "латинские буквы, цифры и подчёркивание (от 2 до 50 символов)"
        )
    return value


def validate_terms(terms: Any) -> dict[str, str]:
    """Проверяет словарь терминов: ключи и значения должны быть непустыми строками."""
    if not isinstance(terms, dict):
        raise ProfileValidationError("Термины должны быть объектом JSON")
    normalized: dict[str, str] = {}
    for key, value in terms.items():
        if not isinstance(key, str) or not key.strip():
            raise ProfileValidationError("Ключ термина должен быть непустой строкой")
        if not isinstance(value, str):
            raise ProfileValidationError(f"Значение термина «{key}» должно быть строкой")
        if len(value) > TERM_VALUE_MAX_LENGTH:
            raise ProfileValidationError(
                f"Значение термина «{key}» не должно превышать {TERM_VALUE_MAX_LENGTH} символов"
            )
        normalized[key] = value
    return normalized


def validate_config(config: Any) -> dict:
    """Проверяет конфигурацию профиля как объект JSON и валидирует блок терминов."""
    if not isinstance(config, dict):
        raise ProfileValidationError("Конфигурация профиля должна быть объектом JSON")
    normalized = copy.deepcopy(config)
    if "terms" in normalized:
        normalized["terms"] = validate_terms(normalized["terms"])
    return normalized


def create_profile(
    db: Session,
    *,
    name: str,
    code: str,
    description: str,
    base_config: dict,
    terms: dict | None,
) -> TransportProfile:
    """Создаёт профиль вида транспорта на основе конфигурации базового шаблона."""
    normalized_code = normalize_code(code)
    config = copy.deepcopy(base_config or {})
    if terms is not None:
        config["terms"] = {**(config.get("terms") or {}), **validate_terms(terms)}
    profile = TransportProfile(
        code=normalized_code,
        name=name.strip(),
        description=description.strip(),
        is_builtin=False,
        config=config,
    )
    db.add(profile)
    db.flush()
    return profile


def ensure_profile_deletable(db: Session, profile: TransportProfile) -> None:
    """Проверяет, что профиль не используется проектами или классификациями."""
    used = db.query(Project.id).filter(Project.transport_profile_id == profile.id).first()
    if used is not None:
        raise ProfileValidationError(
            "Нельзя удалить вид транспорта: он используется хотя бы одним проектом"
        )
    used_by_classification = (
        db.query(Classification.id)
        .filter(Classification.transport_profile_id == profile.id)
        .first()
    )
    if used_by_classification is not None:
        raise ProfileValidationError(
            "Нельзя удалить вид транспорта: он используется классификацией"
        )
