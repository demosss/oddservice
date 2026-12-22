import math
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    Project,
)
from app.services.stage5 import (
    CRITERION_LABELS,
    Stage5Error,
    assessment_to_dict,
    clean_text,
    compute_dynamic,
    pair_assessments,
    project_stage5_settings,
)

TECHNICAL_CORRECTION_KEYS = (
    "k_visibility",
    "k_illumination",
    "k_precipitation",
    "k_interference",
)

PARAM_OPERATORS = (">=", "<=", ">", "<", "=", "!=")
CONDITION_OPERATORS = (">=", "<=", ">", "<")
LOWER_OPERATORS = (">=", ">")
UPPER_OPERATORS = ("<=", "<")

CRITERION_ORDER = ("normative", "dynamic", "technical", "risk")
K_STAR_PRIORITY = ("normative", "technical", "dynamic", "risk")

ZONE_LABELS = {
    "acceptable": "приемлемый риск",
    "alarp": "ALARP",
    "unacceptable": "недопустимый",
}

EPS = 1e-9


def _num(value: Any, default: float | None = None) -> float | None:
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


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _as_list(value: Any) -> list[Any]:
    return list(value) if isinstance(value, list) else []


# ---------------------------------------------------------------------------
# Технический критерий (шаг 5.4, форма 5.4)
# ---------------------------------------------------------------------------


def _vmax_for_range(model_code: str, range_value: float, inputs: dict[str, Any]) -> float:
    params: dict[str, Any] = {"v": 0.0, "R": range_value}
    for key in ("t_r", "delta_s", "k_speed", "deceleration"):
        if inputs.get(key) is not None:
            params[key] = inputs[key]
    result = compute_dynamic(model_code, params)
    return float(result["v_max"] or 0.0)


def _vmax_or_none(model_code: str, range_value: float | None, inputs: dict[str, Any]) -> float | None:
    if range_value is None:
        return None
    try:
        return _vmax_for_range(model_code, range_value, inputs)
    except Stage5Error:
        return None


def _shift_oa_threshold(theta: float, operator: str | None, z: float, sigma_a: float) -> float:
    if operator in LOWER_OPERATORS:
        return theta + z * sigma_a
    if operator in UPPER_OPERATORS:
        return theta - z * sigma_a
    return theta


