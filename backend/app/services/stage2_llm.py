from dataclasses import replace
from datetime import date, datetime
from typing import Any, TypedDict

from langchain_text_splitters import RecursiveCharacterTextSplitter
from langgraph.graph import END, START, StateGraph
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.base import utcnow
from app.db.models import (
    DocumentAnalysisRun,
    DoubleCodingEntry,
    NormativeDocument,
    NormativeGap,
    NormativeGroup,
    NormativeRequirement,
    NormativeStatement,
)
from app.db.session import SessionLocal
from app.services.document_blocks import DocumentBlock, ParsedDocument, parsed_document_from_text
from app.services.document_parser import DocumentParseError
from app.services.document_processing import ensure_extracted_document
from app.services.llm import LlmError, get_llm_config, invoke_json
from app.services.stage2 import next_requirement_code, validate_requirement
from app.services.stage2_llm_schemas import (
    CodingBatch,
    DocumentMetadataDraft,
    GapBatch,
    RequirementDraft,
    RequirementExtraction,
    StatementBatch,
)
from app.services.stage2_statements import (
    active_parameters,
    complete_requirement,
    next_gap_code,
    next_statement_code,
    validate_gap,
    validate_statement,
)

STEPS = ("metadata", "requirements", "double_coding", "statements", "gaps")
DEFAULT_OPTIONS = {step: True for step in STEPS}
REQUIREMENT_BATCH_SIZE = 12
STATEMENT_BATCH_SIZE = 8
GAP_BATCH_SIZE = 12
MAX_METADATA_TEXT_CHARS = 30000
MAX_STATEMENT_TEXT_CHARS = 3000

METADATA_SYSTEM_PROMPT = """Ты эксперт по нормативным документам автономного транспорта.
По тексту документа определи реквизиты для формы 2.1 корпуса нормативных документов.
Уровень иерархии:
1 – международные конвенции и кодексы;
2 – федеральные законы и кодексы;
3 – правила эксплуатации, утверждённые органом власти;
4 – правила классификационных обществ;
5 – местные правила;
6 – акты об экспериментальных правовых режимах.
Поля:
- title – официальное наименование документа;
- hierarchy_level – целое от 1 до 6;
- publisher – издатель или утвердивший орган;
- edition – редакция, год или номер;
- effective_date – дата вступления в силу в формате YYYY-MM-DD или null;
- provisions_total – общее число положений (пунктов, статей) документа;
- provisions_declarative – число декларативных положений (определения, цели, декларации, не порождающие требований);
- inclusion_reason – краткая причина включения документа в корпус;
- for_harmonization – нужно ли учитывать документ для гармонизации.
Не придумывай отсутствующие в тексте сведения. Если значение не указано, используй пустую строку, null или 0."""

REQUIREMENTS_SYSTEM_PROMPT = """Ты эксперт по нормативным ограничениям автономного транспорта.
Извлеки из текста фрагмента нормативного документа элементарные требования в нормальной форме
«модальность – адресат – действие – условие – источник» по форме 2.2.
Правила:
- каждое действие и каждого адресата оформляй отдельным требованием;
- конструкцию «X или Y» записывай как одно условие, «кроме E» – как исключение в условии;
- определения, цели и декларации не выделяй как требования;
- в source_point указывай пункт, статью или раздел источника;
- в source_block указывай идентификатор block_... того блока, из которого взято требование;
  если пункт в тексте не обозначен, используй страницу и раздел из метаданных блока, не выдумывай номер;
- condition_text – словесное условие через параметры, операторы и пороги, если оно есть;
- action – требуется ли действие или ограничение;
- modality – модальность нормы (например, «должен», «запрещается», «допускается только»).
Категории применимости:
А – применяется и препятствует автономной эксплуатации (потенциальный нормативный пробел);
Б – применяется, не препятствует, изменений не требует;
В – применяется, но требует интерпретации для автоматики;
Г – не применяется в данной конфигурации (обязательно заполни category_d_basis: другой класс или тип,
деятельность вне эксплуатации, адресат отсутствует без создания препятствия, иная юрисдикция).
Типы требований:
condition – условие, ограничивающее эксплуатацию (утверждение ОЭП);
function – обязательное действие автоматики или человека (укажи function_agent: автоматика, оператор или экипаж);
organization – организационное требование (заполни org_details: presence, qualification, procedures,
documents, responsibility – присутствие, квалификация, процедуры, документы, ответственность).
В candidate_attributes укажи коды или названия параметров, упомянутых в требовании.
Извлекай только требования, реально присутствующие в тексте фрагмента."""

CODING_SYSTEM_PROMPT = """Ты кодировщик требований нормативных документов автономного транспорта.
Присвой каждому требованию категорию применимости по единым правилам:
А – применяется и препятствует автономной эксплуатации, нужен пробел или допущение;
Б – применяется, не препятствует, изменений не требует; действие уже выполняется автоматикой;
В – применяется, но требует экспертной интерпретации для автоматики;
Г – не применяется в данной конфигурации (другой класс или тип, деятельность вне эксплуатации,
адресат отсутствует без препятствия, иная юрисдикция).
При сомнении выбирай более строгую категорию: А строже В, В строже Б.
Для каждого переданного requirement_code верни ровно одну категорию в items."""

CODING_SYSTEM_PROMPT_SECOND = """Ты второй независимый кодировщик требований нормативных документов автономного транспорта.
Применяй те же письменные правила категорий:
А – применяется и препятствует автономной эксплуатации;
Б – применяется, не препятствует, изменений не требует;
В – применяется, но требует интерпретации для автоматики;
Г – не применяется в данной конфигурации.
Не пытайся угадать решение другого кодировщика. Оценивай каждое требование самостоятельно по его тексту.
Для каждого переданного requirement_code верни ровно одну категорию в items."""

