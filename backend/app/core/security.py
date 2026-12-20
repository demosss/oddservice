import hashlib
import secrets

import bcrypt

_TEMPORARY_PASSWORD_LOWER = "abcdefghijkmnopqrstuvwxyz"
_TEMPORARY_PASSWORD_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_TEMPORARY_PASSWORD_DIGITS = "23456789"
_TEMPORARY_PASSWORD_SPECIAL = "!@#$%^&*()-_=+"
_TEMPORARY_PASSWORD_ALPHABET = (
    _TEMPORARY_PASSWORD_LOWER
    + _TEMPORARY_PASSWORD_UPPER
    + _TEMPORARY_PASSWORD_DIGITS
    + _TEMPORARY_PASSWORD_SPECIAL
)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def generate_temporary_password(length: int = 16) -> str:
    if length < 8:
        raise ValueError("Длина временного пароля должна быть не менее 8 символов")
    required_groups = (
        _TEMPORARY_PASSWORD_LOWER,
        _TEMPORARY_PASSWORD_UPPER,
        _TEMPORARY_PASSWORD_DIGITS,
        _TEMPORARY_PASSWORD_SPECIAL,
    )
    characters = [secrets.choice(group) for group in required_groups]
    characters.extend(secrets.choice(_TEMPORARY_PASSWORD_ALPHABET) for _ in range(length - len(characters)))
    secrets.SystemRandom().shuffle(characters)
    return "".join(characters)


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
