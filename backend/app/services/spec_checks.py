"""Этап 8: формальная спецификация ОЭП/ПУЭ и автоматические проверки (шаги 8.1–8.3, проверка 8.3а)."""

import hashlib
import json
import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    AutoCheckReport,
    BoundaryAttribute,
    BoundaryPair,
    Classification,
    ClassificationVersion,
    CriterionAssessment,
    DegradationEvent,
    FallbackState,
    NormativeRequirement,
    NormativeStatement,
    OoaAssessment,
    Parameter,
    Project,
    RodAssessment,
    Specification,
    SpecStatement,
    TripPhase,
    User,
)
from app.services.stage2_statements import (
    BOUNDARY_CLASSES,
    COMPARISON_OPERATORS,
    EXPRESSION_TYPES,
    MAX_EXPRESSION_DEPTH,
    active_classification,
    clean_text,
)
from app.services.stage3 import phase_parameter_ranges

EPS = 1e-9

SPEC_FORMAT = "oep.specification"
SPEC_FORMAT_VERSION = 1

ASSIGNMENT_METHODS = ("restrictive", "permissive")
ASSIGNMENT_METHOD_LABELS = {
    "restrictive": "Запретительный",
    "permissive": "Разрешительный",
}
CHANGE_KINDS = ("major", "minor", "patch")
CHANGE_KIND_LABELS = {
    "major": "Старший (расширение ОЭП, смена класса или стратегии, смена онтологии)",
    "minor": "Средний (сужение ОЭП, добавление СОЭП)",
    "patch": "Младший (редакционные изменения)",
}
SPEC_STATUSES = ("draft", "published", "pending_approval", "archived")
SPEC_STATUS_LABELS = {
    "draft": "Черновик",
    "published": "Опубликована",
    "pending_approval": "Ожидает одобрения этапа 10",
    "archived": "Архив",
}

STATEMENT_KINDS = (
    "accepting",
    "rejecting",
    "mode_rule",
    "narrowing_rule",
    "fallback_rule",
    "planned_exit",
)
STATEMENT_KIND_LABELS = {
    "accepting": "Принимающее",
    "rejecting": "Отвергающее",
    "mode_rule": "Правило режима",
    "narrowing_rule": "Правило сужения",
    "fallback_rule": "Переход в резервное состояние",
    "planned_exit": "Плановый выход по прогнозу",
}
CONSTRAINT_KINDS = ("accepting", "rejecting", "mode_rule")
MODE_RULE_MODES = ("ОА", "КУ")
STRATEGY_TOKENS = ("I", "II", "III", "IV")

SOURCE_TYPES = (
    "requirement",
    "statement",
    "boundary",
    "calculation",
    "risk",
    "event",
    "test",
    "fallback",
)
SOURCE_TYPE_LABELS = {
    "requirement": "Требование",
    "statement": "Утверждение этапа 2",
    "boundary": "Граница этапа 5",
    "calculation": "Расчёт",
    "risk": "Риск",
    "event": "Событие деградации",
    "test": "Испытание",
    "fallback": "Резервное состояние",
}
CALCULATION_SUFFIXES = ("ooa", "normative", "dynamic", "technical", "risk")

STATEMENT_CODE_PATTERN = re.compile(r"^УТ-(\d{3,})$")
STATEMENT_CODE_PREFIX = "УТ-"
VERSION_PATTERN = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")

GROUPS = ("types", "uniqueness", "nesting", "completeness", "traceability")
GROUP_LABELS = {
    "types": "Типы и области",
    "uniqueness": "Однозначность",
    "nesting": "Вложенность",
    "completeness": "Полнота",
    "traceability": "Прослеживаемость",
}

# Вид ошибки: (название, этап возврата). Этап None означает исправление в шаге 8.2 (в спецификации).
ERROR_KINDS: dict[str, tuple[str, int | None]] = {
    "invalid_structure": ("Ошибка структуры выражения", None),
    "unknown_parameter": ("Параметр отсутствует в онтологии", None),
    "invalid_operator": ("Недопустимый оператор", None),
    "invalid_value": ("Значение не соответствует типу параметра", None),
    "out_of_domain": ("Значение вне области значений параметра", None),
    "unit_mismatch": ("Единица измерения не совпадает с параметром", None),
    "invalid_kind": ("Недопустимый вид, режим, класс или стратегия", None),
    "unknown_pair": ("Пара «функция × фаза» отсутствует на этапе 5", 5),
    "mode_overlap": ("Пересечение правил режимов ОА и КУ", 7),
    "boundary_point": ("Пересечение только в граничной точке", None),
    "duplicate_rule": ("Несколько правил одного режима в одной точке", None),
    "contradiction": ("Принимающее и отвергающее утверждения противоречат друг другу", 5),
    "needs_simplification": ("Требуется упрощение выражения или ручная проверка", None),
    "oep_undefined": ("ОЭП пары не задана", 5),
    "ooa_wider": ("ООА шире ОЭП", 5),
    "mode_wider": ("Правило режима шире ОЭП", 5),
    "rod_wider": ("СОЭП шире ОЭП", 6),
    "oep_wider_phase": ("ОЭП шире области фазы", 5),
    "missing_constraint": ("Значимый параметр без ограничения и без явного разрешения", 5),
    "no_pairs": ("Пары «функция × фаза» не заданы", 5),
    "empty_specification": ("В спецификации нет утверждений", None),
    "missing_source": ("Не указан источник обоснования", None),
    "invalid_source": ("Некорректная ссылка на источник", None),
    "source_not_found": ("Источник не найден в реестрах проекта", None),
}


class Stage8Error(Exception):
    def __init__(self, errors: list[str] | str):
        self.errors = [errors] if isinstance(errors, str) else list(errors)
        super().__init__("; ".join(self.errors))


def decision_for(return_stage: int | None) -> str:
    if return_stage is None:
        return "Исправить в спецификации (шаг 8.2)"
    return f"Вернуть на этап {return_stage}"


# ---------------------------------------------------------------------------
# Версии спецификации (шаг 8.1)
# ---------------------------------------------------------------------------


def parse_version(version: str) -> tuple[int, int, int]:
    match = VERSION_PATTERN.match((version or "").strip())
    if match is None:
        raise Stage8Error(f"Некорректная версия: {version}")
    major, minor, patch = (int(part) for part in match.groups())
    return major, minor, patch


def bump_spec_version(version: str, change_kind: str) -> str:
    """Возвращает следующую версию по правилу «старший.средний.младший»."""
    major, minor, patch = parse_version(version)
    if change_kind == "major":
        return f"{major + 1}.0.0"
    if change_kind == "minor":
        return f"{major}.{minor + 1}.0"
    if change_kind == "patch":
        return f"{major}.{minor}.{patch + 1}"
    raise Stage8Error("Тип изменения должен быть одним из: " + ", ".join(CHANGE_KINDS))


def latest_released_version(db: Session, project_id: int) -> str | None:
    """Наибольшая версия среди неполностью черновых спецификаций проекта."""
    rows = (
        db.query(Specification.version)
        .filter(Specification.project_id == project_id, Specification.status != "draft")
        .all()
    )
    versions = []
    for (version,) in rows:
        try:
            versions.append(parse_version(version))
        except Stage8Error:
            continue
    if not versions:
        return None
    return ".".join(str(part) for part in max(versions))


def next_spec_version(db: Session, project_id: int, change_kind: str) -> str:
    """Версия нового черновика: следующая по правилу от последней выпущенной, иначе 1.0.0."""
    latest = latest_released_version(db, project_id)
    if latest is None:
        if change_kind not in CHANGE_KINDS:
            raise Stage8Error("Тип изменения должен быть одним из: " + ", ".join(CHANGE_KINDS))
        return "1.0.0"
    return bump_spec_version(latest, change_kind)