STATEMENTS_SYSTEM_PROMPT = """Ты эксперт по формированию нормативных утверждений ОЭП (форма 2.3).
Для каждого требования-условия категории Б или В сформируй утверждение ОЭП.
Правила перевода:
- запрет при X даёт отвергающее утверждение NOT X (statement_kind = rejecting);
- разрешение только при X даёт принимающее утверждение X (statement_kind = accepting);
- утверждение выражает условие через параметры классификации проекта.
Формат ConditionExpression (JSON):
- сравнение: {"type":"comparison","parameter_code":"КодПараметра","operator":">=","value":500};
  допустимые операторы: >=, <=, >, <, =, !=, in, not_in;
  для in и not_in value – массив значений;
- логика: {"type":"logical","op":"and","args":[...]} или op = "or";
- отрицание: {"type":"not","arg":{...}};
- булево значение: {"type":"truthy","parameter_code":"КодБулевогоПараметра"}.
Используй только коды параметров из предоставленного каталога классификации.
Если подходящего параметра нет, не выдумывай код – пропусти это требование.
Порог, не являющийся параметром классификации, запиши в implicit_thresholds с полями name,
meaning и stage (этап обоснования, обычно 5 или 10); в выражении используй числовое значение порога.
modes – список режимов из НУ, КУ, ОА, ПА, допустимых в области действия утверждения.
scope_functions – список названий функций области действия.
boundary_class – жёсткая, оценочная или плановая.
Для каждого переданного requirement_code верни утверждение или пропусти требование."""

GAPS_SYSTEM_PROMPT = """Ты эксперт по нормативным пробелам и допущениям (форма 2.5).
Для каждого переданного требования зафиксируй нормативный пробел и допущение.
Поля:
- requirement_code;
- obstacle – суть препятствия для автономной эксплуатации;
- assumption – допущение (обязательно для решения assumption);
- impact – влияние на ЦОЭ, функции и режимы;
- decision – одно из: replacement (эквивалентная замена), mode_restriction (ограничение режима),
  exclusion_from_tod (исключение из ЦОЭ), assumption (допущение до изменения нормы);
- proposal – предложение по изменению нормы;
- tod_exclusions – список исключаемых условий ЦОЭ′. Для любого решения, кроме replacement,
  обязательно укажи хотя бы одно условие (строку или объект ConditionExpression).
Выбирай наименее ограничительное решение, которое снимает препятствие.
Для каждого переданного requirement_code верни запись о пробеле."""


class Stage2AnalysisState(TypedDict, total=False):
    run_id: int
    project_id: int
    document_id: int
    options: dict[str, bool]
    text: str
    parsed_document: ParsedDocument
    warnings: list[str]
    counts: dict[str, int]


def _clean_text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _normalize_options(options: dict | None) -> dict[str, bool]:
    source = options or {}
    return {step: bool(source.get(step, True)) for step in STEPS}


def _parse_date(value: Any) -> date | None:
    text = _clean_text(value)
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%Y.%m.%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def _normalize_category(value: Any, default: str = "Б") -> str:
    text = _clean_text(value).upper()
    mapping = {"A": "А", "B": "Б", "V": "В", "G": "Г"}
    text = mapping.get(text, text)
    return text if text in ("А", "Б", "В", "Г") else default


def _normalize_requirement_type(value: Any) -> str:
    text = _clean_text(value).lower()
    aliases = {
        "условие": "condition",
        "функция": "function",
        "организация": "organization",
        "организационное": "organization",
    }
    text = aliases.get(text, text)
    return text if text in ("condition", "function", "organization") else "condition"


def _normalize_string_list(value: Any) -> list[str]:
    if isinstance(value, str):
        items = [value]
    elif isinstance(value, list):
        items = value
    else:
        return []
    result: list[str] = []
    for item in items:
        text = _clean_text(item)
        if text and text not in result:
            result.append(text)
    return result


def _normalize_org_details(value: Any) -> dict[str, str] | None:
    if not isinstance(value, dict):
        return None
    allowed = ("presence", "qualification", "procedures", "documents", "responsibility")
    result: dict[str, str] = {}
    for key in allowed:
        text = _clean_text(value.get(key))
        if text:
            result[key] = text
    if not result:
        for key, item in value.items():
            text = _clean_text(item)
            if text:
                result[str(key)] = text
    return result or None


def _normalize_thresholds(value: Any) -> list[dict[str, str]]:
    if not isinstance(value, list):
        return []
    result: list[dict[str, str]] = []
    for item in value:
        if not isinstance(item, dict):
            continue
        name = _clean_text(item.get("name"))
        meaning = _clean_text(item.get("meaning"))
        raw_stage = item.get("stage")
        if isinstance(raw_stage, int) and not isinstance(raw_stage, bool):
            stage = str(raw_stage)
        else:
            stage = _clean_text(raw_stage)
        if name or meaning or stage:
            result.append({"name": name, "meaning": meaning, "stage": stage or "5"})
    return result