def compute_technical(inputs: dict[str, Any]) -> dict[str, Any]:
    """Рассчитывает технический критерий по датчикам, каналам и модели движения."""
    if not isinstance(inputs, dict):
        raise Stage5Error(["Входные данные технического критерия должны быть объектом"])
    errors: list[str] = []

    raw_sensors = inputs.get("sensors")
    if not isinstance(raw_sensors, list) or not raw_sensors:
        errors.append("Не задан список датчиков")
        raw_sensors = []

    model_code = clean_text(inputs.get("model_code")) or "quadratic_water"
    mode = clean_text(inputs.get("mode")) or "КУ"
    if mode not in ("НУ", "КУ", "ОА"):
        errors.append("Режим должен быть одним из: НУ, КУ, ОА")
    combine = clean_text(inputs.get("combine")) or "best"
    if combine not in ("best", "sum"):
        errors.append("Правило объединения датчиков должно быть best или sum")

    d_required = _num(inputs.get("d_required"))
    if d_required is None or d_required < 0:
        errors.append("Не задана требуемая дальность D_треб")
    epsilon_r = _num(inputs.get("epsilon_r"), 0.1) or 0.0
    if epsilon_r < 0:
        errors.append("Запас εR должен быть неотрицательным числом")
    z = _num(inputs.get("z"), 2.0) or 0.0
    if z < 0:
        errors.append("Коэффициент z должен быть неотрицательным числом")
    sigma_a = _num(inputs.get("sigma_a"), 0.0) or 0.0
    if sigma_a < 0:
        errors.append("СКО σ_A должно быть неотрицательным числом")

    theta = _num(inputs.get("theta"))
    operator = clean_text(inputs.get("operator")) or None
    if operator is not None and operator not in PARAM_OPERATORS:
        errors.append("Оператор порога должен быть одним из: >=, <=, >, <, =, !=")
    if theta is not None and operator is None:
        errors.append("Для порога θ не задан оператор условия")
    if operator is not None and theta is None:
        errors.append("Задан оператор условия без числового порога θ")

    sensors: list[dict[str, Any]] = []
    for index, raw in enumerate(raw_sensors, start=1):
        if not isinstance(raw, dict):
            errors.append(f"Датчик {index} должен быть объектом")
            continue
        name = clean_text(raw.get("name")) or f"Датчик {index}"
        r0 = _num(raw.get("r0"))
        if r0 is None or r0 < 0:
            errors.append(f"Не задана паспортная дальность R⁰ для датчика «{name}»")
            r0 = 0.0
        corrections: dict[str, float] = {}
        product = 1.0
        for key in TECHNICAL_CORRECTION_KEYS:
            value = _num(raw.get(key), 1.0)
            if value is None:
                value = 1.0
            if value < 0 or value > 1:
                errors.append(
                    f"Поправка «{key}» датчика «{name}» должна быть числом от 0 до 1"
                )
            corrections[key] = value
            product *= value
        r_det = r0 * product
        sensor_result = {
            "name": name,
            "target_class": clean_text(raw.get("target_class")),
            "r0": r0,
            "corrections": corrections,
            "range_model": clean_text(raw.get("range_model")),
            "range_condition": clean_text(raw.get("range_condition")),
            "v_ku": None,
            "v_oa": None,
            "approval_phi": clean_text(raw.get("approval_phi")),
            "theta_oa_working": None,
            "r_det": _round(r_det),
            "sigma": _num(raw.get("sigma")),
            "l95": _num(raw.get("l95")),
            "bandwidth": _num(raw.get("bandwidth")),
            "eta": _num(raw.get("eta")),
        }
        sensors.append(sensor_result)

    if errors:
        raise Stage5Error(errors)

    if combine == "sum":
        r_det_total = sum(item["r_det"] or 0.0 for item in sensors)
        best_sensor = max(sensors, key=lambda item: item["r_det"] or 0.0) if sensors else None
    else:
        best_sensor = max(sensors, key=lambda item: item["r_det"] or 0.0) if sensors else None
        r_det_total = best_sensor["r_det"] if best_sensor is not None else 0.0
    assert r_det_total is not None

    parameter_based = theta is not None and operator in PARAM_OPERATORS

    if parameter_based:
        assert theta is not None
        theta_technical = theta
        theta_oa = _shift_oa_threshold(theta, operator, z, sigma_a)
        v_max = _vmax_or_none(model_code, r_det_total, inputs)
        unit = clean_text(inputs.get("unit")) or "м/с"
        parameter_code = clean_text(inputs.get("parameter_code")) or "v"
        operator_out = operator
    else:
        v_max = _vmax_for_range(model_code, r_det_total, inputs)
        theta_technical = v_max
        divisor = 1.0 + epsilon_r
        theta_oa = _vmax_for_range(model_code, r_det_total / divisor, inputs)
        unit = "м/с"
        parameter_code = "v"
        operator_out = operator or "<="

    for sensor in sensors:
        sensor_r_det = sensor["r_det"] or 0.0
        sensor["v_ku"] = _round(_vmax_or_none(model_code, sensor_r_det, inputs))
        sensor["v_oa"] = _round(_vmax_or_none(model_code, sensor_r_det / (1.0 + epsilon_r), inputs))
        if parameter_based:
            assert theta is not None
            sensor["theta_oa_working"] = _round(
                _shift_oa_threshold(theta, operator, z, sigma_a)
            )
        else:
            sensor["theta_oa_working"] = sensor["v_oa"]

    def _metric(key: str) -> float | None:
        value = _num(inputs.get(key))
        if value is not None:
            return value
        if best_sensor is not None:
            return _num(best_sensor.get(key))
        return None

    checks: list[dict[str, Any]] = []
    if mode == "ОА":
        required_range = (1.0 + epsilon_r) * (d_required or 0.0)
        range_text = "R_det ≥ (1 + εR)·D_треб"
    else:
        required_range = d_required or 0.0
        range_text = "R_det ≥ D_треб"
    range_ok = r_det_total >= required_range - EPS
    checks.append(
        {
            "code": "range",
            "label": "Дальность обнаружения",
            "passed": range_ok,
            "message": (
                f"{range_text}: R_det = {r_det_total:.6g} ≥ {required_range:.6g}"
                if range_ok
                else f"{range_text}: R_det = {r_det_total:.6g} < {required_range:.6g}"
            ),
        }
    )

    sigma = _metric("sigma")
    sigma_req = _metric("sigma_req")
    if sigma is not None and sigma_req is not None:
        sigma_ok: bool | None = sigma <= sigma_req + EPS
        sigma_message = (
            f"σ = {sigma:.6g} ≤ σ_треб = {sigma_req:.6g}"
            if sigma_ok
            else f"σ = {sigma:.6g} > σ_треб = {sigma_req:.6g}"
        )
    else:
        sigma_ok = None
        sigma_message = "СКО датчика σ или требование σ_треб не заданы"
    checks.append(
        {
            "code": "sigma",
            "label": "Точность σ ≤ σ_треб",
            "passed": sigma_ok,
            "message": sigma_message,
        }
    )

    l95 = _metric("l95")
    l_max = _metric("l_max")
    if l95 is not None and l_max is not None:
        l95_ok: bool | None = l95 <= l_max + EPS
        l95_message = (
            f"l₉₅ = {l95:.6g} ≤ l_max = {l_max:.6g}"
            if l95_ok
            else f"l₉₅ = {l95:.6g} > l_max = {l_max:.6g}"
        )
    else:
        l95_ok = None
        l95_message = "Задержка l₉₅ или порог l_max не заданы"
    checks.append(
        {
            "code": "l95",
            "label": "Задержка l₉₅ ≤ l_max",
            "passed": l95_ok,
            "message": l95_message,
        }
    )

    bandwidth = _metric("bandwidth")
    b_min = _metric("b_min")
    if bandwidth is not None and b_min is not None:
        bandwidth_ok: bool | None = bandwidth >= b_min - EPS
        bandwidth_message = (
            f"b = {bandwidth:.6g} ≥ b_min = {b_min:.6g}"
            if bandwidth_ok
            else f"b = {bandwidth:.6g} < b_min = {b_min:.6g}"
        )
    else:
        bandwidth_ok = None
        bandwidth_message = "Полоса пропускания b или порог b_min не заданы"
    checks.append(
        {
            "code": "bandwidth",
            "label": "Полоса пропускания b ≥ b_min",
            "passed": bandwidth_ok,
            "message": bandwidth_message,
        }
    )

    eta = _metric("eta")
    eta_min = _metric("eta_min")
    if eta is not None and eta_min is not None:
        eta_ok: bool | None = eta >= eta_min - EPS
        eta_message = (
            f"η = {eta:.6g} ≥ η_min = {eta_min:.6g}"
            if eta_ok
            else f"η = {eta:.6g} < η_min = {eta_min:.6g}"
        )
    else:
        eta_ok = None
        eta_message = "Доступность канала η или порог η_min не заданы"
    checks.append(
        {
            "code": "availability",
            "label": "Доступность канала η ≥ η_min",
            "passed": eta_ok,
            "message": eta_message,
        }
    )

    steps = [
        {
            "step": "range",
            "label": "Диапазон условия",
            "value": _round(r_det_total),
            "unit": "м",
            "message": f"R_det = {r_det_total:.6g} м, D_треб = {(d_required or 0.0):.6g} м",
        },
        {
            "step": "speed",
            "label": "Допустимая скорость",
            "value": _round(theta_technical),
            "unit": unit,
            "message": f"θ_техн = {theta_technical:.6g} {unit}",
        },
        {
            "step": "mode",
            "label": "Режим",
            "value": mode,
            "unit": "",
            "message": f"Режим {mode}, θ_ОА = {theta_oa:.6g} {unit}",
        },
    ]

    ok = all(check["passed"] is not False for check in checks) and range_ok

    return {
        "r_det": _round(r_det_total),
        "sensors": sensors,
        "checks": checks,
        "theta_technical": _round(theta_technical),
        "theta_oa": _round(theta_oa),
        "v_max": _round(v_max),
        "ok": ok,
        "steps": steps,
        "parameter_code": parameter_code,
        "unit": unit,
        "operator": operator_out,
        "mode": mode,
        "model_code": model_code,
        "combine": combine,
    }


