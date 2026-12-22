import math
import re
from typing import Any

from sqlalchemy.orm import Session, object_session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    CriterionAssessment,
    Function,
    FunctionalMappingCell,
    NormativeRequirement,
    NormativeStatement,
    Parameter,
    Project,
    TransportProfile,
    TripPhase,
)
from app.services.formula import FormulaError, evaluate_formula
from app.services.project_settings import DYNAMIC_MODEL_CODES

PAIR_CODE_PREFIX = "П-"
PAIR_CODE_PATTERN = re.compile(r"^П-(\d+)$")

PRIORITY_LABELS = {
    1: "ОА",
    2: "Критичная функция",
    3: "Исправленная клетка ФО₀",
    4: "Прочие",
    5: "НУ",
}

CRITERION_LABELS = {
    "normative": "Нормативный критерий",
    "dynamic": "Динамический критерий",
    "technical": "Технический критерий",
    "risk": "Риск-ориентированный критерий",
}

DYNAMIC_MODEL_LABELS = {
    "quadratic_water": "Квадратичная остановка и полоса движения (водный транспорт)",
    "deceleration_rail": "Постоянное замедление (железная дорога)",
    "deceleration_road": "Постоянное замедление (автомобильный транспорт)",
    "deceleration_generic": "Постоянное замедление (общий случай)",
    "quadratic_generic": "Квадратичная остановка (общий случай)",
}

QUADRATIC_MODELS = ("quadratic_water", "quadratic_generic")
DECELERATION_MODELS = ("deceleration_rail", "deceleration_road", "deceleration_generic")

DEFAULT_STAGE5_SETTINGS: dict[str, Any] = {
    "t_r": 10.0,
    "delta_s": 100.0,
    "z": 2.0,
    "z_safety": 2.33,
    "epsilon_r": 0.1,
    "delta_v": 0.5,
    "delta_kr": 0.0,
    "d_dispersal": 0.0,
    "rounding_step": 0.05,
}

PROFILE_FALLBACK_MODELS = {
    "sea": "quadratic_water",
    "river": "quadratic_water",
    "railway": "deceleration_rail",
    "road": "deceleration_road",
    "tram": "deceleration_road",
    "metro": "deceleration_road",
    "aviation": "deceleration_generic",
    "custom": "quadratic_generic",
}

OPERATOR_INVERSION = {
    ">=": "<",
    "<=": ">",
    ">": "<=",
    "<": ">=",
    "=": "!=",
    "!=": "=",
    "in": "not_in",
    "not_in": "in",
}

NUMERIC_OPERATORS = (">=", "<=", ">", "<", "=", "!=")
LOWER_OPERATORS = (">=", ">")
UPPER_OPERATORS = ("<=", "<")


class Stage5Error(ValueError):
    """Ошибка проверки данных или критериев этапа 5."""

    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__(". ".join(errors))


def clean_text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _as_float(value: Any, default: float | None = None) -> float | None:
    if isinstance(value, bool) or value is None:
        return default
    if isinstance(value, int | float):
        number = float(value)
        return number if math.isfinite(number) else default
    if isinstance(value, str):
        text = value.replace(",", ".").strip()
        if not text:
            return default
        try:
            number = float(text)
        except ValueError:
            return default
        return number if math.isfinite(number) else default
    return default


def _round(value: float | None, digits: int = 6) -> float | None:
    if value is None or not math.isfinite(value):
        return None
    return round(float(value), digits)


def _normalize_variable(name: str) -> str:
    return name.replace(".", "_")


def _normalize_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        text = clean_text(item)
        if text and text not in result:
            result.append(text)
    return result


# ---------------------------------------------------------------------------
# Настройки и модель
# ---------------------------------------------------------------------------


def project_stage5_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры процедур этапа 5 с учётом project.settings.stage5."""
    result: dict[str, Any] = dict(DEFAULT_STAGE5_SETTINGS)
    raw = project.settings if isinstance(project.settings, dict) else {}
    nested = raw.get("stage5")
    if isinstance(nested, dict):
        for key in DEFAULT_STAGE5_SETTINGS:
            number = _as_float(nested.get(key))
            if number is not None:
                result[key] = number
    result["dynamic_model"] = resolve_dynamic_model(db, project)
    return result


def resolve_dynamic_model(db: Session, project: Project) -> str:
    """Выбирает динамическую модель: настройки проекта, профиль, умолчание вида транспорта."""
    raw = project.settings if isinstance(project.settings, dict) else {}
    nested = raw.get("stage5")
    if isinstance(nested, dict):
        code = clean_text(nested.get("dynamic_model"))
        if code in DYNAMIC_MODEL_CODES:
            return code
    profile = db.get(TransportProfile, project.transport_profile_id)
    if profile is not None:
        config = profile.config if isinstance(profile.config, dict) else {}
        criterion_models = config.get("criterion_models")
        if isinstance(criterion_models, dict):
            code = clean_text(criterion_models.get("dynamic"))
            if code in DYNAMIC_MODEL_CODES:
                return code
        if not profile.is_builtin:
            return "quadratic_generic"
        fallback = PROFILE_FALLBACK_MODELS.get(profile.code)
        if fallback in DYNAMIC_MODEL_CODES:
            return fallback
    return "quadratic_generic"


# ---------------------------------------------------------------------------
# Пары
# ---------------------------------------------------------------------------


def next_pair_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код пары вида П-01."""
    max_number = 0
    for (code,) in (
        db.query(BoundaryPair.code).filter(BoundaryPair.project_id == project_id).all()
    ):
        match = PAIR_CODE_PATTERN.match(code or "")
        if match:
            max_number = max(max_number, int(match.group(1)))
    return f"{PAIR_CODE_PREFIX}{max_number + 1:02d}"