def _split_document(document: ParsedDocument) -> list[list[DocumentBlock]]:
    settings = get_settings()
    max_chars = max(1000, int(settings.llm_chunk_chars))
    overlap = min(max(0, int(settings.llm_chunk_overlap)), max_chars - 1)
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=max_chars,
        chunk_overlap=overlap,
        separators=["\n\n", "\n", ". ", "; ", " ", ""],
    )
    groups: list[list[DocumentBlock]] = []
    current: list[DocumentBlock] = []
    current_size = 0
    for block in document.blocks:
        block_size = len(block.render())
        if block_size > max_chars:
            if current:
                groups.append(current)
                current = []
                current_size = 0
            parts = splitter.split_text(block.text) or [block.text]
            for index, part in enumerate(parts, start=1):
                groups.append(
                    [
                        replace(
                            block,
                            block_id=f"{block.block_id}_part_{index}",
                            text=part,
                            table=None,
                        )
                    ]
                )
            continue
        if current and current_size + block_size + 2 > max_chars:
            groups.append(current)
            current = []
            current_size = 0
        current.append(block)
        current_size += block_size + 2
    if current:
        groups.append(current)
    return groups


def _enabled_steps(run: DocumentAnalysisRun) -> list[str]:
    return [step for step in STEPS if run.options.get(step, True)]


def _progress_snapshot(
    run: DocumentAnalysisRun, progress: dict[str, Any]
) -> dict[str, Any]:
    enabled = _enabled_steps(run)
    completed = [
        step
        for step in enabled
        if step in set(progress.get("completed_steps", []))
    ]
    current_item = max(0, int(progress.get("current_item", 0) or 0))
    total_items = max(0, int(progress.get("total_items", 0) or 0))
    current_item = min(current_item, total_items) if total_items else 0
    completed_units = float(len(completed))
    if (
        run.current_step in enabled
        and run.current_step not in completed
        and total_items > 0
    ):
        completed_units += current_item / total_items
    percent = round(100 * completed_units / len(enabled)) if enabled else 100
    percent = 100 if run.status == "completed" else min(99, percent)
    return {
        "percent": percent,
        "enabled_steps": enabled,
        "completed_steps": completed,
        "current_item": current_item,
        "total_items": total_items,
    }


def _set_progress(
    db: Session,
    run_id: int,
    step: str,
    message: str,
    current_item: int = 0,
    total_items: int = 0,
) -> None:
    run = db.get(DocumentAnalysisRun, run_id)
    if run is None:
        return
    run.status = "running"
    run.current_step = step
    run.progress_message = message
    run.updated_at = utcnow()
    result = dict(run.result or {})
    progress = dict(result.get("progress", {}))
    progress.update({"current_item": current_item, "total_items": total_items})
    run.result = {**result, "progress": _progress_snapshot(run, progress)}
    document = db.get(NormativeDocument, run.document_id)
    if document is not None:
        document.analysis_status = "running"
        document.analysis_message = message
    db.commit()


def _complete_step(db: Session, run: DocumentAnalysisRun, step: str) -> None:
    result = dict(run.result or {})
    progress = dict(result.get("progress", {}))
    completed = set(progress.get("completed_steps", []))
    completed.add(step)
    progress["completed_steps"] = [
        item for item in _enabled_steps(run) if item in completed
    ]
    progress["current_item"] = int(progress.get("total_items", 0) or 0)
    run.result = {**result, "progress": _progress_snapshot(run, progress)}
    run.updated_at = utcnow()
    db.commit()


def _node_with_progress(step, node):
    def tracked(state: Stage2AnalysisState) -> dict[str, Any]:
        result = node(state)
        with SessionLocal() as db:
            run = db.get(DocumentAnalysisRun, int(state["run_id"]))
            if run is not None:
                _complete_step(db, run, step)
        return result

    return tracked


def _project_context(db: Session, project_id: int) -> str:
    group = db.query(NormativeGroup).filter(NormativeGroup.project_id == project_id).first()
    if group is None:
        return "Нормативная группа проекта не заполнена."
    modes = ", ".join(group.allowed_modes or []) or "не указаны"
    return (
        "Контекст проекта. "
        f"Вид транспорта: {group.transport_kind or 'не указан'}. "
        f"Класс: {group.class_code or 'не указан'}. "
        f"Тип: {group.vehicle_type or 'не указан'}. "
        f"Назначение: {group.purpose or 'не указано'}. "
        f"Район: {group.area or 'не указан'}. "
        f"Допустимые режимы: {modes}. "
        f"Экипаж: {group.crew_info or 'не указан'}. "
        f"Роль центра управления: {group.control_center_role or 'не указана'}."
    )


def _document_context(document: NormativeDocument) -> str:
    return (
        "Реквизиты документа. "
        f"Наименование: {document.title or 'не указано'}. "
        f"Издатель: {document.publisher or 'не указан'}. "
        f"Редакция: {document.edition or 'не указана'}. "
        f"Дата вступления в силу: {document.effective_date.isoformat() if document.effective_date else 'не указана'}. "
        f"Уровень иерархии: {document.hierarchy_level}."
    )


def _metadata_user_prompt(
    document: NormativeDocument,
    text: str,
    parsed_document: ParsedDocument | None = None,
) -> str:
    excerpt = text[:MAX_METADATA_TEXT_CHARS]
    if parsed_document is not None and len(text) > MAX_METADATA_TEXT_CHARS:
        headings = "\n".join(
            block.text
            for block in parsed_document.blocks
            if block.kind in ("title", "heading")
        )[:5000]
        excerpt = (
            f"Заголовки документа:\n{headings}\n\n"
            f"Начало документа:\n{text[:20000]}\n\n"
            f"Концовка документа:\n{text[-5000:]}"
        )
    return (
        "Определи реквизиты документа по приведённому тексту.\n\n"
        f"Файл: {document.source_file_name or document.title or 'без имени'}.\n"
        f"Текущие реквизиты: {_document_context(document)}\n\n"
        f"Текст документа:\n{excerpt}"
    )


