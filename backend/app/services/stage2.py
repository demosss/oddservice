import math
import re
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.models import (
    DoubleCodingEntry,
    NormativeDocument,
    NormativeRequirement,
    Project,
)
from app.services.project_settings import merge_settings
from app.services.stats import cohen_kappa

REQUIREMENT_CATEGORIES = ("А", "Б", "В", "Г")
REQUIREMENT_TYPES = ("condition", "function", "organization")
PROCESSING_RESULTS = (
    "new",
    "statement_created",
    "no_constraint",
    "parameter_added",
    "function_created",
    "organization_created",
)
TRANSLATED_RESULTS = ("statement_created", "no_constraint", "parameter_added")
TRANSLATED_CATEGORIES = ("Б", "В")
CODE_PATTERN = re.compile(r"^Тр-(\d{3,})$")
CODE_PREFIX = "Тр-"

SAMPLE_MIN = 40
SAMPLE_SHARE = 0.05
CATEGORY_SAMPLE_MIN = 5


class Stage2Error(ValueError):
    """Ошибка проверки данных этапа 2."""

    def __init__(self, errors: list[str]):
        self.errors = [error for error in errors if error]
        super().__init__("; ".join(self.errors))

    def error_text(self) -> str:
        text = ". ".join(error.rstrip(".") for error in self.errors)
        if text and not text.endswith("."):
            text += "."
        return text


def effective_settings(project: Project | None) -> dict[str, Any]:
    """Возвращает эффективные параметры процедур проекта."""
    if project is None:
        return {}
    profile = project.transport_profile
    config = profile.config if profile is not None else {}
    return merge_settings(config, project.settings)


