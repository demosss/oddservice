from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Определение ОЭП/ПУЭ"
    api_prefix: str = "/api/v1"
    database_url: str = "sqlite:///./data/app.db"
    frontend_origin: str = "http://localhost:5173"
    session_cookie_name: str = "oep_session"
    session_ttl_hours: int = 168
    session_cookie_secure: bool = False
    llm_endpoint: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    llm_temperature: float = 0.0
    llm_enable_thinking: bool = False
    llm_timeout_seconds: float = 120.0
    llm_chunk_chars: int = 12000
    llm_chunk_overlap: int = 500
    document_storage_dir: str = "./data/uploads/documents"
    document_max_size_mb: int = 50
    docling_do_ocr: bool = False
    celery_broker_url: str = "amqp://guest:guest@localhost:5672//"
    celery_task_always_eager: bool = False
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: str = "starttls"
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_timeout_seconds: float = 10.0
    initial_admin_email: str = ""
    initial_admin_password: str = ""
    initial_admin_full_name: str = "Администратор"
    seed_on_startup: bool = False

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