def _prepare_requirement_draft(
    draft: RequirementDraft,
    document: NormativeDocument,
    run_id: int,
    blocks: dict[str, DocumentBlock] | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    warnings: list[str] = []
    raw_category = _clean_text(draft.category)
    category = _normalize_category(raw_category)
    if raw_category and category != raw_category.upper():
        warnings.append(
            f"Требование из {draft.source_point or 'без пункта'}: категория «{raw_category}» заменена на «{category}»"
        )
    requirement_type = _normalize_requirement_type(draft.requirement_type)
    action = _clean_text(draft.action)
    condition_text = _clean_text(draft.condition_text)
    if requirement_type == "condition" and not action and not condition_text:
        warnings.append(
            f"Требование из {draft.source_point or 'без пункта'} пропущено: не указаны действие и условие"
        )
        return None, warnings
    category_d_basis = _clean_text(draft.category_d_basis) or None
    if category == "Г" and not category_d_basis:
        warnings.append(
            f"Требование из {draft.source_point or 'без пункта'} пропущено: для категории Г не указано основание"
        )
        return None, warnings
    function_agent = _clean_text(draft.function_agent) or None
    org_details = _normalize_org_details(draft.org_details)
    processing_result = "new"
    if requirement_type == "function" and function_agent:
        processing_result = "function_created"
    elif requirement_type == "organization" and org_details:
        processing_result = "organization_created"

    block_map = blocks or {}
    source_block = block_map.get(_clean_text(draft.source_block))
    if source_block is None and len(block_map) == 1:
        source_block = next(iter(block_map.values()))
    source_point = _clean_text(draft.source_point)
    details: dict[str, Any] = {"source": "llm", "llm_run_id": run_id}
    if source_block is not None:
        details["source_block"] = source_block.block_id
        if source_block.source_ref:
            details["source_ref"] = source_block.source_ref
        if source_block.page is not None:
            details["source_page"] = source_block.page
            if not source_point:
                source_point = f"стр. {source_block.page}"
        if source_block.heading_path:
            details["source_heading_path"] = source_block.heading_path
        if source_block.bbox:
            details["source_bbox"] = source_block.bbox
    data = {
        "source_edition": document.edition or "",
        "source_point": source_point,
        "modality": _clean_text(draft.modality),
        "addressee": _clean_text(draft.addressee),
        "action": action,
        "condition_text": condition_text,
        "condition_expression": None,
        "category": category,
        "requirement_type": requirement_type,
        "category_d_basis": category_d_basis,
        "processing_result": processing_result,
        "function_agent": function_agent,
        "org_details": org_details,
        "candidate_attributes": _normalize_string_list(draft.candidate_attributes),
        "details": details,
        "notes": _clean_text(draft.notes),
    }
    return data, warnings


def _requirement_key(source_point: str, action: str, condition_text: str, addressee: str) -> tuple[str, str, str, str]:
    return (
        " ".join(source_point.lower().split()),
        " ".join(action.lower().split()),
        " ".join(condition_text.lower().split()),
        " ".join(addressee.lower().split()),
    )


def metadata_node(state: Stage2AnalysisState) -> dict[str, Any]:
    run_id = int(state["run_id"])
    warnings = list(state.get("warnings", []))
    counts = dict(state.get("counts", {}))
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return {"warnings": warnings, "counts": counts}
        document = db.get(NormativeDocument, run.document_id)
        if document is None:
            raise LlmError("Документ анализа не найден")
        config = get_llm_config()
        if config is None:
            raise LlmError("LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env")
        _set_progress(db, run_id, "metadata", "Определение реквизитов документа...")
        try:
            metadata = invoke_json(
                config,
                METADATA_SYSTEM_PROMPT,
                _metadata_user_prompt(
                    document, state.get("text", ""), state.get("parsed_document")
                ),
                DocumentMetadataDraft,
            )
        except Exception as exc:
            warnings.append(f"Реквизиты документа не определены: {exc}")
            counts["metadata"] = 0
            return {"warnings": warnings, "counts": counts}
        assert isinstance(metadata, DocumentMetadataDraft)
        title = _clean_text(metadata.title)
        if title:
            document.title = title
        if 1 <= int(metadata.hierarchy_level) <= 6:
            document.hierarchy_level = int(metadata.hierarchy_level)
        else:
            warnings.append(
                f"Уровень иерархии {metadata.hierarchy_level} вне диапазона 1–6, оставлен {document.hierarchy_level}"
            )
        document.publisher = _clean_text(metadata.publisher)
        document.edition = _clean_text(metadata.edition)
        parsed_date = _parse_date(metadata.effective_date)
        if _clean_text(metadata.effective_date) and parsed_date is None:
            warnings.append(f"Не удалось разобрать дату вступления в силу: {metadata.effective_date}")
        document.effective_date = parsed_date
        total = max(0, int(metadata.provisions_total or 0))
        declarative = max(0, int(metadata.provisions_declarative or 0))
        if declarative > total:
            declarative = total
            warnings.append("Число декларативных положений ограничено общим числом положений")
        document.provisions_total = total
        document.provisions_declarative = declarative
        if _clean_text(metadata.inclusion_reason):
            document.inclusion_reason = _clean_text(metadata.inclusion_reason)
        document.for_harmonization = bool(metadata.for_harmonization)
        document.updated_at = utcnow()
        db.commit()
        counts["metadata"] = 1
        return {"warnings": warnings, "counts": counts}


def requirements_node(state: Stage2AnalysisState) -> dict[str, Any]:
    run_id = int(state["run_id"])
    warnings = list(state.get("warnings", []))
    counts = dict(state.get("counts", {}))
    text = state.get("text", "")
    parsed_document = state.get("parsed_document") or parsed_document_from_text(text)
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return {"warnings": warnings, "counts": counts}
        document = db.get(NormativeDocument, run.document_id)
        if document is None:
            raise LlmError("Документ анализа не найден")
        config = get_llm_config()
        if config is None:
            raise LlmError("LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env")
        groups = _split_document(parsed_document)
        if not groups:
            warnings.append("Текст документа пуст, требования не выделены")
            counts["requirements"] = 0
            return {"warnings": warnings, "counts": counts}
        existing = (
            db.query(NormativeRequirement)
            .filter(
                NormativeRequirement.project_id == run.project_id,
                NormativeRequirement.document_id == document.id,
            )
            .all()
        )
        seen = {
            _requirement_key(item.source_point, item.action, item.condition_text, item.addressee)
            for item in existing
        }
        created = 0
        for index, group in enumerate(groups, start=1):
            _set_progress(
                db,
                run_id,
                "requirements",
                f"Выделение требований: группа {index} из {len(groups)}...",
                current_item=index - 1,
                total_items=len(groups),
            )
            group_text = "\n\n".join(block.render() for block in group)
            user_prompt = (
                f"{_project_context(db, run.project_id)}\n\n"
                f"{_document_context(document)}\n\n"
                f"Группа {index} из {len(groups)}. Ниже логические блоки документа с метаданными источника. "
                f"Извлеки элементарные требования:\n\n{group_text}"
            )
            try:
                extraction = invoke_json(
                    config, REQUIREMENTS_SYSTEM_PROMPT, user_prompt, RequirementExtraction
                )
            except Exception as exc:
                warnings.append(f"Группа {index}: требования не выделены: {exc}")
                continue
            assert isinstance(extraction, RequirementExtraction)
            block_map = {block.block_id: block for block in group}
            for draft in extraction.requirements:
                data, draft_warnings = _prepare_requirement_draft(
                    draft, document, run_id, blocks=block_map
                )
                warnings.extend(draft_warnings)
                if data is None:
                    continue
                key = _requirement_key(
                    data["source_point"],
                    data["action"],
                    data["condition_text"],
                    data["addressee"],
                )
                if key in seen:
                    continue
                data["code"] = next_requirement_code(db, run.project_id)
                data["document_id"] = document.id
                errors = validate_requirement(db, run.project_id, data)
                if errors:
                    warnings.append(
                        f"Требование из {data['source_point'] or 'без пункта'} пропущено: "
                        + ". ".join(errors)
                    )
                    continue
                requirement = NormativeRequirement(project_id=run.project_id, **data)
                db.add(requirement)
                db.flush()
                seen.add(key)
                created += 1
        db.commit()
        counts["requirements"] = created
        return {"warnings": warnings, "counts": counts}


def _requirements_for_coding(db: Session, run: DocumentAnalysisRun) -> list[NormativeRequirement]:
    existing_ids = {
        row[0]
        for row in db.query(DoubleCodingEntry.requirement_id)
        .filter(DoubleCodingEntry.project_id == run.project_id)
        .all()
    }
    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == run.project_id)
        .order_by(NormativeRequirement.code)
        .all()
    )
    document_requirements = [
        item for item in requirements if item.document_id == run.document_id
    ]
    return [item for item in document_requirements if item.id not in existing_ids]