def pair_priority(mode: str, is_critical: bool, correction: str) -> int:
    """Приоритет пары: 1 – ОА, 2 – критичная, 3 – исправленная, 4 – прочие, 5 – НУ."""
    candidates: list[int] = []
    if mode == "ОА":
        candidates.append(1)
    elif mode == "НУ":
        candidates.append(5)
    else:
        candidates.append(4)
    if clean_text(correction):
        candidates.append(3)
    if is_critical:
        candidates.append(2)
    return min(candidates) if candidates else 4


def _function_map(db: Session, project_id: int) -> dict[str, Function]:
    return {
        function.code: function
        for function in db.query(Function).filter(Function.project_id == project_id).all()
    }


def _phase_name_map(db: Session, project_id: int) -> dict[str, str]:
    return {
        code: name
        for code, name in db.query(TripPhase.code, TripPhase.name)
        .filter(TripPhase.project_id == project_id)
        .all()
    }


def _parameter_map(classification_parameters: Any) -> dict[str, Parameter]:
    if isinstance(classification_parameters, dict):
        return {
            code: parameter
            for code, parameter in classification_parameters.items()
            if isinstance(parameter, Parameter)
        }
    return {
        parameter.code: parameter
        for parameter in classification_parameters or []
        if isinstance(parameter, Parameter)
    }


def _significant_attributes(function: Function | None, parameters: list[Parameter]) -> list[str]:
    if function is None:
        return []
    names = {clean_text(function.name).casefold(), clean_text(function.code).casefold()}
    names.discard("")
    result: list[str] = []
    for parameter in parameters:
        if not parameter.is_significant:
            continue
        text = clean_text(parameter.typical_functions)
        if not text:
            continue
        tokens = {
            token.strip().casefold()
            for token in re.split(r"[,;\n]", text)
            if token.strip()
        }
        matched = bool(tokens & names) or any(
            name and name in text.casefold() for name in names
        )
        if matched and parameter.code not in result:
            result.append(parameter.code)
    return result


def _scope_matches(scope: list[str], candidates: list[str]) -> bool:
    if not scope:
        return True
    scope_values = {clean_text(item).casefold() for item in scope if clean_text(item)}
    if not scope_values:
        return True
    return any(clean_text(value).casefold() in scope_values for value in candidates if clean_text(value))


def applicable_statements(db: Session, pair: BoundaryPair) -> list[NormativeStatement]:
    """Утверждения этапа 2, применимые к паре по функции, фазе и режиму."""
    function = (
        db.query(Function)
        .filter(Function.project_id == pair.project_id, Function.code == pair.function_code)
        .first()
    )
    phase = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == pair.project_id, TripPhase.code == pair.phase_code)
        .first()
    )
    function_candidates = [pair.function_code]
    if function is not None:
        function_candidates.append(function.name)
    function_candidates.extend(pair.merged_function_codes or [])
    phase_candidates = [pair.phase_code]
    if phase is not None:
        phase_candidates.append(phase.name)
    records = (
        db.query(NormativeStatement)
        .filter(NormativeStatement.project_id == pair.project_id)
        .order_by(NormativeStatement.code, NormativeStatement.id)
        .all()
    )
    result: list[NormativeStatement] = []
    for statement in records:
        if statement.modes and pair.fo_mode not in (statement.modes or []):
            continue
        if not _scope_matches(statement.scope_functions or [], function_candidates):
            continue
        if not _scope_matches(statement.scope_phases or [], phase_candidates):
            continue
        result.append(statement)
    return result


