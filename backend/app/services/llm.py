import json
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from app.core.config import get_settings


class LlmError(RuntimeError):
    """Ошибка настройки или вызова LLM."""


@dataclass(frozen=True)
class LlmConfig:
    endpoint: str
    api_key: str
    model: str
    temperature: float
    timeout_seconds: float
    enable_thinking: bool = False


def normalize_endpoint(endpoint: str) -> str:
    value = (endpoint or "").strip().rstrip("/")
    if not value:
        return ""
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise LlmError("Endpoint должен быть корректным URL вида http://... или https://...")
    if parsed.path in ("", "/"):
        value = f"{value}/v1"
    return value


def mask_api_key(api_key: str) -> str:
    if not api_key:
        return ""
    if len(api_key) <= 4:
        return "****"
    return f"****{api_key[-4:]}"


def get_llm_config() -> LlmConfig | None:
    """Возвращает настройку LLM только из переменных окружения (.env)."""
    settings = get_settings()
    if settings.llm_endpoint and settings.llm_model:
        return LlmConfig(
            endpoint=normalize_endpoint(settings.llm_endpoint),
            api_key=settings.llm_api_key,
            model=settings.llm_model,
            temperature=float(settings.llm_temperature),
            timeout_seconds=float(settings.llm_timeout_seconds),
            enable_thinking=settings.llm_enable_thinking,
        )
    return None


def llm_status() -> dict[str, Any]:
    try:
        config = get_llm_config()
    except LlmError as exc:
        return {"configured": False, "model": "", "endpoint": "", "error": str(exc)}
    if config is None:
        return {"configured": False, "model": "", "endpoint": ""}
    return {
        "configured": True,
        "model": config.model,
        "endpoint": config.endpoint,
    }


def build_chat_model(config: LlmConfig, temperature: float | None = None) -> ChatOpenAI:
    extra_body = None
    if "qwen" in config.model.lower():
        extra_body = {
            "chat_template_kwargs": {"enable_thinking": config.enable_thinking}
        }
    return ChatOpenAI(
        model=config.model,
        base_url=config.endpoint,
        api_key=config.api_key or "not-needed",
        temperature=config.temperature if temperature is None else temperature,
        timeout=config.timeout_seconds,
        max_retries=1,
        extra_body=extra_body,
    )


def _parse_json_text(text: str) -> Any:
    raw = (text or "").strip()
    if not raw:
        raise ValueError("Пустой ответ модели")
    candidates: list[str] = []
    fence = re.search(r"```(?:json)?\s*(.*?)```", raw, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        candidates.append(fence.group(1).strip())
    candidates.append(raw)
    for start_char, end_char in (("{", "}"), ("[", "]")):
        start = raw.find(start_char)
        end = raw.rfind(end_char)
        if start != -1 and end > start:
            candidates.append(raw[start : end + 1])
    for candidate in candidates:
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            continue
    raise ValueError("Ответ модели не является корректным JSON")


def invoke_json(
    config: LlmConfig,
    system_prompt: str,
    user_prompt: str,
    schema: type[BaseModel],
    temperature: float | None = None,
    max_attempts: int = 2,
) -> BaseModel:
    """Выполняет запрос к LLM через LangChain и разбирает JSON по схеме Pydantic."""
    model = build_chat_model(config, temperature=temperature)
    schema_json = json.dumps(schema.model_json_schema(), ensure_ascii=False)
    system_text = (
        f"{system_prompt}\n\nОтвечай только корректным JSON без пояснений и без "
        f"markdown-разметки. Схема JSON:\n{schema_json}"
    )
    parser = StrOutputParser()
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "{system_text}"),
            ("user", "{user_prompt}"),
        ]
    )
    chain = prompt | model | parser
    current_user_prompt = user_prompt
    last_error: Exception | None = None
    for attempt in range(max(1, max_attempts)):
        try:
            raw = chain.invoke(
                {"system_text": system_text, "user_prompt": current_user_prompt}
            )
        except Exception as exc:
            raise LlmError(f"Не удалось обратиться к LLM: {exc}") from exc
        try:
            payload = _parse_json_text(str(raw))
            return schema.model_validate(payload)
        except Exception as exc:
            last_error = exc
            if attempt + 1 >= max(1, max_attempts):
                break
            current_user_prompt = (
                f"{user_prompt}\n\nПредыдущий ответ не прошёл проверку схемы: {exc}. "
                "Верни только корректный JSON, соответствующий схеме."
            )
    raise LlmError(
        f"LLM вернула ответ, не соответствующий ожидаемой структуре: {last_error}"
    )


def invoke_text(
    config: LlmConfig,
    prompt_text: str,
    temperature: float | None = None,
) -> str:
    """Выполняет простой текстовый запрос к LLM через LangChain."""
    model = build_chat_model(config, temperature=temperature)
    prompt = ChatPromptTemplate.from_messages([("user", "{prompt}")])
    chain = prompt | model | StrOutputParser()
    try:
        raw = chain.invoke({"prompt": prompt_text})
    except Exception as exc:
        raise LlmError(f"Не удалось обратиться к LLM: {exc}") from exc
    return str(raw).strip()


def test_llm_connection(config: LlmConfig) -> str:
    answer = invoke_text(config, "Ответь одним словом: ok", temperature=0.0)
    return answer[:200]


__all__ = [
    "LlmConfig",
    "LlmError",
    "build_chat_model",
    "get_llm_config",
    "invoke_json",
    "invoke_text",
    "llm_status",
    "mask_api_key",
    "normalize_endpoint",
    "test_llm_connection",
]