def _coding_user_prompt(
    db: Session, project_id: int, requirements: list[NormativeRequirement]
) -> str:
    lines = [
        _project_context(db, project_id),
        "Оцени каждое требование и верни для каждого requirement_code одну категорию:",
    ]
    for requirement in requirements:
        lines.append(
            f"- requirement_code: {requirement.code}; "
            f"тип: {requirement.requirement_type}; "
            f"модальность: {requirement.modality or 'не указана'}; "
            f"адресат: {requirement.addressee or 'не указан'}; "
            f"действие: {requirement.action or 'не указано'}; "
            f"условие: {requirement.condition_text or 'не указано'}; "
            f"источник: {requirement.source_point or 'не указан'}."
        )
    return "\n".join(lines)


def double_coding_node(state: Stage2AnalysisState) -> dict[str, Any]:
    run_id = int(state["run_id"])
    warnings = list(state.get("warnings", []))
    counts = dict(state.get("counts", {}))
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return {"warnings": warnings, "counts": counts}
        config = get_llm_config()
        if config is None:
            raise LlmError("LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env")
        requirements = _requirements_for_coding(db, run)
        if not requirements:
            counts["double_coding"] = 0
            return {"warnings": warnings, "counts": counts}
        created = 0
        total_batches = (len(requirements) + REQUIREMENT_BATCH_SIZE - 1) // REQUIREMENT_BATCH_SIZE
        for index in range(0, len(requirements), REQUIREMENT_BATCH_SIZE):
            batch_number = index // REQUIREMENT_BATCH_SIZE + 1
            batch = requirements[index : index + REQUIREMENT_BATCH_SIZE]
            _set_progress(
                db,
                run_id,
                "double_coding",
                f"Двойное кодирование: пакет {batch_number} из {total_batches}...",
                current_item=batch_number - 1,
                total_items=total_batches,
            )
            prompt = _coding_user_prompt(db, run.project_id, batch)
            try:
                first = invoke_json(config, CODING_SYSTEM_PROMPT, prompt, CodingBatch)
                second = invoke_json(
                    config, CODING_SYSTEM_PROMPT_SECOND, prompt, CodingBatch, temperature=0.0
                )
            except Exception as exc:
                warnings.append(f"Пакет кодирования {batch_number}: кодирование не выполнено: {exc}")
                continue
            assert isinstance(first, CodingBatch) and isinstance(second, CodingBatch)
            map_first = {
                _clean_text(item.requirement_code): _normalize_category(item.category)
                for item in first.items
                if _clean_text(item.requirement_code)
            }
            map_second = {
                _clean_text(item.requirement_code): _normalize_category(item.category)
                for item in second.items
                if _clean_text(item.requirement_code)
            }
            for requirement in batch:
                code = requirement.code
                coder1 = map_first.get(code)
                coder2 = map_second.get(code)
                if coder1 is None or coder2 is None:
                    warnings.append(f"Кодирование {code}: не все кодировщики вернули категорию")
                    continue
                entry = DoubleCodingEntry(
                    project_id=run.project_id,
                    requirement_id=requirement.id,
                    coder1_category=coder1,
                    coder2_category=coder2,
                    match=coder1 == coder2,
                    comment=f"Автоматическое двойное кодирование LLM (запуск {run_id})",
                )
                db.add(entry)
                created += 1
            db.commit()
        counts["double_coding"] = created
        return {"warnings": warnings, "counts": counts}