# ---------------------------------------------------------------------------
# Онтология
# ---------------------------------------------------------------------------


@dataclass
class OntologyParameter:
    code: str
    name: str = ""
    data_type: str = "num"
    unit: str | None = None
    value_domain: dict = field(default_factory=dict)
    is_significant: bool = False


def _ontology_parameter(source: Any) -> OntologyParameter:
    def get(key: str, default: Any = None) -> Any:
        if isinstance(source, dict):
            return source.get(key, default)
        return getattr(source, key, default)

    domain = get("value_domain") or {}
    return OntologyParameter(
        code=get("code"),
        name=get("name") or "",
        data_type=get("data_type") or "num",
        unit=get("unit"),
        value_domain=domain if isinstance(domain, dict) else {},
        is_significant=bool(get("is_significant")),
    )


def load_ontology(
    db: Session, project_id: int, ontology_version: str | None = None
) -> tuple[str, dict[str, OntologyParameter]]:
    """Параметры онтологии (классификации проекта) указанной версии."""
    classification = active_classification(db, project_id)
    if classification is None:
        raise Stage8Error("Для проекта не создана классификация параметров (онтология)")
    version = clean_text(ontology_version) or classification.version
    if version == classification.version:
        parameters = (
            db.query(Parameter).filter(Parameter.classification_id == classification.id).all()
        )
        return version, {item.code: _ontology_parameter(item) for item in parameters}
    records = (
        db.query(ClassificationVersion)
        .filter(
            ClassificationVersion.classification_id == classification.id,
            ClassificationVersion.version == version,
        )
        .order_by(ClassificationVersion.id.desc())
        .all()
    )
    if not records:
        raise Stage8Error(f"Версия онтологии {version} не найдена в классификации проекта")
    record = next((item for item in records if (item.snapshot or {}).get("published_at")), records[0])
    items = (record.snapshot or {}).get("parameters") or []
    return version, {
        item["code"]: _ontology_parameter(item)
        for item in items
        if isinstance(item, dict) and item.get("code")
    }


def active_ontology_version(db: Session, project_id: int) -> str | None:
    classification: Classification | None = active_classification(db, project_id)
    return classification.version if classification is not None else None


# ---------------------------------------------------------------------------
# Проверка выражений (группа «Типы и области»)
# ---------------------------------------------------------------------------


@dataclass
class ExpressionIssue:
    kind: str
    message: str


ORDERED_OPERATORS = (">=", "<=", ">", "<")
TYPE_OPERATORS = {
    "num": COMPARISON_OPERATORS,
    "ord": COMPARISON_OPERATORS,
    "cat": ("=", "!=", "in", "not_in"),
    "bool": ("=", "!="),
}


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(float(value))


def _normalize_unit(value: Any) -> str:
    return re.sub(r"\s+", "", str(value or "")).casefold()


def _scalar_issues(parameter: OntologyParameter, value: Any, prefix: str) -> list[ExpressionIssue]:
    code = parameter.code
    domain = parameter.value_domain or {}
    data_type = parameter.data_type
    if data_type == "num":
        if not _is_number(value):
            return [ExpressionIssue("invalid_value", f"{prefix}: значение параметра «{code}» должно быть числом")]
        issues: list[ExpressionIssue] = []
        minimum = domain.get("min")
        maximum = domain.get("max")
        if _is_number(minimum):
            include_min = domain.get("include_min", True)
            if (value < minimum) if include_min else (value <= minimum):
                issues.append(
                    ExpressionIssue(
                        "out_of_domain",
                        f"{prefix}: значение {value:g} параметра «{code}» ниже допустимого минимума {minimum:g}",
                    )
                )
        if _is_number(maximum):
            include_max = domain.get("include_max", True)
            if (value > maximum) if include_max else (value >= maximum):
                issues.append(
                    ExpressionIssue(
                        "out_of_domain",
                        f"{prefix}: значение {value:g} параметра «{code}» выше допустимого максимума {maximum:g}",
                    )
                )
        return issues
    if data_type == "bool":
        if not isinstance(value, bool):
            return [ExpressionIssue("invalid_value", f"{prefix}: значение параметра «{code}» должно быть логическим")]
        return []
    if data_type in ("cat", "ord"):
        if not isinstance(value, str):
            return [ExpressionIssue("invalid_value", f"{prefix}: значение параметра «{code}» должно быть строкой")]
        options = domain.get("options")
        if isinstance(options, list) and options and value not in options:
            return [
                ExpressionIssue(
                    "out_of_domain",
                    f"{prefix}: значение «{value}» отсутствует в списке допустимых значений параметра «{code}»",
                )
            ]
        return []
    if data_type == "layer":
        return [ExpressionIssue("invalid_value", f"{prefix}: параметр «{code}» является слоем и не может использоваться")]
    return [ExpressionIssue("invalid_value", f"{prefix}: неизвестный тип параметра «{code}»")]


def expression_issues(
    expression: Any,
    parameters: dict[str, OntologyParameter],
    prefix: str = "Выражение",
    depth: int = 0,
) -> list[ExpressionIssue]:
    """Проверяет дерево ConditionExpression и возвращает типизированные замечания."""
    if depth > MAX_EXPRESSION_DEPTH:
        return [ExpressionIssue("invalid_structure", f"{prefix}: превышена допустимая глубина вложенности")]
    if not isinstance(expression, dict):
        return [ExpressionIssue("invalid_structure", f"{prefix}: выражение должно быть объектом ConditionExpression")]
    node_type = expression.get("type")
    if node_type not in EXPRESSION_TYPES:
        return [
            ExpressionIssue(
                "invalid_structure",
                f"{prefix}: тип узла должен быть одним из: " + ", ".join(EXPRESSION_TYPES),
            )
        ]
    issues: list[ExpressionIssue] = []
    if node_type == "comparison":
        code = clean_text(expression.get("parameter_code"))
        parameter: OntologyParameter | None = None
        if not code:
            issues.append(ExpressionIssue("invalid_structure", f"{prefix}: укажите параметр"))
        elif code not in parameters:
            issues.append(
                ExpressionIssue("unknown_parameter", f"{prefix}: параметр «{code}» отсутствует в указанной версии онтологии")
            )
        else:
            parameter = parameters[code]
        operator = clean_text(expression.get("operator"))
        if operator not in COMPARISON_OPERATORS:
            issues.append(
                ExpressionIssue(
                    "invalid_operator",
                    f"{prefix}: оператор должен быть одним из: " + ", ".join(COMPARISON_OPERATORS),
                )
            )
        elif parameter is not None and operator not in TYPE_OPERATORS.get(parameter.data_type, ()):
            issues.append(
                ExpressionIssue(
                    "invalid_operator",
                    f"{prefix}: оператор {operator} недопустим для параметра «{code}» типа {parameter.data_type}",
                )
            )
        if parameter is not None:
            unit = clean_text(expression.get("unit"))
            if unit and _normalize_unit(unit) != _normalize_unit(parameter.unit):
                issues.append(
                    ExpressionIssue(
                        "unit_mismatch",
                        f"{prefix}: единица «{unit}» не совпадает с единицей параметра «{code}» ({parameter.unit or 'не задана'})",
                    )
                )
        value = expression.get("value")
        if value is None:
            issues.append(ExpressionIssue("invalid_value", f"{prefix}: укажите значение"))
        elif operator in ("in", "not_in"):
            if not isinstance(value, list) or not value:
                issues.append(
                    ExpressionIssue(
                        "invalid_value", f"{prefix}: значение для оператора {operator} должно быть непустым массивом"
                    )
                )
            elif parameter is not None:
                for index, item in enumerate(value, start=1):
                    issues.extend(_scalar_issues(parameter, item, f"{prefix}, элемент {index}"))
        elif isinstance(value, list | dict):
            issues.append(ExpressionIssue("invalid_value", f"{prefix}: для оператора {operator} укажите одно значение"))
        elif parameter is not None:
            issues.extend(_scalar_issues(parameter, value, prefix))
    elif node_type == "logical":
        if clean_text(expression.get("op")) not in ("and", "or"):
            issues.append(ExpressionIssue("invalid_structure", f"{prefix}: логическая операция должна быть and или or"))
        args = expression.get("args")
        if not isinstance(args, list) or not args:
            issues.append(
                ExpressionIssue("invalid_structure", f"{prefix}: группа условий должна содержать хотя бы один аргумент")
            )
        else:
            for index, arg in enumerate(args, start=1):
                issues.extend(expression_issues(arg, parameters, f"{prefix}, аргумент {index}", depth + 1))
    elif node_type == "not":
        if expression.get("arg") is None:
            issues.append(ExpressionIssue("invalid_structure", f"{prefix}: отрицание должно содержать аргумент"))
        else:
            issues.extend(expression_issues(expression.get("arg"), parameters, f"{prefix}, отрицание", depth + 1))
    elif node_type == "truthy":
        code = clean_text(expression.get("parameter_code"))
        if not code:
            issues.append(ExpressionIssue("invalid_structure", f"{prefix}: укажите параметр"))
        elif code not in parameters:
            issues.append(
                ExpressionIssue("unknown_parameter", f"{prefix}: параметр «{code}» отсутствует в указанной версии онтологии")
            )
        elif parameters[code].data_type != "bool":
            issues.append(ExpressionIssue("invalid_value", f"{prefix}: параметр «{code}» должен быть логическим"))
    return issues