def generate_pairs(db: Session, project: Project) -> dict[str, Any]:
    """Формирует и обновляет пары «функция × фаза» по клеткам ФО₀ с режимом не ВЫКЛ."""
    project_id = project.id
    functions = _function_map(db, project_id)
    parameters = classification_parameters_list(db, project_id)
    cells = (
        db.query(FunctionalMappingCell)
        .filter(
            FunctionalMappingCell.project_id == project_id,
            FunctionalMappingCell.mode != "ВЫКЛ",
        )
        .order_by(FunctionalMappingCell.function_code, FunctionalMappingCell.phase_code)
        .all()
    )
    existing = {
        (pair.function_code, pair.phase_code): pair
        for pair in db.query(BoundaryPair).filter(BoundaryPair.project_id == project_id).all()
    }
    created = 0
    updated = 0
    for cell in cells:
        function = functions.get(cell.function_code)
        key = (cell.function_code, cell.phase_code)
        pair = existing.get(key)
        if pair is None:
            pair = BoundaryPair(
                project_id=project_id,
                code=next_pair_code(db, project_id),
                function_code=cell.function_code,
                phase_code=cell.phase_code,
            )
            db.add(pair)
            db.flush()
            existing[key] = pair
            created += 1
        else:
            updated += 1
        is_critical = bool(function.is_critical) if function is not None else False
        correction = clean_text(cell.correction)
        pair.fo_mode = cell.mode
        pair.correction_code = correction[:50] if correction else None
        pair.is_critical = is_critical
        pair.priority = pair_priority(cell.mode, is_critical, correction)
        pair.significant_attributes = _significant_attributes(function, parameters)
        if cell.mode == "НУ" and not clean_text(pair.notes):
            supervision = clean_text(function.supervision) if function is not None else ""
            pair.notes = (
                f"Условия выполнения функции человеком: {supervision}"
                if supervision
                else "Требуется определить условия выполнения функции человеком"
            )
        statements = applicable_statements(db, pair)
        pair.normative_condition_codes = [statement.code for statement in statements]
        pair.updated_at = utcnow()

    all_pairs = (
        db.query(BoundaryPair).filter(BoundaryPair.project_id == project_id).all()
    )
    ordered = sorted(
        all_pairs,
        key=lambda item: (item.priority, item.function_code, item.phase_code, item.id),
    )
    for index, pair in enumerate(ordered, start=1):
        pair.sort_order = index
    db.flush()
    return {"created": created, "updated": updated, "total": len(all_pairs)}


# ---------------------------------------------------------------------------
# Нормативный критерий
# ---------------------------------------------------------------------------


def _flatten_comparisons(expression: Any, negate: bool = False) -> list[dict[str, Any]]:
    if not isinstance(expression, dict):
        return []
    node_type = expression.get("type")
    if node_type == "comparison":
        operator = clean_text(expression.get("operator"))
        return [
            {
                "parameter_code": clean_text(expression.get("parameter_code")),
                "operator": OPERATOR_INVERSION.get(operator, operator) if negate else operator,
                "value": expression.get("value"),
                "negated": negate,
            }
        ]
    if node_type == "not":
        return _flatten_comparisons(expression.get("arg"), not negate)
    if node_type == "logical":
        result: list[dict[str, Any]] = []
        for arg in expression.get("args") or []:
            result.extend(_flatten_comparisons(arg, negate))
        return result
    return []


def _invert_formula_threshold(
    parameter: Parameter,
    threshold: float,
    parameters: dict[str, Parameter],
) -> dict[str, Any] | None:
    """Пробует найти границу входного параметра по формуле расчётного параметра."""
    formula = clean_text(parameter.calc_formula)
    inputs = [clean_text(code) for code in (parameter.calc_inputs or []) if clean_text(code)]
    if not formula or len(inputs) != 1:
        return None
    input_code = inputs[0]
    input_parameter = parameters.get(input_code)
    if input_parameter is None:
        return None
    variable = _normalize_variable(input_code)
    domain = input_parameter.value_domain if isinstance(input_parameter.value_domain, dict) else {}
    low = _as_float(domain.get("min"))
    high = _as_float(domain.get("max"))
    if low is None or high is None or high <= low:
        return None

    def value_at(x: float) -> float | None:
        try:
            return evaluate_formula(formula, {variable: x})
        except FormulaError:
            return None

    low_value = value_at(low)
    high_value = value_at(high)
    if low_value is None or high_value is None:
        return None
    if low_value == high_value:
        return None
    ascending = high_value > low_value
    target_inside = (
        low_value <= threshold <= high_value
        if ascending
        else high_value <= threshold <= low_value
    )
    if not target_inside:
        return None
    left, right = low, high
    for _ in range(100):
        middle = (left + right) / 2
        middle_value = value_at(middle)
        if middle_value is None:
            return None
        if (middle_value < threshold) == ascending:
            left = middle
        else:
            right = middle
        if abs(right - left) <= 1e-7 * max(1.0, abs(low), abs(high)):
            break
    boundary = (left + right) / 2
    return {
        "input_parameter_code": input_code,
        "threshold": _round(boundary, 6),
        "recalc": f"{formula} = {threshold:g} → {input_code} ≈ {boundary:g}",
        "ascending": ascending,
    }