def _parameters_catalog(parameters: dict[str, Any]) -> str:
    lines: list[str] = []
    for code in sorted(parameters):
        parameter = parameters[code]
        if parameter.data_type == "layer":
            continue
        domain = parameter.value_domain if isinstance(parameter.value_domain, dict) else {}
        lines.append(
            f"- {parameter.code}: {parameter.name}; тип {parameter.data_type}; "
            f"единица {parameter.unit or 'нет'}; область значений {domain}."
        )
    return "\n".join(lines) if lines else "Каталог параметров пуст."


def _statement_candidates(db: Session, run: DocumentAnalysisRun) -> list[NormativeRequirement]:
    statement_requirement_ids = {
        row[0]
        for row in db.query(NormativeStatement.requirement_id)
        .filter(
            NormativeStatement.project_id == run.project_id,
            NormativeStatement.requirement_id.is_not(None),
        )
        .all()
    }
    requirements = (
        db.query(NormativeRequirement)
        .filter(
            NormativeRequirement.project_id == run.project_id,
            NormativeRequirement.document_id == run.document_id,
            NormativeRequirement.requirement_type == "condition",
            NormativeRequirement.category.in_(("Б", "В")),
            NormativeRequirement.processing_result != "no_constraint",
        )
        .order_by(NormativeRequirement.code)
        .all()
    )
    return [item for item in requirements if item.id not in statement_requirement_ids]


def _statements_user_prompt(
    db: Session,
    project_id: int,
    document: NormativeDocument,
    parameters: dict[str, Any],
    requirements: list[NormativeRequirement],
) -> str:
    lines = [
        _project_context(db, project_id),
        _document_context(document),
        "Каталог параметров классификации (используй только эти коды):",
        _parameters_catalog(parameters),
        "Требования-условия для перевода в утверждения ОЭП:",
    ]
    for requirement in requirements:
        lines.append(
            f"- requirement_code: {requirement.code}; "
            f"категория: {requirement.category}; "
            f"модальность: {requirement.modality or 'не указана'}; "
            f"адресат: {requirement.addressee or 'не указан'}; "
            f"действие: {requirement.action or 'не указано'}; "
            f"условие: {requirement.condition_text or 'не указано'}; "
            f"источник: {requirement.source_point or 'не указан'}."
        )
    return "\n".join(lines)


def statements_node(state: Stage2AnalysisState) -> dict[str, Any]:
    run_id = int(state["run_id"])
    warnings = list(state.get("warnings", []))
    counts = dict(state.get("counts", {}))
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return {"warnings": warnings, "counts": counts}
        document = db.get(NormativeDocument, run.document_id)
        if document is None:
            raise LlmError("Документ анализа не найден")
        config = get_llm_config()
        if config is None:
            raise LlmError("LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env")
        parameters = active_parameters(db, run.project_id)
        if not parameters:
            warnings.append(
                "В классификации проекта нет параметров: утверждения ОЭП автоматически не созданы"
            )
            counts["statements"] = 0
            return {"warnings": warnings, "counts": counts}
        candidates = _statement_candidates(db, run)
        if not candidates:
            counts["statements"] = 0
            return {"warnings": warnings, "counts": counts}
        created = 0
        total_batches = (len(candidates) + STATEMENT_BATCH_SIZE - 1) // STATEMENT_BATCH_SIZE
        for index in range(0, len(candidates), STATEMENT_BATCH_SIZE):
            batch_number = index // STATEMENT_BATCH_SIZE + 1
            batch = candidates[index : index + STATEMENT_BATCH_SIZE]
            _set_progress(
                db,
                run_id,
                "statements",
                f"Утверждения ОЭП: пакет {batch_number} из {total_batches}...",
                current_item=batch_number - 1,
                total_items=total_batches,
            )
            prompt = _statements_user_prompt(
                db, run.project_id, document, parameters, batch
            )
            try:
                result = invoke_json(config, STATEMENTS_SYSTEM_PROMPT, prompt, StatementBatch)
            except Exception as exc:
                warnings.append(
                    f"Пакет утверждений {batch_number}: утверждения не сформированы: {exc}"
                )
                continue
            assert isinstance(result, StatementBatch)
            by_code = {item.code: item for item in batch}
            for draft in result.statements:
                requirement = by_code.get(_clean_text(draft.requirement_code))
                if requirement is None:
                    warnings.append(
                        f"Утверждение пропущено: требование {draft.requirement_code} не найдено среди переданных"
                    )
                    continue
                data = {
                    "code": next_statement_code(db, run.project_id),
                    "requirement_id": requirement.id,
                    "expression": draft.expression,
                    "modes": list(draft.modes or []),
                    "scope_functions": list(draft.scope_functions or []),
                    "scope_phases": [],
                    "boundary_class": _clean_text(draft.boundary_class) or "жёсткая",
                    "implicit_thresholds": _normalize_thresholds(
                        [item.model_dump() for item in draft.implicit_thresholds]
                    ),
                    "statement_kind": _clean_text(draft.statement_kind) or "accepting",
                    "notes": _clean_text(draft.notes),
                }
                normalized, errors = validate_statement(
                    db, run.project_id, data, parameters=parameters
                )
                if errors:
                    warnings.append(
                        f"Утверждение для {requirement.code} не создано: " + ". ".join(errors)
                    )
                    continue
                statement = NormativeStatement(project_id=run.project_id, **normalized)
                db.add(statement)
                db.flush()
                complete_requirement(db, requirement, "statement_created")
                created += 1
            db.commit()
        counts["statements"] = created
        return {"warnings": warnings, "counts": counts}