# ---------------------------------------------------------------------------
# Риск-ориентированный критерий (шаг 5.5, форма 5.5)
# ---------------------------------------------------------------------------


def _normalize_kappas(raw: Any) -> tuple[list[dict[str, Any]], float]:
    items: list[dict[str, Any]] = []
    product = 1.0
    if isinstance(raw, dict):
        iterable = [
            {"name": name, "value": value, "source": ""} for name, value in raw.items()
        ]
    elif isinstance(raw, list):
        iterable = raw
    else:
        iterable = []
    for index, item in enumerate(iterable, start=1):
        if isinstance(item, dict):
            name = clean_text(item.get("name")) or f"κ{index}"
            value = _num(item.get("value"))
            source = clean_text(item.get("source"))
        else:
            name = f"κ{index}"
            value = _num(item)
            source = ""
        if value is None or value <= 0:
            raise Stage5Error([f"Фактор «{name}» должен быть положительным числом"])
        items.append({"name": name, "value": value, "source": source})
        product *= value
    return items, product


def _v_risk(base: float, threshold: float, a0: float, v0: float) -> float | None:
    """Допустимая скорость по риску; None означает отсутствие ограничения."""
    if base <= 0:
        return 0.0
    if a0 >= 1.0 - EPS:
        return None if base <= threshold + EPS else 0.0
    inner = (threshold / base - a0) / (1.0 - a0)
    if inner < -EPS:
        return 0.0
    if inner < 0:
        inner = 0.0
    return v0 * math.sqrt(inner)


def _risk_zone(f_value: float, f_pr: float, f_nd: float) -> str:
    if f_value <= f_pr + EPS:
        return "acceptable"
    if f_value >= f_nd - EPS:
        return "unacceptable"
    return "alarp"