def validate_expression(
    expression: Any,
    parameters_by_code: dict[str, OntologyParameter],
    prefix: str = "Выражение",
) -> list[str]:
    """Проверка кодов, операторов, типов, области значений и единиц. Пустой список означает отсутствие ошибок."""
    return [issue.message for issue in expression_issues(expression, parameters_by_code, prefix)]


def mentioned_parameters(expression: Any, depth: int = 0) -> set[str]:
    """Коды параметров, упомянутых в выражении."""
    if depth > MAX_EXPRESSION_DEPTH or not isinstance(expression, dict):
        return set()
    node_type = expression.get("type")
    if node_type in ("comparison", "truthy"):
        code = clean_text(expression.get("parameter_code"))
        return {code} if code else set()
    if node_type == "logical":
        result: set[str] = set()
        for arg in expression.get("args") or []:
            result |= mentioned_parameters(arg, depth + 1)
        return result
    if node_type == "not":
        return mentioned_parameters(expression.get("arg"), depth + 1)
    return set()


# ---------------------------------------------------------------------------
# Интервальные «коробки»
# ---------------------------------------------------------------------------

Interval = dict[str, Any]
Box = dict[str, Interval]

INVERSE_OPERATOR = {">=": "<", ">": "<=", "<=": ">", "<": ">="}
LOWER_OPERATORS = (">=", ">")


def _interval(
    lower: float | None = None,
    upper: float | None = None,
    lower_inclusive: bool = True,
    upper_inclusive: bool = True,
) -> Interval:
    return {
        "lower": lower,
        "lower_inclusive": lower_inclusive,
        "upper": upper,
        "upper_inclusive": upper_inclusive,
    }


def _stricter_lower(a: Interval, b: Interval) -> tuple[float | None, bool]:
    if a["lower"] is None:
        return b["lower"], b["lower_inclusive"]
    if b["lower"] is None:
        return a["lower"], a["lower_inclusive"]
    if abs(a["lower"] - b["lower"]) <= EPS:
        return a["lower"], a["lower_inclusive"] and b["lower_inclusive"]
    return (a["lower"], a["lower_inclusive"]) if a["lower"] > b["lower"] else (b["lower"], b["lower_inclusive"])


def _stricter_upper(a: Interval, b: Interval) -> tuple[float | None, bool]:
    if a["upper"] is None:
        return b["upper"], b["upper_inclusive"]
    if b["upper"] is None:
        return a["upper"], a["upper_inclusive"]
    if abs(a["upper"] - b["upper"]) <= EPS:
        return a["upper"], a["upper_inclusive"] and b["upper_inclusive"]
    return (a["upper"], a["upper_inclusive"]) if a["upper"] < b["upper"] else (b["upper"], b["upper_inclusive"])


def _interval_intersection(a: Interval, b: Interval) -> Interval:
    lower, lower_inclusive = _stricter_lower(a, b)
    upper, upper_inclusive = _stricter_upper(a, b)
    return _interval(lower, upper, lower_inclusive, upper_inclusive)


def _interval_empty(interval: Interval) -> bool:
    lower, upper = interval["lower"], interval["upper"]
    if lower is None or upper is None:
        return False
    if lower > upper + EPS:
        return True
    if abs(lower - upper) <= EPS:
        return not (interval["lower_inclusive"] and interval["upper_inclusive"])
    return False


def _interval_point(interval: Interval) -> bool:
    lower, upper = interval["lower"], interval["upper"]
    return (
        lower is not None
        and upper is not None
        and abs(lower - upper) <= EPS
        and interval["lower_inclusive"]
        and interval["upper_inclusive"]
    )


def _interval_unbounded(interval: Interval) -> bool:
    return interval["lower"] is None and interval["upper"] is None


def _side_violation(
    inner_value: float | None,
    inner_inclusive: bool,
    outer_value: float | None,
    outer_inclusive: bool,
    lower_side: bool,
    ignore_unbounded: bool,
) -> bool:
    if outer_value is None:
        return False
    if inner_value is None:
        return not ignore_unbounded
    if abs(inner_value - outer_value) <= EPS:
        return inner_inclusive and not outer_inclusive
    return inner_value < outer_value if lower_side else inner_value > outer_value


def box_is_empty(box: Box) -> bool:
    return any(_interval_empty(interval) for interval in box.values())


def normalize_box(expression: Any, parameters: dict[str, OntologyParameter]) -> Box | None:
    """Строит интервальную коробку для `comparison` и логического `and` по числовым параметрам.

    Для `or`, `not`, `truthy`, категориальных и логических параметров, операторов `!=`, `in`, `not_in`
    возвращает `None`: выражение не сводится к интервалам и требует упрощения или ручной проверки.
    """
    if not isinstance(expression, dict):
        return None
    node_type = expression.get("type")
    if node_type == "comparison":
        code = clean_text(expression.get("parameter_code"))
        parameter = parameters.get(code)
        if parameter is None or parameter.data_type != "num":
            return None
        value = expression.get("value")
        if not _is_number(value):
            return None
        number = float(value)
        operator = clean_text(expression.get("operator"))
        if operator == ">=":
            return {code: _interval(lower=number)}
        if operator == ">":
            return {code: _interval(lower=number, lower_inclusive=False)}
        if operator == "<=":
            return {code: _interval(upper=number)}
        if operator == "<":
            return {code: _interval(upper=number, upper_inclusive=False)}
        if operator == "=":
            return {code: _interval(lower=number, upper=number)}
        return None
    if node_type == "logical" and clean_text(expression.get("op")) == "and":
        args = expression.get("args")
        if not isinstance(args, list) or not args:
            return None
        result: Box = {}
        for arg in args:
            part = normalize_box(arg, parameters)
            if part is None:
                return None
            for code, interval in part.items():
                result[code] = _interval_intersection(result[code], interval) if code in result else interval
        return result
    return None