def _gap_candidates(db: Session, run: DocumentAnalysisRun) -> list[NormativeRequirement]:
    gap_requirement_ids = {
        row[0]
        for row in db.query(NormativeGap.requirement_id)
        .filter(
            NormativeGap.project_id == run.project_id,
            NormativeGap.requirement_id.is_not(None),
        )
        .all()
    }
    requirements = (
        db.query(NormativeRequirement)
        .filter(
            NormativeRequirement.project_id == run.project_id,
            NormativeRequirement.document_id == run.document_id,
            NormativeRequirement.category.in_(("А", "В")),
        )
        .order_by(NormativeRequirement.code)
        .all()
    )
    return [
        item
        for item in requirements
        if item.id not in gap_requirement_ids
        and (item.category == "А" or item.requirement_type == "condition")
    ]


def _gaps_user_prompt(
    db: Session, project_id: int, document: NormativeDocument, requirements: list[NormativeRequirement]
) -> str:
    lines = [
        _project_context(db, project_id),
        _document_context(document),
        "Требования, по которым нужны пробелы и допущения:",
    ]
    for requirement in requirements:
        lines.append(
            f"- requirement_code: {requirement.code}; "
            f"категория: {requirement.category}; "
            f"тип: {requirement.requirement_type}; "
            f"модальность: {requirement.modality or 'не указана'}; "
            f"адресат: {requirement.addressee or 'не указан'}; "
            f"действие: {requirement.action or 'не указано'}; "
            f"условие: {requirement.condition_text or 'не указано'}; "
            f"основание категории: {requirement.category_d_basis or 'нет'}; "
            f"источник: {requirement.source_point or 'не указан'}."
        )
    return "\n".join(lines)


def gaps_node(state: Stage2AnalysisState) -> dict[str, Any]:
    run_id = int(state["run_id"])
    warnings = list(state.get("warnings", []))
    counts = dict(state.get("counts", {}))
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return {"warnings": warnings, "counts": counts}
        document = db.get(NormativeDocument, run.document_id)
        if document is None:
            raise LlmError("Документ анализа не найден")
        config = get_llm_config()
        if config is None:
            raise LlmError("LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env")
        candidates = _gap_candidates(db, run)
        if not candidates:
            counts["gaps"] = 0
            return {"warnings": warnings, "counts": counts}
        created = 0
        total_batches = (len(candidates) + GAP_BATCH_SIZE - 1) // GAP_BATCH_SIZE
        for index in range(0, len(candidates), GAP_BATCH_SIZE):
            batch_number = index // GAP_BATCH_SIZE + 1
            batch = candidates[index : index + GAP_BATCH_SIZE]
            _set_progress(
                db,
                run_id,
                "gaps",
                f"Пробелы и допущения: пакет {batch_number} из {total_batches}...",
                current_item=batch_number - 1,
                total_items=total_batches,
            )
            prompt = _gaps_user_prompt(db, run.project_id, document, batch)
            try:
                result = invoke_json(config, GAPS_SYSTEM_PROMPT, prompt, GapBatch)
            except Exception as exc:
                warnings.append(
                    f"Пакет пробелов {batch_number}: записи не сформированы: {exc}"
                )
                continue
            assert isinstance(result, GapBatch)
            by_code = {item.code: item for item in batch}
            for draft in result.gaps:
                requirement = by_code.get(_clean_text(draft.requirement_code))
                if requirement is None:
                    warnings.append(
                        f"Пробел пропущен: требование {draft.requirement_code} не найдено среди переданных"
                    )
                    continue
                data = {
                    "code": next_gap_code(db, run.project_id),
                    "requirement_id": requirement.id,
                    "obstacle": _clean_text(draft.obstacle),
                    "assumption": _clean_text(draft.assumption),
                    "assumption_agreed": False,
                    "impact": _clean_text(draft.impact),
                    "decision": _clean_text(draft.decision) or "assumption",
                    "proposal": _clean_text(draft.proposal),
                    "tod_exclusions": list(draft.tod_exclusions or []),
                    "status": "open",
                }
                normalized, errors = validate_gap(db, run.project_id, data)
                if errors:
                    warnings.append(
                        f"Пробел для {requirement.code} не создан: " + ". ".join(errors)
                    )
                    continue
                gap = NormativeGap(project_id=run.project_id, **normalized)
                db.add(gap)
                db.flush()
                created += 1
            db.commit()
        counts["gaps"] = created
        return {"warnings": warnings, "counts": counts}


def _next_step(options: dict[str, bool], current: str | None) -> str:
    if current is None:
        start_index = 0
    else:
        start_index = STEPS.index(current) + 1
    for step in STEPS[start_index:]:
        if options.get(step, True):
            return step
    return END