def compute_risk(
    inputs: dict[str, Any],
    f_pr: Any = None,
    f_nd: Any = None,
    for_oa: bool = False,
) -> dict[str, Any]:
    """Рассчитывает риск-ориентированный критерий по списку опасностей."""
    if not isinstance(inputs, dict):
        raise Stage5Error(["Входные данные риск-ориентированного критерия должны быть объектом"])
    errors: list[str] = []

    if f_pr is None:
        f_pr = inputs.get("f_pr")
    if f_nd is None:
        f_nd = inputs.get("f_nd")
    f_pr_value = _num(f_pr)
    f_nd_value = _num(f_nd)
    if f_pr_value is None or f_pr_value <= 0:
        errors.append("Не задан порог приемлемого риска F_пр")
    if f_nd_value is None or f_nd_value <= 0:
        errors.append("Не задан порог недопустимого риска F_нд")
    if (
        f_pr_value is not None
        and f_nd_value is not None
        and f_pr_value > f_nd_value + EPS
    ):
        errors.append("Порог F_пр не может превышать порог F_нд")

    v0 = _num(inputs.get("v0"))
    if v0 is None or v0 <= 0:
        errors.append("Опорная скорость v₀ должна быть положительным числом")
        v0 = 1.0
    a0 = _num(inputs.get("a0"), 0.0) or 0.0
    if a0 < 0 or a0 > 1:
        errors.append("Доля a₀ должна быть числом от 0 до 1")

    raw_hazards = inputs.get("hazards")
    if not isinstance(raw_hazards, list) or not raw_hazards:
        errors.append("Список опасностей пуст")
        raw_hazards = []

    hazards: list[dict[str, Any]] = []
    for index, raw in enumerate(raw_hazards, start=1):
        if not isinstance(raw, dict):
            errors.append(f"Опасность {index} должна быть объектом")
            continue
        name = clean_text(raw.get("name")) or f"Опасность {index}"
        severity_class = clean_text(raw.get("severity_class"))
        threshold_type = clean_text(raw.get("threshold_type")) or "F_нд"
        if threshold_type not in ("F_пр", "F_нд"):
            errors.append(
                f"Тип порога опасности «{name}» должен быть F_пр или F_нд"
            )
        f0 = _num(raw.get("f0"))
        if f0 is None or f0 <= 0:
            errors.append(f"Базовая частота F⁰ опасности «{name}» должна быть положительным числом")
            f0 = 0.0
        try:
            kappas, kappa_product = _normalize_kappas(raw.get("kappas"))
        except Stage5Error as exc:
            errors.extend(f"{name}: {error}" for error in exc.errors)
            kappas, kappa_product = [], 1.0
        hazard_a0 = _num(raw.get("a0"), a0)
        hazard_v0 = _num(raw.get("v0"), v0)
        if hazard_a0 is None or hazard_a0 < 0 or hazard_a0 > 1:
            errors.append(f"Доля a₀ опасности «{name}» должна быть числом от 0 до 1")
            hazard_a0 = a0
        if hazard_v0 is None or hazard_v0 <= 0:
            errors.append(f"Опорная скорость v₀ опасности «{name}» должна быть положительным числом")
            hazard_v0 = v0
        speed = _num(raw.get("v"))
        if speed is None:
            speed = _num(inputs.get("v"))
        if speed is None:
            speed = hazard_v0
        if speed < 0:
            errors.append(f"Скорость v опасности «{name}» должна быть неотрицательным числом")
            speed = 0.0
        hazards.append(
            {
                "name": name,
                "severity_class": severity_class,
                "threshold_type": threshold_type,
                "f0": f0,
                "f0_source": clean_text(raw.get("f0_source")),
                "kappas": kappas,
                "kappa_product": kappa_product,
                "a0": hazard_a0,
                "v0": hazard_v0,
                "v": speed,
            }
        )

    if errors:
        raise Stage5Error(errors)

    assert f_pr_value is not None and f_nd_value is not None

    results: list[dict[str, Any]] = []
    v_oe_values: list[float] = []
    v_oa_values: list[float] = []
    all_f_oa_ok = True
    all_f_oe_ok = True
    for hazard in hazards:
        base = hazard["f0"] * hazard["kappa_product"]
        kappa_v = hazard["a0"] + (1.0 - hazard["a0"]) * (
            hazard["v"] / hazard["v0"]
        ) ** 2
        f_conditions = base * kappa_v
        zone = _risk_zone(f_conditions, f_pr_value, f_nd_value)
        v_risk_oe = _v_risk(base, f_nd_value, hazard["a0"], hazard["v0"])
        v_risk_oa = _v_risk(base, f_pr_value, hazard["a0"], hazard["v0"])
        if v_risk_oe is not None:
            v_oe_values.append(v_risk_oe)
        if v_risk_oa is not None:
            v_oa_values.append(v_risk_oa)
        if f_conditions > f_pr_value + EPS:
            all_f_oa_ok = False
        if f_conditions > f_nd_value + EPS:
            all_f_oe_ok = False
        if hazard["threshold_type"] == "F_пр":
            v_risk_display = v_risk_oa
        else:
            v_risk_display = v_risk_oe
        results.append(
            {
                "name": hazard["name"],
                "severity_class": hazard["severity_class"],
                "threshold_type": hazard["threshold_type"],
                "f0": _round(hazard["f0"]),
                "f0_source": hazard["f0_source"],
                "kappas": hazard["kappas"],
                "kappa_product": _round(hazard["kappa_product"]),
                "kappa_v": _round(kappa_v),
                "v": _round(hazard["v"]),
                "f_conditions": _round(f_conditions),
                "zone": zone,
                "zone_label": ZONE_LABELS[zone],
                "v_risk": _round(v_risk_display),
                "v_risk_oe": _round(v_risk_oe),
                "v_risk_oa": _round(v_risk_oa),
            }
        )

    theta_oe = min(v_oe_values) if v_oe_values else None
    theta_oa = min(v_oa_values) if v_oa_values else None
    theta_risk = theta_oa if for_oa else theta_oe
    return {
        "hazards": results,
        "theta_risk": _round(theta_risk),
        "theta_oe_risk": _round(theta_oe),
        "theta_oa_risk": _round(theta_oa),
        "f_oa": all_f_oa_ok,
        "f_oe": all_f_oe_ok,
        "f_pr": f_pr_value,
        "f_nd": f_nd_value,
        "v0": v0,
        "a0": a0,
        "for_oa": for_oa,
    }


# ---------------------------------------------------------------------------
# Итоговая граница и k* (шаг 5.6, форма 5.6)
# ---------------------------------------------------------------------------