def negate_box(expression: Any, parameters: dict[str, OntologyParameter]) -> Box | None:
    """Коробка дополнения для одиночного сравнения `>=`, `>`, `<=`, `<` по числовому параметру."""
    if not isinstance(expression, dict) or expression.get("type") != "comparison":
        return None
    operator = clean_text(expression.get("operator"))
    if operator not in INVERSE_OPERATOR:
        return None
    inverted = {**expression, "operator": INVERSE_OPERATOR[operator]}
    return normalize_box(inverted, parameters)


def intersect_boxes(first: Box, second: Box) -> Box:
    """Пересечение двух коробок по всем параметрам, ограниченным хотя бы в одной из них."""
    result: Box = dict(first)
    for code, interval in second.items():
        result[code] = _interval_intersection(result[code], interval) if code in result else interval
    return result


def boxes_intersect(box1: Box, box2: Box) -> bool:
    """Коробки пересекаются, если по каждому общему параметру `max(нижних) ≤ min(верхних)`.

    Включительность границ учитывается: интервалы `A ≥ 5` и `A ≤ 5` имеют общую точку, а `A > 5` и `A ≤ 5` – нет.
    Параметры, ограниченные только в одной коробке, пересечение не сужают.
    """
    if box_is_empty(box1) or box_is_empty(box2):
        return False
    for code in box1.keys() & box2.keys():
        if _interval_empty(_interval_intersection(box1[code], box2[code])):
            return False
    return True


def boxes_touch_only(box1: Box, box2: Box) -> bool:
    """Коробки пересекаются, но только в граничной точке по общему параметру (из-за `≥` и `≤`)."""
    if not boxes_intersect(box1, box2):
        return False
    for code in box1.keys() & box2.keys():
        common = _interval_intersection(box1[code], box2[code])
        if _interval_point(common) and not _interval_point(box1[code]) and not _interval_point(box2[code]):
            return True
    return False


def boxes_overlap_on_shared(box1: Box, box2: Box) -> bool:
    """Пересечение по общим параметрам, при условии что хотя бы один общий параметр есть."""
    if not (box1.keys() & box2.keys()):
        return False
    return boxes_intersect(box1, box2)


def box_violations(inner: Box, outer: Box, ignore_unbounded: bool = False) -> list[str]:
    """Коды параметров, по которым `inner` выходит за пределы `outer`."""
    if box_is_empty(inner):
        return []
    result: list[str] = []
    for code, outer_interval in outer.items():
        inner_interval = inner.get(code)
        if inner_interval is None:
            if not ignore_unbounded and not _interval_unbounded(outer_interval):
                result.append(code)
            continue
        if _side_violation(
            inner_interval["lower"],
            inner_interval["lower_inclusive"],
            outer_interval["lower"],
            outer_interval["lower_inclusive"],
            True,
            ignore_unbounded,
        ) or _side_violation(
            inner_interval["upper"],
            inner_interval["upper_inclusive"],
            outer_interval["upper"],
            outer_interval["upper_inclusive"],
            False,
            ignore_unbounded,
        ):
            result.append(code)
    return result


def box_inside(inner: Box, outer: Box, ignore_unbounded: bool = False) -> bool:
    """`inner ⊆ outer`: `lower(inner) ≥ lower(outer)` и `upper(inner) ≤ upper(outer)` по параметрам `outer`."""
    return not box_violations(inner, outer, ignore_unbounded)


# ---------------------------------------------------------------------------
# Контекст проверок и результат группы
# ---------------------------------------------------------------------------


@dataclass
class PairInfo:
    code: str
    function_code: str
    phase_code: str
    id: int | None = None
    fo_mode: str = ""
    significant_attributes: list[str] = field(default_factory=list)


SourceLookup = Callable[[str, int | None, str | None], bool | None]


@dataclass
class CheckContext:
    parameters: dict[str, OntologyParameter]
    pairs: list[PairInfo] = field(default_factory=list)
    phase_ranges: dict[str, dict[str, tuple[float | None, float | None]]] = field(default_factory=dict)
    source_exists: SourceLookup | None = None
    ontology_version: str = ""


@dataclass
class GroupResult:
    group: str
    scope: int
    violations: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    extra: dict[str, Any] = field(default_factory=dict)


def _violation(
    group: str,
    scope: int,
    obj: str,
    text: str,
    kind: str,
    *,
    statements: list[str] | None = None,
    pair: str | None = None,
) -> dict[str, Any]:
    label, stage = ERROR_KINDS[kind]
    return {
        "group": group,
        "group_label": GROUP_LABELS[group],
        "scope": scope,
        "object": obj,
        "statement_codes": list(statements or []),
        "pair": pair,
        "violation": text,
        "error_kind": kind,
        "error_kind_label": label,
        "decision": decision_for(stage),
        "return_stage": stage,
        "new_version": None,
        "status": "open",
    }


def _pair_label(function_code: str, phase_code: str) -> str:
    return f"{function_code} × {phase_code}"


def _group_by_pair(statements: list[dict[str, Any]]) -> dict[tuple[str, str], list[dict[str, Any]]]:
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for statement in statements:
        key = (clean_text(statement.get("function_code")), clean_text(statement.get("phase_code")))
        groups.setdefault(key, []).append(statement)
    return groups


def _strategy_tokens(value: Any) -> list[str]:
    return [token for token in re.split(r"[,;/\s]+", clean_text(value)) if token]


# ---------------------------------------------------------------------------
# Группа 1. Типы и области
# ---------------------------------------------------------------------------


