import math
import re
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    Classification,
    NormativeDocument,
    NormativeGap,
    NormativeGroup,
    NormativeRequirement,
    NormativeStatement,
    Parameter,
    Project,
    StageProgress,
    Stakeholder,
    User,
)
from app.services.stage2 import (
    PROCESSING_RESULTS,
    TRANSLATED_CATEGORIES,
    TRANSLATED_RESULTS,
    Stage2Error,
    coding_summary,
    completeness_metrics,
    normalize_string_list,
)

STATEMENT_CODE_PATTERN = re.compile(r"^НО-(\d{3,})$")
STATEMENT_CODE_PREFIX = "НО-"
GAP_CODE_PATTERN = re.compile(r"^ПР-(\d{3,})$")
GAP_CODE_PREFIX = "ПР-"

COMPARISON_OPERATORS = (">=", "<=", ">", "<", "=", "!=", "in", "not_in")
LOGICAL_OPERATORS = ("and", "or")
EXPRESSION_TYPES = ("comparison", "logical", "not", "truthy")
BOUNDARY_CLASSES = ("жёсткая", "оценочная", "плановая")
STATEMENT_KINDS = ("accepting", "rejecting")
ALLOWED_MODES = ("НУ", "КУ", "ОА", "ПА")
GAP_DECISIONS = ("replacement", "mode_restriction", "exclusion_from_tod", "assumption")
GAP_STATUSES = ("open", "closed")
STAKEHOLDER_CLASSES = ("key", "significant", "background")
EXPRESSED_SCORE_MIN = 2
MAX_EXPRESSION_DEPTH = 50

DECISION_TITLES = {
    "replacement": "Эквивалентная замена",
    "mode_restriction": "Ограничение режима",
    "exclusion_from_tod": "Исключение из ЦОЭ",
    "assumption": "Допущение до изменения нормы",
}


def clean_text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _next_code(
    db: Session, model: type, pattern: re.Pattern[str], prefix: str, project_id: int
) -> str:
    codes = db.query(model.code).filter(model.project_id == project_id).all()
    max_number = 0
    for (code,) in codes:
        match = pattern.match(code or "")
        if match:
            max_number = max(max_number, int(match.group(1)))
    return f"{prefix}{max_number + 1:03d}"


def next_statement_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код утверждения вида НО-NNN."""
    return _next_code(
        db, NormativeStatement, STATEMENT_CODE_PATTERN, STATEMENT_CODE_PREFIX, project_id
    )


def next_gap_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код пробела вида ПР-NNN."""
    return _next_code(db, NormativeGap, GAP_CODE_PATTERN, GAP_CODE_PREFIX, project_id)