def round_safe(value: float, step: float, operator: str) -> float:
    """Округляет порог в безопасную сторону: вверх для A ≥ θ, вниз для A ≤ θ."""
    if step <= 0:
        step = 0.05
    ratio = value / step
    if operator in LOWER_OPERATORS:
        rounded = math.ceil(ratio - 1e-9) * step
    else:
        rounded = math.floor(ratio + 1e-9) * step
    return round(rounded, 10)


def _assessment_field(assessment: Any, key: str, default: Any = None) -> Any:
    if assessment is None:
        return default
    if isinstance(assessment, dict):
        return assessment.get(key, default)
    return getattr(assessment, key, default)


def _assessment_outputs(assessment: Any) -> dict[str, Any]:
    outputs = _assessment_field(assessment, "outputs", {})
    return outputs if isinstance(outputs, dict) else {}


def _is_numeric(value: Any) -> bool:
    return _num(value) is not None


def _step_values_for_attribute(step_item: dict[str, Any], attribute_code: str) -> list[Any]:
    values: list[Any] = []
    if step_item.get("value") is not None:
        values.append(step_item.get("value"))
    if step_item.get("threshold") is not None:
        values.append(step_item.get("threshold"))
    nested = step_item.get("values")
    if isinstance(nested, dict) and attribute_code in nested:
        values.append(nested.get(attribute_code))
    return values