def check_types(statements: list[dict[str, Any]], ctx: CheckContext) -> GroupResult:
    scope = len(statements)
    result = GroupResult("types", scope)
    known_pairs = {(pair.function_code, pair.phase_code) for pair in ctx.pairs}
    for statement in statements:
        code = clean_text(statement.get("code")) or "без кода"
        function_code = clean_text(statement.get("function_code"))
        phase_code = clean_text(statement.get("phase_code"))
        pair_text = _pair_label(function_code, phase_code)
        obj = f"Утверждение {code}"

        def add(text: str, kind: str, _code: str = code, _obj: str = obj, _pair: str = pair_text) -> None:
            result.violations.append(
                _violation("types", scope, _obj, text, kind, statements=[_code], pair=_pair)
            )

        kind = clean_text(statement.get("kind"))
        if kind not in STATEMENT_KINDS:
            add("Вид утверждения должен быть одним из: " + ", ".join(STATEMENT_KINDS), "invalid_kind")
        elif kind == "mode_rule" and clean_text(statement.get("mode")) not in MODE_RULE_MODES:
            add("Для правила режима укажите режим ОА или КУ", "invalid_kind")
        boundary_class = clean_text(statement.get("boundary_class"))
        if boundary_class and boundary_class not in BOUNDARY_CLASSES:
            add("Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES), "invalid_kind")
        invalid_tokens = [token for token in _strategy_tokens(statement.get("strategy")) if token not in STRATEGY_TOKENS]
        if invalid_tokens:
            add("Стратегия содержит недопустимые значения: " + ", ".join(invalid_tokens), "invalid_kind")
        if ctx.pairs and (function_code, phase_code) not in known_pairs:
            add(f"Пара «{pair_text}» отсутствует среди пар этапа 5", "unknown_pair")
        for issue in expression_issues(statement.get("expression"), ctx.parameters, f"Утверждение {code}"):
            add(issue.message, issue.kind)
    return result


# ---------------------------------------------------------------------------
# Группа 2. Однозначность
# ---------------------------------------------------------------------------


def _statement_box(
    statement: dict[str, Any], ctx: CheckContext
) -> Box | None:
    return normalize_box(statement.get("expression"), ctx.parameters)


def check_uniqueness(statements: list[dict[str, Any]], ctx: CheckContext) -> GroupResult:
    groups = _group_by_pair(statements)
    scope = len(groups)
    result = GroupResult("uniqueness", scope)

    def add(text: str, kind: str, codes: list[str], pair_text: str) -> None:
        result.violations.append(
            _violation("uniqueness", scope, f"Пара {pair_text}", text, kind, statements=codes, pair=pair_text)
        )

    for (function_code, phase_code), items in groups.items():
        pair_text = _pair_label(function_code, phase_code)
        rules = [
            item
            for item in items
            if clean_text(item.get("kind")) == "mode_rule" and clean_text(item.get("mode")) in MODE_RULE_MODES
        ]
        boxes: list[tuple[dict[str, Any], Box]] = []
        for rule in rules:
            box = _statement_box(rule, ctx)
            if box is None:
                add(
                    f"Правило режима {rule.get('code')} не сводится к интервальной коробке. "
                    "Требуется упрощение выражения или ручная проверка",
                    "needs_simplification",
                    [clean_text(rule.get("code"))],
                    pair_text,
                )
            else:
                boxes.append((rule, box))
        for index, (first, first_box) in enumerate(boxes):
            for second, second_box in boxes[index + 1 :]:
                if not boxes_intersect(first_box, second_box):
                    continue
                codes = [clean_text(first.get("code")), clean_text(second.get("code"))]
                first_mode = clean_text(first.get("mode"))
                second_mode = clean_text(second.get("mode"))
                if boxes_touch_only(first_box, second_box):
                    add(
                        f"Правила {codes[0]} ({first_mode}) и {codes[1]} ({second_mode}) пересекаются только "
                        "в граничной точке. Уточните знак: «≥» или «>», «≤» или «<»",
                        "boundary_point",
                        codes,
                        pair_text,
                    )
                elif first_mode != second_mode:
                    add(
                        f"Правила режимов ОА и КУ ({codes[0]} и {codes[1]}) пересекаются: "
                        "одна и та же точка попадает в оба режима",
                        "mode_overlap",
                        codes,
                        pair_text,
                    )
                else:
                    add(
                        f"Несколько правил режима {first_mode} ({codes[0]} и {codes[1]}) "
                        "действуют в одной точке. Оставьте одно правило",
                        "duplicate_rule",
                        codes,
                        pair_text,
                    )
        accepting = [item for item in items if clean_text(item.get("kind")) == "accepting"]
        rejecting = [item for item in items if clean_text(item.get("kind")) == "rejecting"]
        for accepted in accepting:
            accepted_box = _statement_box(accepted, ctx)
            for rejected in rejecting:
                rejected_box = _statement_box(rejected, ctx)
                if accepted_box is None or rejected_box is None:
                    continue
                if not boxes_overlap_on_shared(accepted_box, rejected_box):
                    continue
                codes = [clean_text(accepted.get("code")), clean_text(rejected.get("code"))]
                if boxes_touch_only(accepted_box, rejected_box):
                    add(
                        f"Принимающее {codes[0]} и отвергающее {codes[1]} утверждения пересекаются только "
                        "в граничной точке. Уточните знак",
                        "boundary_point",
                        codes,
                        pair_text,
                    )
                else:
                    add(
                        f"Принимающее {codes[0]} и отвергающее {codes[1]} утверждения противоречат друг другу "
                        "в пересечении областей",
                        "contradiction",
                        codes,
                        pair_text,
                    )
        for item in accepting + rejecting:
            if _statement_box(item, ctx) is None:
                result.warnings.append(
                    f"Утверждение {item.get('code')} не сводится к интервалам: противоречия с ним не проверены"
                )
    return result


# ---------------------------------------------------------------------------
# Группа 3. Вложенность
# ---------------------------------------------------------------------------


def _phase_box(phase_ranges: dict[str, tuple[float | None, float | None]]) -> Box:
    box: Box = {}
    for code, (lower, upper) in phase_ranges.items():
        if lower is None and upper is None:
            continue
        box[code] = _interval(lower=lower, upper=upper)
    return box


def check_nesting(statements: list[dict[str, Any]], ctx: CheckContext) -> GroupResult:
    groups = _group_by_pair(statements)
    scope = len(groups)
    result = GroupResult("nesting", scope)

    def add(text: str, kind: str, codes: list[str], pair_text: str) -> None:
        result.violations.append(
            _violation("nesting", scope, f"Пара {pair_text}", text, kind, statements=codes, pair=pair_text)
        )

    for (function_code, phase_code), items in groups.items():
        pair_text = _pair_label(function_code, phase_code)
        oep: Box = {}
        oep_defined = False
        oep_exact = True
        for item in items:
            kind = clean_text(item.get("kind"))
            if kind not in ("accepting", "rejecting"):
                continue
            box = (
                normalize_box(item.get("expression"), ctx.parameters)
                if kind == "accepting"
                else negate_box(item.get("expression"), ctx.parameters)
            )
            if box is None:
                oep_exact = False
                add(
                    f"Утверждение {item.get('code')} не сводится к интервальной коробке. "
                    "Требуется упрощение выражения или ручная проверка",
                    "needs_simplification",
                    [clean_text(item.get("code"))],
                    pair_text,
                )
                continue
            oep = intersect_boxes(oep, box)
            oep_defined = True
        dependants = [
            item
            for item in items
            if clean_text(item.get("kind")) in ("mode_rule", "narrowing_rule")
            and (clean_text(item.get("kind")) != "mode_rule" or clean_text(item.get("mode")) in MODE_RULE_MODES)
        ]
        if not oep_exact:
            continue
        if not oep_defined:
            if dependants:
                add(
                    "У пары есть правила режима или сужения, но принимающие и отвергающие утверждения "
                    "не заданы: вложенность в ОЭП проверить нельзя",
                    "oep_undefined",
                    [clean_text(item.get("code")) for item in dependants],
                    pair_text,
                )
            continue
        for item in dependants:
            code = clean_text(item.get("code"))
            kind = clean_text(item.get("kind"))
            box = normalize_box(item.get("expression"), ctx.parameters)
            if box is None:
                add(
                    f"Утверждение {code} не сводится к интервальной коробке. "
                    "Требуется упрощение выражения или ручная проверка",
                    "needs_simplification",
                    [code],
                    pair_text,
                )
                continue
            wider = box_violations(box, oep)
            if not wider:
                continue
            parameters_text = ", ".join(wider)
            if kind == "narrowing_rule":
                add(
                    f"СОЭП ({code}) шире ОЭП по параметрам: {parameters_text}. Нарушено СОЭП ⊆ ОЭП",
                    "rod_wider",
                    [code],
                    pair_text,
                )
            elif clean_text(item.get("mode")) == "ОА":
                add(
                    f"ООА ({code}) шире ОЭП по параметрам: {parameters_text}. Нарушено ООА ⊆ ОЭП",
                    "ooa_wider",
                    [code],
                    pair_text,
                )
            else:
                add(
                    f"Правило режима КУ ({code}) шире ОЭП по параметрам: {parameters_text}",
                    "mode_wider",
                    [code],
                    pair_text,
                )
        ranges = ctx.phase_ranges.get(phase_code)
        if ranges:
            phase_box = _phase_box(ranges)
            wider_than_phase = box_violations(oep, phase_box, ignore_unbounded=True)
            if wider_than_phase:
                add(
                    f"ОЭП шире области фазы {phase_code} по параметрам: {', '.join(wider_than_phase)}. "
                    "Нарушено ОЭП ⊆ фаза",
                    "oep_wider_phase",
                    [
                        clean_text(item.get("code"))
                        for item in items
                        if clean_text(item.get("kind")) in ("accepting", "rejecting")
                    ],
                    pair_text,
                )
    return result


# ---------------------------------------------------------------------------
# Группа 4. Полнота
# ---------------------------------------------------------------------------


def check_completeness(statements: list[dict[str, Any]], ctx: CheckContext) -> GroupResult:
    pairs = ctx.pairs
    scope = len(pairs)
    result = GroupResult("completeness", scope)
    significant = {code for code, parameter in ctx.parameters.items() if parameter.is_significant}
    result.extra["pairs"] = []
    if not pairs:
        result.violations.append(
            _violation(
                "completeness",
                scope,
                "Пары этапа 5",
                "Пары «функция × фаза» не заданы: полноту спецификации проверить нельзя",
                "no_pairs",
            )
        )
        result.extra["kappa_spec"] = 0.0
        result.extra["required"] = 0
        result.extra["covered"] = 0
        return result
    if not statements:
        result.violations.append(
            _violation("completeness", scope, "Спецификация", "В спецификации нет ни одного утверждения", "empty_specification")
        )
    if not significant:
        result.warnings.append("В онтологии нет значимых параметров: полнота проверена формально")
    groups = _group_by_pair(statements)
    required_total = 0
    covered_total = 0
    for pair in pairs:
        items = groups.get((pair.function_code, pair.phase_code), [])
        mentioned: set[str] = set()
        for item in items:
            if clean_text(item.get("kind")) in CONSTRAINT_KINDS:
                mentioned |= mentioned_parameters(item.get("expression"))
        if pair.significant_attributes:
            bound = {code for code in pair.significant_attributes if code in significant}
        else:
            bound = set(significant)
        bound |= mentioned & significant
        covered = bound & mentioned
        missing = sorted(bound - mentioned)
        required_total += len(bound)
        covered_total += len(covered)
        result.extra["pairs"].append(
            {
                "pair": _pair_label(pair.function_code, pair.phase_code),
                "required": len(bound),
                "covered": len(covered),
                "missing": missing,
            }
        )
        if missing:
            pair_text = _pair_label(pair.function_code, pair.phase_code)
            result.violations.append(
                _violation(
                    "completeness",
                    scope,
                    f"Пара {pair_text}",
                    "Значимые параметры без ограничения и без явного разрешения: " + ", ".join(missing),
                    "missing_constraint",
                    pair=pair_text,
                )
            )
    result.extra["required"] = required_total
    result.extra["covered"] = covered_total
    result.extra["kappa_spec"] = (covered_total / required_total) if required_total else 1.0
    return result


# ---------------------------------------------------------------------------
# Группа 5. Прослеживаемость
# ---------------------------------------------------------------------------


def _source_ref_text(ref: Any) -> str:
    if not isinstance(ref, dict):
        return ""
    label = SOURCE_TYPE_LABELS.get(clean_text(ref.get("type")), clean_text(ref.get("type")))
    identity = clean_text(ref.get("code")) or (str(ref.get("id")) if ref.get("id") is not None else "")
    return f"{label} {identity}".strip()


def check_traceability(statements: list[dict[str, Any]], ctx: CheckContext) -> GroupResult:
    scope = len(statements)
    result = GroupResult("traceability", scope)
    for statement in statements:
        code = clean_text(statement.get("code")) or "без кода"
        pair_text = _pair_label(clean_text(statement.get("function_code")), clean_text(statement.get("phase_code")))
        obj = f"Утверждение {code}"

        def add(text: str, kind: str, _code: str = code, _obj: str = obj, _pair: str = pair_text) -> None:
            result.violations.append(
                _violation("traceability", scope, _obj, text, kind, statements=[_code], pair=_pair)
            )

        ref = statement.get("source_ref")
        if not isinstance(ref, dict) or not ref:
            add("Не указан источник обоснования (source_ref)", "missing_source")
            continue
        source_type = clean_text(ref.get("type"))
        if source_type not in SOURCE_TYPES:
            add("Тип источника должен быть одним из: " + ", ".join(SOURCE_TYPES), "invalid_source")
            continue
        raw_id = ref.get("id")
        source_code = clean_text(ref.get("code"))
        if raw_id is not None and (isinstance(raw_id, bool) or not isinstance(raw_id, int)):
            add("Идентификатор источника должен быть целым числом", "invalid_source")
            continue
        if raw_id is None and not source_code:
            add("Укажите идентификатор или код источника", "invalid_source")
            continue
        if ctx.source_exists is None:
            continue
        exists = ctx.source_exists(source_type, raw_id, source_code or None)
        if exists is None:
            result.warnings.append(
                f"Утверждение {code}: существование источника «{_source_ref_text(ref)}» проверить нельзя, "
                "реестр этого типа ещё не реализован"
            )
        elif not exists:
            add(f"Источник «{_source_ref_text(ref)}» не найден в реестрах проекта", "source_not_found")
    return result


# ---------------------------------------------------------------------------
# Реестры источников и контекст проекта
# ---------------------------------------------------------------------------


def source_exists(
    db: Session, project_id: int, source_type: str, source_id: int | None, source_code: str | None
) -> bool | None:
    """Существование источника в реестре проекта. `None` – проверка для типа невозможна."""

    def by_id_or_code(model: Any) -> bool:
        query = db.query(model.id).filter(model.project_id == project_id)
        if source_id is not None:
            return query.filter(model.id == source_id).first() is not None
        return query.filter(model.code == source_code).first() is not None

    if source_type == "requirement":
        return by_id_or_code(NormativeRequirement)
    if source_type == "statement":
        return by_id_or_code(NormativeStatement)
    if source_type == "event":
        return by_id_or_code(DegradationEvent)
    if source_type == "fallback":
        return by_id_or_code(FallbackState)
    if source_type == "test":
        return None
    if source_type == "boundary":
        if source_id is not None:
            return (
                db.query(BoundaryAttribute.id)
                .join(BoundaryPair, BoundaryPair.id == BoundaryAttribute.pair_id)
                .filter(BoundaryAttribute.id == source_id, BoundaryPair.project_id == project_id)
                .first()
                is not None
            )
        pair_code, _, attribute_code = (source_code or "").partition("/")
        pair = (
            db.query(BoundaryPair)
            .filter(BoundaryPair.project_id == project_id, BoundaryPair.code == pair_code)
            .first()
        )
        if pair is None:
            return False
        if not attribute_code:
            return True
        return (
            db.query(BoundaryAttribute.id)
            .filter(BoundaryAttribute.pair_id == pair.id, BoundaryAttribute.attribute_code == attribute_code)
            .first()
            is not None
        )
    if source_type == "calculation":
        if source_id is not None:
            return (
                db.query(CriterionAssessment.id)
                .join(BoundaryPair, BoundaryPair.id == CriterionAssessment.pair_id)
                .filter(CriterionAssessment.id == source_id, BoundaryPair.project_id == project_id)
                .first()
                is not None
            )
        pair_code, _, suffix = (source_code or "").partition(":")
        pair = (
            db.query(BoundaryPair)
            .filter(BoundaryPair.project_id == project_id, BoundaryPair.code == pair_code)
            .first()
        )
        if pair is None:
            return False
        if suffix == "ooa":
            return db.query(OoaAssessment.id).filter(OoaAssessment.pair_id == pair.id).first() is not None
        query = db.query(CriterionAssessment.id).filter(CriterionAssessment.pair_id == pair.id)
        if suffix:
            if suffix not in CALCULATION_SUFFIXES:
                return False
            query = query.filter(CriterionAssessment.criterion == suffix)
        return query.first() is not None
    if source_type == "risk":
        if source_id is not None:
            return (
                db.query(CriterionAssessment.id)
                .join(BoundaryPair, BoundaryPair.id == CriterionAssessment.pair_id)
                .filter(
                    CriterionAssessment.id == source_id,
                    CriterionAssessment.criterion == "risk",
                    BoundaryPair.project_id == project_id,
                )
                .first()
                is not None
            )
        return (
            db.query(DegradationEvent.id)
            .filter(DegradationEvent.project_id == project_id, DegradationEvent.code == source_code)
            .first()
            is not None
        )
    return False


def build_context(db: Session, spec: Specification) -> CheckContext:
    version, parameters = load_ontology(db, spec.project_id, spec.ontology_version)
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == spec.project_id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.id)
        .all()
    )
    phases = db.query(TripPhase).filter(TripPhase.project_id == spec.project_id).all()
    phase_ranges: dict[str, dict[str, tuple[float | None, float | None]]] = {}
    for phase in phases:
        ranges: dict[str, tuple[float | None, float | None]] = {}
        for item in phase_parameter_ranges(phase):
            low = item.get("calculated_min")
            high = item.get("calculated_max")
            if low is not None and high is not None:
                ranges[item["parameter_code"]] = (low, high)
        if ranges:
            phase_ranges[phase.code] = ranges
    project_id = spec.project_id
    return CheckContext(
        parameters=parameters,
        pairs=[
            PairInfo(
                id=pair.id,
                code=pair.code,
                function_code=pair.function_code,
                phase_code=pair.phase_code,
                fo_mode=pair.fo_mode,
                significant_attributes=list(pair.significant_attributes or []),
            )
            for pair in pairs
        ],
        phase_ranges=phase_ranges,
        source_exists=lambda source_type, source_id, source_code: source_exists(
            db, project_id, source_type, source_id, source_code
        ),
        ontology_version=version,
    )