def active_classification(db: Session, project_id: int) -> Classification | None:
    """Последняя обновлённая классификация проекта."""
    return (
        db.query(Classification)
        .filter(Classification.project_id == project_id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .first()
    )


def active_parameters(db: Session, project_id: int) -> dict[str, Parameter]:
    """Параметры активной классификации проекта по кодам."""
    classification = active_classification(db, project_id)
    if classification is None:
        return {}
    return {
        parameter.code: parameter
        for parameter in db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .all()
    }


def _scalar_value_errors(parameter: Parameter, value: Any, prefix: str) -> list[str]:
    errors: list[str] = []
    data_type = parameter.data_type
    domain = parameter.value_domain if isinstance(parameter.value_domain, dict) else {}
    if data_type == "num":
        if isinstance(value, bool) or not isinstance(value, int | float):
            return [f"{prefix}: значение параметра «{parameter.code}» должно быть числом"]
        if not math.isfinite(float(value)):
            return [f"{prefix}: значение параметра «{parameter.code}» должно быть конечным числом"]
        minimum = domain.get("min")
        maximum = domain.get("max")
        if isinstance(minimum, int | float) and not isinstance(minimum, bool):
            include_min = domain.get("include_min", True)
            if (value < minimum) if include_min else (value <= minimum):
                errors.append(
                    f"{prefix}: значение параметра «{parameter.code}» ниже допустимого минимума {minimum}"
                )
        if isinstance(maximum, int | float) and not isinstance(maximum, bool):
            include_max = domain.get("include_max", True)
            if (value > maximum) if include_max else (value >= maximum):
                errors.append(
                    f"{prefix}: значение параметра «{parameter.code}» выше допустимого максимума {maximum}"
                )
    elif data_type == "bool":
        if not isinstance(value, bool):
            errors.append(f"{prefix}: значение параметра «{parameter.code}» должно быть логическим")
    elif data_type in ("cat", "ord"):
        if not isinstance(value, str):
            errors.append(f"{prefix}: значение параметра «{parameter.code}» должно быть строкой")
        else:
            options = domain.get("options")
            if isinstance(options, list) and options and value not in options:
                errors.append(
                    f"{prefix}: значение «{value}» отсутствует в области значений параметра «{parameter.code}»"
                )
    elif data_type == "layer":
        errors.append(f"{prefix}: параметр «{parameter.code}» является слоем и не может использоваться в условии")
    else:
        errors.append(f"{prefix}: неизвестный тип параметра «{parameter.code}»")
    return errors


def validate_expression(
    expression: Any,
    parameters: dict[str, Parameter],
    prefix: str = "Выражение условия",
    depth: int = 0,
) -> list[str]:
    """Проверяет дерево ConditionExpression и соответствие значений типам параметров."""
    if depth > MAX_EXPRESSION_DEPTH:
        return [f"{prefix}: превышена допустимая глубина вложенности"]
    if not isinstance(expression, dict):
        return [f"{prefix}: выражение должно быть объектом ConditionExpression"]
    node_type = expression.get("type")
    if node_type not in EXPRESSION_TYPES:
        return [
            f"{prefix}: тип узла должен быть одним из: " + ", ".join(EXPRESSION_TYPES)
        ]
    errors: list[str] = []
    if node_type == "comparison":
        code = clean_text(expression.get("parameter_code"))
        parameter: Parameter | None = None
        if not code:
            errors.append(f"{prefix}: укажите параметр")
        elif code not in parameters:
            errors.append(f"{prefix}: параметр «{code}» не найден в классификации проекта")
        else:
            parameter = parameters[code]
        operator = clean_text(expression.get("operator"))
        if operator not in COMPARISON_OPERATORS:
            errors.append(
                f"{prefix}: оператор должен быть одним из: " + ", ".join(COMPARISON_OPERATORS)
            )
        if "value" not in expression or expression.get("value") is None:
            errors.append(f"{prefix}: укажите значение")
            value: Any = None
            has_value = False
        else:
            value = expression.get("value")
            has_value = True
        if operator in ("in", "not_in"):
            if has_value and (not isinstance(value, list) or len(value) == 0):
                errors.append(f"{prefix}: значение для оператора {operator} должно быть непустым массивом")
            elif has_value and parameter is not None:
                if any(isinstance(item, dict | list) for item in value):
                    errors.append(f"{prefix}: элементы массива должны быть простыми значениями")
                else:
                    for index, item in enumerate(value, start=1):
                        errors.extend(
                            _scalar_value_errors(parameter, item, f"{prefix}, элемент {index}")
                        )
        elif has_value and isinstance(value, list | dict):
            errors.append(f"{prefix}: для оператора {operator} укажите одно значение")
        elif has_value and parameter is not None:
            errors.extend(_scalar_value_errors(parameter, value, prefix))
    elif node_type == "logical":
        logical_op = clean_text(expression.get("op"))
        if logical_op not in LOGICAL_OPERATORS:
            errors.append(f"{prefix}: логическая операция должна быть and или or")
        args = expression.get("args")
        if not isinstance(args, list) or len(args) == 0:
            errors.append(f"{prefix}: группа условий должна содержать хотя бы один аргумент")
        else:
            for index, arg in enumerate(args, start=1):
                errors.extend(
                    validate_expression(arg, parameters, f"{prefix}, аргумент {index}", depth + 1)
                )
    elif node_type == "not":
        if "arg" not in expression or expression.get("arg") is None:
            errors.append(f"{prefix}: отрицание должно содержать аргумент")
        else:
            errors.extend(
                validate_expression(expression.get("arg"), parameters, f"{prefix}, отрицание", depth + 1)
            )
    elif node_type == "truthy":
        code = clean_text(expression.get("parameter_code"))
        if not code:
            errors.append(f"{prefix}: укажите параметр")
        elif code not in parameters:
            errors.append(f"{prefix}: параметр «{code}» не найден в классификации проекта")
        elif parameters[code].data_type != "bool":
            errors.append(f"{prefix}: параметр «{code}» должен быть логическим")
    return errors


def normalize_modes(value: Any, field_label: str = "Режимы управления") -> tuple[list[str], list[str]]:
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], [f"Поле «{field_label}» должно быть массивом"]
    modes: list[str] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        mode = clean_text(item)
        if mode not in ALLOWED_MODES:
            errors.append(
                f"Поле «{field_label}»: элемент {index} должен быть одним из: " + ", ".join(ALLOWED_MODES)
            )
        elif mode not in modes:
            modes.append(mode)
    return modes, errors


def normalize_implicit_thresholds(value: Any) -> tuple[list[dict[str, str]], list[str]]:
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Параметры неявных порогов должны быть массивом"]
    thresholds: list[dict[str, str]] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        if not isinstance(item, dict):
            errors.append(f"Неявный порог {index}: запись должна быть объектом")
            continue
        name = clean_text(item.get("name"))
        meaning = clean_text(item.get("meaning"))
        raw_stage = item.get("stage")
        if isinstance(raw_stage, int) and not isinstance(raw_stage, bool):
            stage = str(raw_stage)
        else:
            stage = clean_text(raw_stage)
        if not name:
            errors.append(f"Неявный порог {index}: укажите наименование")
        if not meaning:
            errors.append(f"Неявный порог {index}: укажите смысл порога")
        if not stage:
            errors.append(f"Неявный порог {index}: укажите этап обоснования")
        if name and meaning and stage:
            thresholds.append({"name": name, "meaning": meaning, "stage": stage})
    return thresholds, errors