def compute_final_boundary(
    pair_attributes: list[dict[str, Any]] | dict[str, Any],
    assessments: dict[str, Any],
) -> dict[str, Any]:
    """Собирает итоговую границу θ*, определяющий критерий k* и условие ОА."""
    if isinstance(pair_attributes, dict):
        attributes = [pair_attributes]
    else:
        attributes = list(pair_attributes or [])
    assessment_map: dict[str, Any] = {}
    if isinstance(assessments, dict):
        for criterion in CRITERION_ORDER:
            if assessments.get(criterion) is not None:
                assessment_map[criterion] = assessments.get(criterion)

    overall_problems: list[str] = []
    values: dict[str, float] = {}
    missing: list[str] = []
    for criterion in CRITERION_ORDER:
        assessment = assessment_map.get(criterion)
        status = clean_text(_assessment_field(assessment, "status", "")) if assessment is not None else ""
        value = _num(_assessment_field(assessment, "threshold_value")) if assessment is not None else None
        if assessment is None or status != "done":
            missing.append(criterion)
            overall_problems.append(
                f"Не заполнен критерий «{CRITERION_LABELS[criterion]}»"
            )
        elif value is None:
            missing.append(criterion)
            overall_problems.append(
                f"Критерий «{CRITERION_LABELS[criterion]}» не содержит числового порога"
            )
        else:
            values[criterion] = value

    if not attributes:
        overall_problems.append("Не выбраны атрибуты итоговой границы")

    results: list[dict[str, Any]] = []
    all_attr_problems: list[str] = []
    for attribute in attributes:
        attr_problems: list[str] = []
        attribute_code = clean_text(attribute.get("attribute_code"))
        operator = clean_text(attribute.get("condition_operator"))
        if not attribute_code:
            attr_problems.append("Не задан код атрибута")
        if operator not in CONDITION_OPERATORS:
            attr_problems.append(
                f"Оператор условия «{operator or '–'}» должен быть одним из: >=, <=, >, <"
            )
        rounding_step = _num(attribute.get("rounding_step"), 0.05)
        if rounding_step is None or rounding_step <= 0:
            attr_problems.append("Шаг округления должен быть положительным числом")
            rounding_step = 0.05
        unit = clean_text(attribute.get("unit")) or None

        theta_norm = values.get("normative")
        theta_dynamic = values.get("dynamic")
        theta_technical = values.get("technical")
        theta_risk = values.get("risk")

        is_lower = operator in LOWER_OPERATORS
        raw_final: float | None = None
        theta_final: float | None = None
        k_star: str | None = None
        if values and operator in CONDITION_OPERATORS:
            raw_final = max(values.values()) if is_lower else min(values.values())
            theta_final = round_safe(raw_final, rounding_step, operator)
            tied = [
                criterion
                for criterion in K_STAR_PRIORITY
                if criterion in values and abs(values[criterion] - raw_final) <= EPS
            ]
            k_star = tied[0] if tied else None

        oa_specific: list[dict[str, Any]] = []
        technical_outputs = _assessment_outputs(assessment_map.get("technical"))
        technical_oa = _num(technical_outputs.get("theta_oa"))
        if technical_oa is not None:
            oa_specific.append({"criterion": "technical", "value": technical_oa})
        risk_outputs = _assessment_outputs(assessment_map.get("risk"))
        risk_oa = _num(risk_outputs.get("theta_oa_risk"))
        if risk_oa is None:
            risk_oa = _num(risk_outputs.get("theta_oa"))
        if risk_oa is not None:
            oa_specific.append({"criterion": "risk", "value": risk_oa})
        explicit_oa = _num(attribute.get("theta_oa"))

        theta_oa: float | None = None
        theta_oa_raw: float | None = None
        if explicit_oa is not None and operator in CONDITION_OPERATORS:
            theta_oa_raw = explicit_oa
            theta_oa = round_safe(theta_oa_raw, rounding_step, operator)
        elif oa_specific and raw_final is not None and operator in CONDITION_OPERATORS:
            candidates = [raw_final] + [item["value"] for item in oa_specific]
            theta_oa_raw = max(candidates) if is_lower else min(candidates)
            theta_oa = round_safe(theta_oa_raw, rounding_step, operator)
        elif operator in CONDITION_OPERATORS:
            attr_problems.append(
                "Условие ОА не определено: технический и риск-ориентированный критерии "
                "не содержат порогов ОА"
            )

        nested = True
        if theta_oa is not None and theta_final is not None and operator in CONDITION_OPERATORS:
            if is_lower and theta_oa < theta_final - EPS:
                nested = False
                attr_problems.append(
                    f"Условие ОА не вложено в ОЭП: θ_ОА = {theta_oa:g} < θ* = {theta_final:g}"
                )
            if not is_lower and theta_oa > theta_final + EPS:
                nested = False
                attr_problems.append(
                    f"Условие ОА не вложено в ОЭП: θ_ОА = {theta_oa:g} > θ* = {theta_final:g}"
                )

        raw_steps = attribute.get("steps")
        steps: list[dict[str, Any]] = []
        if isinstance(raw_steps, list):
            for index, step_item in enumerate(raw_steps, start=1):
                if not isinstance(step_item, dict):
                    attr_problems.append(f"Ступень {index} должна быть объектом")
                    continue
                steps.append(step_item)
                step_attribute = clean_text(step_item.get("attribute_code"))
                if step_attribute and attribute_code and step_attribute != attribute_code:
                    continue
                for raw_value in _step_values_for_attribute(step_item, attribute_code):
                    value = _num(raw_value)
                    if value is None:
                        attr_problems.append(
                            f"Ступень {index} содержит нечисловое значение"
                        )
                        continue
                    if theta_final is None or operator not in CONDITION_OPERATORS:
                        continue
                    if is_lower and value < theta_final - EPS:
                        attr_problems.append(
                            f"Ступень {value:g} вне области ОЭП: должна быть не меньше θ* = {theta_final:g}"
                        )
                    if not is_lower and value > theta_final + EPS:
                        attr_problems.append(
                            f"Ступень {value:g} вне области ОЭП: должна быть не больше θ* = {theta_final:g}"
                        )

        sources: list[dict[str, Any]] = []
        for criterion in CRITERION_ORDER:
            if criterion not in values:
                continue
            assessment = assessment_map.get(criterion)
            sources.append(
                {
                    "criterion": criterion,
                    "label": CRITERION_LABELS[criterion],
                    "value": _round(values[criterion]),
                    "source_ref": _assessment_field(assessment, "source_ref"),
                    "parameter_code": _assessment_field(assessment, "parameter_code"),
                    "operator": _assessment_field(assessment, "operator"),
                    "updated_at": _iso(_assessment_field(assessment, "updated_at")),
                }
            )

        oa_condition = {
            "operator": operator,
            "thresholds": oa_specific,
            "explicit": explicit_oa,
            "value": _round(theta_oa),
            "nested": nested,
        }

        notes = clean_text(attribute.get("notes"))
        tied_criteria = [
            criterion
            for criterion in K_STAR_PRIORITY
            if criterion in values and abs(values[criterion] - (raw_final or 0.0)) <= EPS
        ]
        if k_star is not None and len(tied_criteria) > 1:
            tie_note = (
                "При равенстве критериев определяющий критерий выбран по порядку строгости: "
                "нормативный, технический, динамический, риск-ориентированный."
            )
            if "При равенстве критериев" not in notes:
                notes = f"{notes} {tie_note}".strip() if notes else tie_note

        results.append(
            {
                "attribute_code": attribute_code,
                "condition_operator": operator,
                "unit": unit,
                "theta_norm": _round(theta_norm),
                "theta_dynamic": _round(theta_dynamic),
                "theta_technical": _round(theta_technical),
                "theta_risk": _round(theta_risk),
                "theta_final": _round(theta_final),
                "theta_oa": _round(theta_oa),
                "k_star": k_star,
                "rounding_step": rounding_step,
                "sources": sources,
                "oa_condition": oa_condition,
                "steps": steps,
                "notes": notes,
                "problems": attr_problems,
            }
        )
        all_attr_problems.extend(attr_problems)

    problems = overall_problems + all_attr_problems
    complete = (
        len(missing) == 0
        and bool(results)
        and all(item["theta_final"] is not None for item in results)
    )
    return {"attributes": results, "problems": problems, "complete": complete}


# ---------------------------------------------------------------------------
# Сохранение и представление итоговых границ
# ---------------------------------------------------------------------------


