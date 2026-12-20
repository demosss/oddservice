import smtplib
from email.message import EmailMessage

from app.core.config import Settings, get_settings


class EmailDeliveryError(RuntimeError):
    pass


def _login_url(frontend_origin: str) -> str:
    return f"{frontend_origin.rstrip('/')}/login"


def _registration_body(*, full_name: str, email: str, temporary_password: str, login_url: str) -> str:
    return (
        f"Здравствуйте, {full_name}!\n\n"
        "Для вас создана учётная запись в приложении «Определение ОЭП/ПУЭ».\n\n"
        f"Имя: {full_name}\n"
        f"Email для входа: {email}\n"
        f"Временный пароль: {temporary_password}\n\n"
        f"Войдите в приложение: {login_url}\n"
        "После входа пароль можно изменить в меню пользователя.\n"
    )


def build_registration_email(
    *, to: str, full_name: str, temporary_password: str
) -> EmailMessage:
    settings = get_settings()
    message = EmailMessage()
    message["Subject"] = "Регистрация в приложении «Определение ОЭП/ПУЭ»"
    message["From"] = settings.smtp_from
    message["To"] = to
    message.set_content(
        _registration_body(
            full_name=full_name,
            email=to,
            temporary_password=temporary_password,
            login_url=_login_url(settings.frontend_origin),
        )
    )
    return message


def _authenticate(server: smtplib.SMTP, settings: Settings) -> None:
    if settings.smtp_username:
        server.login(settings.smtp_username, settings.smtp_password)


def _deliver(message: EmailMessage, settings: Settings) -> None:
    mode = settings.smtp_security.strip().lower()
    if mode == "ssl":
        with smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout_seconds
        ) as server:
            _authenticate(server, settings)
            server.send_message(message)
    elif mode == "starttls":
        with smtplib.SMTP(
            settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout_seconds
        ) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            _authenticate(server, settings)
            server.send_message(message)
    elif mode == "none":
        with smtplib.SMTP(
            settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout_seconds
        ) as server:
            _authenticate(server, settings)
            server.send_message(message)
    else:
        raise EmailDeliveryError("Недопустимый режим SMTP_SECURITY. Допустимы starttls, ssl и none.")


def send_registration_email(*, to: str, full_name: str, temporary_password: str) -> None:
    settings = get_settings()
    if not settings.smtp_host.strip() or not settings.smtp_from.strip():
        raise EmailDeliveryError("Отправка почты не настроена. Задайте SMTP_HOST и SMTP_FROM.")
    message = build_registration_email(
        to=to,
        full_name=full_name,
        temporary_password=temporary_password,
    )
    try:
        _deliver(message, settings)
    except EmailDeliveryError:
        raise
    except (OSError, smtplib.SMTPException) as exc:
        raise EmailDeliveryError("Не удалось подключиться к почтовому серверу и отправить письмо.") from exc