def validate_statement_requirement(
    db: Session,
    project_id: int,
    requirement_id: int | None,
    statement_id: int | None = None,
) -> list[str]:
    if requirement_id is None:
        return []
    requirement = db.get(NormativeRequirement, requirement_id)
    if requirement is None or requirement.project_id != project_id:
        return ["Требование-источник не найдено в проекте"]
    errors: list[str] = []
    if requirement.category not in ("Б", "В") or requirement.requirement_type != "condition":
        errors.append("Утверждение ОЭП создаётся только из требования-условия категории Б или В")
    query = db.query(NormativeStatement).filter(
        NormativeStatement.project_id == project_id,
        NormativeStatement.requirement_id == requirement.id,
    )
    if statement_id is not None:
        query = query.filter(NormativeStatement.id != statement_id)
    if query.first() is not None:
        errors.append(f"Для требования {requirement.code} уже создано утверждение")
    elif requirement.processing_result == "statement_created" and statement_id is None:
        errors.append(f"Требование {requirement.code} уже переведено в утверждение")
    return errors


def validate_statement(
    db: Session,
    project_id: int,
    data: dict,
    statement_id: int | None = None,
    parameters: dict[str, Parameter] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Проверяет и нормализует данные нормативного утверждения ОЭП."""
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        if statement_id is not None:
            errors.append("Укажите код утверждения")
    elif not STATEMENT_CODE_PATTERN.match(code):
        errors.append("Код утверждения должен иметь формат НО-001")
    else:
        query = db.query(NormativeStatement).filter(
            NormativeStatement.project_id == project_id,
            NormativeStatement.code == code,
        )
        if statement_id is not None:
            query = query.filter(NormativeStatement.id != statement_id)
        if query.first() is not None:
            errors.append(f"Утверждение с кодом «{code}» уже существует")

    requirement_id = data.get("requirement_id")
    if requirement_id is not None and (
        isinstance(requirement_id, bool) or not isinstance(requirement_id, int)
    ):
        errors.append("Требование-источник должно быть целым числом")
        requirement_id = None
    else:
        errors.extend(
            validate_statement_requirement(db, project_id, requirement_id, statement_id)
        )

    if parameters is None:
        parameters = active_parameters(db, project_id)
    expression = data.get("expression")
    if expression is None:
        errors.append("Укажите выражение условия")
    else:
        errors.extend(validate_expression(expression, parameters))

    modes, mode_errors = normalize_modes(data.get("modes"))
    errors.extend(mode_errors)
    scope_functions, function_errors = normalize_string_list(
        data.get("scope_functions"), "Область действия: функции"
    )
    errors.extend(function_errors)
    scope_phases, phase_errors = normalize_string_list(
        data.get("scope_phases"), "Область действия: фазы"
    )
    errors.extend(phase_errors)
    thresholds, threshold_errors = normalize_implicit_thresholds(data.get("implicit_thresholds"))
    errors.extend(threshold_errors)

    boundary_class = clean_text(data.get("boundary_class")) or "жёсткая"
    if boundary_class not in BOUNDARY_CLASSES:
        errors.append("Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES))
    statement_kind = clean_text(data.get("statement_kind")) or "accepting"
    if statement_kind not in STATEMENT_KINDS:
        errors.append("Вид утверждения должен быть accepting или rejecting")

    normalized = {
        "code": code,
        "requirement_id": requirement_id,
        "expression": expression,
        "modes": modes,
        "scope_functions": scope_functions,
        "scope_phases": scope_phases,
        "boundary_class": boundary_class,
        "implicit_thresholds": thresholds,
        "statement_kind": statement_kind,
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def normalize_tod_exclusions(value: Any) -> tuple[list[Any], list[str]]:
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Исключаемые условия ЦОЭ′ должны быть массивом"]
    items: list[Any] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        if isinstance(item, str):
            text = item.strip()
            if not text:
                errors.append(f"Исключаемое условие {index}: укажите условие")
            else:
                items.append(text)
        elif isinstance(item, dict):
            if not item:
                errors.append(f"Исключаемое условие {index}: пустое условие")
            else:
                items.append(item)
        else:
            errors.append(f"Исключаемое условие {index}: условие должно быть строкой или объектом")
    return items, errors


def validate_gap(
    db: Session,
    project_id: int,
    data: dict,
    gap_id: int | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Проверяет и нормализует запись о нормативном пробеле и допущении."""
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        if gap_id is not None:
            errors.append("Укажите код пробела")
    elif not GAP_CODE_PATTERN.match(code):
        errors.append("Код пробела должен иметь формат ПР-001")
    else:
        query = db.query(NormativeGap).filter(
            NormativeGap.project_id == project_id,
            NormativeGap.code == code,
        )
        if gap_id is not None:
            query = query.filter(NormativeGap.id != gap_id)
        if query.first() is not None:
            errors.append(f"Пробел с кодом «{code}» уже существует")

    requirement_id = data.get("requirement_id")
    if requirement_id is not None:
        if isinstance(requirement_id, bool) or not isinstance(requirement_id, int):
            errors.append("Требование должно быть целым числом")
            requirement_id = None
        else:
            requirement = db.get(NormativeRequirement, requirement_id)
            if requirement is None or requirement.project_id != project_id:
                errors.append("Требование не найдено в проекте")

    obstacle = clean_text(data.get("obstacle"))
    if not obstacle:
        errors.append("Укажите суть препятствия")
    impact = clean_text(data.get("impact"))
    if not impact:
        errors.append("Укажите влияние пробела на ЦОЭ, функции и режимы")
    decision = clean_text(data.get("decision"))
    if decision not in GAP_DECISIONS:
        errors.append("Решение по пробелу должно быть одним из: " + ", ".join(GAP_DECISIONS))
    assumption = clean_text(data.get("assumption"))
    if decision == "assumption" and not assumption:
        errors.append("Для решения «Допущение до изменения нормы» укажите допущение")
    status = clean_text(data.get("status")) or "open"
    if status not in GAP_STATUSES:
        errors.append("Статус пробела должен быть open или closed")
    exclusions, exclusion_errors = normalize_tod_exclusions(data.get("tod_exclusions"))
    errors.extend(exclusion_errors)

    normalized = {
        "code": code,
        "requirement_id": requirement_id,
        "obstacle": obstacle,
        "assumption": assumption,
        "assumption_agreed": bool(data.get("assumption_agreed", False)),
        "impact": impact,
        "decision": decision,
        "proposal": clean_text(data.get("proposal")),
        "tod_exclusions": exclusions,
        "status": status,
    }
    return normalized, errors


def stakeholder_classification(
    power: int, legitimacy: int, urgency: int
) -> tuple[float, str]:
    """Значимость и класс стороны по модели Митчелла."""
    expressed = sum(
        1
        for score in (power, legitimacy, urgency)
        if score >= EXPRESSED_SCORE_MIN
    )
    if expressed == 3:
        stakeholder_class = "key"
    elif expressed == 2:
        stakeholder_class = "significant"
    else:
        stakeholder_class = "background"
    significance = round((power + legitimacy + urgency) / 9.0, 4)
    return significance, stakeholder_class


def validate_stakeholder(
    db: Session, project_id: int, data: dict, stakeholder_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    """Проверяет данные заинтересованной стороны и вычисляет значимость и класс."""
    errors: list[str] = []
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование заинтересованной стороны")
    elif len(name) > 255:
        errors.append("Наименование стороны не должно превышать 255 символов")

    scores: dict[str, int] = {}
    for field, label in (
        ("power", "Власть"),
        ("legitimacy", "Легитимность"),
        ("urgency", "Срочность"),
    ):
        value = data.get(field, 0)
        if isinstance(value, bool) or not isinstance(value, int) or value < 0 or value > 3:
            errors.append(f"Оценка «{label}» должна быть целым числом от 0 до 3")
            value = 0
        scores[field] = value

    views, view_errors = normalize_string_list(
        data.get("required_views"), "Требуемые представления"
    )
    errors.extend(view_errors)

    significance, stakeholder_class = stakeholder_classification(
        scores["power"], scores["legitimacy"], scores["urgency"]
    )
    source = clean_text(data.get("source"))
    if len(source) > 255:
        errors.append("Источник стороны не должен превышать 255 символов")

    normalized = {
        "name": name,
        "source": source,
        "power": scores["power"],
        "legitimacy": scores["legitimacy"],
        "urgency": scores["urgency"],
        "significance": significance,
        "stakeholder_class": stakeholder_class,
        "required_views": views,
        "questions": clean_text(data.get("questions")),
    }
    return normalized, errors


def complete_requirement(
    db: Session, requirement: NormativeRequirement, result: str
) -> None:
    """Устанавливает результат обработки требования реестра этапа 2."""
    if result not in PROCESSING_RESULTS:
        raise Stage2Error(
            ["Результат обработки должен быть одним из: " + ", ".join(PROCESSING_RESULTS)]
        )
    requirement.processing_result = result
    requirement.updated_at = utcnow()


def reset_requirement_result(
    db: Session, requirement: NormativeRequirement | None, result: str = "new"
) -> None:
    if requirement is None:
        return
    requirement.processing_result = result
    requirement.updated_at = utcnow()


def stage2_completeness(db: Session, project_id: int) -> dict[str, Any]:
    """Метрики полноты этапа 2 с учётом пробелов и допущений."""
    base = completeness_metrics(db, project_id)
    gap_requirement_ids = {
        row[0]
        for row in db.query(NormativeGap.requirement_id)
        .filter(
            NormativeGap.project_id == project_id,
            NormativeGap.requirement_id.is_not(None),
        )
        .all()
    }
    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .all()
    )
    conditions = [
        requirement
        for requirement in requirements
        if requirement.requirement_type == "condition"
        and requirement.category in TRANSLATED_CATEGORIES
    ]
    translated = [
        requirement
        for requirement in conditions
        if requirement.processing_result in TRANSLATED_RESULTS
        or requirement.id in gap_requirement_ids
    ]
    total = len(conditions)
    completeness = len(translated) / total if total > 0 else 0.0
    target = float(base.get("completeness_target", 1.0))
    documents_total = int(base.get("documents_total", 0))
    document_coverage = float(base.get("document_coverage", 0.0))
    return {
        **base,
        "conditions_total": total,
        "conditions_translated": len(translated),
        "translation_completeness": completeness,
        "complete": (
            documents_total > 0
            and total > 0
            and document_coverage >= target
            and completeness >= target
        ),
    }


def _short_codes(codes: list[str], limit: int = 10) -> str:
    unique = sorted(dict.fromkeys(code for code in codes if code))
    if len(unique) <= limit:
        return ", ".join(unique)
    return ", ".join(unique[:limit]) + f" и ещё {len(unique) - limit}"


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict:
    passed = len(problems) == 0
    return {
        "code": code,
        "title": title,
        "passed": passed,
        "message": success if passed else ". ".join(problems),
    }


def _normalized_name(value: str) -> str:
    return " ".join(value.strip().casefold().split())


def _collision_problems(
    requirements: list[NormativeRequirement], gaps: list[NormativeGap]
) -> list[str]:
    """Проверяет коллизии, записанные в details["collisions"] требований."""
    gap_ids = {gap.id for gap in gaps}
    gap_codes = {gap.code for gap in gaps}
    problems: list[str] = []
    for requirement in requirements:
        details = requirement.details if isinstance(requirement.details, dict) else {}
        collisions = details.get("collisions")
        if not isinstance(collisions, list):
            continue
        for index, collision in enumerate(collisions, start=1):
            if not isinstance(collision, dict):
                problems.append(
                    f"{requirement.code}: запись коллизии {index} должна быть объектом"
                )
                continue
            status = clean_text(collision.get("status")).lower()
            if status in ("resolved", "разрешена", "разрешено"):
                continue
            linked = collision.get("gap_id") in gap_ids or collision.get("gap_code") in gap_codes
            if linked:
                continue
            problems.append(
                f"{requirement.code}: коллизия {index} не разрешена и не внесена в пробелы"
            )
    return problems


def evaluate_stage2(db: Session, project: Project) -> list[dict]:
    """Проверяет критерии завершения К1–К8 этапа 2."""
    project_id = project.id
    completeness = stage2_completeness(db, project_id)
    coding = coding_summary(db, project_id)
    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .order_by(NormativeRequirement.code, NormativeRequirement.id)
        .all()
    )
    gaps = (
        db.query(NormativeGap)
        .filter(NormativeGap.project_id == project_id)
        .order_by(NormativeGap.code, NormativeGap.id)
        .all()
    )
    stakeholders = (
        db.query(Stakeholder)
        .filter(Stakeholder.project_id == project_id)
        .order_by(Stakeholder.name, Stakeholder.id)
        .all()
    )

    # К1. Покрытие документов и полнота перевода.
    problems_k1: list[str] = []
    if completeness["documents_total"] == 0:
        problems_k1.append("В корпусе нет включённых документов")
    elif completeness["document_coverage"] < 1.0:
        uncovered = completeness.get("documents_uncovered") or []
        labels = [f"№ {item['number']}" for item in uncovered]
        problems_k1.append(
            f"Покрытие документов {completeness['document_coverage']:.3f}. "
            f"Непокрытые документы: {', '.join(labels) if labels else 'нет данных'}"
        )
    if completeness["conditions_total"] == 0:
        problems_k1.append("В реестре нет требований-условий категорий Б и В")
    elif completeness["translation_completeness"] < 1.0:
        problems_k1.append(
            f"Полнота перевода {completeness['translation_completeness']:.3f}: "
            f"переведено {completeness['conditions_translated']} из {completeness['conditions_total']} "
            "требований-условий категорий Б и В"
        )

    # К2. Достоверность двойного кодирования.
    problems_k2: list[str] = []
    threshold = float(coding["cohen_kappa_min"])
    kappa = float(coding["kappa"])
    if kappa < threshold:
        problems_k2.append(
            f"κ = {kappa:.3f} ниже порога {threshold:.2f}. Уточните правила и повторите кодирование"
        )

    # К3. Функции с агентом или пробелом.
    gap_requirement_ids = {gap.requirement_id for gap in gaps if gap.requirement_id is not None}
    function_requirements = [
        requirement
        for requirement in requirements
        if requirement.requirement_type == "function" and requirement.category != "Г"
    ]
    without_agent: list[str] = []
    for requirement in function_requirements:
        agent = clean_text(requirement.function_agent)
        if not agent and requirement.id not in gap_requirement_ids:
            without_agent.append(requirement.code)
    problems_k3 = (
        [
            "У требований-функций не назначен агент и нет пробела: "
            + _short_codes(without_agent)
        ]
        if without_agent
        else []
    )

    # К4. Адресаты среди сторон и представления ключевых сторон.
    problems_k4: list[str] = []
    stakeholder_names = {_normalized_name(item.name) for item in stakeholders if item.name}
    addressees: dict[str, str] = {}
    for requirement in requirements:
        if requirement.category == "Г":
            continue
        addressee = clean_text(requirement.addressee)
        if addressee:
            addressees.setdefault(_normalized_name(addressee), addressee)
    missing_addressees = sorted(
        original for key, original in addressees.items() if key not in stakeholder_names
    )
    if missing_addressees:
        problems_k4.append(
            "Адресаты требований не представлены среди заинтересованных сторон: "
            + ", ".join(missing_addressees)
        )
    key_without_views = [
        stakeholder.name
        for stakeholder in stakeholders
        if stakeholder.stakeholder_class == "key"
        and not [view for view in (stakeholder.required_views or []) if clean_text(view)]
    ]
    if key_without_views:
        problems_k4.append(
            "У ключевых сторон не указаны требуемые представления: "
            + _short_codes(key_without_views)
        )

    # К5. Пробелы: препятствие, решение, влияние и ЦОЭ′.
    problems_k5: list[str] = []
    for gap in gaps:
        gap_problems: list[str] = []
        if not clean_text(gap.obstacle):
            gap_problems.append("не заполнено препятствие")
        if gap.decision not in GAP_DECISIONS:
            gap_problems.append("не указано решение")
        if not clean_text(gap.impact):
            gap_problems.append("не заполнено влияние")
        obstacle_persists = gap.decision != "replacement"
        if obstacle_persists and not (gap.tod_exclusions or []):
            gap_problems.append("не определены исключаемые условия ЦОЭ′")
        if gap_problems:
            problems_k5.append(f"{gap.code}: " + ", ".join(gap_problems))

    # К6. Основание категории Г.
    problems_k6: list[str] = []
    without_basis = [
        requirement.code
        for requirement in requirements
        if requirement.category == "Г" and not clean_text(requirement.category_d_basis)
    ]
    if without_basis:
        problems_k6.append(
            "Не указано основание категории Г у требований: " + _short_codes(without_basis)
        )

    # К7. Документ, редакция и пункт у каждого требования.
    problems_k7: list[str] = []
    incomplete_sources = [
        requirement.code
        for requirement in requirements
        if requirement.document_id is None
        or not clean_text(requirement.source_edition)
        or not clean_text(requirement.source_point)
    ]
    if incomplete_sources:
        problems_k7.append(
            "Не указаны документ, редакция или пункт у требований: "
            + _short_codes(incomplete_sources)
        )

    # К8. Коллизии и готовность реестров версии 1.0.0.
    problems_k8 = _collision_problems(requirements, gaps)

    return [
        _criterion(
            "К1",
            "Покрытие документов и полнота перевода равны 1",
            problems_k1,
            "Покрытие документов и полнота перевода равны 1",
        ),
        _criterion(
            "К2",
            "Достоверность двойного кодирования: κ ≥ 0,7",
            problems_k2,
            f"κ = {kappa:.3f} ≥ {threshold:.2f}",
        ),
        _criterion(
            "К3",
            "У каждой функции есть агент или пробел",
            problems_k3,
            "У всех требований-функций назначен агент или зафиксирован пробел",
        ),
        _criterion(
            "К4",
            "Адресаты представлены среди сторон, у ключевых сторон указаны представления",
            problems_k4,
            "Все адресаты представлены среди заинтересованных сторон, у ключевых сторон указаны представления",
        ),
        _criterion(
            "К5",
            "Пробелы заполнены, ЦОЭ′ определена",
            problems_k5,
            "У всех пробелов заполнены препятствие, решение, влияние и ЦОЭ′",
        ),
        _criterion(
            "К6",
            "У записей категории Г есть основание",
            problems_k6,
            "У всех записей категории Г указано основание",
        ),
        _criterion(
            "К7",
            "У каждого требования указаны документ, редакция и пункт",
            problems_k7,
            "У всех требований указаны документ, редакция и пункт",
        ),
        _criterion(
            "К8",
            "Коллизии разрешены или внесены в пробелы; реестры версии 1.0.0 готовы",
            problems_k8,
            "Коллизии разрешены или внесены в пробелы. Реестры версии 1.0.0 готовы к утверждению",
        ),
    ]


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def requirement_to_dict(
    requirement: NormativeRequirement, document: NormativeDocument | None = None
) -> dict[str, Any]:
    return {
        "id": requirement.id,
        "project_id": requirement.project_id,
        "code": requirement.code,
        "document_id": requirement.document_id,
        "document_title": document.title if document is not None else None,
        "source_edition": requirement.source_edition,
        "source_point": requirement.source_point,
        "modality": requirement.modality,
        "addressee": requirement.addressee,
        "action": requirement.action,
        "condition_text": requirement.condition_text,
        "condition_expression": requirement.condition_expression,
        "category": requirement.category,
        "requirement_type": requirement.requirement_type,
        "category_d_basis": requirement.category_d_basis,
        "processing_result": requirement.processing_result,
        "function_agent": requirement.function_agent,
        "org_details": requirement.org_details,
        "candidate_attributes": list(requirement.candidate_attributes or []),
        "details": requirement.details or {},
        "notes": requirement.notes,
        "created_at": _iso(requirement.created_at),
        "updated_at": _iso(requirement.updated_at),
    }


