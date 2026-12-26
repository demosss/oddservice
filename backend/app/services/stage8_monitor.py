"""Этап 8 (часть 2): монитор ОЭП, регистрация данных, представления, метрики, версии и согласование."""

import math
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryPair,
    BoundaryRegisterEntry,
    DegradationEvent,
    ExpansionMeasure,
    FallbackState,
    GeneratedView,
    MeasureEffect,
    MetricRecord,
    MonitorConfig,
    NormativeRequirement,
    NormativeStatement,
    OddMapCell,
    OperationExposure,
    Project,
    RecordedDataSpec,
    Specification,
    SpecStatement,
    StageExpertReview,
    StageProgress,
    TransportProfile,
    User,
)
from app.services.project_settings import merge_settings
from app.services.spec_checks import (
    STATEMENT_KIND_LABELS,
    Stage8Error,
    normalize_box,
    statement_to_dict,
)
from app.services.stage2_statements import clean_text
from app.services.stage7 import MAP_MODE_RANK, list_map_cells, project_stage7_settings

EPS = 1e-9
DEFAULT_STAGE8_SETTINGS: dict[str, Any] = {
    "node_times": {},
    "target_oa_time_share": None,
    "target_n_ho": None,
    "target_p_x": 0.0,
    "monitor_tick_sec": 1.0,
    "default_frequency_hz": 1.0,
    "default_error": 0.0,
}
REACTION_DEFAULT = (
    "При выходе из ОЭП – реакция по классу границы и автомату этапа 7. "
    "При наличии СОЭП продолжить работу в ней по событию z"
)
REQUEST_RULE_DEFAULT = (
    "При ВВО ≤ МВР + Δ выдать один запрос (не повторять каждый такт) с причиной, μ, "
    "прогнозом или ВВО и доступной альтернативой"
)
FREQUENCY_DEFAULT_TEXT = "1 Гц"
RECORDED_GROUPS = ("toe", "monitor", "events", "operator", "system")
RECORDED_GROUP_LABELS = {
    "toe": "ТОЭ",
    "monitor": "Монитор",
    "events": "События",
    "operator": "Оператор",
    "system": "Система",
}
RECORDED_GROUP_DEFAULTS = {
    "toe": {
        "composition": "Все параметры с погрешностями, положение на маршруте",
        "frequency": "1 Гц",
        "purpose": "свидетельство, датасет МО",
        "retention": "срок эксплуатации",
    },
    "monitor": {
        "composition": "μ по утверждениям и ОЭП, ВВО, решение «внутри ОЭП»",
        "frequency": "1 Гц",
        "purpose": "свидетельство, калибровка, датасет МО",
        "retention": "срок эксплуатации",
    },
    "events": {
        "composition": "События этапа 6, запросы, передачи управления, резервные состояния",
        "frequency": "По событию",
        "purpose": "свидетельство, датасет МО",
        "retention": "срок эксплуатации",
    },
    "operator": {
        "composition": "Время реакции, действия, подтверждения",
        "frequency": "По событию",
        "purpose": "свидетельство, калибровка",
        "retention": "срок эксплуатации",
    },
    "system": {
        "composition": "Датчики, связь, самодиагностика",
        "frequency": "0,2–1 Гц",
        "purpose": "свидетельство, датасет МО",
        "retention": "срок эксплуатации",
    },
}
VIEW_TYPES = ("odd_card", "odd_map", "traceability_matrix", "monitor_config", "metrics_report")
VIEW_TYPE_LABELS = {
    "odd_card": "Карточка ОЭП",
    "odd_map": "Карта ОЭП",
    "traceability_matrix": "Трассировочная матрица",
    "monitor_config": "Конфигурация монитора",
    "metrics_report": "Отчёт по метрикам",
}
VIEW_SIDES = ("regulator", "operator", "developer", "customer")
VIEW_SIDE_LABELS = {
    "regulator": "Регулятор / классификационное общество",
    "operator": "Оператор ЦДУ / судоводитель",
    "developer": "Разработчик",
    "customer": "Эксплуатант / заказчик",
}
DEFAULT_VIEW_SIDE = {
    "odd_card": "regulator",
    "odd_map": "operator",
    "traceability_matrix": "regulator",
    "monitor_config": "developer",
    "metrics_report": "customer",
}
VIEW_TEMPLATE_VERSION = "1.0"
DEFAULT_VIEW_TEMPLATE = {
    "odd_card": "odd_card.md",
    "odd_map": "odd_map.md",
    "traceability_matrix": "traceability_matrix.md",
    "monitor_config": "monitor_config.md",
    "metrics_report": "metrics_report.md",
}
REMARK_TYPES = ("form", "content")
REMARK_TYPE_LABELS = {
    "form": "Форма",
    "content": "Содержание",
}
REMARK_STATUSES = ("open", "closed")
REMARK_STATUS_LABELS = {"open": "Открыто", "closed": "Снято"}
LOWER_OPERATORS = (">=", ">")
UPPER_OPERATORS = ("<=", "<")


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        number = float(value)
    elif isinstance(value, str):
        try:
            number = float(value.replace(",", "."))
        except ValueError:
            return None
    else:
        return None
    return number if math.isfinite(number) else None


def _round(value: float, digits: int = 6) -> float:
    return round(float(value), digits)


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


# ---------------------------------------------------------------------------
# Настройки этапа 8
# ---------------------------------------------------------------------------