def compute_normative(
    pair: BoundaryPair,
    statements: list[NormativeStatement],
    classification_parameters: Any,
    *,
    manual_thresholds: list[dict[str, Any]] | None = None,
    manual_threshold: float | None = None,
    manual_operator: str | None = None,
    manual_unit: str | None = None,
    manual_recalc: str | None = None,
) -> dict[str, Any]:
    """Формирует список нормативных порогов и итоговый порог пары."""
    parameters = _parameter_map(classification_parameters)
    overrides = {
        (clean_text(item.get("statement_code")), clean_text(item.get("parameter_code"))): item
        for item in (manual_thresholds or [])
        if isinstance(item, dict)
    }
    entries: list[dict[str, Any]] = []
    needs_parameter = False
    for statement in statements:
        session = object_session(statement)
        requirement = (
            session.get(NormativeRequirement, statement.requirement_id)
            if session is not None and statement.requirement_id is not None
            else None
        )
        requirement_code = requirement.code if requirement is not None else ""
        comparisons = _flatten_comparisons(statement.expression)
        if not comparisons:
            entries.append(
                {
                    "statement_code": statement.code,
                    "requirement_code": requirement_code,
                    "parameter_code": None,
                    "operator": None,
                    "threshold": None,
                    "unit": None,
                    "recalc": None,
                    "implicit_threshold": None,
                    "explanation": "Выражение не является одиночным сравнением; укажите порог вручную",
                }
            )
        for comparison in comparisons:
            code = comparison["parameter_code"]
            operator = comparison["operator"]
            value = comparison["value"]
            parameter = parameters.get(code)
            if code and parameter is None:
                needs_parameter = True
            unit = parameter.unit if parameter is not None else None
            numeric_value = _as_float(value)
            entry = {
                "statement_code": statement.code,
                "requirement_code": requirement_code,
                "parameter_code": code or None,
                "operator": operator or None,
                "threshold": None,
                "unit": unit,
                "recalc": None,
                "implicit_threshold": None,
                "explanation": "",
            }
            if numeric_value is not None and operator in NUMERIC_OPERATORS:
                entry["threshold"] = numeric_value
                entry["explanation"] = (
                    f"{code} {operator} {numeric_value:g}"
                    + (f" {unit}" if unit else "")
                )
                if parameter is not None and parameter.is_calculated and parameter.calc_formula:
                    inversion = _invert_formula_threshold(parameter, numeric_value, parameters)
                    if inversion is not None:
                        entry["recalc"] = inversion["recalc"]
                        entry["explanation"] += (
                            f". Пересчёт через расчётный атрибут: {inversion['recalc']}"
                        )
                        input_code = inversion["input_parameter_code"]
                        input_parameter = parameters.get(input_code)
                        entry["input_parameter_code"] = input_code
                        entry["input_threshold"] = inversion["threshold"]
                        if input_parameter is not None and input_parameter.unit:
                            entry["unit"] = input_parameter.unit
                    else:
                        entry["explanation"] += (
                            ". Порог задан над расчётным параметром; требуется пересчёт через "
                            "расчётный атрибут"
                        )
            else:
                entry["explanation"] = (
                    f"Порог не является числовым сравнением: {operator} {value!r}"
                )
            override = overrides.get((statement.code, code))
            if override is not None:
                if override.get("threshold") is not None:
                    entry["threshold"] = _as_float(override.get("threshold"))
                if clean_text(override.get("operator")):
                    entry["operator"] = clean_text(override.get("operator"))
                if clean_text(override.get("recalc")):
                    entry["recalc"] = clean_text(override.get("recalc"))
                if clean_text(override.get("explanation")):
                    entry["explanation"] = clean_text(override.get("explanation"))
                if isinstance(override.get("implicit_threshold"), dict):
                    entry["implicit_threshold"] = override["implicit_threshold"]
            entries.append(entry)
        for implicit in statement.implicit_thresholds or []:
            if not isinstance(implicit, dict):
                continue
            entries.append(
                {
                    "statement_code": statement.code,
                    "requirement_code": requirement_code,
                    "parameter_code": None,
                    "operator": None,
                    "threshold": None,
                    "unit": None,
                    "recalc": None,
                    "implicit_threshold": {
                        "name": clean_text(implicit.get("name")),
                        "meaning": clean_text(implicit.get("meaning")),
                        "stage": str(implicit.get("stage") or ""),
                    },
                    "explanation": (
                        "Неявный порог не заменяется числом; порог определяется на этапе "
                        f"{implicit.get('stage') or 'обоснования'}"
                    ),
                }
            )

    numeric = [entry for entry in entries if entry.get("threshold") is not None]
    lower = [entry for entry in numeric if entry.get("operator") in LOWER_OPERATORS]
    upper = [entry for entry in numeric if entry.get("operator") in UPPER_OPERATORS]
    threshold_value: float | None = None
    operator: str | None = None
    parameter_code: str | None = None
    unit: str | None = None
    recalc: str | None = manual_recalc
    if lower:
        best = max(lower, key=lambda item: item["threshold"])
        threshold_value = best["threshold"]
        operator = best["operator"]
        parameter_code = best.get("input_parameter_code") or best.get("parameter_code")
        unit = best.get("unit")
        recalc = recalc or best.get("recalc")
    if upper:
        best = min(upper, key=lambda item: item["threshold"])
        threshold_value = best["threshold"]
        operator = best["operator"]
        parameter_code = best.get("input_parameter_code") or best.get("parameter_code")
        unit = best.get("unit")
        recalc = recalc or best.get("recalc")
    if manual_threshold is not None:
        threshold_value = manual_threshold
        operator = manual_operator or operator or "<="
        unit = manual_unit if manual_unit is not None else unit
    elif manual_unit is not None:
        unit = manual_unit
    elif manual_operator is not None and operator is None:
        operator = manual_operator

    threshold_text: str | None = None
    implicit_entries = [
        entry for entry in entries if isinstance(entry.get("implicit_threshold"), dict)
    ]
    if implicit_entries:
        names = [
            entry["implicit_threshold"].get("name") or "не указан"
            for entry in implicit_entries
        ]
        threshold_text = "Неявный порог (" + ", ".join(names) + ")"

    if manual_threshold is not None or numeric or implicit_entries:
        status = "needs_parameter" if needs_parameter else "done"
    else:
        status = "needs_parameter" if needs_parameter else "draft"
    source_ref = ", ".join(statement.code for statement in statements) or None
    return {
        "thresholds": entries,
        "threshold_value": threshold_value,
        "threshold_text": threshold_text,
        "parameter_code": parameter_code,
        "operator": operator,
        "unit": unit,
        "recalc": recalc,
        "source_ref": source_ref,
        "status": status,
    }