def statement_to_dict(
    statement: NormativeStatement, requirement_code: str | None = None
) -> dict[str, Any]:
    return {
        "id": statement.id,
        "project_id": statement.project_id,
        "code": statement.code,
        "requirement_id": statement.requirement_id,
        "requirement_code": requirement_code,
        "expression": statement.expression,
        "modes": list(statement.modes or []),
        "scope_functions": list(statement.scope_functions or []),
        "scope_phases": list(statement.scope_phases or []),
        "boundary_class": statement.boundary_class,
        "implicit_thresholds": list(statement.implicit_thresholds or []),
        "statement_kind": statement.statement_kind,
        "notes": statement.notes,
        "created_at": _iso(statement.created_at),
        "updated_at": _iso(statement.updated_at),
    }


def gap_to_dict(gap: NormativeGap, requirement_code: str | None = None) -> dict[str, Any]:
    return {
        "id": gap.id,
        "project_id": gap.project_id,
        "code": gap.code,
        "requirement_id": gap.requirement_id,
        "requirement_code": requirement_code,
        "obstacle": gap.obstacle,
        "assumption": gap.assumption,
        "assumption_agreed": gap.assumption_agreed,
        "impact": gap.impact,
        "decision": gap.decision,
        "decision_title": DECISION_TITLES.get(gap.decision, gap.decision),
        "proposal": gap.proposal,
        "tod_exclusions": list(gap.tod_exclusions or []),
        "status": gap.status,
        "created_at": _iso(gap.created_at),
        "updated_at": _iso(gap.updated_at),
    }