def statement_to_dict(statement: SpecStatement) -> dict[str, Any]:
    return {
        "id": statement.id,
        "specification_id": statement.specification_id,
        "pair_id": statement.pair_id,
        "code": statement.code,
        "function_code": statement.function_code,
        "phase_code": statement.phase_code,
        "kind": statement.kind,
        "kind_label": STATEMENT_KIND_LABELS.get(statement.kind, statement.kind),
        "mode": statement.mode,
        "expression": statement.expression,
        "boundary_class": statement.boundary_class,
        "strategy": statement.strategy,
        "control_method": statement.control_method,
        "source_ref": statement.source_ref,
        "justification": statement.justification,
        "position": statement.position,
        "updated_at": statement.updated_at.isoformat() if statement.updated_at else None,
    }


# ---------------------------------------------------------------------------
# Запуск проверок и отчёт (форма 8.3)
# ---------------------------------------------------------------------------


def _violation_key(item: dict[str, Any]) -> tuple[str, str, str, str]:
    return (
        clean_text(item.get("group")),
        clean_text(item.get("object")),
        clean_text(item.get("error_kind")),
        clean_text(item.get("violation")),
    )


def carry_fixed(
    previous: list[dict[str, Any]], current_open: list[dict[str, Any]], version: str
) -> list[dict[str, Any]]:
    """Нарушения прошлого отчёта, исчезнувшие после правок, помечаются исправленными в версии спецификации."""
    current_keys = {_violation_key(item) for item in current_open}
    fixed: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str, str]] = set()
    for item in previous:
        key = _violation_key(item)
        if key in seen or key in current_keys:
            continue
        seen.add(key)
        if item.get("status") == "fixed":
            fixed.append(item)
        else:
            fixed.append({**item, "status": "fixed", "new_version": version})
    return fixed