# ---------------------------------------------------------------------------
# Динамический критерий
# ---------------------------------------------------------------------------


def _dynamic_number(
    inputs: dict[str, Any],
    key: str,
    default: float | None = None,
    *,
    required: bool = False,
    minimum: float | None = None,
    errors: list[str] | None = None,
) -> float | None:
    raw = inputs.get(key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if required:
            if errors is not None:
                errors.append(f"Не задан входной параметр «{key}»")
        return default
    value = _as_float(raw)
    if value is None:
        if errors is not None:
            errors.append(f"Параметр «{key}» должен быть числом")
        return default
    if minimum is not None and value < minimum:
        if errors is not None:
            errors.append(f"Параметр «{key}» должен быть не меньше {minimum:g}")
        return default
    return value


def compute_dynamic(model_code: str, inputs: dict[str, Any]) -> dict[str, Any]:
    """Рассчитывает динамический критерий для выбранной модели движения."""
    code = clean_text(model_code)
    if code not in DYNAMIC_MODEL_CODES:
        raise Stage5Error(
            [
                "Модель динамического критерия должна быть одной из: "
                + ", ".join(DYNAMIC_MODEL_CODES)
            ]
        )
    if not isinstance(inputs, dict):
        raise Stage5Error(["Входные данные динамического критерия должны быть объектом"])
    errors: list[str] = []
    v = _dynamic_number(inputs, "v", required=True, minimum=0, errors=errors)
    t_r = _dynamic_number(inputs, "t_r", 10.0, minimum=0, errors=errors) or 0.0
    delta_s = _dynamic_number(inputs, "delta_s", 100.0, minimum=0, errors=errors) or 0.0
    range_r = _dynamic_number(inputs, "R", required=True, errors=errors)
    u = _dynamic_number(inputs, "u", 0.0, errors=errors) or 0.0
    u_perp = _dynamic_number(inputs, "u_perp", 0.0, errors=errors) or 0.0
    z = _dynamic_number(inputs, "z", 2.0, minimum=0, errors=errors) or 0.0
    sigma = _dynamic_number(inputs, "sigma", 0.0, minimum=0, errors=errors) or 0.0
    delta_kr = _dynamic_number(inputs, "delta_kr", 0.0, minimum=0, errors=errors) or 0.0
    d_dispersal = _dynamic_number(inputs, "d_dispersal", 0.0, minimum=0, errors=errors) or 0.0
    width_limit = _dynamic_number(inputs, "width_limit", None, minimum=0, errors=errors)
    width_vehicle = _dynamic_number(inputs, "width_vehicle", None, minimum=0, errors=errors)
    length_vehicle = _dynamic_number(inputs, "length_vehicle", 0.0, minimum=0, errors=errors) or 0.0
    v_control_min = _dynamic_number(inputs, "v_control_min", None, minimum=0, errors=errors)
    mode = clean_text(inputs.get("mode")) or "single"
    if mode not in ("single", "crossing"):
        errors.append("Режим движения должен быть single или crossing")
    if code in QUADRATIC_MODELS:
        coefficient = _dynamic_number(inputs, "k_speed", required=True, minimum=0, errors=errors)
        coefficient_name = "k_speed"
    else:
        coefficient = _dynamic_number(
            inputs, "deceleration", required=True, minimum=0, errors=errors
        )
        coefficient_name = "deceleration"
    if coefficient is not None and coefficient <= 0:
        errors.append(
            f"Параметр «{coefficient_name}» должен быть положительным числом"
        )
    if errors:
        raise Stage5Error(errors)
    assert v is not None and range_r is not None and coefficient is not None

    if code in QUADRATIC_MODELS:
        stopping_distance = coefficient * v * v
        d_required = v * t_r + coefficient * v * v + delta_s
        if range_r > delta_s:
            disc = t_r * t_r + 4 * coefficient * (range_r - delta_s)
            v_max = (-t_r + math.sqrt(max(disc, 0.0))) / (2 * coefficient)
        else:
            v_max = 0.0
    else:
        stopping_distance = (v * v) / (2 * coefficient)
        d_required = v * t_r + (v * v) / (2 * coefficient) + delta_s
        if range_r > delta_s:
            disc = t_r * t_r + 2 * (range_r - delta_s) / coefficient
            v_max = coefficient * (-t_r + math.sqrt(max(disc, 0.0)))
        else:
            v_max = 0.0

    v_w = v + u
    checks: list[dict[str, Any]] = []
    checks.append(
        {
            "code": "range",
            "label": "Дальность",
            "passed": range_r > delta_s,
            "message": (
                f"R = {range_r:g} > Δs = {delta_s:g}"
                if range_r > delta_s
                else "R ≤ Δs: движение не допускается, допустимая скорость равна 0"
            ),
        }
    )
    if v_control_min is not None:
        v_control_ok: bool | None = v_w >= v_control_min
        checks.append(
            {
                "code": "v_control",
                "label": "Скорость управляемости",
                "passed": v_control_ok,
                "message": (
                    f"v_w = {v_w:g} ≥ v_упр = {v_control_min:g}"
                    if v_control_ok
                    else f"v_w = {v_w:g} < v_упр = {v_control_min:g}"
                ),
            }
        )
    else:
        v_control_ok = None
        checks.append(
            {
                "code": "v_control",
                "label": "Скорость управляемости",
                "passed": None,
                "message": "Минимальная скорость управляемости не задана",
            }
        )

    lane_width: float | None = None
    lane_ok: bool | None = None
    beta_deg: float | None = None
    if width_vehicle is not None:
        if v_w <= 0:
            lane_ok = False
            lane_width = None
            checks.append(
                {
                    "code": "lane",
                    "label": "Полоса движения",
                    "passed": False,
                    "message": "Скорость относительно потока v_w должна быть положительной",
                }
            )
        else:
            ratio = u_perp / v_w
            if abs(ratio) > 1:
                raise Stage5Error(
                    [
                        "Поперечная скорость u⊥ превышает скорость относительно потока v_w: "
                        "невозможно определить угол сноса"
                    ]
                )
            beta = math.asin(max(-1.0, min(1.0, ratio)))
            beta_deg = math.degrees(beta)
            lane_width = width_vehicle + length_vehicle * math.sin(beta)
            if width_limit is not None:
                if mode == "crossing":
                    needed = 2 * (lane_width + z * sigma + delta_kr) + d_dispersal
                    formula_text = (
                        "2·(w + z·σ + δ_кр) + d_расх ≤ B"
                    )
                else:
                    needed = lane_width + 2 * z * sigma + 2 * delta_kr
                    formula_text = "w + 2·z·σ + 2·δ_кр ≤ B"
                lane_ok = needed <= width_limit + 1e-9
                checks.append(
                    {
                        "code": "lane",
                        "label": "Полоса движения",
                        "passed": lane_ok,
                        "message": (
                            f"{formula_text}: {needed:.6g} ≤ {width_limit:g}"
                            if lane_ok
                            else f"{formula_text}: {needed:.6g} > {width_limit:g}"
                        ),
                        "required_width": _round(needed, 6),
                    }
                )
            else:
                lane_ok = None
                checks.append(
                    {
                        "code": "lane",
                        "label": "Полоса движения",
                        "passed": None,
                        "message": "Ширина полосы B не задана",
                    }
                )
    else:
        checks.append(
            {
                "code": "lane",
                "label": "Полоса движения",
                "passed": None,
                "message": "Ширина транспортного средства не задана",
            }
        )

    theta_dyn = _round(v_max, 6)
    ok = bool(checks) and all(
        check["passed"] is not False for check in checks
    ) and range_r > delta_s
    return {
        "model_code": code,
        "stopping_distance": _round(stopping_distance, 6),
        "d_required": _round(d_required, 6),
        "v_max": _round(v_max, 6),
        "v_w": _round(v_w, 6),
        "lane_width": _round(lane_width, 6),
        "beta_drift_deg": _round(beta_deg, 6),
        "lane_ok": lane_ok,
        "v_w_ge_v_control_min": v_control_ok,
        "theta_dyn": theta_dyn,
        "checks": checks,
        "ok": ok,
        "inputs": {
            "v": v,
            "t_r": t_r,
            "delta_s": delta_s,
            "R": range_r,
            coefficient_name: coefficient,
            "u": u,
            "u_perp": u_perp,
            "z": z,
            "sigma": sigma,
            "delta_kr": delta_kr,
            "d_dispersal": d_dispersal,
            "width_limit": width_limit,
            "width_vehicle": width_vehicle,
            "length_vehicle": length_vehicle,
            "v_control_min": v_control_min,
            "mode": mode,
        },
    }


# ---------------------------------------------------------------------------
# Представление и сводка
# ---------------------------------------------------------------------------


def assessment_to_dict(assessment: CriterionAssessment | None) -> dict[str, Any] | None:
    if assessment is None:
        return None
    return {
        "id": assessment.id,
        "pair_id": assessment.pair_id,
        "criterion": assessment.criterion,
        "parameter_code": assessment.parameter_code,
        "threshold_value": assessment.threshold_value,
        "threshold_text": assessment.threshold_text,
        "unit": assessment.unit,
        "operator": assessment.operator,
        "inputs": assessment.inputs or {},
        "outputs": assessment.outputs or {},
        "source_ref": assessment.source_ref,
        "status": assessment.status,
        "notes": assessment.notes,
        "updated_at": _iso(assessment.updated_at),
    }


def pair_assessments(db: Session, pair_ids: list[int]) -> dict[int, dict[str, CriterionAssessment]]:
    result: dict[int, dict[str, CriterionAssessment]] = {}
    if not pair_ids:
        return result
    records = (
        db.query(CriterionAssessment)
        .filter(CriterionAssessment.pair_id.in_(pair_ids))
        .all()
    )
    for record in records:
        result.setdefault(record.pair_id, {})[record.criterion] = record
    return result


def pair_to_dict(
    pair: BoundaryPair,
    assessments: dict[str, CriterionAssessment] | None = None,
    *,
    function: Function | None = None,
    phase_name: str | None = None,
) -> dict[str, Any]:
    assessments = assessments or {}
    return {
        "id": pair.id,
        "project_id": pair.project_id,
        "code": pair.code,
        "function_code": pair.function_code,
        "function_name": function.name if function is not None else "",
        "phase_code": pair.phase_code,
        "phase_name": phase_name or "",
        "fo_mode": pair.fo_mode,
        "correction_code": pair.correction_code,
        "is_critical": pair.is_critical,
        "priority": pair.priority,
        "priority_label": PRIORITY_LABELS.get(pair.priority, ""),
        "significant_attributes": pair.significant_attributes or [],
        "normative_condition_codes": pair.normative_condition_codes or [],
        "merged_function_codes": pair.merged_function_codes or [],
        "notes": pair.notes,
        "sort_order": pair.sort_order,
        "criteria": {
            "normative": assessment_to_dict(assessments.get("normative")),
            "dynamic": assessment_to_dict(assessments.get("dynamic")),
            "technical": assessment_to_dict(assessments.get("technical")),
            "risk": assessment_to_dict(assessments.get("risk")),
        },
        "created_at": _iso(pair.created_at),
        "updated_at": _iso(pair.updated_at),
    }


def pairs_view(db: Session, project_id: int) -> list[dict[str, Any]]:
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    functions = _function_map(db, project_id)
    phases = _phase_name_map(db, project_id)
    assessments = pair_assessments(db, [pair.id for pair in pairs])
    return [
        pair_to_dict(
            pair,
            assessments.get(pair.id),
            function=functions.get(pair.function_code),
            phase_name=phases.get(pair.phase_code),
        )
        for pair in pairs
    ]


def pair_view(db: Session, pair: BoundaryPair) -> dict[str, Any]:
    functions = _function_map(db, pair.project_id)
    phases = _phase_name_map(db, pair.project_id)
    assessments = pair_assessments(db, [pair.id])
    return pair_to_dict(
        pair,
        assessments.get(pair.id),
        function=functions.get(pair.function_code),
        phase_name=phases.get(pair.phase_code),
    )


def classification_parameters_list(db: Session, project_id: int) -> list[Parameter]:
    from app.services.stage4 import classification_parameters

    return classification_parameters(db, project_id)


def evaluate_stage5_part1(db: Session, project: Project) -> dict[str, Any]:
    """Сводка пар и заполненности нормативного и динамического критериев."""
    project_id = project.id
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    assessments = pair_assessments(db, [pair.id for pair in pairs])
    pair_ids = [pair.id for pair in pairs]
    boundary_pair_ids: set[int] = set()
    if pair_ids:
        boundary_pair_ids = {
            pair_id
            for (pair_id,) in db.query(BoundaryAttribute.pair_id)
            .filter(BoundaryAttribute.pair_id.in_(pair_ids))
            .distinct()
            .all()
        }
    priority_counts = {str(index): 0 for index in range(1, 6)}
    normative_count = 0
    dynamic_count = 0
    technical_count = 0
    risk_count = 0
    complete_count = 0
    final_count = 0
    complete_final_count = 0
    errors: list[str] = []
    for pair in pairs:
        priority_counts[str(pair.priority)] = priority_counts.get(str(pair.priority), 0) + 1
        pair_criteria = assessments.get(pair.id, {})
        normative = pair_criteria.get("normative")
        dynamic = pair_criteria.get("dynamic")
        technical = pair_criteria.get("technical")
        risk = pair_criteria.get("risk")
        normative_done = normative is not None and normative.status == "done"
        dynamic_done = dynamic is not None and dynamic.status == "done"
        technical_done = technical is not None and technical.status == "done"
        risk_done = risk is not None and risk.status == "done"
        if normative_done:
            normative_count += 1
        if dynamic_done:
            dynamic_count += 1
        if technical_done:
            technical_count += 1
        if risk_done:
            risk_count += 1
        if normative_done and dynamic_done:
            complete_count += 1
        has_boundary = pair.id in boundary_pair_ids
        if has_boundary:
            final_count += 1
        if has_boundary and normative_done and dynamic_done and technical_done and risk_done:
            complete_final_count += 1
        if not normative_done:
            errors.append(f"Пара {pair.code}: не заполнен нормативный критерий")
        if not dynamic_done:
            errors.append(f"Пара {pair.code}: не заполнен динамический критерий")
        if not technical_done:
            errors.append(f"Пара {pair.code}: не заполнен технический критерий")
        if not risk_done:
            errors.append(f"Пара {pair.code}: не заполнен риск-ориентированный критерий")
        if not has_boundary:
            errors.append(f"Пара {pair.code}: не сформирована итоговая граница")
    criteria = [
        {
            "code": "К1",
            "title": "Перечень пар сформирован из ФО₀",
            "passed": len(pairs) > 0,
            "message": (
                f"Сформировано пар: {len(pairs)}"
                if pairs
                else "Пары не сформированы. Выполните формирование пар из матрицы ФО₀"
            ),
        },
        {
            "code": "К2",
            "title": "Нормативный критерий рассчитан для всех пар",
            "passed": len(pairs) > 0 and normative_count == len(pairs),
            "message": (
                f"Заполнено: {normative_count} из {len(pairs)}"
                if pairs
                else "Пары не сформированы"
            ),
        },
        {
            "code": "К3",
            "title": "Динамический критерий рассчитан для всех пар",
            "passed": len(pairs) > 0 and dynamic_count == len(pairs),
            "message": (
                f"Заполнено: {dynamic_count} из {len(pairs)}"
                if pairs
                else "Пары не сформированы"
            ),
        },
        {
            "code": "К4",
            "title": "Технический критерий рассчитан для всех пар",
            "passed": len(pairs) > 0 and technical_count == len(pairs),
            "message": (
                f"Заполнено: {technical_count} из {len(pairs)}"
                if pairs
                else "Пары не сформированы"
            ),
        },
        {
            "code": "К5",
            "title": "Риск-ориентированный критерий рассчитан для всех пар",
            "passed": len(pairs) > 0 and risk_count == len(pairs),
            "message": (
                f"Заполнено: {risk_count} из {len(pairs)}"
                if pairs
                else "Пары не сформированы"
            ),
        },
        {
            "code": "К6",
            "title": "Итоговая граница и k* сформированы для всех пар",
            "passed": len(pairs) > 0 and final_count == len(pairs),
            "message": (
                f"Сформировано: {final_count} из {len(pairs)}"
                if pairs
                else "Пары не сформированы"
            ),
        },
    ]
    return {
        "pairs_count": len(pairs),
        "normative_count": normative_count,
        "dynamic_count": dynamic_count,
        "complete_pairs_count": complete_count,
        "technical_count": technical_count,
        "risk_count": risk_count,
        "final_count": final_count,
        "complete_final_count": complete_final_count,
        "priority_counts": priority_counts,
        "priority_labels": {str(key): value for key, value in PRIORITY_LABELS.items()},
        "criteria": criteria,
        "errors": errors,
        "dynamic_model": resolve_dynamic_model(db, project),
        "dynamic_models": [
            {"code": code, "label": DYNAMIC_MODEL_LABELS.get(code, code)}
            for code in DYNAMIC_MODEL_CODES
        ],
        "dynamic_defaults": project_stage5_settings(db, project),
    }


def save_criterion(
    db: Session,
    pair: BoundaryPair,
    criterion: str,
    *,
    parameter_code: str | None = None,
    threshold_value: float | None = None,
    threshold_text: str | None = None,
    unit: str | None = None,
    operator: str | None = None,
    inputs: dict[str, Any] | None = None,
    outputs: dict[str, Any] | None = None,
    source_ref: str | None = None,
    status_value: str = "draft",
    notes: str | None = None,
) -> CriterionAssessment:
    assessment = (
        db.query(CriterionAssessment)
        .filter(
            CriterionAssessment.pair_id == pair.id,
            CriterionAssessment.criterion == criterion,
        )
        .first()
    )
    if assessment is None:
        assessment = CriterionAssessment(pair_id=pair.id, criterion=criterion)
        db.add(assessment)
    assessment.parameter_code = parameter_code
    assessment.threshold_value = threshold_value
    assessment.threshold_text = threshold_text
    assessment.unit = unit
    assessment.operator = operator
    assessment.inputs = inputs or {}
    assessment.outputs = outputs or {}
    assessment.source_ref = source_ref
    assessment.status = status_value
    if notes is not None:
        assessment.notes = notes
    assessment.updated_at = utcnow()
    db.flush()
    return assessment


def applicable_statement_to_dict(
    statement: NormativeStatement, requirement_code: str = ""
) -> dict[str, Any]:
    return {
        "id": statement.id,
        "code": statement.code,
        "requirement_code": requirement_code,
        "expression": statement.expression,
        "modes": statement.modes or [],
        "scope_functions": statement.scope_functions or [],
        "scope_phases": statement.scope_phases or [],
        "boundary_class": statement.boundary_class,
        "statement_kind": statement.statement_kind,
        "implicit_thresholds": statement.implicit_thresholds or [],
    }


def requirements_for_statements(
    db: Session, statements: list[NormativeStatement]
) -> dict[int, NormativeRequirement]:
    ids = [statement.requirement_id for statement in statements if statement.requirement_id]
    if not ids:
        return {}
    return {
        requirement.id: requirement
        for requirement in db.query(NormativeRequirement)
        .filter(NormativeRequirement.id.in_(ids))
        .all()
    }


__all__ = [
    "CRITERION_LABELS",
    "DEFAULT_STAGE5_SETTINGS",
    "DYNAMIC_MODEL_LABELS",
    "PAIR_CODE_PREFIX",
    "PRIORITY_LABELS",
    "Stage5Error",
    "applicable_statement_to_dict",
    "applicable_statements",
    "assessment_to_dict",
    "clean_text",
    "classification_parameters_list",
    "compute_dynamic",
    "compute_normative",
    "evaluate_stage5_part1",
    "generate_pairs",
    "next_pair_code",
    "pair_assessments",
    "pair_priority",
    "pair_to_dict",
    "pair_view",
    "pairs_view",
    "project_stage5_settings",
    "requirements_for_statements",
    "resolve_dynamic_model",
    "save_criterion",
]