def stakeholder_to_dict(stakeholder: Stakeholder) -> dict[str, Any]:
    return {
        "id": stakeholder.id,
        "name": stakeholder.name,
        "source": stakeholder.source,
        "power": stakeholder.power,
        "legitimacy": stakeholder.legitimacy,
        "urgency": stakeholder.urgency,
        "significance": stakeholder.significance,
        "stakeholder_class": stakeholder.stakeholder_class,
        "required_views": list(stakeholder.required_views or []),
        "questions": stakeholder.questions,
        "created_at": _iso(stakeholder.created_at),
        "updated_at": _iso(stakeholder.updated_at),
    }


def document_to_dict(document: NormativeDocument) -> dict[str, Any]:
    return {
        "id": document.id,
        "number": document.number,
        "title": document.title,
        "hierarchy_level": document.hierarchy_level,
        "publisher": document.publisher,
        "edition": document.edition,
        "effective_date": _iso(document.effective_date),
        "for_harmonization": document.for_harmonization,
        "provisions_total": document.provisions_total,
        "provisions_declarative": document.provisions_declarative,
        "inclusion_reason": document.inclusion_reason,
        "included": document.included,
        "created_at": _iso(document.created_at),
        "updated_at": _iso(document.updated_at),
    }


def group_to_dict(group: NormativeGroup | None) -> dict[str, Any] | None:
    if group is None:
        return None
    return {
        "id": group.id,
        "transport_kind": group.transport_kind,
        "class_code": group.class_code,
        "vehicle_type": group.vehicle_type,
        "purpose": group.purpose,
        "area": group.area,
        "allowed_modes": list(group.allowed_modes or []),
        "crew_info": group.crew_info,
        "control_center_role": group.control_center_role,
        "cutoff_date": _iso(group.cutoff_date),
        "notes": group.notes,
        "updated_at": _iso(group.updated_at),
    }