FINGERPRINT_FIELDS = (
    "code",
    "function_code",
    "phase_code",
    "kind",
    "mode",
    "expression",
    "boundary_class",
    "strategy",
    "control_method",
    "source_ref",
    "justification",
)


def spec_fingerprint(spec: Specification) -> str:
    """Отпечаток состава спецификации: по нему видно, что утверждения изменились после проверок."""
    payload = {
        "ontology_version": spec.ontology_version,
        "assignment_method": spec.assignment_method,
        "statements": [
            {field_name: getattr(item, field_name) for field_name in FINGERPRINT_FIELDS}
            for item in sorted(spec.statements, key=lambda value: value.code)
        ],
    }
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _number_results(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{**item, "number": index} for index, item in enumerate(results, start=1)]


def run_checks(statements: list[dict[str, Any]], ctx: CheckContext) -> list[GroupResult]:
    return [
        check_types(statements, ctx),
        check_uniqueness(statements, ctx),
        check_nesting(statements, ctx),
        check_completeness(statements, ctx),
        check_traceability(statements, ctx),
    ]


def run_auto_checks(db: Session, spec: Specification, user: User | None) -> AutoCheckReport:
    """Выполняет пять групп проверок 8.3а, сохраняет отчёт и возвращает его."""
    ctx = build_context(db, spec)
    statements = [statement_to_dict(item) for item in spec.statements]
    groups = run_checks(statements, ctx)
    open_items = [violation for group in groups for violation in group.violations]
    previous = (
        db.query(AutoCheckReport)
        .filter(AutoCheckReport.specification_id == spec.id)
        .order_by(AutoCheckReport.id.desc())
        .first()
    )
    fixed = carry_fixed(list(previous.results or []), open_items, spec.version) if previous is not None else []
    completeness = next(group for group in groups if group.group == "completeness")
    kappa = float(completeness.extra.get("kappa_spec", 0.0))
    passed = not open_items and kappa >= 1.0 - EPS
    warnings = [warning for group in groups for warning in group.warnings]
    summary = {
        "fingerprint": spec_fingerprint(spec),
        "specification_version": spec.version,
        "ontology_version": ctx.ontology_version,
        "statements_count": len(statements),
        "pairs_count": len(ctx.pairs),
        "kappa_spec": round(kappa, 6),
        "kappa_required": completeness.extra.get("required", 0),
        "kappa_covered": completeness.extra.get("covered", 0),
        "kappa_pairs": completeness.extra.get("pairs", []),
        "open_count": len(open_items),
        "fixed_count": len(fixed),
        "warnings": warnings,
        "groups": [
            {
                "group": group.group,
                "label": GROUP_LABELS[group.group],
                "scope": group.scope,
                "violations_count": len(group.violations),
                "passed": not group.violations,
            }
            for group in groups
        ],
    }
    report = AutoCheckReport(
        specification_id=spec.id,
        run_at=utcnow(),
        passed=passed,
        results=_number_results(open_items + fixed),
        summary=summary,
        created_by_id=user.id if user is not None else None,
    )
    db.add(report)
    db.flush()
    return report


# ---------------------------------------------------------------------------
# Сборка черновика из этапов 5–7
# ---------------------------------------------------------------------------


def _clean_number(value: float) -> int | float:
    number = round(float(value), 6)
    return int(number) if number == int(number) else number


def _comparison(code: str, operator: str, value: float) -> dict[str, Any]:
    return {
        "type": "comparison",
        "parameter_code": code,
        "operator": operator,
        "value": _clean_number(value),
    }


def _conjunction(parts: list[dict[str, Any]]) -> dict[str, Any]:
    return parts[0] if len(parts) == 1 else {"type": "logical", "op": "and", "args": parts}