def build_stage2_analysis_graph():
    """Собирает граф LangGraph автоматического анализа документа этапа 2."""
    graph = StateGraph(Stage2AnalysisState)
    graph.add_node("metadata", _node_with_progress("metadata", metadata_node))
    graph.add_node("requirements", _node_with_progress("requirements", requirements_node))
    graph.add_node("double_coding", _node_with_progress("double_coding", double_coding_node))
    graph.add_node("statements", _node_with_progress("statements", statements_node))
    graph.add_node("gaps", _node_with_progress("gaps", gaps_node))
    routes = {step: step for step in STEPS}
    routes[END] = END
    graph.add_conditional_edges(
        START,
        lambda state: _next_step(_normalize_options(state.get("options")), None),
        routes,
    )
    for step in STEPS:
        graph.add_conditional_edges(
            step,
            lambda state, current=step: _next_step(
                _normalize_options(state.get("options")), current
            ),
            routes,
        )
    return graph.compile()


def _fail_run(
    db: Session,
    run: DocumentAnalysisRun,
    document: NormativeDocument | None,
    message: str,
) -> None:
    text = (message or "Неизвестная ошибка")[:4000]
    now = utcnow()
    run.status = "failed"
    run.current_step = "failed"
    run.progress_message = "Ошибка автоматического анализа"
    run.error = text
    run.finished_at = now
    run.updated_at = now
    if document is not None:
        document.analysis_status = "failed"
        document.analysis_message = text[:2000]
    db.commit()


def run_stage2_analysis(run_id: int) -> None:
    """Выполняет граф автоматического анализа в фоне."""
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return
        document = db.get(NormativeDocument, run.document_id)
        now = utcnow()
        run.status = "running"
        run.started_at = now
        run.updated_at = now
        run.current_step = "processing"
        run.progress_message = "Подготовка текста документа..."
        run.result = {"progress": _progress_snapshot(run, {})}
        if document is not None:
            document.analysis_status = "running"
            document.analysis_message = "Подготовка текста документа..."
            document.processing_status = "running"
            document.processing_message = "Извлечение текста документа..."
            document.updated_at = now
        db.commit()
        try:
            if document is None:
                raise LlmError("Документ анализа не найден")
            if not document.source_file_path:
                document.processing_status = "failed"
                document.processing_message = "К документу не прикреплён файл"
                document.updated_at = utcnow()
                db.commit()
                raise LlmError("К документу не прикреплён файл")
            parsed_document = ensure_extracted_document(db, document)
            db.commit()
            config = get_llm_config()
            if config is None:
                raise LlmError(
                    "LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env"
                )
            initial_state: Stage2AnalysisState = {
                "run_id": run_id,
                "project_id": run.project_id,
                "document_id": run.document_id,
                "options": _normalize_options(run.options),
                "text": parsed_document.text,
                "parsed_document": parsed_document,
                "warnings": [],
                "counts": {},
            }
        except DocumentParseError as exc:
            if document is not None:
                document.processing_status = "failed"
                document.processing_message = str(exc)[:2000]
                document.updated_at = utcnow()
                db.commit()
            _fail_run(db, run, document, str(exc))
            return
        except LlmError as exc:
            _fail_run(db, run, document, str(exc))
            return
        except Exception as exc:
            _fail_run(db, run, document, f"Внутренняя ошибка анализа: {exc}")
            return

    try:
        graph = build_stage2_analysis_graph()
        final_state = graph.invoke(initial_state)
    except Exception as exc:
        with SessionLocal() as db:
            run = db.get(DocumentAnalysisRun, run_id)
            if run is None:
                return
            document = db.get(NormativeDocument, run.document_id)
            _fail_run(db, run, document, str(exc))
        return

    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return
        document = db.get(NormativeDocument, run.document_id)
        now = utcnow()
        run.status = "completed"
        run.current_step = "completed"
        run.progress_message = "Автоматический анализ завершён"
        run.result = {
            "counts": final_state.get("counts", {}),
            "warnings": final_state.get("warnings", []),
            "progress": _progress_snapshot(
                run, {"completed_steps": _enabled_steps(run)}
            ),
        }
        run.error = ""
        run.finished_at = now
        run.updated_at = now
        warnings = final_state.get("warnings", [])
        if document is not None:
            document.analysis_status = "completed"
            counts = final_state.get("counts", {})
            document.analysis_message = (
                "Анализ завершён. "
                f"Требований: {counts.get('requirements', 0)}. "
                f"Кодирования: {counts.get('double_coding', 0)}. "
                f"Утверждений: {counts.get('statements', 0)}. "
                f"Пробелов: {counts.get('gaps', 0)}. "
                f"Предупреждений: {len(warnings)}."
            )
            document.analyzed_at = now
        db.commit()



def fail_stage2_analysis(
    run_id: int, message: str, processing_error: str | None = None
) -> None:
    """Помечает запуск анализа и документ как завершившиеся ошибкой."""
    with SessionLocal() as db:
        run = db.get(DocumentAnalysisRun, run_id)
        if run is None:
            return
        document = db.get(NormativeDocument, run.document_id)
        if (
            document is not None
            and processing_error
            and document.processing_status in ("pending", "running")
        ):
            document.processing_status = "failed"
            document.processing_message = processing_error[:2000]
            document.updated_at = utcnow()
        _fail_run(db, run, document, message)


__all__ = [
    "DEFAULT_OPTIONS",
    "STEPS",
    "Stage2AnalysisState",
    "build_stage2_analysis_graph",
    "fail_stage2_analysis",
    "run_stage2_analysis",
]