def stage2_snapshot(db: Session, project_id: int) -> dict[str, Any]:
    """Снимок реестров этапа 2 для утверждения и экспорта."""
    group = (
        db.query(NormativeGroup).filter(NormativeGroup.project_id == project_id).first()
    )
    documents = (
        db.query(NormativeDocument)
        .filter(NormativeDocument.project_id == project_id)
        .order_by(NormativeDocument.number, NormativeDocument.id)
        .all()
    )
    documents_by_id = {document.id: document for document in documents}
    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .order_by(NormativeRequirement.code, NormativeRequirement.id)
        .all()
    )
    requirement_codes = {requirement.id: requirement.code for requirement in requirements}
    statements = (
        db.query(NormativeStatement)
        .filter(NormativeStatement.project_id == project_id)
        .order_by(NormativeStatement.code, NormativeStatement.id)
        .all()
    )
    gaps = (
        db.query(NormativeGap)
        .filter(NormativeGap.project_id == project_id)
        .order_by(NormativeGap.code, NormativeGap.id)
        .all()
    )
    stakeholders = (
        db.query(Stakeholder)
        .filter(Stakeholder.project_id == project_id)
        .order_by(Stakeholder.name, Stakeholder.id)
        .all()
    )
    return {
        "normative_group": group_to_dict(group),
        "documents": [document_to_dict(document) for document in documents],
        "requirements": [
            requirement_to_dict(requirement, documents_by_id.get(requirement.document_id))
            for requirement in requirements
        ],
        "statements": [
            statement_to_dict(statement, requirement_codes.get(statement.requirement_id))
            for statement in statements
        ],
        "gaps": [
            gap_to_dict(gap, requirement_codes.get(gap.requirement_id)) for gap in gaps
        ],
        "stakeholders": [stakeholder_to_dict(item) for item in stakeholders],
    }