def next_statement_code(existing_codes: list[str]) -> str:
    maximum = 0
    for code in existing_codes:
        match = STATEMENT_CODE_PATTERN.match(code or "")
        if match:
            maximum = max(maximum, int(match.group(1)))
    return f"{STATEMENT_CODE_PREFIX}{maximum + 1:03d}"


def build_spec_from_stages(
    db: Session, project: Project, assignment_method: str = "restrictive"
) -> dict[str, Any]:
    """Собирает черновик спецификации по данным этапов 5–7.

    Возвращает `statements` (принимающие или отвергающие утверждения, правила режима, правила сужения),
    `fallback_states` (каталог РС) и `warnings` (чего не хватило для сборки).
    """
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.id)
        .all()
    )
    warnings: list[str] = []
    statements: list[dict[str, Any]] = []
    if not pairs:
        warnings.append("Пары «функция × фаза» этапа 5 не сформированы: утверждения не собраны")
    for pair in pairs:
        attributes = sorted(
            (item for item in pair.attributes if item.theta_final is not None), key=lambda item: item.id
        )
        if not attributes:
            warnings.append(f"Пара {pair.code}: нет границ с итоговым порогом θ*, утверждения не собраны")
            continue
        register = {(item.attribute_code, item.condition_operator): item for item in pair.register_entries}
        first = register.get((attributes[0].attribute_code, attributes[0].condition_operator))
        base = {
            "pair_id": pair.id,
            "function_code": pair.function_code,
            "phase_code": pair.phase_code,
        }
        for attribute in attributes:
            entry = register.get((attribute.attribute_code, attribute.condition_operator))
            operator = attribute.condition_operator
            if assignment_method == "permissive":
                kind = "accepting"
                expression_operator = operator
            else:
                kind = "rejecting"
                expression_operator = INVERSE_OPERATOR.get(operator, operator)
            if entry is None or not entry.boundary_class:
                warnings.append(
                    f"Пара {pair.code}, атрибут {attribute.attribute_code}: нет записи реестра границ "
                    "с классом, стратегией и способом контроля"
                )
            unit = f" {attribute.unit}" if attribute.unit else ""
            k_star = f", k* = {attribute.k_star}" if attribute.k_star else ""
            statements.append(
                {
                    **base,
                    "kind": kind,
                    "mode": None,
                    "expression": _comparison(attribute.attribute_code, expression_operator, attribute.theta_final),
                    "boundary_class": entry.boundary_class if entry else "",
                    "strategy": entry.strategy if entry else "",
                    "control_method": entry.control_method if entry else "",
                    "source_ref": {
                        "type": "boundary",
                        "id": attribute.id,
                        "code": f"{pair.code}/{attribute.attribute_code}",
                    },
                    "justification": (
                        f"Граница пары {pair.code}: θ* = {_clean_number(attribute.theta_final)}{unit}{k_star}"
                    ),
                }
            )
        mode_base = {
            **base,
            "boundary_class": first.boundary_class if first else "",
            "strategy": first.strategy if first else "",
            "control_method": first.control_method if first else "",
        }
        ooa: OoaAssessment | None = pair.ooa_assessment
        oa_allowed = bool(ooa is not None and ooa.ooa)
        if oa_allowed:
            oa_parts = [
                _comparison(
                    item.attribute_code,
                    item.condition_operator,
                    item.theta_oa if item.theta_oa is not None else item.theta_final,
                )
                for item in attributes
            ]
            statements.append(
                {
                    **mode_base,
                    "kind": "mode_rule",
                    "mode": "ОА",
                    "expression": _conjunction(oa_parts),
                    "source_ref": {"type": "calculation", "code": f"{pair.code}:ooa"},
                    "justification": f"ООА пары {pair.code}: КСР > МВР + Δ",
                }
            )
            if len(attributes) == 1:
                item = attributes[0]
                if item.theta_oa is not None and abs(item.theta_oa - item.theta_final) > EPS:
                    statements.append(
                        {
                            **mode_base,
                            "kind": "mode_rule",
                            "mode": "КУ",
                            "expression": _conjunction(
                                [
                                    _comparison(item.attribute_code, item.condition_operator, item.theta_final),
                                    _comparison(
                                        item.attribute_code,
                                        INVERSE_OPERATOR.get(item.condition_operator, item.condition_operator),
                                        item.theta_oa,
                                    ),
                                ]
                            ),
                            "source_ref": {
                                "type": "boundary",
                                "id": item.id,
                                "code": f"{pair.code}/{item.attribute_code}",
                            },
                            "justification": f"ОЭП пары {pair.code} за вычетом ООА",
                        }
                    )
            else:
                warnings.append(
                    f"Пара {pair.code}: правило КУ при нескольких границах задайте вручную, "
                    "дополнение области ОА не является интервальной коробкой"
                )
        else:
            statements.append(
                {
                    **mode_base,
                    "kind": "mode_rule",
                    "mode": "КУ",
                    "expression": _conjunction(
                        [_comparison(item.attribute_code, item.condition_operator, item.theta_final) for item in attributes]
                    ),
                    "source_ref": {
                        "type": "boundary",
                        "id": attributes[0].id,
                        "code": f"{pair.code}/{attributes[0].attribute_code}",
                    },
                    "justification": f"ОЭП пары {pair.code}: ОА недопустим, управление КУ",
                }
            )
        rods = (
            db.query(RodAssessment)
            .filter(
                RodAssessment.project_id == project.id,
                RodAssessment.function_code == pair.function_code,
                RodAssessment.phase_code == pair.phase_code,
            )
            .order_by(RodAssessment.state_code, RodAssessment.id)
            .all()
        )
        for rod in rods:
            if rod.rod_empty:
                warnings.append(
                    f"Пара {pair.code}, состояние {rod.state_code}: СОЭП пуста, правило сужения не собрано"
                )
                continue
            rule = rod.rule_expression if isinstance(rod.rule_expression, dict) else None
            if rule is not None and rule.get("type") in EXPRESSION_TYPES:
                expression: dict[str, Any] | None = rule
            elif rod.recalculated_threshold is not None:
                item = attributes[0]
                expression = _comparison(item.attribute_code, item.condition_operator, rod.recalculated_threshold)
            else:
                expression = None
            if expression is None:
                warnings.append(
                    f"Пара {pair.code}, состояние {rod.state_code}: нет выражения или пересчитанного порога, "
                    "правило сужения не собрано"
                )
                continue
            event_codes = [clean_text(code) for code in (rod.event_codes or []) if clean_text(code)]
            if not event_codes:
                warnings.append(
                    f"Пара {pair.code}, состояние {rod.state_code}: не указаны события этапа 6, "
                    "источник правила сужения не заполнен"
                )
            statements.append(
                {
                    **base,
                    "kind": "narrowing_rule",
                    "mode": None,
                    "expression": expression,
                    "boundary_class": rod.boundary_class or mode_base["boundary_class"],
                    "strategy": rod.strategy or mode_base["strategy"],
                    "control_method": mode_base["control_method"],
                    "source_ref": {"type": "event", "code": event_codes[0]} if event_codes else None,
                    "justification": f"СОЭП состояния {rod.state_code}, режим {rod.mode}",
                }
            )
    fallback_states = [
        {
            "code": item.code,
            "name": item.name,
            "level": item.level,
            "phase_codes": list(item.phase_codes or []),
            "required_functions": list(item.required_functions or []),
        }
        for item in db.query(FallbackState)
        .filter(FallbackState.project_id == project.id)
        .order_by(FallbackState.code)
        .all()
    ]
    if not fallback_states:
        warnings.append("Каталог резервных состояний этапа 7 пуст")
    return {"statements": statements, "fallback_states": fallback_states, "warnings": warnings}