def next_requirement_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код требования вида Тр-NNN."""
    codes = (
        db.query(NormativeRequirement.code)
        .filter(NormativeRequirement.project_id == project_id)
        .all()
    )
    max_number = 0
    for (code,) in codes:
        match = CODE_PATTERN.match(code or "")
        if match:
            max_number = max(max_number, int(match.group(1)))
    return f"{CODE_PREFIX}{max_number + 1:03d}"


def normalize_string(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def normalize_string_list(value: Any, field_label: str) -> tuple[list[str], list[str]]:
    """Нормализует список строк, возвращает значение и ошибки."""
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], [f"Поле «{field_label}» должно быть массивом строк"]
    cleaned: list[str] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        text = item.strip() if isinstance(item, str) else ""
        if not text:
            errors.append(f"Поле «{field_label}»: элемент {index} должен быть непустой строкой")
        else:
            cleaned.append(text)
    return cleaned, errors


def validate_document(data: dict, document_id: int | None = None) -> list[str]:
    """Проверяет данные документа корпуса."""
    errors: list[str] = []
    title = data.get("title")
    title = title.strip() if isinstance(title, str) else ""
    if not title:
        errors.append("Укажите наименование документа")

    hierarchy_level = data.get("hierarchy_level", 1)
    if (
        isinstance(hierarchy_level, bool)
        or not isinstance(hierarchy_level, int)
        or hierarchy_level < 1
        or hierarchy_level > 6
    ):
        errors.append("Уровень иерархии документа должен быть целым числом от 1 до 6")

    provisions_total = data.get("provisions_total", 0)
    provisions_declarative = data.get("provisions_declarative", 0)
    total_ok = (
        not isinstance(provisions_total, bool)
        and isinstance(provisions_total, int)
        and provisions_total >= 0
    )
    declarative_ok = (
        not isinstance(provisions_declarative, bool)
        and isinstance(provisions_declarative, int)
        and provisions_declarative >= 0
    )
    if not total_ok:
        errors.append("Число положений документа должно быть неотрицательным целым числом")
    if not declarative_ok:
        errors.append("Число декларативных положений должно быть неотрицательным целым числом")
    if total_ok and declarative_ok and provisions_declarative > provisions_total:
        errors.append("Число декларативных положений не может превышать общее число положений")

    number = data.get("number")
    if number is None:
        if document_id is not None:
            errors.append("Номер документа должен быть положительным целым числом")
    elif isinstance(number, bool) or not isinstance(number, int) or number <= 0:
        errors.append("Номер документа должен быть положительным целым числом")
    return errors


def validate_requirement(
    db: Session,
    project_id: int,
    data: dict,
    requirement_id: int | None = None,
) -> list[str]:
    """Проверяет данные требования реестра этапа 2."""
    errors: list[str] = []

    category = data.get("category")
    if category not in REQUIREMENT_CATEGORIES:
        errors.append("Категория требования должна быть А, Б, В или Г")

    requirement_type = data.get("requirement_type")
    if requirement_type not in REQUIREMENT_TYPES:
        errors.append("Тип требования должен быть condition, function или organization")

    category_d_basis = data.get("category_d_basis")
    category_d_basis = (
        category_d_basis.strip() if isinstance(category_d_basis, str) else ""
    )
    if category == "Г" and not category_d_basis:
        errors.append("Для категории Г укажите основание неприменимости")

    action = data.get("action")
    action = action.strip() if isinstance(action, str) else ""
    condition_text = data.get("condition_text")
    condition_text = condition_text.strip() if isinstance(condition_text, str) else ""
    if requirement_type == "condition" and not action and not condition_text:
        errors.append("Для требования типа «условие» укажите действие или условие")

    code = data.get("code")
    code = code.strip() if isinstance(code, str) else ""
    if not code:
        if requirement_id is not None:
            errors.append("Укажите код требования")
    elif not CODE_PATTERN.match(code):
        errors.append("Код требования должен иметь формат Тр-001")
    else:
        query = db.query(NormativeRequirement).filter(
            NormativeRequirement.project_id == project_id,
            NormativeRequirement.code == code,
        )
        if requirement_id is not None:
            query = query.filter(NormativeRequirement.id != requirement_id)
        if query.first() is not None:
            errors.append(f"Требование с кодом «{code}» уже существует")

    document_id = data.get("document_id")
    if document_id is not None:
        document = db.get(NormativeDocument, document_id)
        if document is None or document.project_id != project_id:
            errors.append("Документ-источник не найден в проекте")

    processing_result = data.get("processing_result")
    if processing_result is not None and processing_result not in PROCESSING_RESULTS:
        errors.append(
            "Результат обработки должен быть одним из: " + ", ".join(PROCESSING_RESULTS)
        )

    candidates = data.get("candidate_attributes")
    if candidates is not None:
        _, candidate_errors = normalize_string_list(candidates, "Кандидаты в атрибуты")
        errors.extend(candidate_errors)

    details = data.get("details")
    if details is not None and not isinstance(details, dict):
        errors.append("Дополнительные атрибуты должны быть объектом JSON")

    function_agent = data.get("function_agent")
    if function_agent is not None and not isinstance(function_agent, str):
        errors.append("Агент функции должен быть строкой")
    org_details = data.get("org_details")
    if org_details is not None and not isinstance(org_details, dict):
        errors.append("Сведения организационного требования должны быть объектом JSON")

    return errors


def _matrix_4x4(pairs: list[tuple[str, str]]) -> dict[str, Any]:
    labels = list(REQUIREMENT_CATEGORIES)
    index = {label: position for position, label in enumerate(labels)}
    counts = [[0 for _ in labels] for _ in labels]
    for first, second in pairs:
        if first in index and second in index:
            counts[index[first]][index[second]] += 1
    row_totals = [sum(row) for row in counts]
    column_totals = [
        sum(counts[row][column] for row in range(len(labels)))
        for column in range(len(labels))
    ]
    total = sum(row_totals)
    return {
        "labels": labels,
        "counts": counts,
        "row_totals": row_totals,
        "column_totals": column_totals,
        "total": total,
    }


def _recommendations(
    pairs: list[tuple[str, str]], labels: tuple[str, ...]
) -> list[dict[str, Any]]:
    pair_counts: dict[tuple[str, str], int] = {}
    order = {label: position for position, label in enumerate(labels)}
    for first, second in pairs:
        if first == second or first not in order or second not in order:
            continue
        key = (first, second) if order[first] < order[second] else (second, first)
        pair_counts[key] = pair_counts.get(key, 0) + 1
    ordered = sorted(
        pair_counts.items(),
        key=lambda item: (-item[1], order[item[0][0]], order[item[0][1]]),
    )
    return [
        {
            "pair": [first, second],
            "label": f"{first}–{second}",
            "disagreements": count,
        }
        for (first, second), count in ordered
        if count > 0
    ]


def _decision_for(kappa: float, threshold: float) -> tuple[str, str]:
    if kappa >= threshold:
        return "accepted", "Кодирование принято"
    if kappa >= 0.6:
        return (
            "clarify_pair",
            "Уточните правило для пары категорий с наибольшими расхождениями",
        )
    if kappa >= 0.4:
        return "clarify_rules", "Уточните правила по основным расхождениям"
    return "repeat", "Повторите кодирование после уточнения правил"


def coding_summary(db: Session, project_id: int) -> dict[str, Any]:
    """Рассчитывает сводку двойного кодирования: выборку, матрицу 4×4, κ и решение."""
    project = db.get(Project, project_id)
    settings = effective_settings(project)
    threshold = float(settings.get("cohen_kappa_min", 0.7))

    requirements_total = (
        db.query(func.count(NormativeRequirement.id))
        .filter(NormativeRequirement.project_id == project_id)
        .scalar()
        or 0
    )
    registry_category_counts = {label: 0 for label in REQUIREMENT_CATEGORIES}
    for (category,) in (
        db.query(NormativeRequirement.category)
        .filter(NormativeRequirement.project_id == project_id)
        .all()
    ):
        if category in registry_category_counts:
            registry_category_counts[category] += 1

    entries = (
        db.query(DoubleCodingEntry)
        .filter(DoubleCodingEntry.project_id == project_id)
        .order_by(DoubleCodingEntry.id)
        .all()
    )
    requirement_ids = {entry.requirement_id for entry in entries}
    requirement_categories: dict[int, str] = {}
    if requirement_ids:
        requirement_categories = {
            row[0]: row[1]
            for row in db.query(NormativeRequirement.id, NormativeRequirement.category)
            .filter(NormativeRequirement.id.in_(requirement_ids))
            .all()
        }
    category_counts = {label: 0 for label in REQUIREMENT_CATEGORIES}
    for entry in entries:
        category = requirement_categories.get(entry.requirement_id)
        if category in category_counts:
            category_counts[category] += 1
    pairs = [(entry.coder1_category, entry.coder2_category) for entry in entries]
    kappa, _ = cohen_kappa(pairs)
    if not entries:
        kappa = 0.0
    matrix = _matrix_4x4(pairs)
    total = matrix["total"]
    if total > 0:
        observed = sum(matrix["counts"][i][i] for i in range(len(REQUIREMENT_CATEGORIES))) / total
        expected = (
            sum(
                matrix["row_totals"][i] * matrix["column_totals"][i]
                for i in range(len(REQUIREMENT_CATEGORIES))
            )
            / (total * total)
        )
    else:
        observed = 0.0
        expected = 0.0
    if abs(1.0 - expected) < 1e-12:
        kappa = 1.0 if observed >= 1.0 - 1e-12 else 0.0
    else:
        kappa = (observed - expected) / (1.0 - expected)

    sample_required = max(SAMPLE_MIN, math.ceil(SAMPLE_SHARE * requirements_total))
    meets_size = total >= sample_required
    meets_category_min = all(
        category_counts[label] >= CATEGORY_SAMPLE_MIN
        for label, count in registry_category_counts.items()
        if count > 0
    )
    meets_kappa = kappa >= threshold
    if total == 0:
        decision_code = "repeat"
        decision = "Кодирование не проведено. Внесите результаты двойного кодирования"
    else:
        decision_code, decision = _decision_for(kappa, threshold)

    return {
        "sample_size": total,
        "requirements_total": requirements_total,
        "sample_required": sample_required,
        "category_counts": category_counts,
        "category_sample_min": CATEGORY_SAMPLE_MIN,
        "meets_size": meets_size,
        "meets_category_min": meets_category_min,
        "meets_sample": meets_size and meets_category_min,
        "cohen_kappa_min": threshold,
        "kappa": kappa,
        "observed_agreement": observed,
        "expected_agreement": expected,
        "meets_kappa": meets_kappa,
        "decision_code": decision_code,
        "decision": decision,
        "recommendations": _recommendations(pairs, REQUIREMENT_CATEGORIES),
        "matrix": {
            "labels": matrix["labels"],
            "counts": matrix["counts"],
            "row_totals": matrix["row_totals"],
            "column_totals": matrix["column_totals"],
            "total": total,
        },
    }


def completeness_metrics(db: Session, project_id: int) -> dict[str, Any]:
    """Метрики полноты этапа 2: покрытие документов и полнота перевода."""
    project = db.get(Project, project_id)
    settings = effective_settings(project)
    target = float(settings.get("completeness_target", 1.0))

    documents = (
        db.query(NormativeDocument)
        .filter(
            NormativeDocument.project_id == project_id,
            NormativeDocument.included.is_(True),
        )
        .order_by(NormativeDocument.number, NormativeDocument.id)
        .all()
    )
    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .all()
    )
    requirement_document_ids = {
        requirement.document_id
        for requirement in requirements
        if requirement.document_id is not None
    }

    covered_documents: list[NormativeDocument] = []
    uncovered_documents: list[NormativeDocument] = []
    for document in documents:
        has_requirements = document.id in requirement_document_ids
        marked_declarative = (document.provisions_declarative or 0) > 0
        if has_requirements or marked_declarative:
            covered_documents.append(document)
        else:
            uncovered_documents.append(document)

    documents_total = len(documents)
    document_coverage = (
        len(covered_documents) / documents_total if documents_total > 0 else 0.0
    )

    condition_requirements = [
        requirement
        for requirement in requirements
        if requirement.requirement_type == "condition"
        and requirement.category in TRANSLATED_CATEGORIES
    ]
    translated = [
        requirement
        for requirement in condition_requirements
        if requirement.processing_result in TRANSLATED_RESULTS
    ]
    conditions_total = len(condition_requirements)
    translation_completeness = (
        len(translated) / conditions_total if conditions_total > 0 else 0.0
    )

    return {
        "documents_total": documents_total,
        "documents_covered": len(covered_documents),
        "documents_uncovered": [
            {"id": document.id, "number": document.number, "title": document.title}
            for document in uncovered_documents
        ],
        "document_coverage": document_coverage,
        "conditions_total": conditions_total,
        "conditions_translated": len(translated),
        "translation_completeness": translation_completeness,
        "completeness_target": target,
        "complete": (
            documents_total > 0
            and conditions_total > 0
            and document_coverage >= target
            and translation_completeness >= target
        ),
    }