def stage2_export(db: Session, project: Project) -> dict[str, Any]:
    """Машиночитаемый экспорт реестров этапа 2."""
    snapshot = stage2_snapshot(db, project.id)
    completeness = stage2_completeness(db, project.id)
    coding = coding_summary(db, project.id)
    return {
        "format": "oep.stage2",
        "format_version": 1,
        "version": "1.0.0",
        "exported_at": utcnow().isoformat(),
        **snapshot,
        "metrics": {
            "documents_total": completeness["documents_total"],
            "documents_covered": completeness["documents_covered"],
            "document_coverage": completeness["document_coverage"],
            "documents_uncovered": completeness["documents_uncovered"],
            "conditions_total": completeness["conditions_total"],
            "conditions_translated": completeness["conditions_translated"],
            "translation_completeness": completeness["translation_completeness"],
            "completeness_target": completeness["completeness_target"],
            "complete": completeness["complete"],
            "kappa": coding["kappa"],
            "cohen_kappa_min": coding["cohen_kappa_min"],
            "meets_kappa": coding["meets_kappa"],
            "statements_total": len(snapshot["statements"]),
            "gaps_total": len(snapshot["gaps"]),
            "stakeholders_total": len(snapshot["stakeholders"]),
        },
    }


def _progress_payload(progress: StageProgress | None) -> dict[str, Any]:
    return {
        "stage": "2",
        "status": progress.status if progress is not None else "draft",
        "version": (
            "1.0.0"
            if progress is not None
            and progress.status == "approved"
            and isinstance(progress.criteria, dict)
            and progress.criteria.get("version")
            else ("1.0.0" if progress is not None and progress.status == "approved" else None)
        ),
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "approved_at": _iso(progress.approved_at) if progress is not None else None,
        "updated_at": _iso(progress.updated_at) if progress is not None else None,
    }