def project_stage8_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры этапа 8: время узлов и целевые показатели."""
    profile = db.get(TransportProfile, project.transport_profile_id)
    config = profile.config if profile is not None and isinstance(profile.config, dict) else {}
    effective = merge_settings(config, project.settings if isinstance(project.settings, dict) else {})
    raw_project = project.settings if isinstance(project.settings, dict) else {}
    nested = raw_project.get("stage8") if isinstance(raw_project.get("stage8"), dict) else {}
    node_times: dict[str, float] = {}
    raw_times = nested.get("node_times") if isinstance(nested.get("node_times"), dict) else {}
    for code, seconds in raw_times.items():
        number = _num(seconds)
        if number is not None and number >= 0:
            node_times[str(code)] = number
    target_share = _num(nested.get("target_oa_time_share"))
    if target_share is None or not 0 <= target_share <= 1:
        target_share = project_stage7_settings(db, project)["target_oa_share"]
    target_n_ho = _num(nested.get("target_n_ho"))
    if target_n_ho is not None and target_n_ho < 0:
        target_n_ho = None
    target_p_x = _num(nested.get("target_p_x"))
    if target_p_x is None or target_p_x < 0:
        target_p_x = DEFAULT_STAGE8_SETTINGS["target_p_x"]
    tick = _num(nested.get("monitor_tick_sec"))
    tick = tick if tick is not None and tick > 0 else float(effective.get("monitor_tick_seconds") or 1.0)
    frequency = _num(nested.get("default_frequency_hz"))
    if frequency is None or frequency <= 0:
        frequency = 1.0
    default_error = _num(nested.get("default_error"))
    if default_error is None or default_error < 0:
        default_error = 0.0
    return {
        "node_times": node_times,
        "target_oa_time_share": target_share,
        "target_n_ho": target_n_ho,
        "target_p_x": target_p_x,
        "monitor_tick_sec": tick,
        "default_frequency_hz": frequency,
        "default_error": default_error,
    }


# ---------------------------------------------------------------------------
# Степень принадлежности и пороги
# ---------------------------------------------------------------------------


def _normalize_fuzzy(fuzzy: Any) -> dict[str, float | None] | None:
    """Приводит нечёткий интервал к словарю носителя и ядра."""
    if fuzzy is None:
        return None
    if not isinstance(fuzzy, dict):
        raise Stage8Error(["Нечёткий интервал должен быть объектом с полями носителя и ядра"])
    support = fuzzy.get("support")
    core = fuzzy.get("core")
    support_low = fuzzy.get("support_low", fuzzy.get("fuzzy_support_low"))
    support_high = fuzzy.get("support_high", fuzzy.get("fuzzy_support_high"))
    core_low = fuzzy.get("core_low", fuzzy.get("fuzzy_core_low"))
    core_high = fuzzy.get("core_high", fuzzy.get("fuzzy_core_high"))
    if isinstance(support, list | tuple) and len(support) == 2:
        support_low, support_high = support
    if isinstance(core, list | tuple) and len(core) == 2:
        core_low, core_high = core
    values = {
        "support_low": _num(support_low),
        "support_high": _num(support_high),
        "core_low": _num(core_low),
        "core_high": _num(core_high),
        "parameter_code": clean_text(fuzzy.get("parameter_code")) or None,
    }
    if all(values[name] is None for name in ("support_low", "support_high", "core_low", "core_high")):
        return None
    errors = _fuzzy_errors(values)
    if errors:
        raise Stage8Error(errors)
    return values


def _fuzzy_errors(values: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    support_low = values.get("support_low")
    support_high = values.get("support_high")
    core_low = values.get("core_low")
    core_high = values.get("core_high")
    if support_low is not None and support_high is not None and support_low > support_high:
        errors.append("Нижняя граница носителя нечёткого интервала не может быть больше верхней")
    if core_low is not None and core_high is not None and core_low > core_high:
        errors.append("Нижняя граница ядра нечёткого интервала не может быть больше верхней")
    if support_low is not None and core_low is not None and core_low < support_low:
        errors.append("Ядро нечёткого интервала должно лежать внутри носителя")
    if support_high is not None and core_high is not None and core_high > support_high:
        errors.append("Ядро нечёткого интервала должно лежать внутри носителя")
    return errors


def _trapezoid(value: float, fuzzy: dict[str, Any]) -> float:
    support_low = fuzzy.get("support_low")
    support_high = fuzzy.get("support_high")
    core_low = fuzzy.get("core_low")
    core_high = fuzzy.get("core_high")
    if support_low is not None and value < support_low:
        return 0.0
    if support_high is not None and value > support_high:
        return 0.0
    if core_low is not None and value < core_low:
        if support_low is None or core_low <= support_low + EPS:
            return 0.0
        return _clamp01((value - support_low) / (core_low - support_low))
    if core_high is not None and value > core_high:
        if support_high is None or support_high <= core_high + EPS:
            return 0.0
        return _clamp01((support_high - value) / (support_high - core_high))
    return 1.0


def _comparison_mu(
    value: float,
    operator: str,
    threshold: float,
    error: float,
    fuzzy: dict[str, Any] | None,
) -> float:
    if fuzzy is not None:
        return _trapezoid(value, fuzzy)
    if error <= 0:
        if operator in (">=", ">"):
            return 1.0 if (value >= threshold if operator == ">=" else value > threshold) else 0.0
        if operator in ("<=", "<"):
            return 1.0 if (value <= threshold if operator == "<=" else value < threshold) else 0.0
        if operator == "=":
            return 1.0 if abs(value - threshold) <= EPS else 0.0
        if operator == "!=":
            return 1.0 if abs(value - threshold) > EPS else 0.0
        return 0.0
    width = 4.0 * error
    if operator in (">=", ">"):
        if value >= threshold + 2.0 * error:
            return 1.0
        if value <= threshold - 2.0 * error:
            return 0.0
        return _clamp01((value - (threshold - 2.0 * error)) / width)
    if operator in ("<=", "<"):
        if value <= threshold - 2.0 * error:
            return 1.0
        if value >= threshold + 2.0 * error:
            return 0.0
        return _clamp01(((threshold + 2.0 * error) - value) / width)
    if operator == "=":
        return 1.0 if abs(value - threshold) <= 2.0 * error else 0.0
    if operator == "!=":
        return 1.0 if abs(value - threshold) > 2.0 * error else 0.0
    return 0.0


def _condition(value: Any, operator: str, threshold: Any) -> bool:
    if isinstance(threshold, bool) or isinstance(value, bool):
        if operator == "=":
            return value is threshold if isinstance(value, bool) and isinstance(threshold, bool) else value == threshold
        if operator == "!=":
            return value != threshold
        return False
    if operator in ("in", "not_in"):
        options = threshold if isinstance(threshold, list) else []
        inside = value in options
        return inside if operator == "in" else not inside
    if operator in ("=", "!=", ">=", ">", "<=", "<"):
        try:
            result = {
                "=": value == threshold,
                "!=": value != threshold,
                ">=": value >= threshold,
                ">": value > threshold,
                "<=": value <= threshold,
                "<": value < threshold,
            }[operator]
            return bool(result)
        except TypeError:
            return False
    return False


def _expression_of(statement: Any) -> dict[str, Any]:
    if isinstance(statement, dict) and "type" in statement:
        return statement
    expression = getattr(statement, "expression", None)
    if isinstance(expression, dict):
        return expression
    if isinstance(statement, dict) and isinstance(statement.get("expression"), dict):
        return statement["expression"]
    raise Stage8Error(["Не задано выражение утверждения для расчёта степени принадлежности"])


def _mu_node(
    value: Any,
    node: Any,
    error: float,
    fuzzy: dict[str, Any] | None,
    applied: dict[str, bool],
) -> float:
    if not isinstance(node, dict):
        raise Stage8Error(["Выражение утверждения должно быть объектом ConditionExpression"])
    node_type = node.get("type")
    if node_type == "comparison":
        code = clean_text(node.get("parameter_code"))
        operator = clean_text(node.get("operator"))
        threshold = node.get("value")
        threshold_number = _num(threshold)
        fuzzy_here = None
        if fuzzy is not None and threshold_number is not None:
            fuzzy_code = fuzzy.get("parameter_code")
            if not fuzzy_code or fuzzy_code == code:
                if not applied.get("fuzzy"):
                    fuzzy_here = fuzzy
                    applied["fuzzy"] = True
        if threshold_number is not None:
            number = _num(value)
            if number is None:
                return 0.0
            return _comparison_mu(number, operator, threshold_number, error, fuzzy_here)
        return 1.0 if _condition(value, operator, threshold) else 0.0
    if node_type == "truthy":
        return 1.0 if bool(value) else 0.0
    if node_type == "logical":
        op = clean_text(node.get("op"))
        args = node.get("args") if isinstance(node.get("args"), list) else []
        if not args:
            raise Stage8Error(["Логическая группа условий должна содержать хотя бы один аргумент"])
        values = [_mu_node(value, arg, error, fuzzy, applied) for arg in args]
        return min(values) if op == "and" else max(values)
    if node_type == "not":
        arg = node.get("arg")
        if arg is None:
            raise Stage8Error(["Отрицание должно содержать аргумент"])
        return 1.0 - _mu_node(value, arg, error, fuzzy, applied)
    raise Stage8Error([f"Неизвестный тип узла выражения: {node_type}"])


def compute_mu(value: Any, statement: Any, error: float = 0.0, fuzzy: Any = None) -> float:
    """Степень принадлежности μ (0..1) значению параметра выражению утверждения.

    Для числовой границы без нечёткого интервала используется линейная функция в зоне `θ ± 2σ`
    (шириной `4σ`): вне зоны значение определено однозначно. Для нечёткого интервала
    применяется трапеция по носителю и ядру. `AND` – минимум, `OR` – максимум, `NOT` – `1 − μ`.
    Для отвергающего утверждения выражение инвертируется: `μ = 1 − μA` для чёткой границы.
    """
    expression = _expression_of(statement)
    sigma = _num(error) if error is not None else 0.0
    if sigma is None:
        raise Stage8Error(["Погрешность измерения должна быть числом"])
    if sigma < 0:
        raise Stage8Error(["Погрешность измерения не может быть отрицательной"])
    normalized_fuzzy = _normalize_fuzzy(fuzzy)
    kind = statement.get("kind") if isinstance(statement, dict) else getattr(statement, "kind", None)
    if kind == "rejecting":
        expression = invert_expression(expression)
    result = _mu_node(value, expression, sigma, normalized_fuzzy, {"fuzzy": False})
    return _round(_clamp01(result), 6)


def compute_thresholds(
    statement: Any,
    theta_star: float,
    theta_return: float,
    error: float = 0.0,
    fuzzy: Any = None,
) -> dict[str, Any]:
    """Пороги монитора: `λ_out = μ(θ*)`, `λ_in = μ(θ_возвр)`, требуется `λ_out < λ_in`."""
    star = _num(theta_star)
    returned = _num(theta_return)
    errors: list[str] = []
    if star is None:
        errors.append("Порог выхода θ* должен быть числом")
    if returned is None:
        errors.append("Порог возврата θ_возврат должен быть числом")
    if errors:
        raise Stage8Error(errors)
    assert star is not None and returned is not None
    lambda_out = compute_mu(star, statement, error, fuzzy)
    lambda_in = compute_mu(returned, statement, error, fuzzy)
    valid = lambda_out < lambda_in - EPS
    return {
        "theta_star": star,
        "theta_return": returned,
        "lambda_out": lambda_out,
        "lambda_in": lambda_in,
        "valid": valid,
        "message": "" if valid else "Требуется λ_out < λ_in",
    }


# ---------------------------------------------------------------------------
# ВВО и запрос
# ---------------------------------------------------------------------------


def compute_tte(
    values: list[tuple[float, float]],
    threshold: float,
    horizon: float,
    *,
    direction: str = "up",
    error: float | None = None,
    forecast_error_rate: float | None = None,
    max_slope: float | None = None,
) -> float | None:
    """Время до выхода за порог по линейному тренду последних точек.

    Возвращает `None`, если тренд не приближается к порогу, ВВО превышает горизонт прогноза
    или горизонт прогноза превышает время, при котором ошибка прогноза не больше ошибки
    измерения. Наблюдаемая скорость выше расчётной максимальной заменяется максимальной.
    """
    points: list[tuple[float, float]] = []
    for item in values or []:
        if not isinstance(item, list | tuple) or len(item) != 2:
            continue
        t = _num(item[0])
        v = _num(item[1])
        if t is not None and v is not None:
            points.append((t, v))
    points.sort(key=lambda pair: pair[0])
    points = points[-5:]
    if len(points) < 2:
        return None
    limit = _num(horizon)
    if limit is None or limit <= 0:
        return None
    t_mean = sum(t for t, _ in points) / len(points)
    v_mean = sum(v for _, v in points) / len(points)
    denominator = sum((t - t_mean) ** 2 for t, _ in points)
    if denominator <= EPS:
        return None
    slope = sum((t - t_mean) * (v - v_mean) for t, v in points) / denominator
    max_rate = _num(max_slope)
    if max_rate is not None and max_rate > 0 and abs(slope) > max_rate:
        slope = math.copysign(max_rate, slope)
    current = points[-1][1]
    target = _num(threshold)
    if target is None:
        return None
    if direction == "down":
        if slope >= -EPS:
            return None
        tte = (current - target) / (-slope)
    else:
        if slope <= EPS:
            return None
        tte = (target - current) / slope
    if tte < 0:
        tte = 0.0
    allowed = limit
    sigma = _num(error)
    rate = _num(forecast_error_rate)
    if sigma is not None and rate is not None and rate > 0:
        allowed = min(allowed, sigma / rate)
    if sigma is not None and forecast_error_rate is not None and rate is None:
        return None
    if tte > allowed + EPS:
        return None
    return _round(tte, 6)


def build_prediction_request(
    tte: float | None,
    mvr: float,
    delta: float,
    *,
    reason: str = "",
    mu: float | None = None,
    forecast: float | None = None,
    alternative: str = "",
    requested: bool = False,
) -> dict[str, Any] | None:
    """Формирует один запрос при `ВВО ≤ МВР + Δ`. Повторный запрос в том же эпизоде не выдаётся."""
    value = _num(tte)
    if value is None or requested:
        return None
    mvr_number = _num(mvr) or 0.0
    delta_number = _num(delta) or 0.0
    limit = mvr_number + delta_number
    if value > limit + EPS:
        return None
    return {
        "reason": clean_text(reason),
        "mu": _round(mu, 6) if _num(mu) is not None else None,
        "tte_sec": value,
        "forecast": forecast if forecast is not None else value,
        "mvr_plus_delta_sec": _round(limit, 6),
        "alternative": clean_text(alternative),
        "requested": True,
    }


# ---------------------------------------------------------------------------
# Метрики карты ОЭП
# ---------------------------------------------------------------------------


def _node_extra_time(item: dict[str, Any], times: dict[str, float]) -> float:
    code = item.get("node_code")
    if not code:
        return 0.0
    for key in (code, item.get("phase_code"), "default"):
        if key and key in times:
            value = _num(times.get(key))
            if value is not None:
                return value
    return 0.0


def compute_condition_metrics(
    cells: list[Any],
    node_times: dict[str, float] | None = None,
    repeatability: float = 0.0,
) -> dict[str, Any]:
    """Метрики одного условия по ячейкам карты ОЭП.

    Время ячейки – `длина / v_lim`; для узлов добавляется время узла (по коду узла, коду фазы
    или ключу `default`). Учитываются доли ОА по длине и времени, переходы автоматика → человек,
    наибольшая непрерывная длительность ОА и признак выполнимости условия.
    """
    times = {str(key): float(value) for key, value in (node_times or {}).items() if _num(value) is not None}

    def _get(cell: Any, name: str) -> Any:
        return cell.get(name) if isinstance(cell, dict) else getattr(cell, name, None)

    items = [
        {
            "mode": clean_text(_get(cell, "mode")),
            "length": _num(_get(cell, "length")) or 0.0,
            "v_lim": _num(_get(cell, "v_lim")),
            "time_sec": _num(_get(cell, "time_sec")),
            "node_code": clean_text(_get(cell, "node_code")),
            "phase_code": clean_text(_get(cell, "phase_code")),
        }
        for cell in cells
    ]
    total_length = sum(item["length"] for item in items)
    oa_length = sum(item["length"] for item in items if item["mode"] == "ОА")
    seen_nodes: set[str] = set()
    total_time = 0.0
    oa_time = 0.0
    oep_time = 0.0
    current_oa_run = 0.0
    max_oa_run = 0.0
    for item in items:
        speed = item["v_lim"]
        cell_time = item["length"] / speed if speed is not None and speed > 0 else (item["time_sec"] or 0.0)
        node_extra = 0.0
        node_code = item["node_code"]
        if node_code and node_code not in seen_nodes:
            seen_nodes.add(node_code)
            node_extra = _node_extra_time(item, times)
        duration = cell_time + node_extra
        total_time += duration
        if item["mode"] in ("ОА", "КУ"):
            oep_time += duration
        if item["mode"] == "ОА":
            oa_time += duration
            current_oa_run += duration
            max_oa_run = max(max_oa_run, current_oa_run)
        else:
            current_oa_run = 0.0
    transitions = 0
    handovers = 0
    for previous, current in zip(items, items[1:], strict=False):
        if previous["mode"] == current["mode"]:
            continue
        transitions += 1
        if MAP_MODE_RANK.get(current["mode"], 0) < MAP_MODE_RANK.get(previous["mode"], 0):
            handovers += 1
    modes = [item["mode"] for item in items]
    feasible = bool(modes) and any(mode in ("ОА", "КУ", "НУ") for mode in modes)
    return {
        "total_length": _round(total_length, 6),
        "total_time_sec": _round(total_time, 6),
        "oa_length_pct": _round(oa_length / total_length * 100.0, 6) if total_length > 0 else 0.0,
        "oa_time_pct": _round(oa_time / total_time * 100.0, 6) if total_time > 0 else 0.0,
        "oa_time_share": _round(oa_time / total_time, 6) if total_time > 0 else 0.0,
        "oep_time_share": _round(oep_time / total_time, 6) if total_time > 0 else 0.0,
        "n_ho": handovers,
        "n_transitions": transitions,
        "max_continuous_oa_sec": _round(max_oa_run, 6),
        "feasible": feasible,
        "repeatability": _round(repeatability, 6),
        "cells_count": len(items),
    }


def _condition_repeatability(db: Session, project: Project, keys: list[str]) -> dict[str, float]:
    """Повторяемость расчётных условий из экспозиций этапа 3 или равными долями."""
    if not keys:
        return {}
    exposures = (
        db.query(OperationExposure)
        .filter(OperationExposure.project_id == project.id)
        .order_by(OperationExposure.id)
        .all()
    )
    result: dict[str, float] = {}
    for record in exposures:
        text = clean_text(record.condition_text).casefold()
        if not text:
            continue
        for key in keys:
            if key in result:
                continue
            if clean_text(key).casefold() in text:
                value = _num(record.repeatability)
                if value is None or value <= 0:
                    value = _num(record.time_share)
                if value is not None and value > 0:
                    result[key] = _round(value, 6)
    remaining = [key for key in keys if key not in result]
    if remaining:
        used = sum(result.values())
        leftover = max(1.0 - used, 0.0)
        if used <= EPS:
            share = 1.0 / len(keys)
        else:
            share = leftover / len(remaining) if leftover > EPS else 0.0
        for key in remaining:
            result[key] = _round(share, 6)
    total = sum(result.values())
    if total > 0:
        result = {key: _round(value / total, 6) for key, value in result.items()}
    return result


def compute_map_metrics(
    db: Session,
    project: Project,
    spec: Specification,
    condition_key: str,
    settings: dict[str, Any],
    *,
    repeatability: float | None = None,
    p_x: float | None = None,
) -> dict[str, Any]:
    """Метрики ПУЭ для расчётного условия по сохранённой карте ОЭП (форма 8.7)."""
    key = clean_text(condition_key)
    if not key:
        raise Stage8Error(["Укажите расчётное условие"])
    cells = list_map_cells(db, project.id, key)
    if not cells:
        raise Stage8Error([f"Для условия «{key}» карта ОЭП не построена"])
    node_times = settings.get("node_times") if isinstance(settings.get("node_times"), dict) else {}
    if repeatability is None:
        repeatability = _condition_repeatability(db, project, [key]).get(key, 1.0)
    computed = compute_condition_metrics(cells, node_times, repeatability)
    infeasible = not computed["feasible"]
    local_p_x = _round(p_x if p_x is not None else (repeatability if infeasible else 0.0), 6)
    targets = _targets_dict(settings)
    target_share = targets.get("target_oa_time_share")
    target_n_ho = targets.get("target_n_ho")
    target_p_x = targets.get("target_p_x")
    condition_goals = True
    if infeasible:
        condition_goals = False
    if target_share is not None and computed["oa_time_share"] < target_share - EPS:
        condition_goals = False
    if target_n_ho is not None and computed["n_ho"] > target_n_ho:
        condition_goals = False
    if target_p_x is not None and local_p_x > target_p_x + EPS:
        condition_goals = False
    targets.update(
        {
            "condition_feasible": computed["feasible"],
            "condition_goals_met": condition_goals,
        }
    )
    exposure = _round(repeatability * computed["total_time_sec"] / 3600.0, 6)
    return {
        "condition_key": key,
        "navigation_share": _round(repeatability, 6),
        "oa_length_pct": computed["oa_length_pct"],
        "oa_time_pct": computed["oa_time_pct"],
        "oa_time_share": computed["oa_time_share"],
        "n_ho": computed["n_ho"],
        "max_continuous_oa_sec": computed["max_continuous_oa_sec"],
        "p_x": local_p_x,
        "expected_metric": None,
        "exposure": exposure,
        "avg_mu": computed["oep_time_share"],
        "targets": targets,
        "goals_met": condition_goals,
        "notes": "" if computed["feasible"] else "Условие невыполнимо: все ячейки режимов РС или ×",
    }


def _targets_dict(settings: dict[str, Any]) -> dict[str, Any]:
    return {
        "target_oa_time_share": settings.get("target_oa_time_share"),
        "target_n_ho": settings.get("target_n_ho"),
        "target_p_x": settings.get("target_p_x"),
    }


def compute_metrics_for_spec(
    db: Session, project: Project, spec: Specification
) -> list[MetricRecord]:
    """Рассчитывает и сохраняет метрики по всем условиям карты ОЭП."""
    rows = (
        db.query(OddMapCell.condition_key)
        .filter(OddMapCell.project_id == project.id)
        .distinct()
        .order_by(OddMapCell.condition_key)
        .all()
    )
    keys = [row[0] for row in rows]
    if not keys:
        raise Stage8Error(["Карта ОЭП не построена. Постройте карту на этапе 7 и повторите расчёт"])
    settings = project_stage8_settings(db, project)
    repeatability = _condition_repeatability(db, project, keys)
    per_condition: list[dict[str, Any]] = []
    for key in keys:
        computed = compute_condition_metrics(
            list_map_cells(db, project.id, key),
            settings["node_times"],
            repeatability.get(key, 0.0),
        )
        per_condition.append({"key": key, **computed})
    p_x = _round(sum(item["repeatability"] for item in per_condition if not item["feasible"]), 6)
    p_x = min(max(p_x, 0.0), 1.0)
    feasible = [item for item in per_condition if item["feasible"]]
    feasible_probability = 1.0 - p_x
    expected_n_ho: float | None = None
    expected_oa_share: float | None = None
    if feasible and feasible_probability > EPS:
        expected_n_ho = _round(
            sum(item["repeatability"] * item["n_ho"] for item in feasible) / feasible_probability, 6
        )
        expected_oa_share = _round(
            sum(item["repeatability"] * item["oa_time_share"] for item in feasible) / feasible_probability, 6
        )
    targets = _targets_dict(settings)
    global_goals = _global_goals_met(targets, expected_n_ho, expected_oa_share, p_x)
    db.query(MetricRecord).filter(MetricRecord.specification_id == spec.id).delete(
        synchronize_session=False
    )
    db.flush()
    now = utcnow()
    records: list[MetricRecord] = []
    for item in per_condition:
        row_targets = {
            **targets,
            "expected_n_ho": expected_n_ho,
            "expected_oa_time_share": expected_oa_share,
            "p_x": p_x,
            "feasible_probability": _round(feasible_probability, 6),
            "condition_feasible": item["feasible"],
            "global_goals_met": global_goals,
        }
        condition_goals = item["feasible"]
        if targets.get("target_oa_time_share") is not None and item["oa_time_share"] < targets["target_oa_time_share"] - EPS:
            condition_goals = False
        if targets.get("target_n_ho") is not None and item["n_ho"] > targets["target_n_ho"]:
            condition_goals = False
        if targets.get("target_p_x") is not None and p_x > targets["target_p_x"] + EPS:
            condition_goals = False
        notes = "" if item["feasible"] else "Условие невыполнимо: все ячейки режимов РС или ×"
        record = MetricRecord(
            project_id=project.id,
            specification_id=spec.id,
            condition_key=item["key"],
            navigation_share=item["repeatability"],
            oa_length_pct=item["oa_length_pct"],
            oa_time_pct=item["oa_time_pct"],
            n_ho=item["n_ho"],
            max_continuous_oa_sec=item["max_continuous_oa_sec"],
            p_x=p_x,
            expected_metric=expected_n_ho,
            exposure=_round(item["repeatability"] * item["total_time_sec"] / 3600.0, 6),
            avg_mu=item["oep_time_share"],
            targets={**row_targets, "condition_goals_met": condition_goals},
            goals_met=condition_goals and global_goals,
            computed_at=now,
            notes=notes,
        )
        db.add(record)
        records.append(record)
    db.flush()
    return records


def _global_goals_met(
    targets: dict[str, Any],
    expected_n_ho: float | None,
    expected_oa_share: float | None,
    p_x: float,
) -> bool:
    target_share = targets.get("target_oa_time_share")
    target_n_ho = targets.get("target_n_ho")
    target_p_x = targets.get("target_p_x")
    if target_share is not None:
        if expected_oa_share is None or expected_oa_share < float(target_share) - EPS:
            return False
    if target_n_ho is not None:
        if expected_n_ho is None or expected_n_ho > float(target_n_ho) + EPS:
            return False
    if target_p_x is not None and p_x > float(target_p_x) + EPS:
        return False
    return True


def metric_to_dict(record: MetricRecord, spec: Specification | None = None) -> dict[str, Any]:
    targets = dict(record.targets or {})
    return {
        "id": record.id,
        "project_id": record.project_id,
        "specification_id": record.specification_id,
        "specification_version": spec.version if spec is not None else None,
        "ontology_version": spec.ontology_version if spec is not None else None,
        "condition_key": record.condition_key,
        "navigation_share": record.navigation_share,
        "oa_length_pct": record.oa_length_pct,
        "oa_time_pct": record.oa_time_pct,
        "n_ho": record.n_ho,
        "max_continuous_oa_sec": record.max_continuous_oa_sec,
        "p_x": record.p_x,
        "expected_metric": record.expected_metric,
        "expected_n_ho": targets.get("expected_n_ho", record.expected_metric),
        "expected_oa_time_share": targets.get("expected_oa_time_share"),
        "exposure": record.exposure,
        "avg_mu": record.avg_mu,
        "targets": targets,
        "goals_met": record.goals_met,
        "condition_goals_met": bool(targets.get("condition_goals_met", record.goals_met)),
        "computed_at": _iso(record.computed_at),
        "notes": record.notes,
    }


def list_metrics(db: Session, spec: Specification) -> list[MetricRecord]:
    return (
        db.query(MetricRecord)
        .filter(MetricRecord.specification_id == spec.id)
        .order_by(MetricRecord.condition_key, MetricRecord.id)
        .all()
    )


# ---------------------------------------------------------------------------
# Монитор ОЭП (форма 8.4)
# ---------------------------------------------------------------------------


def monitor_to_dict(db: Session, record: MonitorConfig) -> dict[str, Any]:
    statement = db.get(SpecStatement, record.statement_id) if record.statement_id else None
    valid = None
    if record.lambda_out is not None and record.lambda_in is not None:
        valid = record.lambda_out < record.lambda_in - EPS
    return {
        "id": record.id,
        "project_id": record.project_id,
        "specification_id": record.specification_id,
        "statement_id": record.statement_id,
        "statement_code": statement.code if statement is not None else None,
        "statement_kind": statement.kind if statement is not None else None,
        "statement_kind_label": STATEMENT_KIND_LABELS.get(statement.kind, statement.kind) if statement else None,
        "parameter_code": record.parameter_code,
        "source": record.source,
        "error_value": record.error_value,
        "frequency_hz": record.frequency_hz,
        "fuzzy_support_low": record.fuzzy_support_low,
        "fuzzy_support_high": record.fuzzy_support_high,
        "fuzzy_core_low": record.fuzzy_core_low,
        "fuzzy_core_high": record.fuzzy_core_high,
        "lambda_out": record.lambda_out,
        "lambda_in": record.lambda_in,
        "thresholds_valid": valid,
        "forecast_horizon_sec": record.forecast_horizon_sec,
        "reaction": record.reaction,
        "request_rule": record.request_rule,
        "tick_sec": record.tick_sec,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def list_monitor(db: Session, spec: Specification) -> list[MonitorConfig]:
    return (
        db.query(MonitorConfig)
        .filter(MonitorConfig.specification_id == spec.id)
        .order_by(MonitorConfig.id)
        .all()
    )


def _invert_operator(operator: str) -> str:
    return {
        ">=": "<",
        ">": "<=",
        "<=": ">",
        "<": ">=",
        "=": "!=",
        "!=": "=",
        "in": "not_in",
        "not_in": "in",
    }.get(operator, operator)


def invert_expression(expression: dict[str, Any]) -> dict[str, Any]:
    """Логическое отрицание выражения для перехода от отвергающего утверждения к ОЭП."""
    node_type = expression.get("type")
    if node_type == "comparison":
        return {**expression, "operator": _invert_operator(clean_text(expression.get("operator")))}
    if node_type == "logical":
        op = "or" if clean_text(expression.get("op")) == "and" else "and"
        args = [invert_expression(arg) for arg in expression.get("args") or [] if isinstance(arg, dict)]
        return {**expression, "op": op, "args": args}
    if node_type == "not" and isinstance(expression.get("arg"), dict):
        return expression["arg"]
    return {"type": "not", "arg": expression}


def oep_expression(statement: SpecStatement | dict[str, Any]) -> dict[str, Any]:
    expression = _expression_of(statement)
    kind = getattr(statement, "kind", statement.get("kind") if isinstance(statement, dict) else None)
    if kind == "rejecting":
        return invert_expression(expression)
    return expression


def _first_numeric_comparison(expression: Any) -> dict[str, Any] | None:
    if not isinstance(expression, dict):
        return None
    if expression.get("type") == "comparison":
        value = expression.get("value")
        if (
            isinstance(value, int | float)
            and not isinstance(value, bool)
            and clean_text(expression.get("parameter_code"))
        ):
            return expression
        return None
    if expression.get("type") == "logical":
        for arg in expression.get("args") or []:
            found = _first_numeric_comparison(arg)
            if found is not None:
                return found
    if expression.get("type") == "not":
        return _first_numeric_comparison(expression.get("arg"))
    return None


def _boundary_entry(
    db: Session, project_id: int, statement: SpecStatement, parameter_code: str
) -> BoundaryRegisterEntry | None:
    pair: BoundaryPair | None = None
    if statement.pair_id is not None:
        pair = db.get(BoundaryPair, statement.pair_id)
    if pair is None:
        pair = (
            db.query(BoundaryPair)
            .filter(
                BoundaryPair.project_id == project_id,
                BoundaryPair.function_code == statement.function_code,
                BoundaryPair.phase_code == statement.phase_code,
            )
            .first()
        )
    if pair is None:
        return None
    entries = (
        db.query(BoundaryRegisterEntry)
        .filter(BoundaryRegisterEntry.pair_id == pair.id)
        .order_by(BoundaryRegisterEntry.id)
        .all()
    )
    for entry in entries:
        if entry.attribute_code == parameter_code:
            return entry
    return entries[0] if entries and len({item.attribute_code for item in entries}) == 1 else None


def resolve_thresholds(
    db: Session,
    project: Project,
    statement: SpecStatement,
    parameter_code: str,
    error: float,
    fuzzy: dict[str, Any] | None,
) -> dict[str, Any]:
    """Определяет θ*, θ_возврат и пороги λ_out, λ_in для утверждения монитора."""
    expression = oep_expression(statement)
    comparison = _first_numeric_comparison(expression)
    if comparison is None:
        raise Stage8Error(
            [f"Утверждение {statement.code}: нет числовой границы для расчёта порогов монитора"]
        )
    operator = clean_text(comparison.get("operator"))
    theta_star = float(comparison["value"])
    entry = _boundary_entry(db, project.id, statement, parameter_code)
    theta_return: float | None = None
    if entry is not None:
        theta_return = _num(entry.theta_return)
        if theta_return is None:
            h = _num(entry.hysteresis_h)
            if h is not None:
                lower = (clean_text(entry.condition_operator) or operator) in LOWER_OPERATORS
                theta_return = theta_star + h if lower else theta_star - h
    if theta_return is None:
        lower = operator in LOWER_OPERATORS
        if fuzzy is not None:
            core_edge = fuzzy.get("core_low") if lower else fuzzy.get("core_high")
            if core_edge is not None:
                theta_return = float(core_edge)
        if theta_return is None:
            theta_return = theta_star + 2.0 * error if lower else theta_star - 2.0 * error
    thresholds = compute_thresholds(statement, theta_star, theta_return, error, fuzzy)
    thresholds["expression"] = expression
    thresholds["operator"] = operator
    thresholds["theta_return"] = theta_return
    thresholds["boundary_entry_id"] = entry.id if entry is not None else None
    return thresholds


def _fuzzy_from_payload(data: dict[str, Any]) -> dict[str, Any] | None:
    fuzzy = {
        "support_low": data.get("fuzzy_support_low"),
        "support_high": data.get("fuzzy_support_high"),
        "core_low": data.get("fuzzy_core_low"),
        "core_high": data.get("fuzzy_core_high"),
    }
    normalized = _normalize_fuzzy(fuzzy)
    return normalized


def validate_monitor_payload(
    db: Session,
    project: Project,
    spec: Specification,
    data: dict[str, Any],
    *,
    existing: MonitorConfig | None = None,
) -> dict[str, Any]:
    """Проверяет поля формы 8.4 и пересчитывает λ_out, λ_in по утверждению."""
    merged: dict[str, Any] = {}
    if existing is not None:
        merged = {
            "statement_id": existing.statement_id,
            "parameter_code": existing.parameter_code,
            "source": existing.source,
            "error_value": existing.error_value,
            "frequency_hz": existing.frequency_hz,
            "fuzzy_support_low": existing.fuzzy_support_low,
            "fuzzy_support_high": existing.fuzzy_support_high,
            "fuzzy_core_low": existing.fuzzy_core_low,
            "fuzzy_core_high": existing.fuzzy_core_high,
            "lambda_out": existing.lambda_out,
            "lambda_in": existing.lambda_in,
            "forecast_horizon_sec": existing.forecast_horizon_sec,
            "reaction": existing.reaction,
            "request_rule": existing.request_rule,
            "tick_sec": existing.tick_sec,
            "notes": existing.notes,
        }
    for key, value in data.items():
        if value is not None or key in ("statement_id", "fuzzy_support_low", "fuzzy_support_high",
                                        "fuzzy_core_low", "fuzzy_core_high", "frequency_hz",
                                        "forecast_horizon_sec", "tick_sec"):
            merged[key] = value
    errors: list[str] = []
    parameter_code = clean_text(merged.get("parameter_code"))
    if not parameter_code:
        errors.append("Укажите контролируемый параметр")
    if len(parameter_code) > 100:
        errors.append("Идентификатор параметра не должен превышать 100 символов")
    error_value = _num(merged.get("error_value") if merged.get("error_value") is not None else 0.0)
    if error_value is None:
        errors.append("Погрешность измерения должна быть числом")
    elif error_value < 0:
        errors.append("Погрешность измерения не может быть отрицательной")
    for name, label in (
        ("frequency_hz", "Частота опроса"),
        ("tick_sec", "Такт монитора"),
    ):
        value = merged.get(name)
        if value is not None:
            number = _num(value)
            if number is None:
                errors.append(f"{label} должна быть числом")
            elif number <= 0:
                errors.append(f"{label} должна быть положительным числом")
    horizon = merged.get("forecast_horizon_sec")
    if horizon is not None:
        number = _num(horizon)
        if number is None or number < 0:
            errors.append("Горизонт прогноза должен быть неотрицательным числом")
    fuzzy_values = {
        "support_low": merged.get("fuzzy_support_low"),
        "support_high": merged.get("fuzzy_support_high"),
        "core_low": merged.get("fuzzy_core_low"),
        "core_high": merged.get("fuzzy_core_high"),
    }
    for name in fuzzy_values:
        raw = fuzzy_values[name]
        if raw is not None and _num(raw) is None:
            errors.append("Границы нечёткого интервала должны быть числами")
    fuzzy_numeric = {name: _num(raw) for name, raw in fuzzy_values.items()}
    errors.extend(_fuzzy_errors(fuzzy_numeric))
    fuzzy = (
        fuzzy_numeric
        if any(value is not None for value in fuzzy_numeric.values())
        else None
    )
    statement: SpecStatement | None = None
    statement_id = merged.get("statement_id")
    if statement_id is not None:
        statement = db.get(SpecStatement, statement_id)
        if statement is None or statement.specification_id != spec.id:
            errors.append("Утверждение монитора не найдено в указанной спецификации")
            statement = None
    if errors:
        raise Stage8Error(errors)
    lambda_out = _num(merged.get("lambda_out"))
    lambda_in = _num(merged.get("lambda_in"))
    if statement is not None:
        thresholds = resolve_thresholds(
            db,
            project,
            statement,
            parameter_code,
            error_value or 0.0,
            fuzzy,
        )
        lambda_out = thresholds["lambda_out"]
        lambda_in = thresholds["lambda_in"]
    if lambda_out is None or lambda_in is None:
        raise Stage8Error(["Укажите утверждение спецификации или задайте λ_out и λ_in"])
    if lambda_out >= lambda_in - EPS:
        raise Stage8Error(
            [f"Требуется λ_out < λ_in: получено λ_out = {lambda_out:g}, λ_in = {lambda_in:g}"]
        )
    for bound, label in ((lambda_out, "λ_out"), (lambda_in, "λ_in")):
        if bound < 0 or bound > 1:
            errors.append(f"{label} должна быть числом от 0 до 1")
    if errors:
        raise Stage8Error(errors)
    return {
        "statement_id": statement_id,
        "parameter_code": parameter_code,
        "source": clean_text(merged.get("source"))[:255],
        "error_value": float(error_value or 0.0),
        "frequency_hz": _num(merged.get("frequency_hz")),
        "fuzzy_support_low": fuzzy_numeric["support_low"],
        "fuzzy_support_high": fuzzy_numeric["support_high"],
        "fuzzy_core_low": fuzzy_numeric["core_low"],
        "fuzzy_core_high": fuzzy_numeric["core_high"],
        "lambda_out": float(lambda_out),
        "lambda_in": float(lambda_in),
        "forecast_horizon_sec": _num(merged.get("forecast_horizon_sec")),
        "reaction": clean_text(merged.get("reaction")) or REACTION_DEFAULT,
        "request_rule": clean_text(merged.get("request_rule")) or REQUEST_RULE_DEFAULT,
        "tick_sec": _num(merged.get("tick_sec")) or project_stage8_settings(db, project)["monitor_tick_sec"],
        "notes": clean_text(merged.get("notes")),
    }


def create_monitor(
    db: Session, project: Project, spec: Specification, data: dict[str, Any]
) -> MonitorConfig:
    fields = validate_monitor_payload(db, project, spec, data)
    record = MonitorConfig(project_id=project.id, specification_id=spec.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_monitor(
    db: Session, project: Project, spec: Specification, record: MonitorConfig, data: dict[str, Any]
) -> MonitorConfig:
    fields = validate_monitor_payload(db, project, spec, data, existing=record)
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    db.flush()
    return record


def strategy_tokens(value: Any) -> list[str]:
    text = clean_text(value)
    if not text:
        return []
    tokens = [token.strip() for token in text.replace(";", ",").replace("/", ",").split(",")]
    return [token for token in tokens if token]


def strategy_iv_statements(spec: Specification) -> list[SpecStatement]:
    return [
        item
        for item in sorted(spec.statements, key=lambda row: (row.position, row.id))
        if "IV" in strategy_tokens(item.strategy)
    ]


def generate_monitor_configs(
    db: Session, project: Project, spec: Specification
) -> dict[str, Any]:
    """Создаёт конфигурацию монитора по утверждениям стратегии IV из границ этапа 5."""
    settings = project_stage8_settings(db, project)
    warnings: list[str] = []
    created: list[MonitorConfig] = []
    skipped: list[str] = []
    existing_by_statement = {
        item.statement_id: item
        for item in list_monitor(db, spec)
        if item.statement_id is not None
    }
    for statement in strategy_iv_statements(spec):
        if statement.kind not in ("accepting", "rejecting"):
            continue
        existing = existing_by_statement.get(statement.id)
        if existing is not None:
            skipped.append(statement.code)
            continue
        expression = oep_expression(statement)
        comparison = _first_numeric_comparison(expression)
        if comparison is None:
            warnings.append(
                f"Утверждение {statement.code}: нет числовой границы, конфигурация монитора не создана"
            )
            continue
        parameter_code = clean_text(comparison.get("parameter_code"))
        theta_star = float(comparison["value"])
        error = _num(settings.get("default_error")) or 0.0
        if error <= 0:
            error = max(abs(theta_star) * 0.05, 0.05)
        try:
            thresholds = resolve_thresholds(db, project, statement, parameter_code, error, None)
        except Stage8Error as exc:
            warnings.extend(exc.errors)
            continue
        if not thresholds["valid"]:
            lower = thresholds["operator"] in LOWER_OPERATORS
            theta_return = theta_star + 2.0 * error if lower else theta_star - 2.0 * error
            thresholds = compute_thresholds(expression, theta_star, theta_return, error, None)
            thresholds["operator"] = comparison.get("operator")
        if not thresholds["valid"]:
            warnings.append(
                f"Утверждение {statement.code}: не удалось обеспечить λ_out < λ_in"
            )
            continue
        fields = {
            "statement_id": statement.id,
            "parameter_code": parameter_code,
            "source": f"{statement.code}: {statement.source_ref.get('type') if isinstance(statement.source_ref, dict) else ''}"
            f" {statement.source_ref.get('code') if isinstance(statement.source_ref, dict) else ''}".strip(),
            "error_value": float(error),
            "frequency_hz": settings["default_frequency_hz"],
            "fuzzy_support_low": None,
            "fuzzy_support_high": None,
            "fuzzy_core_low": None,
            "fuzzy_core_high": None,
            "lambda_out": thresholds["lambda_out"],
            "lambda_in": thresholds["lambda_in"],
            "forecast_horizon_sec": None,
            "reaction": REACTION_DEFAULT,
            "request_rule": REQUEST_RULE_DEFAULT,
            "tick_sec": settings["monitor_tick_sec"],
            "notes": f"Сформировано из утверждения {statement.code}; θ_возврат = {thresholds['theta_return']:g}",
        }
        record = MonitorConfig(project_id=project.id, specification_id=spec.id, **fields)
        db.add(record)
        created.append(record)
    db.flush()
    return {
        "created": created,
        "skipped": skipped,
        "warnings": warnings,
        "monitor": list_monitor(db, spec),
    }


# ---------------------------------------------------------------------------
# Регистрация данных (форма 8.5)
# ---------------------------------------------------------------------------


def recorded_to_dict(record: RecordedDataSpec) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "specification_id": record.specification_id,
        "group": record.group,
        "group_label": RECORDED_GROUP_LABELS.get(record.group, record.group),
        "composition": record.composition,
        "frequency": record.frequency,
        "spec_version": record.spec_version,
        "monitor_version": record.monitor_version,
        "purpose": record.purpose,
        "retention": record.retention,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def list_recorded_data(db: Session, spec: Specification) -> list[RecordedDataSpec]:
    return (
        db.query(RecordedDataSpec)
        .filter(RecordedDataSpec.specification_id == spec.id)
        .order_by(RecordedDataSpec.id)
        .all()
    )


def validate_recorded_data(
    db: Session,
    project: Project,
    spec: Specification,
    data: dict[str, Any],
    *,
    existing: RecordedDataSpec | None = None,
) -> dict[str, Any]:
    merged: dict[str, Any] = {}
    if existing is not None:
        merged = {
            "group": existing.group,
            "composition": existing.composition,
            "frequency": existing.frequency,
            "spec_version": existing.spec_version,
            "monitor_version": existing.monitor_version,
            "purpose": existing.purpose,
            "retention": existing.retention,
            "notes": existing.notes,
        }
    for key, value in data.items():
        if value is not None:
            merged[key] = value
    errors: list[str] = []
    group = clean_text(merged.get("group"))
    if group not in RECORDED_GROUPS:
        errors.append("Группа данных должна быть одной из: " + ", ".join(RECORDED_GROUPS))
    composition = clean_text(merged.get("composition"))
    if not composition:
        errors.append("Укажите состав регистрируемых данных")
    frequency = clean_text(merged.get("frequency"))
    if not frequency:
        errors.append("Укажите частоту регистрации")
    spec_version = clean_text(merged.get("spec_version")) or spec.version
    monitor_version = clean_text(merged.get("monitor_version")) or spec.version
    purpose = clean_text(merged.get("purpose"))
    retention = clean_text(merged.get("retention")) or "Срок эксплуатации"
    if len(frequency) > 100:
        errors.append("Частота регистрации не должна превышать 100 символов")
    if len(purpose) > 100:
        errors.append("Назначение данных не должно превышать 100 символов")
    if len(retention) > 100:
        errors.append("Срок хранения не должен превышать 100 символов")
    if errors:
        raise Stage8Error(errors)
    duplicate = (
        db.query(RecordedDataSpec)
        .filter(
            RecordedDataSpec.specification_id == spec.id,
            RecordedDataSpec.group == group,
            RecordedDataSpec.id != (existing.id if existing is not None else -1),
        )
        .first()
    )
    if duplicate is not None:
        raise Stage8Error([f"Группа данных «{RECORDED_GROUP_LABELS.get(group, group)}» уже задана"])
    return {
        "group": group,
        "composition": composition,
        "frequency": frequency,
        "spec_version": spec_version,
        "monitor_version": monitor_version,
        "purpose": purpose,
        "retention": retention,
        "notes": clean_text(merged.get("notes")),
    }


def create_recorded_data(
    db: Session, project: Project, spec: Specification, data: dict[str, Any]
) -> RecordedDataSpec:
    fields = validate_recorded_data(db, project, spec, data)
    record = RecordedDataSpec(project_id=project.id, specification_id=spec.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_recorded_data(
    db: Session,
    project: Project,
    spec: Specification,
    record: RecordedDataSpec,
    data: dict[str, Any],
) -> RecordedDataSpec:
    fields = validate_recorded_data(db, project, spec, data, existing=record)
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    db.flush()
    return record


# ---------------------------------------------------------------------------
# Представления (форма 8.6)
# ---------------------------------------------------------------------------


def view_to_dict(view: GeneratedView) -> dict[str, Any]:
    return {
        "id": view.id,
        "project_id": view.project_id,
        "specification_id": view.specification_id,
        "view_type": view.view_type,
        "view_type_label": VIEW_TYPE_LABELS.get(view.view_type, view.view_type),
        "side": view.side,
        "side_label": VIEW_SIDE_LABELS.get(view.side, view.side),
        "template": view.template,
        "template_version": view.template_version,
        "spec_version": view.spec_version,
        "generated_at": _iso(view.generated_at),
        "note": view.note,
        "payload": view.payload,
        "content_md": view.content_md,
    }


def list_views(db: Session, spec: Specification) -> list[GeneratedView]:
    return (
        db.query(GeneratedView)
        .filter(GeneratedView.specification_id == spec.id)
        .order_by(GeneratedView.id.desc())
        .all()
    )


def latest_views_by_type(db: Session, spec: Specification) -> dict[str, GeneratedView]:
    result: dict[str, GeneratedView] = {}
    for view in list_views(db, spec):
        result.setdefault(view.view_type, view)
    return result


def _source_text(ref: Any) -> str:
    if not isinstance(ref, dict):
        return "–"
    identity = clean_text(ref.get("code")) or (f"№ {ref.get('id')}" if ref.get("id") is not None else "")
    source_type = clean_text(ref.get("type"))
    return f"{source_type}: {identity}" if identity else source_type or "–"


def _statement_rows(spec: Specification) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for item in sorted(spec.statements, key=lambda s: (s.position, s.id)):
        data = statement_to_dict(item)
        rows.append(
            {
                "code": item.code,
                "pair": f"{item.function_code} × {item.phase_code}",
                "function_code": item.function_code,
                "phase_code": item.phase_code,
                "kind": item.kind,
                "kind_label": STATEMENT_KIND_LABELS.get(item.kind, item.kind),
                "mode": item.mode,
                "boundary_class": item.boundary_class,
                "strategy": item.strategy,
                "control_method": item.control_method,
                "source_ref": item.source_ref,
                "source_text": _source_text(item.source_ref),
                "justification": item.justification,
                "expression": data.get("expression"),
            }
        )
    return rows


def _md_table(headers: list[str], rows: list[list[Any]]) -> list[str]:
    def cell(value: Any) -> str:
        text = str(value if value is not None else "–").replace("|", "\\|").replace("\n", " ")
        return text if text else "–"

    lines = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    for row in rows:
        lines.append("| " + " | ".join(cell(item) for item in row) + " |")
    return lines


def _odd_card_payload(db: Session, project: Project, spec: Specification) -> tuple[dict[str, Any], str]:
    rows = _statement_rows(spec)
    degradation = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .order_by(DegradationEvent.code)
        .all()
    )
    fallback = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == project.id)
        .order_by(FallbackState.code)
        .all()
    )
    conditions = [
        row[0]
        for row in db.query(OddMapCell.condition_key)
        .filter(OddMapCell.project_id == project.id)
        .distinct()
        .order_by(OddMapCell.condition_key)
        .all()
    ]
    payload = {
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
            "assignment_method": spec.assignment_method,
        },
        "application": {
            "project": project.name,
            "description": project.description,
        },
        "conditions": conditions,
        "statements": rows,
        "fallback_states": [
            {
                "code": item.code,
                "name": item.name,
                "level": item.level,
                "phase_codes": list(item.phase_codes or []),
                "required_functions": list(item.required_functions or []),
            }
            for item in fallback
        ],
        "degradation_events": [
            {
                "code": item.code,
                "name": item.name,
                "priority": item.priority,
                "reaction": item.reaction,
            }
            for item in degradation
        ],
    }
    lines = [
        f"# Карточка ОЭП – {project.name}",
        "",
        f"Версия спецификации: {spec.version}. Версия онтологии: {spec.ontology_version}.",
        "",
        "## Применение",
        "",
        project.description or "Описание не задано.",
        "",
        "## Расчётные условия",
        "",
        ", ".join(conditions) if conditions else "Расчётные условия не заданы.",
        "",
        "## Условия эксплуатации и утверждения",
        "",
        *_md_table(
            ["Код", "Пара (функция × фаза)", "Вид", "Класс", "Стратегия", "Обоснование"],
            [
                [
                    row["code"],
                    row["pair"],
                    row["kind_label"] + (f" ({row['mode']})" if row["mode"] else ""),
                    row["boundary_class"],
                    row["strategy"],
                    row["justification"],
                ]
                for row in rows
            ],
        ),
        "",
        "## Участие человека и резервные состояния",
        "",
        *_md_table(
            ["Код", "Название", "Уровень", "Фазы", "Функции"],
            [
                [
                    item["code"],
                    item["name"],
                    item["level"],
                    ", ".join(item["phase_codes"]) or "–",
                    ", ".join(item["required_functions"]) or "–",
                ]
                for item in payload["fallback_states"]
            ],
        ),
        "",
        "## Деградация",
        "",
        *_md_table(
            ["Код", "Событие", "Приоритет", "Реакция"],
            [
                [item["code"], item["name"], item["priority"], item["reaction"] or "–"]
                for item in payload["degradation_events"]
            ],
        ),
    ]
    return payload, "\n".join(lines) + "\n"


def _odd_map_payload(db: Session, project: Project, spec: Specification) -> tuple[dict[str, Any], str]:
    rows = (
        db.query(OddMapCell)
        .filter(OddMapCell.project_id == project.id)
        .order_by(OddMapCell.condition_key, OddMapCell.start_pos, OddMapCell.id)
        .all()
    )
    conditions: dict[str, list[dict[str, Any]]] = {}
    for cell in rows:
        conditions.setdefault(cell.condition_key, []).append(
            {
                "start_pos": cell.start_pos,
                "end_pos": cell.end_pos,
                "phase_code": cell.phase_code,
                "section_code": cell.section_code,
                "node_code": cell.node_code,
                "mode": cell.mode,
                "v_lim": cell.v_lim,
                "request_point": cell.request_point,
                "length": cell.length,
                "time_sec": cell.time_sec,
            }
        )
    payload = {
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
        },
        "conditions": [
            {"condition_key": key, "cells": cells} for key, cells in conditions.items()
        ],
    }
    lines = [
        f"# Карта ОЭП – {project.name}",
        "",
        f"Версия спецификации: {spec.version}. Версия онтологии: {spec.ontology_version}.",
    ]
    if not conditions:
        lines.extend(["", "Карта ОЭП не построена."])
    for key, cells in conditions.items():
        lines.extend(["", f"## Условие: {key}", ""])
        lines.extend(
            _md_table(
                ["Начало", "Конец", "Фаза", "Участок", "Узел", "Режим", "v_lim", "Точка запроса"],
                [
                    [
                        f"{cell['start_pos']:g}",
                        f"{cell['end_pos']:g}",
                        cell["phase_code"],
                        cell["section_code"] or "–",
                        cell["node_code"] or "–",
                        cell["mode"],
                        f"{cell['v_lim']:g}" if cell["v_lim"] is not None else "–",
                        f"{cell['request_point']:g}" if cell["request_point"] is not None else "–",
                    ]
                    for cell in cells
                ],
            )
        )
    return payload, "\n".join(lines) + "\n"


def _traceability_payload(
    db: Session, project: Project, spec: Specification
) -> tuple[dict[str, Any], str]:
    rows = _statement_rows(spec)
    requirements = {
        item.code: item
        for item in db.query(NormativeRequirement)
        .filter(NormativeRequirement.project_id == project.id)
        .all()
    }
    normative_statements = {
        item.code: item
        for item in db.query(NormativeStatement)
        .filter(NormativeStatement.project_id == project.id)
        .all()
    }
    matrix: list[dict[str, Any]] = []
    for row in rows:
        source = row["source_ref"] if isinstance(row["source_ref"], dict) else {}
        norm = ""
        ref_type = clean_text(source.get("type"))
        code = clean_text(source.get("code"))
        if ref_type == "requirement" and code in requirements:
            requirement = requirements[code]
            norm = f"{code}: {requirement.action or requirement.condition_text}".strip()
        elif ref_type == "statement" and code in normative_statements:
            norm = f"{code} (утверждение этапа 2)"
        elif ref_type:
            norm = row["source_text"]
        matrix.append(
            {
                "statement_code": row["code"],
                "statement": row["kind_label"] + (f" ({row['mode']})" if row["mode"] else ""),
                "pair": row["pair"],
                "expression": row["expression"],
                "norm": norm or "–",
                "boundary": row["source_text"] if ref_type == "boundary" else "–",
                "justification": row["justification"] or "–",
                "test_evidence": "–",
                "argument_goal": row["boundary_class"] or "–",
                "source_ref": row["source_ref"],
            }
        )
    payload = {
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
        },
        "rows": matrix,
        "note": "Испытания и свидетельства заполняются после этапов 9–10; матрица генерируется заново",
    }
    lines = [
        f"# Трассировочная матрица – {project.name}",
        "",
        f"Версия спецификации: {spec.version}. Версия онтологии: {spec.ontology_version}.",
        "",
        *_md_table(
            [
                "Утверждение",
                "Пара",
                "Норма",
                "Граница",
                "Обоснование",
                "Испытание/свидетельство",
                "Цель аргумента",
            ],
            [
                [
                    item["statement_code"],
                    item["pair"],
                    item["norm"],
                    item["boundary"],
                    item["justification"],
                    item["test_evidence"],
                    item["argument_goal"],
                ]
                for item in matrix
            ],
        ),
    ]
    return payload, "\n".join(lines) + "\n"


def _monitor_config_payload(
    db: Session, project: Project, spec: Specification
) -> tuple[dict[str, Any], str]:
    configs = [monitor_to_dict(db, item) for item in list_monitor(db, spec)]
    recorded = [recorded_to_dict(item) for item in list_recorded_data(db, spec)]
    settings = project_stage8_settings(db, project)
    payload = {
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
        },
        "tick_sec": settings["monitor_tick_sec"],
        "configs": configs,
        "recorded_data": recorded,
    }
    lines = [
        f"# Конфигурация монитора – {project.name}",
        "",
        f"Версия спецификации: {spec.version}. Версия онтологии: {spec.ontology_version}.",
        f"Такт монитора: {settings['monitor_tick_sec']:g} с.",
        "",
        "## Пороги и реакции",
        "",
        *_md_table(
            [
                "Утверждение",
                "Параметр",
                "Погрешность",
                "Частота",
                "Нечёткий интервал",
                "λ_out",
                "λ_in",
                "Горизонт прогноза",
                "Реакция",
                "Правило запроса",
            ],
            [
                [
                    item["statement_code"] or "–",
                    item["parameter_code"],
                    f"{item['error_value']:g}",
                    f"{item['frequency_hz']:g} Гц" if item["frequency_hz"] is not None else "–",
                    _fuzzy_text(item),
                    f"{item['lambda_out']:g}" if item["lambda_out"] is not None else "–",
                    f"{item['lambda_in']:g}" if item["lambda_in"] is not None else "–",
                    f"{item['forecast_horizon_sec']:g} с"
                    if item["forecast_horizon_sec"] is not None
                    else "–",
                    item["reaction"],
                    item["request_rule"],
                ]
                for item in configs
            ],
        ),
        "",
        "## Регистрация данных",
        "",
        *_md_table(
            ["Группа", "Состав", "Частота", "Версии", "Назначение", "Срок хранения"],
            [
                [
                    item["group_label"],
                    item["composition"],
                    item["frequency"],
                    f"спец. {item['spec_version']}, монитор {item['monitor_version']}",
                    item["purpose"],
                    item["retention"],
                ]
                for item in recorded
            ],
        ),
    ]
    return payload, "\n".join(lines) + "\n"


def _fuzzy_text(item: dict[str, Any]) -> str:
    support = (
        f"{item['fuzzy_support_low']:g}" if item["fuzzy_support_low"] is not None else "–∞"
    ) + " .. " + (
        f"{item['fuzzy_support_high']:g}" if item["fuzzy_support_high"] is not None else "+∞"
    )
    core = (
        f"{item['fuzzy_core_low']:g}" if item["fuzzy_core_low"] is not None else "–∞"
    ) + " .. " + (
        f"{item['fuzzy_core_high']:g}" if item["fuzzy_core_high"] is not None else "+∞"
    )
    if all(
        item[name] is None
        for name in ("fuzzy_support_low", "fuzzy_support_high", "fuzzy_core_low", "fuzzy_core_high")
    ):
        return "–"
    return f"носитель {support}; ядро {core}"


def _metrics_report_payload(
    db: Session, project: Project, spec: Specification
) -> tuple[dict[str, Any], str]:
    metrics = [metric_to_dict(item, spec) for item in list_metrics(db, spec)]
    effects = [
        measure_to_dict(item)
        for item in db.query(MeasureEffect)
        .filter(MeasureEffect.project_id == project.id)
        .order_by(MeasureEffect.id)
        .all()
    ]
    settings = project_stage8_settings(db, project)
    payload = {
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
        },
        "targets": _targets_dict(settings),
        "metrics": metrics,
        "measure_effects": effects,
    }
    lines = [
        f"# Отчёт по метрикам ПУЭ – {project.name}",
        "",
        f"Версия спецификации: {spec.version}. Версия онтологии: {spec.ontology_version}.",
        "",
        "## Метрики по условиям",
        "",
        *_md_table(
            [
                "Условие",
                "Доля навигации",
                "ОА, % длины",
                "ОА, % времени",
                "N_ho",
                "Наиб. непрерывная ОА, с",
                "p×",
                "E[N_ho]",
                "Цель достигнута",
            ],
            [
                [
                    item["condition_key"],
                    f"{item['navigation_share']:g}",
                    f"{item['oa_length_pct']:.3f}",
                    f"{item['oa_time_pct']:.3f}",
                    item["n_ho"],
                    f"{item['max_continuous_oa_sec']:g}",
                    f"{item['p_x']:.4f}",
                    f"{item['expected_n_ho']:g}" if item["expected_n_ho"] is not None else "–",
                    "да" if item["condition_goals_met"] else "нет",
                ]
                for item in metrics
            ],
        ),
        "",
        "## Эффект мер",
        "",
        *_md_table(
            ["Мера", "Условие", "Δρ", "T_год, ч", "c_ч", "K", "η", "Окупается", "Определяющий критерий"],
            [
                [
                    item["name"],
                    item["condition_key"] or "–",
                    f"{item['delta_rho']:g}",
                    f"{item['t_year_hours']:g}",
                    f"{item['c_hour']:g}",
                    f"{item['k_costs']:g}",
                    f"{item['eta']:.4f}" if item["eta"] is not None else "–",
                    "да" if item["paid_back"] else "нет",
                    item["determining_criterion"] or "–",
                ]
                for item in effects
            ],
        ),
    ]
    return payload, "\n".join(lines) + "\n"


def generate_view(
    db: Session,
    project: Project,
    spec: Specification,
    view_type: str,
    side: str | None = None,
    template: str | None = None,
    note: str = "",
) -> GeneratedView:
    """Генерирует представление только из текущей спецификации и сохраняет его версию."""
    kind = clean_text(view_type)
    if kind not in VIEW_TYPES:
        raise Stage8Error(["Тип представления должен быть одним из: " + ", ".join(VIEW_TYPES)])
    resolved_side = clean_text(side) or DEFAULT_VIEW_SIDE[kind]
    if resolved_side not in VIEW_SIDES:
        raise Stage8Error(["Сторона представления должна быть одной из: " + ", ".join(VIEW_SIDES)])
    if kind == "odd_card":
        payload, content_md = _odd_card_payload(db, project, spec)
    elif kind == "odd_map":
        payload, content_md = _odd_map_payload(db, project, spec)
    elif kind == "traceability_matrix":
        payload, content_md = _traceability_payload(db, project, spec)
    elif kind == "monitor_config":
        payload, content_md = _monitor_config_payload(db, project, spec)
    else:
        payload, content_md = _metrics_report_payload(db, project, spec)
    view = GeneratedView(
        project_id=project.id,
        specification_id=spec.id,
        view_type=kind,
        side=resolved_side,
        template=clean_text(template) or DEFAULT_VIEW_TEMPLATE[kind],
        template_version=VIEW_TEMPLATE_VERSION,
        spec_version=spec.version,
        generated_at=utcnow(),
        payload=payload,
        content_md=content_md,
        note=clean_text(note),
    )
    db.add(view)
    db.flush()
    return view


# ---------------------------------------------------------------------------
# Сравнение версий и эффект мер
# ---------------------------------------------------------------------------


def _map_cells_for_spec(db: Session, project: Project, spec: Specification) -> dict[str, dict[tuple, str]]:
    view = (
        db.query(GeneratedView)
        .filter(GeneratedView.specification_id == spec.id, GeneratedView.view_type == "odd_map")
        .order_by(GeneratedView.id.desc())
        .first()
    )
    result: dict[str, dict[tuple, str]] = {}
    if view is not None and isinstance(view.payload, dict) and view.payload.get("conditions"):
        for condition in view.payload.get("conditions") or []:
            key = clean_text(condition.get("condition_key"))
            for cell in condition.get("cells") or []:
                token = (
                    round(float(cell.get("start_pos") or 0.0), 6),
                    round(float(cell.get("end_pos") or 0.0), 6),
                )
                result.setdefault(key, {})[token] = clean_text(cell.get("mode"))
        return result
    for cell in list_map_cells(db, project.id):
        token = (round(cell.start_pos, 6), round(cell.end_pos, 6))
        result.setdefault(cell.condition_key, {})[token] = clean_text(cell.mode)
    return result


def _jaccard_cells(first: dict[str, dict[tuple, str]], second: dict[str, dict[tuple, str]]) -> float | None:
    keys_a = {(cond, token): mode for cond, cells in first.items() for token, mode in cells.items()}
    keys_b = {(cond, token): mode for cond, cells in second.items() for token, mode in cells.items()}
    if not keys_a and not keys_b:
        return None
    union = keys_a.keys() | keys_b.keys()
    if not union:
        return None
    matched = {key for key in keys_a.keys() & keys_b.keys() if keys_a[key] == keys_b[key]}
    return _round(len(matched) / len(union), 6)


def _box_interval(box: dict[str, Any], code: str) -> tuple[float | None, float | None]:
    entry = box.get(code) or {}
    lower = entry.get("lower")
    upper = entry.get("upper")
    return (float(lower) if lower is not None else None, float(upper) if upper is not None else None)


def _domain_bounds(parameters: dict[str, Any], code: str) -> tuple[float | None, float | None]:
    parameter = parameters.get(code)
    domain = getattr(parameter, "value_domain", None) if parameter is not None else None
    if not isinstance(domain, dict):
        return None, None
    return _num(domain.get("min")), _num(domain.get("max"))


def _effective_interval(
    box: dict[str, Any], code: str, parameters: dict[str, Any]
) -> tuple[float | None, float | None] | None:
    lower, upper = _box_interval(box, code)
    domain_low, domain_high = _domain_bounds(parameters, code)
    low = lower if lower is not None else domain_low
    high = upper if upper is not None else domain_high
    if low is None or high is None or high < low:
        return None
    return low, high


def _odd_domain(spec: Specification, parameters: dict[str, Any]) -> dict[str, Any]:
    boxes: list[dict[str, Any]] = []
    points: set[tuple[str, str]] = set()
    for statement in spec.statements:
        if statement.kind not in ("accepting", "rejecting"):
            continue
        expression = oep_expression(statement)
        box = normalize_box(expression, parameters)
        if box is not None:
            boxes.append(box)
            continue
        if isinstance(expression, dict) and expression.get("type") == "comparison":
            value = expression.get("value")
            code = clean_text(expression.get("parameter_code"))
            operator = clean_text(expression.get("operator"))
            if code and operator in ("=", "in") and value is not None:
                if operator == "=":
                    points.add((code, str(value)))
                elif isinstance(value, list):
                    for item in value:
                        points.add((code, str(item)))
    return {"boxes": boxes, "points": points}


def _odd_jaccard(
    first: dict[str, Any], second: dict[str, Any], parameters: dict[str, Any]
) -> float | None:
    boxes_a = first["boxes"]
    boxes_b = second["boxes"]
    points_a = first["points"]
    points_b = second["points"]
    j_box: float | None = None
    if boxes_a or boxes_b:
        codes = sorted(
            {code for box in boxes_a + boxes_b for code in box.keys()}
        )
        intervals_a = [
            {code: _effective_interval(box, code, parameters) for code in codes} for box in boxes_a
        ]
        intervals_b = [
            {code: _effective_interval(box, code, parameters) for code in codes} for box in boxes_b
        ]

        def volume(intervals: dict[str, tuple[float, float] | None]) -> float:
            if any(value is None for value in intervals.values()):
                return 0.0
            product = 1.0
            for value in intervals.values():
                assert value is not None
                product *= max(value[1] - value[0], 0.0)
            return product

        def intersection(
            one: dict[str, tuple[float, float] | None], two: dict[str, tuple[float, float] | None]
        ) -> dict[str, tuple[float, float] | None]:
            result: dict[str, tuple[float, float] | None] = {}
            for code in codes:
                a = one.get(code)
                b = two.get(code)
                if a is None or b is None:
                    result[code] = None
                    continue
                low = max(a[0], b[0])
                high = min(a[1], b[1])
                result[code] = (low, high) if high >= low else (0.0, 0.0)
            return result

        vol_a = sum(volume(item) for item in intervals_a)
        vol_b = sum(volume(item) for item in intervals_b)
        vol_int = 0.0
        for one in intervals_a:
            for two in intervals_b:
                overlap = intersection(one, two)
                if all(value is not None and value[1] < value[0] for value in overlap.values()):
                    continue
                vol_int += volume(overlap)
        union = vol_a + vol_b - vol_int
        if union > EPS:
            j_box = _round(vol_int / union, 6)
        else:
            j_box = None
    j_points: float | None = None
    if points_a or points_b:
        union = points_a | points_b
        j_points = _round(len(points_a & points_b) / len(union), 6) if union else None
    if j_box is not None:
        return j_box
    return j_points


def compare_spec_versions(db: Session, spec_a: Specification, spec_b: Specification) -> dict[str, Any]:
    """Сравнение версий над одной онтологией: J карт и J областей ОЭП."""
    if spec_a.ontology_version != spec_b.ontology_version:
        raise Stage8Error(
            [
                "Сравнение версий недоступно: версии построены на разных онтологиях "
                f"({spec_a.ontology_version} и {spec_b.ontology_version})"
            ]
        )
    project = db.get(Project, spec_a.project_id)
    if project is None:
        raise Stage8Error(["Проект спецификаций не найден"])
    from app.services.spec_checks import load_ontology

    _, parameters = load_ontology(db, project.id, spec_a.ontology_version)
    j_map = _jaccard_cells(
        _map_cells_for_spec(db, project, spec_a), _map_cells_for_spec(db, project, spec_b)
    )
    j_odd = _odd_jaccard(
        _odd_domain(spec_a, parameters), _odd_domain(spec_b, parameters), parameters
    )
    old = {item.code: item for item in spec_a.statements}
    new = {item.code: item for item in spec_b.statements}
    excluded = {"code"}
    changed = []
    for code in sorted(old.keys() & new.keys()):
        before = statement_to_dict(old[code])
        after = statement_to_dict(new[code])
        fields = [
            name
            for name in before
            if name not in excluded and name not in ("id", "specification_id", "pair_id", "updated_at")
            and before[name] != after[name]
        ]
        if fields:
            changed.append({"code": code, "fields": fields})
    return {
        "ontology_match": True,
        "from_version": spec_a.version,
        "to_version": spec_b.version,
        "ontology_version": spec_a.ontology_version,
        "j_map": j_map,
        "j_odd": j_odd,
        "added": sorted(new.keys() - old.keys()),
        "removed": sorted(old.keys() - new.keys()),
        "changed": changed,
    }


def compute_measure_effect(
    delta_rho: float, t_year_hours: float, c_hour: float, k_costs: float
) -> float:
    """Экономическая эффективность меры `η = Δρ · T_год · c_ч / K`. Мера окупается при η > 1."""
    values = {
        "Δρ": _num(delta_rho),
        "T_год": _num(t_year_hours),
        "c_ч": _num(c_hour),
        "K": _num(k_costs),
    }
    errors: list[str] = []
    for label, value in values.items():
        if value is None:
            errors.append(f"Параметр {label} должен быть числом")
    if errors:
        raise Stage8Error(errors)
    assert values["Δρ"] is not None and values["T_год"] is not None
    assert values["c_ч"] is not None and values["K"] is not None
    if values["Δρ"] < 0:
        errors.append("Прирост доли ОА Δρ не может быть отрицательным")
    if values["T_год"] < 0:
        errors.append("Годовое время эксплуатации T_год не может быть отрицательным")
    if values["c_ч"] < 0:
        errors.append("Стоимость часа c_ч не может быть отрицательной")
    if values["K"] <= 0:
        errors.append("Приведённые годовые затраты K должны быть больше нуля")
    if errors:
        raise Stage8Error(errors)
    eta = values["Δρ"] * values["T_год"] * values["c_ч"] / values["K"]
    return _round(eta, 6)


def measure_to_dict(record: MeasureEffect) -> dict[str, Any]:
    eta = record.eta
    return {
        "id": record.id,
        "project_id": record.project_id,
        "name": record.name,
        "condition_key": record.condition_key,
        "delta_rho": record.delta_rho,
        "t_year_hours": record.t_year_hours,
        "c_hour": record.c_hour,
        "k_costs": record.k_costs,
        "eta": eta,
        "paid_back": bool(eta is not None and eta > 1.0),
        "goal_met": record.goal_met,
        "determining_criterion": record.determining_criterion,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def validate_measure_effect(data: dict[str, Any], existing: MeasureEffect | None = None) -> dict[str, Any]:
    merged: dict[str, Any] = {}
    if existing is not None:
        merged = {
            "name": existing.name,
            "condition_key": existing.condition_key,
            "delta_rho": existing.delta_rho,
            "t_year_hours": existing.t_year_hours,
            "c_hour": existing.c_hour,
            "k_costs": existing.k_costs,
            "determining_criterion": existing.determining_criterion,
            "notes": existing.notes,
        }
    for key, value in data.items():
        if value is not None:
            merged[key] = value
    errors: list[str] = []
    name = clean_text(merged.get("name"))
    if not name:
        errors.append("Укажите наименование меры")
    if len(name) > 255:
        errors.append("Наименование меры не должно превышать 255 символов")
    try:
        eta = compute_measure_effect(
            merged.get("delta_rho"), merged.get("t_year_hours"), merged.get("c_hour"), merged.get("k_costs")
        )
    except Stage8Error as exc:
        errors.extend(exc.errors)
        eta = None
    if errors:
        raise Stage8Error(errors)
    criterion = clean_text(merged.get("determining_criterion")) or None
    return {
        "name": name,
        "condition_key": clean_text(merged.get("condition_key"))[:100],
        "delta_rho": float(_num(merged.get("delta_rho")) or 0.0),
        "t_year_hours": float(_num(merged.get("t_year_hours")) or 0.0),
        "c_hour": float(_num(merged.get("c_hour")) or 0.0),
        "k_costs": float(_num(merged.get("k_costs")) or 0.0),
        "eta": eta,
        "goal_met": bool(eta is not None and eta > 1.0 and criterion),
        "determining_criterion": criterion,
        "notes": clean_text(merged.get("notes")),
    }


def create_measure_effect(
    db: Session, project: Project, data: dict[str, Any]
) -> MeasureEffect:
    fields = validate_measure_effect(data)
    record = MeasureEffect(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_measure_effect(
    db: Session, record: MeasureEffect, data: dict[str, Any]
) -> MeasureEffect:
    fields = validate_measure_effect(data, existing=record)
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    db.flush()
    return record


# ---------------------------------------------------------------------------
# Согласование (форма 8.8)
# ---------------------------------------------------------------------------


def _normalize_side(value: Any) -> str:
    text = clean_text(value)
    if text in VIEW_SIDE_LABELS:
        return text
    for code, label in VIEW_SIDE_LABELS.items():
        if label.casefold() == text.casefold():
            return code
    return text


def _normalize_view(value: Any) -> str:
    text = clean_text(value)
    if text in VIEW_TYPE_LABELS:
        return text
    for code, label in VIEW_TYPE_LABELS.items():
        if label.casefold() == text.casefold():
            return code
    return text


def validate_approval_remark(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    side = _normalize_side(data.get("side"))
    if not side:
        errors.append("Укажите сторону согласования")
    elif side not in VIEW_SIDES:
        errors.append("Сторона должна быть одной из: " + ", ".join(VIEW_SIDES))
    view = _normalize_view(data.get("view"))
    if view and view not in VIEW_TYPES:
        errors.append("Представление должно быть одним из: " + ", ".join(VIEW_TYPES))
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "form"
    if remark_type not in REMARK_TYPES:
        errors.append("Вид замечания должен быть form (форма) или content (содержание)")
    status = clean_text(data.get("status")) or "open"
    if status not in REMARK_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    if errors:
        raise Stage8Error(errors)
    action = clean_text(data.get("action"))
    return_step = clean_text(data.get("return_step"))
    if status == "closed" and not action:
        errors.append("Укажите решение по снятому замечанию")
    if errors:
        raise Stage8Error(errors)
    normalized = {
        "stage": "8",
        "expert": side,
        "remark": remark,
        "remark_type": remark_type,
        "action": action,
        "return_step": return_step,
        "context": view or None,
        "status": status,
    }
    return normalized


def remark_to_dict(remark: StageExpertReview) -> dict[str, Any]:
    view = remark.context or ""
    return {
        "id": remark.id,
        "project_id": remark.project_id,
        "stage": remark.stage,
        "side": remark.expert,
        "side_label": VIEW_SIDE_LABELS.get(remark.expert, remark.expert),
        "view": view,
        "view_label": VIEW_TYPE_LABELS.get(view, view) if view else None,
        "remark": remark.remark,
        "remark_type": remark.remark_type,
        "remark_type_label": REMARK_TYPE_LABELS.get(remark.remark_type, remark.remark_type),
        "action": remark.action,
        "return_step": remark.return_step,
        "status": remark.status,
        "status_label": REMARK_STATUS_LABELS.get(remark.status, remark.status),
        "created_at": _iso(remark.created_at),
        "closed_at": _iso(remark.closed_at),
    }


def list_approval_remarks(db: Session, project_id: int) -> list[StageExpertReview]:
    return (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project_id, StageExpertReview.stage == "8")
        .order_by(StageExpertReview.id)
        .all()
    )


def create_approval_remark(
    db: Session, project: Project, data: dict[str, Any]
) -> StageExpertReview:
    normalized = validate_approval_remark(data)
    now = utcnow()
    remark = StageExpertReview(
        project_id=project.id,
        **normalized,
        created_at=now,
        closed_at=now if normalized["status"] == "closed" else None,
    )
    db.add(remark)
    db.flush()
    return remark


def update_approval_remark(
    db: Session, remark: StageExpertReview, data: dict[str, Any]
) -> StageExpertReview:
    merged = {
        "side": remark.expert,
        "view": remark.context or "",
        "remark": remark.remark,
        "remark_type": remark.remark_type,
        "action": remark.action,
        "return_step": remark.return_step,
        "status": remark.status,
    }
    for key, value in data.items():
        if value is not None:
            merged[key] = value
    normalized = validate_approval_remark(merged)
    for key in ("expert", "remark", "remark_type", "action", "return_step", "context", "status"):
        setattr(remark, key, normalized[key])
    if normalized["status"] == "closed":
        if remark.closed_at is None:
            remark.closed_at = utcnow()
    else:
        remark.closed_at = None
    db.flush()
    return remark


# ---------------------------------------------------------------------------
# Критерии К1–К7 и утверждение
# ---------------------------------------------------------------------------


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def _metric_records_for(db: Session, spec: Specification) -> list[MetricRecord]:
    return list_metrics(db, spec)


def evaluate_stage8(
    db: Session, project: Project, spec: Specification | None
) -> list[dict[str, Any]]:
    """Критерии завершения этапа 8 К1–К7."""
    criteria: list[dict[str, Any]] = []
    if spec is None:
        for code, title in (
            ("К1", "Все автоматические проверки пройдены, κ_spec = 1"),
            ("К2", "Версии онтологии и спецификации заданы, метрики ссылаются на них, правила утверждены"),
            ("К3", "Для каждой границы стратегии IV заданы параметр, погрешность, λ_out < λ_in, реакция и запрос"),
            ("К4", "Регистрация покрывает свидетельства этапов 9–10, данные МО согласованы с монитором"),
            ("К5", "Представления сгенерированы и согласованы со сторонами Р2.5"),
            ("К6", "Метрики рассчитаны для всех условий, ожидания по выполнимым, p× указано"),
            ("К7", "Цели достигнуты или меры переданы на этапы 3 и 5"),
        ):
            criteria.append(_criterion(code, title, ["Спецификация не создана"], "Выполнено"))
        return criteria

    # К1. Автоматические проверки.
    problems_k1: list[str] = []
    from app.services.stage8 import latest_report, report_is_current

    report = latest_report(db, spec)
    if report is None:
        problems_k1.append("Автоматические проверки не выполнялись (шаг 8.3)")
    else:
        if not report.passed:
            problems_k1.append("Автоматические проверки не пройдены")
        if not report_is_current(spec, report):
            problems_k1.append("Спецификация изменена после последней проверки")
        kappa = (report.summary or {}).get("kappa_spec")
        if kappa is None or abs(float(kappa) - 1.0) > EPS:
            problems_k1.append("κ_spec меньше 1")
    criteria.append(
        _criterion(
            "К1",
            "Все автоматические проверки пройдены, κ_spec = 1",
            problems_k1,
            "Автоматические проверки пройдены, κ_spec = 1",
        )
    )

    metrics = _metric_records_for(db, spec)
    # К2. Версии, метрики, правила.
    problems_k2: list[str] = []
    if not clean_text(spec.version):
        problems_k2.append("Версия спецификации не задана")
    if not clean_text(spec.ontology_version):
        problems_k2.append("Версия онтологии не задана")
    if not metrics:
        problems_k2.append("Метрики ПУЭ не рассчитаны для текущей спецификации")
    if report is None or not report.passed or not report_is_current(spec, report):
        problems_k2.append("Правила спецификации не утверждены автоматическими проверками")
    criteria.append(
        _criterion(
            "К2",
            "Версии онтологии и спецификации заданы, метрики ссылаются на них, правила утверждены",
            problems_k2,
            "Версии заданы, метрики ссылаются на спецификацию, правила утверждены",
        )
    )

    # К3. Границы стратегии IV.
    problems_k3: list[str] = []
    configs = list_monitor(db, spec)
    by_statement = {item.statement_id: item for item in configs if item.statement_id is not None}
    by_parameter = {item.parameter_code: item for item in configs if item.parameter_code}
    iv_statements = [
        item for item in strategy_iv_statements(spec) if item.kind in ("accepting", "rejecting")
    ]
    for statement in iv_statements:
        comparison = _first_numeric_comparison(oep_expression(statement))
        parameter_code = clean_text(comparison.get("parameter_code")) if comparison else ""
        record = by_statement.get(statement.id) or (by_parameter.get(parameter_code) if parameter_code else None)
        if record is None:
            problems_k3.append(f"Утверждение {statement.code}: нет конфигурации монитора")
            continue
        if not record.parameter_code:
            problems_k3.append(f"Утверждение {statement.code}: не задан контролируемый параметр")
        if record.error_value is None:
            problems_k3.append(f"Утверждение {statement.code}: не задана погрешность")
        if record.lambda_out is None or record.lambda_in is None or record.lambda_out >= record.lambda_in - EPS:
            problems_k3.append(f"Утверждение {statement.code}: не выполнено λ_out < λ_in")
        if not clean_text(record.reaction):
            problems_k3.append(f"Утверждение {statement.code}: не задана реакция при выходе")
        if not clean_text(record.request_rule):
            problems_k3.append(f"Утверждение {statement.code}: не задано правило запроса")
    if not iv_statements:
        problems_k3.append("В спецификации нет утверждений стратегии IV")
    criteria.append(
        _criterion(
            "К3",
            "Для каждой границы стратегии IV заданы параметр, погрешность, λ_out < λ_in, реакция и запрос",
            problems_k3,
            "Для всех границ стратегии IV заданы параметр, погрешность, пороги, реакция и запрос",
        )
    )

    # К4. Регистрация данных.
    problems_k4: list[str] = []
    recorded = list_recorded_data(db, spec)
    recorded_by_group = {item.group: item for item in recorded}
    for group in RECORDED_GROUPS:
        label = RECORDED_GROUP_LABELS[group]
        item = recorded_by_group.get(group)
        if item is None:
            problems_k4.append(f"Нет группы регистрируемых данных «{label}»")
            continue
        if not clean_text(item.composition):
            problems_k4.append(f"Группа «{label}»: не задан состав данных")
        if not clean_text(item.frequency):
            problems_k4.append(f"Группа «{label}»: не задана частота")
        if item.spec_version != spec.version:
            problems_k4.append(
                f"Группа «{label}»: версия спецификации {item.spec_version or 'не задана'} "
                f"не совпадает с текущей {spec.version}"
            )
        if not clean_text(item.monitor_version):
            problems_k4.append(f"Группа «{label}»: не зафиксирована версия монитора")
    criteria.append(
        _criterion(
            "К4",
            "Регистрация покрывает свидетельства этапов 9–10, данные МО согласованы с монитором",
            problems_k4,
            "Все группы данных зарегистрированы на текущих версиях спецификации и монитора",
        )
    )

    # К5. Представления и согласование.
    problems_k5: list[str] = []
    latest_views = latest_views_by_type(db, spec)
    for view_type in VIEW_TYPES:
        label = VIEW_TYPE_LABELS[view_type]
        view = latest_views.get(view_type)
        if view is None:
            problems_k5.append(f"Представление «{label}» не сгенерировано")
        elif view.spec_version != spec.version:
            problems_k5.append(
                f"Представление «{label}» устарело: версия {view.spec_version}, требуется {spec.version}"
            )
        elif not clean_text(view.side):
            problems_k5.append(f"Представление «{label}»: не указана сторона Р2.5")
    remarks = list_approval_remarks(db, project.id)
    open_remarks = [item for item in remarks if item.status != "closed"]
    if open_remarks:
        problems_k5.append(f"Не сняты замечания согласования: {len(open_remarks)}")
    criteria.append(
        _criterion(
            "К5",
            "Представления сгенерированы и согласованы со сторонами Р2.5",
            problems_k5,
            "Все представления сгенерированы из текущей спецификации, замечания сняты",
        )
    )

    # К6. Метрики.
    problems_k6: list[str] = []
    map_keys = [
        row[0]
        for row in db.query(OddMapCell.condition_key)
        .filter(OddMapCell.project_id == project.id)
        .distinct()
        .order_by(OddMapCell.condition_key)
        .all()
    ]
    if not map_keys:
        problems_k6.append("Карта ОЭП не построена")
    metrics_by_key = {item.condition_key: item for item in metrics}
    if map_keys and not metrics:
        problems_k6.append("Метрики ПУЭ не рассчитаны")
    for key in map_keys:
        record = metrics_by_key.get(key)
        if record is None:
            problems_k6.append(f"Условие «{key}»: метрика не рассчитана")
            continue
        if record.p_x is None:
            problems_k6.append(f"Условие «{key}»: не указано p×")
        targets = record.targets if isinstance(record.targets, dict) else {}
        feasible = bool(targets.get("condition_feasible", True))
        if feasible and record.expected_metric is None:
            problems_k6.append(f"Условие «{key}»: не рассчитано ожидание по выполнимым условиям")
        if bool(targets.get("condition_feasible", True)) and record.avg_mu is None:
            problems_k6.append(f"Условие «{key}»: не рассчитана средняя степень принадлежности")
    criteria.append(
        _criterion(
            "К6",
            "Метрики рассчитаны для всех условий, ожидания по выполнимым, p× указано",
            problems_k6,
            "Метрики рассчитаны для всех условий, ожидания и p× указаны",
        )
    )

    # К7. Цели или меры.
    problems_k7: list[str] = []
    settings = project_stage8_settings(db, project)
    submitted_measures = [
        item
        for item in db.query(ExpansionMeasure)
        .filter(
            ExpansionMeasure.project_id == project.id,
            ExpansionMeasure.addressee.in_(("3", "5")),
            ExpansionMeasure.status != "rejected",
        )
        .all()
        if clean_text(item.measure)
    ]
    effective_effects = [
        item
        for item in db.query(MeasureEffect)
        .filter(MeasureEffect.project_id == project.id)
        .all()
        if item.goal_met and item.eta is not None and item.eta > 1.0
    ]
    if not metrics:
        problems_k7.append("Метрики ПУЭ не рассчитаны")
    else:
        row = metrics[0]
        targets = row.targets if isinstance(row.targets, dict) else {}
        expected_n_ho = targets.get("expected_n_ho")
        expected_share = targets.get("expected_oa_time_share")
        target_share = settings.get("target_oa_time_share")
        target_n_ho = settings.get("target_n_ho")
        target_p_x = settings.get("target_p_x")
        if target_share is None and target_n_ho is None and target_p_x is None:
            problems_k7.append("Целевые показатели этапа 8 не заданы")
        if target_share is not None:
            if expected_share is None or float(expected_share) < float(target_share) - EPS:
                if not (submitted_measures or effective_effects):
                    problems_k7.append(
                        f"Ожидаемая доля ОА по времени {expected_share if expected_share is not None else '–'} "
                        f"ниже цели {target_share:g}, меры на этапы 3 и 5 не переданы"
                    )
        if target_n_ho is not None:
            if expected_n_ho is None or float(expected_n_ho) > float(target_n_ho) + EPS:
                if not (submitted_measures or effective_effects):
                    problems_k7.append(
                        f"Ожидаемое число передач {expected_n_ho if expected_n_ho is not None else '–'} "
                        f"выше цели {target_n_ho:g}, меры на этапы 3 и 5 не переданы"
                    )
        if target_p_x is not None:
            p_x = row.p_x or 0.0
            if p_x > float(target_p_x) + EPS:
                if not (submitted_measures or effective_effects):
                    problems_k7.append(
                        f"p× = {p_x:g} выше цели {target_p_x:g}, меры на этапы 3 и 5 не переданы"
                    )
        for record in metrics:
            if not record.goals_met:
                condition_measures = [
                    item
                    for item in submitted_measures
                    if not item.condition_key or item.condition_key == record.condition_key
                ]
                condition_effects = [
                    item
                    for item in effective_effects
                    if not item.condition_key or item.condition_key == record.condition_key
                ]
                if not condition_measures and not condition_effects:
                    problems_k7.append(
                        f"Условие «{record.condition_key}»: цель не достигнута, мера на этапы 3 и 5 не передана"
                    )
    criteria.append(
        _criterion(
            "К7",
            "Цели достигнуты или меры переданы на этапы 3 и 5",
            problems_k7,
            "Цели достигнуты или меры переданы на этапы 3 и 5",
        )
    )
    return criteria


def stage8_snapshot(db: Session, project: Project, spec: Specification) -> dict[str, Any]:
    return {
        "specification": {
            "id": spec.id,
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "status": spec.status,
        },
        "monitor": [monitor_to_dict(db, item) for item in list_monitor(db, spec)],
        "recorded_data": [recorded_to_dict(item) for item in list_recorded_data(db, spec)],
        "views": [view_to_dict(item) for item in list_views(db, spec)],
        "metrics": [metric_to_dict(item, spec) for item in list_metrics(db, spec)],
        "measure_effects": [
            measure_to_dict(item)
            for item in db.query(MeasureEffect)
            .filter(MeasureEffect.project_id == project.id)
            .order_by(MeasureEffect.id)
            .all()
        ],
        "approval_remarks": [remark_to_dict(item) for item in list_approval_remarks(db, project.id)],
    }


def approve_stage8(
    db: Session, project: Project, spec: Specification | None, user: User
) -> StageProgress:
    """Утверждает результаты этапа 8 версией 1.0.0 при выполнении К1–К7."""
    if spec is None:
        raise Stage8Error(["Спецификация не создана. Результаты этапа 8 утверждать нечего"])
    criteria = evaluate_stage8(db, project, spec)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage8Error([f"Не выполнены критерии этапа 8. {details}"])
    open_remarks = [item for item in list_approval_remarks(db, project.id) if item.status != "closed"]
    if open_remarks:
        raise Stage8Error(
            [f"Не сняты замечания согласования: {len(open_remarks)}. Закройте все замечания перед утверждением"]
        )
    if spec.status == "draft":
        from app.services.stage8 import publish_specification

        publish_specification(db, spec, user)
    if not any(
        item.version == "1.0.0"
        for item in db.query(Specification).filter(Specification.project_id == project.id).all()
    ):
        spec.version = "1.0.0"
    snapshot = stage8_snapshot(db, project, spec)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "8")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="8")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = {
        "criteria": criteria,
        "snapshot": snapshot,
        "version": "1.0.0",
        "specification_id": spec.id,
        "specification_version": spec.version,
        "ontology_version": spec.ontology_version,
    }
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage8_approve_result(progress: StageProgress) -> dict[str, Any]:
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "8",
        "status": progress.status,
        "version": stored.get("version") or "1.0.0",
        "specification_id": stored.get("specification_id"),
        "specification_version": stored.get("specification_version"),
        "ontology_version": stored.get("ontology_version"),
        "criteria": stored.get("criteria") or [],
        "snapshot": stored.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


def stage8_progress(db: Session, project_id: int) -> StageProgress | None:
    return (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "8")
        .first()
    )


def stage8_approved(db: Session, project_id: int) -> bool:
    progress = stage8_progress(db, project_id)
    return progress is not None and progress.status == "approved"


def stage8_part2_summary(db: Session, project: Project) -> dict[str, Any]:
    """Дополнительные сведения этапа 8 для сводки: монитор, представления, метрики, критерии."""
    from app.services.stage8 import latest_specification

    spec = latest_specification(db, project.id)
    progress = stage8_progress(db, project.id)
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    if criteria is None:
        criteria = evaluate_stage8(db, project, spec)
    monitor_count = len(list_monitor(db, spec)) if spec is not None else 0
    recorded_count = len(list_recorded_data(db, spec)) if spec is not None else 0
    views_count = len(list_views(db, spec)) if spec is not None else 0
    metrics_count = len(list_metrics(db, spec)) if spec is not None else 0
    effects_count = (
        db.query(MeasureEffect).filter(MeasureEffect.project_id == project.id).count()
    )
    remarks = list_approval_remarks(db, project.id)
    effects_eta_ok = (
        db.query(MeasureEffect)
        .filter(MeasureEffect.project_id == project.id, MeasureEffect.goal_met.is_(True))
        .count()
    )
    return {
        "criteria": criteria,
        "approved": approved,
        "approved_at": _iso(progress.approved_at) if progress is not None else None,
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "version": stored.get("version") or ("1.0.0" if approved else None),
        "monitor_count": monitor_count,
        "recorded_data_count": recorded_count,
        "views_count": views_count,
        "metrics_count": metrics_count,
        "measure_effects_count": effects_count,
        "measure_effects_paid_back": effects_eta_ok,
        "approval_remarks_count": len(remarks),
        "open_approval_remarks": len([item for item in remarks if item.status != "closed"]),
    }


__all__ = [
    "VIEW_SIDES",
    "VIEW_SIDE_LABELS",
    "VIEW_TEMPLATE_VERSION",
    "VIEW_TYPES",
    "VIEW_TYPE_LABELS",
    "RECORDED_GROUPS",
    "RECORDED_GROUP_LABELS",
    "REMARK_TYPES",
    "REMARK_TYPE_LABELS",
    "approve_stage8",
    "build_prediction_request",
    "compare_spec_versions",
    "compute_condition_metrics",
    "compute_map_metrics",
    "compute_measure_effect",
    "compute_metrics_for_spec",
    "compute_mu",
    "compute_thresholds",
    "compute_tte",
    "create_monitor",
    "create_measure_effect",
    "create_recorded_data",
    "create_approval_remark",
    "evaluate_stage8",
    "generate_monitor_configs",
    "generate_view",
    "invert_expression",
    "list_approval_remarks",
    "list_metrics",
    "list_monitor",
    "list_recorded_data",
    "list_views",
    "measure_to_dict",
    "metric_to_dict",
    "monitor_to_dict",
    "project_stage8_settings",
    "recorded_to_dict",
    "remark_to_dict",
    "stage8_approve_result",
    "stage8_approved",
    "stage8_part2_summary",
    "stage8_progress",
    "update_approval_remark",
    "update_measure_effect",
    "update_monitor",
    "update_recorded_data",
    "validate_approval_remark",
    "validate_measure_effect",
    "validate_monitor_payload",
    "validate_recorded_data",
    "view_to_dict",
]