def boundary_attribute_to_dict(record: BoundaryAttribute) -> dict[str, Any]:
    return {
        "id": record.id,
        "pair_id": record.pair_id,
        "attribute_code": record.attribute_code,
        "condition_operator": record.condition_operator,
        "unit": record.unit,
        "theta_norm": record.theta_norm,
        "theta_dynamic": record.theta_dynamic,
        "theta_technical": record.theta_technical,
        "theta_risk": record.theta_risk,
        "theta_final": record.theta_final,
        "theta_oa": record.theta_oa,
        "k_star": record.k_star,
        "rounding_step": record.rounding_step,
        "sources": record.sources or [],
        "oa_condition": record.oa_condition or {},
        "steps": record.steps or [],
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def _assessments_for_finalize(db: Session, pair: BoundaryPair) -> tuple[dict[str, dict], list[str]]:
    records = pair_assessments(db, [pair.id]).get(pair.id, {})
    assessment_dicts: dict[str, dict] = {}
    missing_errors: list[str] = []
    for criterion in CRITERION_ORDER:
        record = records.get(criterion)
        if record is None or record.status != "done":
            missing_errors.append(f"Не заполнен критерий «{CRITERION_LABELS[criterion]}»")
            continue
        if record.threshold_value is None:
            missing_errors.append(
                f"Критерий «{CRITERION_LABELS[criterion]}» не содержит числового порога"
            )
            continue
        assessment_dicts[criterion] = assessment_to_dict(record) or {}
    return assessment_dicts, missing_errors


def finalize_pair(
    db: Session,
    pair: BoundaryPair,
    attributes: list[Any] | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Рассчитывает и сохраняет итоговые границы по атрибутам пары."""
    assessment_dicts, missing_errors = _assessments_for_finalize(db, pair)
    if missing_errors:
        raise Stage5Error(missing_errors)

    project = db.get(Project, pair.project_id)
    settings = project_stage5_settings(db, project) if project is not None else {"rounding_step": 0.05}
    default_step = _num(settings.get("rounding_step"), 0.05) or 0.05
    normative = assessment_dicts.get("normative") or {}
    norm_operator = clean_text(normative.get("operator"))
    default_operator = norm_operator if norm_operator in CONDITION_OPERATORS else "<="

    prepared: list[dict[str, Any]] = []
    if attributes:
        for item in attributes:
            data = item.model_dump() if hasattr(item, "model_dump") else dict(item)
            step = _num(data.get("rounding_step"), default_step)
            data["rounding_step"] = step if step is not None else default_step
            operator = clean_text(data.get("condition_operator"))
            data["condition_operator"] = operator or default_operator
            if data.get("notes") is None:
                data["notes"] = notes or ""
            if data.get("steps") is None:
                data["steps"] = []
            prepared.append(data)
    else:
        codes = [clean_text(code) for code in (pair.significant_attributes or []) if clean_text(code)]
        if not codes:
            raise Stage5Error(
                ["Не выбраны атрибуты итоговой границы и не заданы значимые атрибуты пары"]
            )
        for code in codes:
            prepared.append(
                {
                    "attribute_code": code,
                    "condition_operator": default_operator,
                    "rounding_step": default_step,
                    "unit": None,
                    "steps": [],
                    "notes": notes or "",
                }
            )

    result = compute_final_boundary(prepared, assessment_dicts)
    invalid = [item for item in result["attributes"] if item.get("theta_final") is None]
    if invalid:
        messages: list[str] = []
        for item in invalid:
            messages.extend(item.get("problems") or [])
        if not messages:
            messages = list(result["problems"]) or ["Не удалось рассчитать итоговую границу"]
        raise Stage5Error(messages)

    saved: list[BoundaryAttribute] = []
    for item in result["attributes"]:
        record = (
            db.query(BoundaryAttribute)
            .filter(
                BoundaryAttribute.pair_id == pair.id,
                BoundaryAttribute.attribute_code == item["attribute_code"],
                BoundaryAttribute.condition_operator == item["condition_operator"],
            )
            .first()
        )
        if record is None:
            record = BoundaryAttribute(
                pair_id=pair.id,
                attribute_code=item["attribute_code"],
                condition_operator=item["condition_operator"],
            )
            db.add(record)
        record.unit = item["unit"]
        record.theta_norm = item["theta_norm"]
        record.theta_dynamic = item["theta_dynamic"]
        record.theta_technical = item["theta_technical"]
        record.theta_risk = item["theta_risk"]
        record.theta_final = item["theta_final"]
        record.theta_oa = item["theta_oa"]
        record.k_star = item["k_star"]
        record.rounding_step = item["rounding_step"]
        record.sources = item["sources"]
        record.oa_condition = item["oa_condition"]
        record.steps = item["steps"]
        record.notes = item["notes"]
        record.updated_at = utcnow()
        db.flush()
        saved.append(record)
    pair.updated_at = utcnow()

    return {
        "pair_id": pair.id,
        "pair_code": pair.code,
        "attributes": [boundary_attribute_to_dict(record) for record in saved],
        "problems": list(result["problems"]),
        "complete": bool(result["complete"]) and not result["problems"],
    }


def update_boundary_attribute(
    db: Session,
    record: BoundaryAttribute,
    *,
    rounding_step: Any = None,
    notes: Any = None,
    steps: Any = None,
) -> BoundaryAttribute:
    """Пересчитывает итоговую границу при ручной корректировке шага или примечаний."""
    if rounding_step is not None:
        step_value = _num(rounding_step)
        if step_value is None or step_value <= 0:
            raise Stage5Error(["Шаг округления должен быть положительным числом"])
        record.rounding_step = step_value
    if notes is not None:
        record.notes = str(notes).strip()
    if steps is not None:
        if not isinstance(steps, list):
            raise Stage5Error(["Ступени многомерной области должны быть массивом"])
        record.steps = steps

    oa_condition = record.oa_condition if isinstance(record.oa_condition, dict) else {}
    thresholds = oa_condition.get("thresholds") if isinstance(oa_condition.get("thresholds"), list) else []
    technical_oa = next(
        (
            item.get("value")
            for item in thresholds
            if isinstance(item, dict) and item.get("criterion") == "technical"
        ),
        None,
    )
    risk_oa = next(
        (
            item.get("value")
            for item in thresholds
            if isinstance(item, dict) and item.get("criterion") == "risk"
        ),
        None,
    )
    explicit_oa = oa_condition.get("explicit")

    assessments = {
        "normative": {"status": "done", "threshold_value": record.theta_norm},
        "dynamic": {"status": "done", "threshold_value": record.theta_dynamic},
        "technical": {
            "status": "done",
            "threshold_value": record.theta_technical,
            "outputs": {"theta_oa": technical_oa},
        },
        "risk": {
            "status": "done",
            "threshold_value": record.theta_risk,
            "outputs": {"theta_oa_risk": risk_oa},
        },
    }
    attribute = {
        "attribute_code": record.attribute_code,
        "condition_operator": record.condition_operator,
        "rounding_step": record.rounding_step,
        "unit": record.unit,
        "steps": record.steps or [],
        "notes": record.notes,
        "theta_oa": explicit_oa,
    }
    result = compute_final_boundary([attribute], assessments)
    item = result["attributes"][0]
    if item.get("theta_final") is None:
        messages = item.get("problems") or result["problems"] or [
            "Не удалось пересчитать итоговую границу"
        ]
        raise Stage5Error(messages)
    record.theta_final = item["theta_final"]
    record.theta_oa = item["theta_oa"]
    record.k_star = item["k_star"]
    record.sources = item["sources"]
    record.oa_condition = item["oa_condition"]
    record.steps = item["steps"]
    record.notes = item["notes"]
    record.updated_at = utcnow()
    db.flush()
    return record


def final_boundary_view(db: Session, pair: BoundaryPair) -> dict[str, Any]:
    """Возвращает сохранённые итоговые границы пары и предупреждения."""
    records = (
        db.query(BoundaryAttribute)
        .filter(BoundaryAttribute.pair_id == pair.id)
        .order_by(BoundaryAttribute.attribute_code, BoundaryAttribute.condition_operator, BoundaryAttribute.id)
        .all()
    )
    _, missing_errors = _assessments_for_finalize(db, pair)
    problems = list(missing_errors)
    if not records:
        problems.append("Итоговая граница не сформирована")
    for record in records:
        if record.k_star is None:
            problems.append(
                f"Атрибут {record.attribute_code}: не определён определяющий критерий k*"
            )
        oa_condition = record.oa_condition if isinstance(record.oa_condition, dict) else {}
        if record.theta_oa is None:
            problems.append(f"Атрибут {record.attribute_code}: условие ОА не определено")
        elif oa_condition.get("nested") is False:
            problems.append(
                f"Атрибут {record.attribute_code}: условие ОА не вложено в ОЭП"
            )
    return {
        "pair_id": pair.id,
        "pair_code": pair.code,
        "attributes": [boundary_attribute_to_dict(record) for record in records],
        "problems": problems,
        "complete": bool(records) and not problems,
    }


def evaluate_stage5_part2(db: Session, project: Project) -> list[dict[str, Any]]:
    """Предварительные проверки этапа 5, часть 2: критерии, границы, k*."""
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    assessments = pair_assessments(db, [pair.id for pair in pairs])
    pair_ids = [pair.id for pair in pairs]
    boundaries_by_pair: dict[int, list[BoundaryAttribute]] = {}
    if pair_ids:
        for record in (
            db.query(BoundaryAttribute)
            .filter(BoundaryAttribute.pair_id.in_(pair_ids))
            .order_by(BoundaryAttribute.id)
            .all()
        ):
            boundaries_by_pair.setdefault(record.pair_id, []).append(record)
    result: list[dict[str, Any]] = []
    for pair in pairs:
        criteria = assessments.get(pair.id, {})
        missing: list[str] = []
        for criterion in CRITERION_ORDER:
            record = criteria.get(criterion)
            if record is None or record.status != "done" or record.threshold_value is None:
                missing.append(CRITERION_LABELS[criterion])
        boundaries = boundaries_by_pair.get(pair.id, [])
        problems: list[str] = []
        if missing:
            problems.append("Не заполнены критерии: " + ", ".join(missing))
        if not boundaries:
            problems.append("Итоговая граница не сформирована")
        for boundary in boundaries:
            if boundary.k_star is None:
                problems.append(f"Атрибут {boundary.attribute_code}: не определён k*")
            if boundary.theta_oa is None:
                problems.append(f"Атрибут {boundary.attribute_code}: не определено условие ОА")
        result.append(
            {
                "pair_id": pair.id,
                "pair_code": pair.code,
                "missing_criteria": missing,
                "has_boundary": bool(boundaries),
                "boundary_count": len(boundaries),
                "problems": problems,
            }
        )
    return result


__all__ = [
    "CONDITION_OPERATORS",
    "CRITERION_ORDER",
    "K_STAR_PRIORITY",
    "ZONE_LABELS",
    "boundary_attribute_to_dict",
    "compute_final_boundary",
    "compute_risk",
    "compute_technical",
    "evaluate_stage5_part2",
    "final_boundary_view",
    "finalize_pair",
    "round_safe",
    "update_boundary_attribute",
]