def _stored_criteria(progress: StageProgress | None) -> list[dict] | None:
    if progress is None:
        return None
    criteria = progress.criteria
    if isinstance(criteria, dict) and isinstance(criteria.get("criteria"), list):
        return criteria["criteria"]
    if isinstance(criteria, list):
        return criteria
    return None


def approve_stage2(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает реестры этапа 2 версии 1.0.0 при выполнении критериев К1–К8."""
    criteria = evaluate_stage2(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage2Error([f"Не выполнены критерии этапа 2. {details}"])
    snapshot = stage2_snapshot(db, project.id)
    stored_criteria = []
    for item in criteria:
        if item["code"] == "К8":
            stored_criteria.append(
                {
                    **item,
                    "message": "Коллизии разрешены или внесены в пробелы. Реестры версии 1.0.0 утверждены",
                }
            )
        else:
            stored_criteria.append(item)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "2")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="2")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = {
        "criteria": stored_criteria,
        "snapshot": snapshot,
        "version": "1.0.0",
    }
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage2_summary(db: Session, project: Project) -> dict[str, Any]:
    """Сводка готовности этапа 2 для обзора и проверки полноты."""
    project_id = project.id
    completeness = stage2_completeness(db, project_id)
    coding = coding_summary(db, project_id)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "2")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    criteria = _stored_criteria(progress) if approved else None
    if criteria is None:
        criteria = evaluate_stage2(db, project)

    requirements = (
        db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project_id)
        .order_by(NormativeRequirement.code, NormativeRequirement.id)
        .all()
    )
    documents = (
        db.query(NormativeDocument)
        .filter(NormativeDocument.project_id == project_id)
        .all()
    )
    documents_by_id = {document.id: document for document in documents}
    statements_count = (
        db.query(func.count(NormativeStatement.id))
        .filter(NormativeStatement.project_id == project_id)
        .scalar()
        or 0
    )
    gaps = (
        db.query(NormativeGap)
        .filter(NormativeGap.project_id == project_id)
        .order_by(NormativeGap.code, NormativeGap.id)
        .all()
    )
    stakeholders_count = (
        db.query(func.count(Stakeholder.id))
        .filter(Stakeholder.project_id == project_id)
        .scalar()
        or 0
    )
    gap_requirement_ids = {
        gap.requirement_id for gap in gaps if gap.requirement_id is not None
    }
    unprocessed = [
        requirement_to_dict(requirement, documents_by_id.get(requirement.document_id))
        for requirement in requirements
        if requirement.processing_result == "new"
        and requirement.id not in gap_requirement_ids
    ]
    tod_exclusions_total = sum(len(gap.tod_exclusions or []) for gap in gaps)
    has_data = bool(
        documents
        or requirements
        or statements_count
        or gaps
        or stakeholders_count
    )
    if approved:
        status = "approved"
    elif has_data:
        status = "in_progress"
    else:
        status = "draft"
    progress_payload = _progress_payload(progress)
    progress_payload["status"] = status
    return {
        "progress": progress_payload,
        "metrics": completeness,
        "coding": {
            "kappa": coding["kappa"],
            "cohen_kappa_min": coding["cohen_kappa_min"],
            "meets_kappa": coding["meets_kappa"],
            "sample_size": coding["sample_size"],
            "sample_required": coding["sample_required"],
            "meets_sample": coding["meets_sample"],
            "decision": coding["decision"],
        },
        "statements_count": statements_count,
        "gaps_count": len(gaps),
        "stakeholders_count": stakeholders_count,
        "documents_count": len(documents),
        "requirements_count": len(requirements),
        "requirements_unprocessed": unprocessed,
        "tod_exclusions_total": tod_exclusions_total,
        "criteria": criteria,
        "approved": approved,
    }


__all__ = [
    "ALLOWED_MODES",
    "BOUNDARY_CLASSES",
    "COMPARISON_OPERATORS",
    "DECISION_TITLES",
    "GAP_DECISIONS",
    "GAP_STATUSES",
    "STAKEHOLDER_CLASSES",
    "STATEMENT_KINDS",
    "active_classification",
    "active_parameters",
    "approve_stage2",
    "clean_text",
    "complete_requirement",
    "evaluate_stage2",
    "gap_to_dict",
    "next_gap_code",
    "next_statement_code",
    "requirement_to_dict",
    "reset_requirement_result",
    "stage2_completeness",
    "stage2_export",
    "stage2_snapshot",
    "stage2_summary",
    "stakeholder_classification",
    "stakeholder_to_dict",
    "statement_to_dict",
    "validate_expression",
    "validate_gap",
    "normalize_implicit_thresholds",
    "validate_stakeholder",
    "validate_statement",
    "validate_statement_requirement",
]
