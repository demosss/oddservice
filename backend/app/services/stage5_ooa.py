import math
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    BoundaryRegisterEntry,
    Classification,
    FoAlignment,
    OoaAssessment,
    Project,
    StageExpertReview,
    StageProgress,
    TransportProfile,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stage5 import Stage5Error, clean_text

BOUNDARY_CLASSES = ("жёсткая", "оценочная", "плановая")
BOUNDARY_CLASS_LABELS = {
    "жёсткая": "Жёсткая",
    "оценочная": "Оценочная",
    "плановая": "Плановая",
}
STRATEGY_CODES = ("I", "II", "III", "IV")
STRATEGY_LABELS = {
    "I": "I – проектная",
    "II": "II – прогнозная",
    "III": "III – географическая",
    "IV": "IV – измерение",
}
MODES = ("НУ", "КУ", "ОА")
MODE_RANK = {"НУ": 0, "КУ": 1, "ОА": 2}
CONDITION_OPERATORS = (">=", "<=", ">", "<")
LOWER_OPERATORS = (">=", ">")
UPPER_OPERATORS = ("<=", "<")

DEFAULT_PRELIMINARY_TMR_REMOTE_SECONDS = 90.0
DEFAULT_PRELIMINARY_TMR_ONBOARD_SECONDS = 1200.0
DEFAULT_DELTA_SECONDS = 90.0
DEFAULT_TRANSFER_TIME_SECONDS = 60.0
DEFAULT_TRANSFER_PERIOD_SECONDS = 60.0

EPS = 1e-9

STAGE5_REVIEW_TYPES = (
    "models",
    "conservatism",
    "provenance",
    "human",
    "timing",
    "failures",
    "other",
)
STAGE5_REVIEW_TYPE_LABELS = {
    "models": "Реалистичны ли модели движения и восприятия",
    "conservatism": "Консервативны ли частоты и факторы риска",
    "provenance": "Понятно ли происхождение каждой границы",
    "human": "Реалистичны ли события для человека и МВР",
    "timing": "Успеет ли человек и исключён ли дребезг",
    "failures": "Учтены ли отказы и деградация",
    "other": "Иное замечание",
}
STAGE5_REVIEW_STATUSES = ("open", "closed")
STAGE5_REVIEW_STATUS_LABELS = {"open": "Открыто", "closed": "Закрыто"}
STAGE5_REVIEW_RETURN_STEPS = (
    "5.1",
    "5.2",
    "5.3",
    "5.4",
    "5.5",
    "5.6",
    "5.7",
    "5.8",
    "5.9",
    "5.10",
    "other",
)

EXPERT_QUESTIONS = [
    {"code": "models", "text": "Реалистичны ли модели движения и восприятия?"},
    {"code": "conservatism", "text": "Консервативны ли частоты и факторы риска?"},
    {"code": "provenance", "text": "Понятно ли происхождение каждой границы?"},
    {"code": "human", "text": "Реалистичны ли события для человека и МВР?"},
    {"code": "timing", "text": "Успеет ли человек и исключён ли дребезг?"},
    {"code": "failures", "text": "Учтены ли отказы и деградация?"},
]

CRITERION_TITLES = {
    "normative": "нормативный",
    "dynamic": "динамический",
    "technical": "технический",
    "risk": "риск-ориентированный",
}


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
    return value.isoformat() if value is not None else None


def _fmt(value: float) -> str:
    return f"{value:.6g}"


def _input_number(
    inputs: dict[str, Any],
    key: str,
    *,
    default: float | None = None,
    required: bool = False,
    minimum: float | None = None,
    label: str,
    errors: list[str],
) -> float | None:
    raw = inputs.get(key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if required:
            errors.append(f"Не задан параметр «{label}»")
        return default
    value = _num(raw)
    if value is None:
        errors.append(f"Параметр «{label}» должен быть числом")
        return default
    if minimum is not None and value < minimum:
        errors.append(f"Параметр «{label}» должен быть не меньше {_fmt(minimum)}")
        return default
    return value


# ---------------------------------------------------------------------------
# Настройки по умолчанию
# ---------------------------------------------------------------------------


def ooa_defaults(db: Session, project: Project) -> dict[str, float]:
    """Предварительные значения МВР, Δ и t_пер из профиля и настроек проекта."""
    profile = db.get(TransportProfile, project.transport_profile_id)
    config = profile.config if profile is not None and isinstance(profile.config, dict) else {}
    effective = merge_settings(config, project.settings if isinstance(project.settings, dict) else {})
    remote = _num(effective.get("preliminary_tmr_remote_seconds"))
    onboard = _num(effective.get("preliminary_tmr_onboard_seconds"))
    delta = _num(effective.get("time_margin_delta_seconds"))
    transfer = _num(effective.get("transfer_time_seconds"))
    return {
        "preliminary_tmr_remote_seconds": (
            remote if remote is not None else DEFAULT_PRELIMINARY_TMR_REMOTE_SECONDS
        ),
        "preliminary_tmr_onboard_seconds": (
            onboard if onboard is not None else DEFAULT_PRELIMINARY_TMR_ONBOARD_SECONDS
        ),
        "time_margin_delta_seconds": (
            delta if delta is not None else DEFAULT_DELTA_SECONDS
        ),
        "transfer_time_seconds": (
            transfer if transfer is not None else DEFAULT_TRANSFER_TIME_SECONDS
        ),
        "t_per_seconds": DEFAULT_TRANSFER_PERIOD_SECONDS,
    }


# ---------------------------------------------------------------------------
# Шаг 5.7. События, КСР и ООА
# ---------------------------------------------------------------------------


def _event_times(
    event: dict[str, Any],
    global_inputs: dict[str, Any],
    label: str,
    errors: list[str],
) -> dict[str, Any]:
    merged = dict(global_inputs)
    for key in (
        "v",
        "vg",
        "d_zone",
        "t_per",
        "d_rs",
        "r_o",
        "d_action",
        "v_close",
    ):
        if event.get(key) is not None:
            merged[key] = event.get(key)

    result: dict[str, Any] = {
        "name": label,
        "t_zone_sec": None,
        "t_obn_sec": None,
        "ksr_sec": None,
        "t_zone_calc": "",
        "t_obn_calc": "",
    }
    times: list[float] = []

    d_zone = _num(merged.get("d_zone"))
    if merged.get("d_zone") is not None and merged.get("d_zone") != "" and d_zone is None:
        errors.append(f"{label}: параметр «d_зона» должен быть числом")
    if d_zone is not None:
        vg = _input_number(
            merged,
            "vg" if merged.get("vg") is not None else "v",
            required=True,
            minimum=0,
            label="vg",
            errors=errors,
        )
        t_per = _input_number(
            merged, "t_per", default=60.0, minimum=0, label="t_пер", errors=errors
        )
        d_rs = _input_number(
            merged, "d_rs", default=0.0, minimum=0, label="d_рс", errors=errors
        )
        if d_zone < 0:
            errors.append(f"{label}: параметр «d_зона» должен быть не меньше 0")
        if vg is not None and t_per is not None and d_rs is not None and d_zone >= 0:
            if vg <= 0:
                errors.append(f"{label}: скорость vg должна быть положительной")
            else:
                first = d_zone / vg - t_per
                second = (d_zone - d_rs) / vg
                t_zone = min(first, second)
                result["t_zone_sec"] = _round(t_zone)
                result["t_zone_calc"] = (
                    f"T_зона = min(d_зона / vg − t_пер; (d_зона − d_рс) / vg) = "
                    f"min({_fmt(d_zone)} / {_fmt(vg)} − {_fmt(t_per)}; "
                    f"({_fmt(d_zone)} − {_fmt(d_rs)}) / {_fmt(vg)}) = "
                    f"min({_fmt(first)}; {_fmt(second)}) = {_fmt(t_zone)} с"
                )
                times.append(t_zone)

    r_o = _num(merged.get("r_o"))
    if merged.get("r_o") is not None and merged.get("r_o") != "" and r_o is None:
        errors.append(f"{label}: параметр «R_o» должен быть числом")
    if r_o is not None:
        d_action = _input_number(
            merged, "d_action", required=True, minimum=0, label="D_дейст", errors=errors
        )
        v_close = _input_number(
            merged, "v_close", required=True, minimum=0, label="v_сбл", errors=errors
        )
        if r_o < 0:
            errors.append(f"{label}: дальность R_o должна быть не меньше 0")
        if d_action is not None and v_close is not None and r_o >= 0:
            if v_close <= 0:
                errors.append(f"{label}: скорость сближения v_сбл должна быть положительной")
            else:
                t_obn = (r_o - d_action) / v_close
                result["t_obn_sec"] = _round(t_obn)
                result["t_obn_calc"] = (
                    f"T_обн = (R_o − D_дейст) / v_сбл = "
                    f"({_fmt(r_o)} − {_fmt(d_action)}) / {_fmt(v_close)} = "
                    f"{_fmt(t_obn)} с"
                )
                times.append(t_obn)

    if times:
        result["ksr_sec"] = _round(min(times))
    return result


def compute_ksr(
    pair: BoundaryPair | None,
    inputs: dict[str, Any],
    *,
    mvr_sec: float | None = None,
    delta_sec: float | None = None,
) -> dict[str, Any]:
    """Рассчитывает T_зона, T_обн, КСР и условие ОА по шагу 5.7."""
    if not isinstance(inputs, dict):
        raise Stage5Error(["Входные данные КСР и ООА должны быть объектом"])
    errors: list[str] = []

    mvr_value = _num(mvr_sec)
    if mvr_value is None:
        mvr_value = _num(inputs.get("mvr_sec"), DEFAULT_PRELIMINARY_TMR_REMOTE_SECONDS)
    delta_value = _num(delta_sec)
    if delta_value is None:
        delta_value = _num(inputs.get("delta_sec"), DEFAULT_DELTA_SECONDS)
    assert mvr_value is not None and delta_value is not None
    if mvr_value < 0:
        errors.append("МВР должно быть неотрицательным числом")
    if delta_value < 0:
        errors.append("Запас Δ должен быть неотрицательным числом")

    raw_events = inputs.get("events")
    events: list[dict[str, Any]] = []
    if raw_events is not None:
        if not isinstance(raw_events, list):
            errors.append("События должны быть массивом")
            raw_events = []
        for index, raw in enumerate(raw_events, start=1):
            if not isinstance(raw, dict):
                errors.append(f"Событие {index} должно быть объектом")
                continue
            name = clean_text(raw.get("name")) or f"Событие {index}"
            events.append(_event_times(raw, inputs, name, errors))
    else:
        events.append(_event_times({}, inputs, "Событие", errors))

    if errors:
        raise Stage5Error(errors)

    calculated = [event for event in events if event["ksr_sec"] is not None]
    if not calculated:
        raise Stage5Error(
            [
                "Не заданы исходные данные для расчёта КСР: укажите d_зона и vg "
                "или R_o, D_дейст и v_сбл"
            ]
        )

    ksr = min(float(event["ksr_sec"]) for event in calculated)
    mvr_plus_delta = mvr_value + delta_value
    ksr_gt = ksr > mvr_plus_delta + EPS

    f_value = _num(inputs.get("f"))
    f_pr_value = _num(inputs.get("f_pr"))
    if (inputs.get("f") is not None and f_value is None) or (
        inputs.get("f_pr") is not None and f_pr_value is None
    ):
        raise Stage5Error(["Частота F и порог F_пр должны быть числами"])
    if (f_value is None) != (f_pr_value is None):
        raise Stage5Error(["Для проверки условия F ≤ F_пр задайте оба значения: F и F_пр"])
    f_ok: bool | None = None
    if f_value is not None and f_pr_value is not None:
        f_ok = f_value <= f_pr_value + EPS

    ooa = bool(ksr_gt and f_ok is not False)
    fo_mode = pair.fo_mode if pair is not None else ""
    if ooa:
        recommended_mode = "ОА"
    elif fo_mode == "НУ":
        recommended_mode = "НУ"
    else:
        recommended_mode = "КУ"

    parts: list[str] = []
    for event in calculated:
        fragments: list[str] = []
        if event["t_zone_calc"]:
            fragments.append(event["t_zone_calc"])
        if event["t_obn_calc"]:
            fragments.append(event["t_obn_calc"])
        parts.append(f"{event['name']}: " + ". ".join(fragments) + f". КСР события = {_fmt(event['ksr_sec'])} с")
    if len(calculated) > 1:
        parts.append(
            f"КСР = min по событиям = {_fmt(ksr)} с"
        )
    condition = (
        f"Условие ОА: КСР = {_fmt(ksr)} с {'>' if ksr_gt else '≤'} "
        f"МВР + Δ = {_fmt(mvr_value)} + {_fmt(delta_value)} = {_fmt(mvr_plus_delta)} с"
    )
    if f_ok is not None:
        condition += f". Проверка F ≤ F_пр: {'выполнено' if f_ok else 'не выполнено'}"
    condition += f". ООА = {'да' if ooa else 'нет'}"
    parts.append(condition)

    return {
        "events": events,
        "ksr_sec": _round(ksr),
        "ksr_calc": ". ".join(parts),
        "mvr_sec": _round(mvr_value),
        "delta_sec": _round(delta_value),
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "ksr_gt_mvr_delta": ksr_gt,
        "f": _round(f_value),
        "f_pr": _round(f_pr_value),
        "f_ok": f_ok,
        "ooa": ooa,
        "recommended_mode": recommended_mode,
    }


def ooa_to_dict(
    record: OoaAssessment | None,
    pair: BoundaryPair,
    defaults: dict[str, float],
) -> dict[str, Any]:
    if record is None:
        return {
            "id": None,
            "pair_id": pair.id,
            "pair_code": pair.code,
            "event_text": "",
            "control_config": "",
            "ksr_calc": "",
            "ksr_sec": None,
            "mvr_sec": defaults.get("preliminary_tmr_remote_seconds"),
            "delta_sec": defaults.get("time_margin_delta_seconds"),
            "transfer_time_sec": defaults.get("transfer_time_seconds"),
            "ooa": False,
            "mode": "",
            "v_lim": None,
            "inputs": {},
            "notes": "",
            "updated_at": None,
            "recommended_mode": "",
            "mvr_plus_delta_sec": None,
            "defaults": defaults,
        }
    mvr_plus_delta = None
    if record.ksr_sec is not None and record.mvr_sec is not None and record.delta_sec is not None:
        mvr_plus_delta = record.mvr_sec + record.delta_sec
    if record.ooa:
        recommended_mode = "ОА"
    elif pair.fo_mode == "НУ":
        recommended_mode = "НУ"
    else:
        recommended_mode = "КУ"
    return {
        "id": record.id,
        "pair_id": record.pair_id,
        "pair_code": pair.code,
        "event_text": record.event_text,
        "control_config": record.control_config,
        "ksr_calc": record.ksr_calc,
        "ksr_sec": record.ksr_sec,
        "mvr_sec": record.mvr_sec,
        "delta_sec": record.delta_sec,
        "transfer_time_sec": record.transfer_time_sec,
        "ooa": record.ooa,
        "mode": record.mode,
        "v_lim": record.v_lim,
        "inputs": record.inputs or {},
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
        "recommended_mode": recommended_mode,
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "defaults": defaults,
    }


def get_ooa(db: Session, pair: BoundaryPair, project: Project) -> dict[str, Any]:
    record = (
        db.query(OoaAssessment).filter(OoaAssessment.pair_id == pair.id).first()
    )
    return ooa_to_dict(record, pair, ooa_defaults(db, project))


def save_ooa(
    db: Session,
    pair: BoundaryPair,
    project: Project,
    data: dict[str, Any],
) -> tuple[OoaAssessment, dict[str, Any]]:
    """Сохраняет форму 5.7; при переданных исходных данных пересчитывает КСР."""
    defaults = ooa_defaults(db, project)
    inputs = data.get("inputs") if isinstance(data.get("inputs"), dict) else {}
    mvr_basis = clean_text(inputs.get("mvr_basis")) or "remote"
    if mvr_basis not in ("remote", "onboard"):
        raise Stage5Error(["Основа МВР должна быть remote или onboard"])
    default_mvr = (
        defaults["preliminary_tmr_onboard_seconds"]
        if mvr_basis == "onboard"
        else defaults["preliminary_tmr_remote_seconds"]
    )
    mvr = _num(data.get("mvr_sec"))
    if mvr is None:
        mvr = _num(inputs.get("mvr_sec"), default_mvr)
    assert mvr is not None
    if mvr < 0:
        raise Stage5Error(["МВР должно быть неотрицательным числом"])
    delta = _num(data.get("delta_sec"))
    if delta is None:
        delta = _num(inputs.get("delta_sec"), defaults["time_margin_delta_seconds"])
    assert delta is not None
    if delta < 0:
        raise Stage5Error(["Запас Δ должен быть неотрицательным числом"])
    transfer = _num(data.get("transfer_time_sec"))
    if transfer is None:
        transfer = defaults["transfer_time_seconds"]
    if transfer < 0:
        raise Stage5Error(["Время передачи управления должно быть неотрицательным числом"])

    calc_inputs = {
        key: value
        for key, value in inputs.items()
        if key not in ("mvr_sec", "delta_sec", "mvr_basis")
    }
    has_calculation_inputs = any(
        calc_inputs.get(key) not in (None, "")
        for key in ("d_zone", "r_o", "events")
    )
    calculation: dict[str, Any] | None = None
    if has_calculation_inputs:
        calculation = compute_ksr(
            pair, inputs, mvr_sec=mvr, delta_sec=delta
        )
        ksr = float(calculation["ksr_sec"])
        ksr_calc = calculation["ksr_calc"]
        ooa = bool(calculation["ooa"])
    else:
        ksr_value = _num(data.get("ksr_sec"))
        if ksr_value is None:
            raise Stage5Error(
                [
                    "Не задан КСР: укажите исходные данные для расчёта "
                    "или значение КСР вручную"
                ]
            )
        if ksr_value < 0:
            raise Stage5Error(["КСР должен быть неотрицательным числом"])
        ksr = ksr_value
        ksr_calc = clean_text(data.get("ksr_calc"))
        ooa = ksr > mvr + delta + EPS

    mode = clean_text(data.get("mode")) or (
        calculation["recommended_mode"] if calculation is not None else ("ОА" if ooa else "КУ")
    )
    if mode not in MODES:
        raise Stage5Error(["Режим должен быть одним из: НУ, КУ, ОА"])
    if mode == "ОА" and not ooa:
        raise Stage5Error(
            [
                "Режим ОА не допускается: условие ОА не выполнено "
                "(КСР ≤ МВР + Δ или F > F_пр)"
            ]
        )
    v_lim = _num(data.get("v_lim"))
    if data.get("v_lim") not in (None, "") and v_lim is None:
        raise Stage5Error(["Предельная скорость v_lim должна быть числом"])
    if v_lim is not None and v_lim < 0:
        raise Stage5Error(["Предельная скорость v_lim должна быть неотрицательным числом"])

    record = (
        db.query(OoaAssessment).filter(OoaAssessment.pair_id == pair.id).first()
    )
    if record is None:
        record = OoaAssessment(pair_id=pair.id)
        db.add(record)
    record.event_text = clean_text(data.get("event_text"))
    record.control_config = clean_text(data.get("control_config"))[:50]
    record.ksr_calc = ksr_calc
    record.ksr_sec = _round(ksr)
    record.mvr_sec = _round(mvr)
    record.delta_sec = _round(delta)
    record.transfer_time_sec = _round(transfer)
    record.ooa = ooa
    record.mode = mode
    record.v_lim = _round(v_lim)
    record.inputs = inputs
    record.notes = clean_text(data.get("notes"))
    record.updated_at = utcnow()
    pair.updated_at = utcnow()
    db.flush()
    return record, calculation or {}


# ---------------------------------------------------------------------------
# Шаг 5.8. Эксплуатационные свойства границы
# ---------------------------------------------------------------------------


def _parse_strategy(raw: str) -> tuple[list[str], list[str]]:
    tokens: list[str] = []
    invalid: list[str] = []
    for part in raw.replace(";", ",").split(","):
        token = part.strip().upper()
        if not token:
            continue
        if token in STRATEGY_CODES:
            if token not in tokens:
                tokens.append(token)
        else:
            invalid.append(token)
    return tokens, invalid


def compute_boundary_properties(
    attribute: BoundaryAttribute | dict[str, Any],
    inputs: dict[str, Any],
) -> dict[str, Any]:
    """Рассчитывает буфер β, порог предупреждения, гистерезис h и порог возврата."""
    if not isinstance(inputs, dict):
        raise Stage5Error(["Входные данные свойств границы должны быть объектом"])

    def attr_value(key: str, default: Any = None) -> Any:
        if isinstance(attribute, dict):
            return attribute.get(key, default)
        return getattr(attribute, key, default)

    errors: list[str] = []
    warnings: list[str] = []
    operator = clean_text(inputs.get("condition_operator")) or clean_text(
        attr_value("condition_operator")
    )
    if operator not in CONDITION_OPERATORS:
        errors.append("Оператор условия должен быть одним из: >=, <=, >, <")
    theta_raw = inputs.get("theta_star")
    if theta_raw in (None, ""):
        theta_raw = attr_value("theta_final")
    theta_star = _num(theta_raw)
    if theta_star is None:
        errors.append("Не задан порог θ*")
    sigma_a = _num(inputs.get("sigma_a"), 0.0) or 0.0
    if sigma_a < 0:
        errors.append("СКО σ_A должно быть неотрицательным числом")
    mvr = _num(inputs.get("mvr"), 0.0) or 0.0
    delta = _num(inputs.get("delta"), 0.0) or 0.0
    if mvr < 0 or delta < 0:
        errors.append("МВР и запас Δ должны быть неотрицательными числами")

    spatial = bool(inputs.get("spatial")) or (
        inputs.get("vg") not in (None, "") and inputs.get("derivative_max") in (None, "")
    )
    beta: float | None = None
    beta_formula = ""
    if spatial:
        vg = _num(inputs.get("vg"))
        if vg is None or vg <= 0:
            errors.append("Для пространственной границы задайте положительную скорость vg")
        elif not errors:
            beta = vg * (mvr + delta)
            beta_formula = (
                f"β = vg · (МВР + Δ) = {_fmt(vg)} · ({_fmt(mvr)} + {_fmt(delta)}) = {_fmt(beta)}"
            )
    else:
        derivative_max = _num(inputs.get("derivative_max"))
        if derivative_max is None or derivative_max < 0:
            errors.append(
                "Задайте неотрицательную максимальную скорость изменения |dA/dt|_max "
                "или признак пространственной границы"
            )
        t_obs = _num(inputs.get("t_obs"), 0.0) or 0.0
        if t_obs < 0:
            errors.append("Время наблюдения t_obs должно быть неотрицательным числом")
        elif derivative_max is not None and derivative_max >= 0 and not errors:
            beta = derivative_max * (t_obs + mvr + delta)
            beta_formula = (
                f"β = |dA/dt|_max · (t_obs + МВР + Δ) = {_fmt(derivative_max)} · "
                f"({_fmt(t_obs)} + {_fmt(mvr)} + {_fmt(delta)}) = {_fmt(beta)}"
            )

    if errors:
        raise Stage5Error(errors)

    assert theta_star is not None and beta is not None
    lower = operator in LOWER_OPERATORS
    theta_pred = theta_star + beta if lower else theta_star - beta

    h_input = _num(inputs.get("h"), 0.0) or 0.0
    if h_input < 0:
        raise Stage5Error(["Гистерезис h должен быть неотрицательным числом"])
    h_min = 2.0 * sigma_a
    h = max(h_input, h_min)
    if h_input > 0 and h_input < h_min - EPS:
        warnings.append(
            f"Гистерезис h = {_fmt(h_input)} меньше 2·σ_A = {_fmt(h_min)}. "
            f"Принято h = {_fmt(h)}"
        )
    theta_return = theta_star + h if lower else theta_star - h

    boundary_class = clean_text(inputs.get("boundary_class")) or clean_text(
        attr_value("boundary_class")
    )
    if boundary_class and boundary_class not in BOUNDARY_CLASSES:
        errors.append(
            "Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES)
        )
    if not boundary_class:
        warnings.append("Не задан класс границы")

    strategy_raw = clean_text(inputs.get("strategy")) or clean_text(attr_value("strategy"))
    tokens, invalid = _parse_strategy(strategy_raw)
    if invalid:
        errors.append(
            "Стратегия удержания должна содержать римские цифры I, II, III, IV: "
            + ", ".join(invalid)
        )
    if not tokens:
        warnings.append("Не задана стратегия удержания")

    control_method = clean_text(inputs.get("control_method"))
    if not control_method:
        control_method = clean_text(attr_value("control_method"))
    measure = clean_text(inputs.get("measure"))
    if not measure:
        measure = clean_text(attr_value("measure"))
    observability_raw = inputs.get("observability_ok")
    if observability_raw is None:
        observability_ok = bool(attr_value("observability_ok", True))
    else:
        observability_ok = bool(observability_raw)
    if not control_method:
        warnings.append("Не задан способ контроля границы")
    if not observability_ok and not measure:
        warnings.append(
            "Наблюдаемость не обеспечена: укажите меру (суррогатный параметр, более точный "
            "источник, сужение порога или запрет ОА)"
        )

    if errors:
        raise Stage5Error(errors)

    return {
        "boundary_class": boundary_class,
        "condition_operator": operator,
        "theta_star": _round(theta_star),
        "beta": _round(beta),
        "theta_pred": _round(theta_pred),
        "h": _round(h),
        "theta_return": _round(theta_return),
        "h_min": _round(h_min),
        "hysteresis_ok": h >= h_min - EPS,
        "sigma_a": _round(sigma_a),
        "strategy": ", ".join(tokens),
        "strategy_tokens": tokens,
        "control_method": control_method,
        "measure": measure,
        "observability_ok": observability_ok,
        "beta_formula": beta_formula,
        "spatial": spatial,
        "warnings": warnings,
    }


def _traceability(entry: BoundaryRegisterEntry) -> dict[str, Any]:
    return entry.traceability if isinstance(entry.traceability, dict) else {}


def boundary_register_to_dict(entry: BoundaryRegisterEntry) -> dict[str, Any]:
    trace = _traceability(entry)
    sigma_a = _num(trace.get("sigma_a"), 0.0) or 0.0
    h_min = 2.0 * sigma_a
    hysteresis_ok = (
        entry.hysteresis_h is not None
        and entry.hysteresis_h >= h_min - EPS
    )
    return {
        "id": entry.id,
        "pair_id": entry.pair_id,
        "attribute_code": entry.attribute_code,
        "condition_operator": entry.condition_operator,
        "theta_star": entry.theta_star,
        "k_star": entry.k_star,
        "boundary_class": entry.boundary_class,
        "buffer_beta": entry.buffer_beta,
        "theta_pred": entry.theta_pred,
        "hysteresis_h": entry.hysteresis_h,
        "theta_return": entry.theta_return,
        "strategy": entry.strategy,
        "control_method": entry.control_method,
        "measure": entry.measure,
        "observability_ok": entry.observability_ok,
        "traceability": trace,
        "unit": entry.unit,
        "notes": entry.notes,
        "updated_at": _iso(entry.updated_at),
        "hysteresis_min": _round(h_min),
        "hysteresis_ok": hysteresis_ok if entry.hysteresis_h is not None else None,
    }


def _latest_classification_version(db: Session, project_id: int) -> str:
    classification = (
        db.query(Classification)
        .filter(Classification.project_id == project_id)
        .order_by(Classification.id.desc())
        .first()
    )
    return classification.version if classification is not None else ""


def list_boundary_register(
    db: Session, pair: BoundaryPair
) -> list[BoundaryRegisterEntry]:
    return (
        db.query(BoundaryRegisterEntry)
        .filter(BoundaryRegisterEntry.pair_id == pair.id)
        .order_by(
            BoundaryRegisterEntry.attribute_code,
            BoundaryRegisterEntry.condition_operator,
            BoundaryRegisterEntry.id,
        )
        .all()
    )


def generate_boundary_register(db: Session, pair: BoundaryPair) -> list[BoundaryRegisterEntry]:
    """Создаёт записи реестра для всех итоговых границ пары с пустыми полями."""
    attributes = (
        db.query(BoundaryAttribute)
        .filter(BoundaryAttribute.pair_id == pair.id)
        .order_by(BoundaryAttribute.attribute_code, BoundaryAttribute.condition_operator)
        .all()
    )
    if not attributes:
        raise Stage5Error(
            ["Итоговая граница пары не сформирована. Выполните шаг 5.6 на вкладке «Итоговая граница и k*»"]
        )
    version = _latest_classification_version(db, pair.project_id)
    result: list[BoundaryRegisterEntry] = []
    for attribute in attributes:
        entry = (
            db.query(BoundaryRegisterEntry)
            .filter(
                BoundaryRegisterEntry.pair_id == pair.id,
                BoundaryRegisterEntry.attribute_code == attribute.attribute_code,
                BoundaryRegisterEntry.condition_operator == attribute.condition_operator,
            )
            .first()
        )
        if entry is None:
            entry = BoundaryRegisterEntry(
                pair_id=pair.id,
                attribute_code=attribute.attribute_code,
                condition_operator=attribute.condition_operator,
            )
            db.add(entry)
        entry.theta_star = attribute.theta_final
        entry.k_star = attribute.k_star
        entry.unit = attribute.unit
        trace = dict(_traceability(entry))
        trace.setdefault("norm", "")
        trace.setdefault("calculation", "")
        trace["classification_version"] = trace.get("classification_version") or version
        entry.traceability = trace
        entry.updated_at = utcnow()
        db.flush()
        result.append(entry)
    pair.updated_at = utcnow()
    return result


def _apply_boundary_register_fields(
    entry: BoundaryRegisterEntry,
    data: dict[str, Any],
    *,
    create: bool = False,
) -> None:
    for key in ("boundary_class", "control_method", "measure", "notes"):
        if data.get(key) is not None:
            setattr(entry, key, clean_text(data.get(key)))
    if data.get("strategy") is not None:
        tokens, invalid = _parse_strategy(clean_text(data.get("strategy")))
        if invalid:
            raise Stage5Error(
                [
                    "Стратегия удержания должна содержать римские цифры I, II, III, IV: "
                    + ", ".join(invalid)
                ]
            )
        entry.strategy = ", ".join(tokens)
    if data.get("observability_ok") is not None:
        entry.observability_ok = bool(data.get("observability_ok"))
    for key in ("theta_star", "buffer_beta", "theta_pred", "hysteresis_h", "theta_return"):
        if data.get(key) is not None:
            value = _num(data.get(key))
            if value is None:
                raise Stage5Error([f"Поле «{key}» должно быть числом"])
            setattr(entry, key, _round(value))
    if data.get("unit") is not None:
        entry.unit = clean_text(data.get("unit")) or None
    if data.get("k_star") is not None:
        entry.k_star = clean_text(data.get("k_star")) or None
    if data.get("traceability") is not None:
        if not isinstance(data.get("traceability"), dict):
            raise Stage5Error(["Прослеживаемость должна быть объектом"])
        merged = dict(_traceability(entry))
        merged.update(data["traceability"])
        entry.traceability = merged
    if data.get("boundary_class") and entry.boundary_class not in BOUNDARY_CLASSES:
        raise Stage5Error(
            ["Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES)]
        )

    calc_inputs = data.get("calc_inputs")
    if isinstance(calc_inputs, dict) and calc_inputs:
        attribute = {
            "attribute_code": entry.attribute_code,
            "condition_operator": entry.condition_operator,
            "theta_final": entry.theta_star,
            "k_star": entry.k_star,
            "boundary_class": entry.boundary_class,
            "strategy": entry.strategy,
            "control_method": entry.control_method,
            "measure": entry.measure,
            "observability_ok": entry.observability_ok,
        }
        calc = compute_boundary_properties(attribute, calc_inputs)
        entry.boundary_class = calc["boundary_class"] or entry.boundary_class
        entry.buffer_beta = calc["beta"]
        entry.theta_pred = calc["theta_pred"]
        entry.hysteresis_h = calc["h"]
        entry.theta_return = calc["theta_return"]
        entry.strategy = calc["strategy"] or entry.strategy
        if calc["control_method"]:
            entry.control_method = calc["control_method"]
        if calc["measure"]:
            entry.measure = calc["measure"]
        entry.observability_ok = calc["observability_ok"]
        trace = dict(_traceability(entry))
        trace["sigma_a"] = calc["sigma_a"]
        trace["beta_formula"] = calc["beta_formula"]
        entry.traceability = trace

    if entry.observability_ok is False and not clean_text(entry.measure):
        raise Stage5Error(
            [
                "Наблюдаемость не обеспечена: укажите меру (суррогатный параметр, "
                "более точный источник, сужение порога или запрет ОА)"
            ]
        )
    if entry.boundary_class and entry.boundary_class not in BOUNDARY_CLASSES:
        raise Stage5Error(
            ["Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES)]
        )
    entry.updated_at = utcnow()


def create_boundary_register_entry(
    db: Session, pair: BoundaryPair, data: dict[str, Any]
) -> BoundaryRegisterEntry:
    attribute_code = clean_text(data.get("attribute_code"))
    operator = clean_text(data.get("condition_operator"))
    if not attribute_code:
        raise Stage5Error(["Не задан код атрибута границы"])
    if operator not in CONDITION_OPERATORS:
        raise Stage5Error(["Оператор условия должен быть одним из: >=, <=, >, <"])
    existing = (
        db.query(BoundaryRegisterEntry)
        .filter(
            BoundaryRegisterEntry.pair_id == pair.id,
            BoundaryRegisterEntry.attribute_code == attribute_code,
            BoundaryRegisterEntry.condition_operator == operator,
        )
        .first()
    )
    if existing is not None:
        raise Stage5Error(
            [f"Запись реестра для атрибута {attribute_code} {operator} уже существует"]
        )
    attribute = (
        db.query(BoundaryAttribute)
        .filter(
            BoundaryAttribute.pair_id == pair.id,
            BoundaryAttribute.attribute_code == attribute_code,
            BoundaryAttribute.condition_operator == operator,
        )
        .first()
    )
    entry = BoundaryRegisterEntry(
        pair_id=pair.id,
        attribute_code=attribute_code,
        condition_operator=operator,
        theta_star=attribute.theta_final if attribute is not None else _num(data.get("theta_star")),
        k_star=attribute.k_star if attribute is not None else clean_text(data.get("k_star")) or None,
        unit=attribute.unit if attribute is not None else clean_text(data.get("unit")) or None,
        traceability={
            "norm": "",
            "calculation": "",
            "classification_version": _latest_classification_version(db, pair.project_id),
        },
    )
    db.add(entry)
    db.flush()
    _apply_boundary_register_fields(entry, data, create=True)
    pair.updated_at = utcnow()
    db.flush()
    return entry


def update_boundary_register_entry(
    db: Session, pair: BoundaryPair, entry: BoundaryRegisterEntry, data: dict[str, Any]
) -> BoundaryRegisterEntry:
    if entry.pair_id != pair.id:
        raise Stage5Error(["Запись реестра не относится к выбранной паре"])
    _apply_boundary_register_fields(entry, data)
    pair.updated_at = utcnow()
    db.flush()
    return entry


# ---------------------------------------------------------------------------
# Шаг 5.9. Согласование с ФО₀
# ---------------------------------------------------------------------------


def _boundary_mode_for(db: Session, pair: BoundaryPair) -> tuple[str | None, OoaAssessment | None]:
    ooa = db.query(OoaAssessment).filter(OoaAssessment.pair_id == pair.id).first()
    if ooa is None or ooa.ksr_sec is None:
        return None, ooa
    if ooa.ooa:
        return "ОА", ooa
    if pair.fo_mode == "НУ":
        return "НУ", ooa
    return "КУ", ooa


def evaluate_alignment(db: Session, pair: BoundaryPair) -> dict[str, Any]:
    """Сравнивает режим в ФО₀ с режимом по границам и возвращает рекомендацию."""
    boundary_mode, ooa = _boundary_mode_for(db, pair)
    saved = db.query(FoAlignment).filter(FoAlignment.pair_id == pair.id).first()
    fo_mode = pair.fo_mode

    if boundary_mode is None:
        discrepancy = "Не определён режим по границам: не заполнена форма 5.7 (ООА)"
        recommended_decision = "Заполнить форму 5.7 (события, КСР и ООА)"
        recommended_stage = ""
        has_discrepancy = True
    elif fo_mode == boundary_mode:
        discrepancy = ""
        recommended_decision = "Согласовано: режимы совпадают"
        recommended_stage = ""
        has_discrepancy = False
    elif MODE_RANK.get(fo_mode, 0) > MODE_RANK.get(boundary_mode, 0):
        discrepancy = (
            f"ФО₀ автономнее границ: в ФО₀ режим {fo_mode}, по границам режим {boundary_mode}"
        )
        recommended_decision = "Понизить режим в ФО₀ (этап 4) или расширить ОЭП"
        recommended_stage = "4"
        has_discrepancy = True
    else:
        discrepancy = (
            f"Границы допускают более высокий режим ({boundary_mode}), чем ФО₀ ({fo_mode})"
        )
        recommended_decision = "Оставить ФО₀ или повысить с проверкой нагрузки"
        recommended_stage = "4"
        has_discrepancy = True

    mvr_plus_delta = None
    if ooa is not None and ooa.mvr_sec is not None and ooa.delta_sec is not None:
        mvr_plus_delta = ooa.mvr_sec + ooa.delta_sec

    aligned = (not has_discrepancy) or (
        saved is not None
        and bool(clean_text(saved.decision))
        and bool(clean_text(saved.target_stage))
        and saved.done
    )
    return {
        "pair_id": pair.id,
        "pair_code": pair.code,
        "fo_mode": fo_mode,
        "boundary_mode": boundary_mode,
        "ooa": ooa.ooa if ooa is not None else None,
        "ksr_sec": ooa.ksr_sec if ooa is not None else None,
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "has_discrepancy": has_discrepancy,
        "discrepancy": discrepancy,
        "recommended_decision": recommended_decision,
        "recommended_target_stage": recommended_stage,
        "decision": saved.decision if saved is not None else "",
        "conditions": saved.conditions if saved is not None else "",
        "target_stage": saved.target_stage if saved is not None else "",
        "done": bool(saved.done) if saved is not None else False,
        "notes": saved.notes if saved is not None else "",
        "aligned": aligned,
        "saved": saved is not None,
        "updated_at": _iso(saved.updated_at) if saved is not None else None,
    }


def save_alignment(
    db: Session, pair: BoundaryPair, data: dict[str, Any]
) -> dict[str, Any]:
    view = evaluate_alignment(db, pair)
    if view["boundary_mode"] is None:
        raise Stage5Error(
            ["Не определён режим по границам: сначала заполните форму 5.7 (ООА)"]
        )
    record = db.query(FoAlignment).filter(FoAlignment.pair_id == pair.id).first()
    if record is None:
        record = FoAlignment(pair_id=pair.id)
        db.add(record)
    decision = data.get("decision")
    conditions = data.get("conditions")
    target_stage = data.get("target_stage")
    done = data.get("done")
    notes = data.get("notes")
    if decision is not None:
        record.decision = clean_text(decision)
    if conditions is not None:
        record.conditions = clean_text(conditions)
    if target_stage is not None:
        record.target_stage = clean_text(target_stage)[:50]
    if done is not None:
        record.done = bool(done)
    if notes is not None:
        record.notes = clean_text(notes)
    record.fo_mode = pair.fo_mode
    record.boundary_mode = view["boundary_mode"] or ""
    record.discrepancy = view["discrepancy"]
    record.updated_at = utcnow()
    pair.updated_at = utcnow()
    db.flush()
    return evaluate_alignment(db, pair)


# ---------------------------------------------------------------------------
# Шаг 5.10. Экспертиза
# ---------------------------------------------------------------------------


def validate_review5(data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    expert = clean_text(data.get("expert"))
    if not expert:
        errors.append("Укажите эксперта")
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "other"
    if remark_type not in STAGE5_REVIEW_TYPES:
        errors.append(
            "Вопрос экспертизы должен быть одним из: " + ", ".join(STAGE5_REVIEW_TYPES)
        )
    status = clean_text(data.get("status")) or "open"
    if status not in STAGE5_REVIEW_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    return_step = clean_text(data.get("return_step"))
    if return_step and return_step not in STAGE5_REVIEW_RETURN_STEPS:
        errors.append(
            "Возврат к шагу должен быть одним из: "
            + ", ".join(STAGE5_REVIEW_RETURN_STEPS)
        )
    normalized = {
        "stage": "5",
        "expert": expert,
        "remark": remark,
        "remark_type": remark_type,
        "action": clean_text(data.get("action")),
        "return_step": return_step,
        "status": status,
    }
    return normalized, errors


def review5_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "remark_type_label": STAGE5_REVIEW_TYPE_LABELS.get(
            review.remark_type, review.remark_type
        ),
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
        "status_label": STAGE5_REVIEW_STATUS_LABELS.get(review.status, review.status),
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


def list_reviews5(db: Session, project_id: int) -> list[StageExpertReview]:
    return (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "5",
        )
        .order_by(StageExpertReview.id)
        .all()
    )


# ---------------------------------------------------------------------------
# Критерии К1–К8, снимок и утверждение
# ---------------------------------------------------------------------------


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def _step_values(step_item: dict[str, Any], attribute_code: str) -> list[Any]:
    values: list[Any] = []
    if step_item.get("value") is not None:
        values.append(step_item.get("value"))
    if step_item.get("threshold") is not None:
        values.append(step_item.get("threshold"))
    nested = step_item.get("values")
    if isinstance(nested, dict) and attribute_code in nested:
        values.append(nested.get(attribute_code))
    return values


def evaluate_stage5(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет критерии завершения К1–К8 этапа 5."""
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    pair_ids = [pair.id for pair in pairs]
    attributes_by_pair: dict[int, list[BoundaryAttribute]] = {}
    register_by_pair: dict[int, list[BoundaryRegisterEntry]] = {}
    ooa_by_pair: dict[int, OoaAssessment] = {}
    alignment_by_pair: dict[int, FoAlignment] = {}
    if pair_ids:
        for record in (
            db.query(BoundaryAttribute)
            .filter(BoundaryAttribute.pair_id.in_(pair_ids))
            .order_by(BoundaryAttribute.id)
            .all()
        ):
            attributes_by_pair.setdefault(record.pair_id, []).append(record)
        for entry in (
            db.query(BoundaryRegisterEntry)
            .filter(BoundaryRegisterEntry.pair_id.in_(pair_ids))
            .order_by(BoundaryRegisterEntry.id)
            .all()
        ):
            register_by_pair.setdefault(entry.pair_id, []).append(entry)
        for record in (
            db.query(OoaAssessment).filter(OoaAssessment.pair_id.in_(pair_ids)).all()
        ):
            ooa_by_pair[record.pair_id] = record
        for record in (
            db.query(FoAlignment).filter(FoAlignment.pair_id.in_(pair_ids)).all()
        ):
            alignment_by_pair[record.pair_id] = record

    criteria: list[dict[str, Any]] = []

    # К1. Границы определены для каждой пары не ВЫКЛ.
    problems_k1: list[str] = []
    if not pairs:
        problems_k1.append("Пары не сформированы")
    for pair in pairs:
        if not attributes_by_pair.get(pair.id):
            problems_k1.append(f"Пара {pair.code}: граница не определена")
    criteria.append(
        _criterion(
            "К1",
            "Границы определены для каждой пары не ВЫКЛ",
            problems_k1,
            f"Границы определены для всех пар: {len(pairs)}",
        )
    )

    # К2. У каждой границы есть оценки по всем применимым критериям, k* и источник.
    problems_k2: list[str] = []
    if not pairs:
        problems_k2.append("Пары не сформированы")
    for pair in pairs:
        for attribute in attributes_by_pair.get(pair.id, []):
            label = f"Пара {pair.code}, атрибут {attribute.attribute_code} {attribute.condition_operator}"
            missing = [
                CRITERION_TITLES[key]
                for key, value in (
                    ("normative", attribute.theta_norm),
                    ("dynamic", attribute.theta_dynamic),
                    ("technical", attribute.theta_technical),
                    ("risk", attribute.theta_risk),
                )
                if value is None
            ]
            if missing:
                problems_k2.append(f"{label}: не заполнены критерии: " + ", ".join(missing))
            if not attribute.k_star:
                problems_k2.append(f"{label}: не определён k*")
            if not (attribute.sources or []):
                problems_k2.append(f"{label}: не указан источник")
    criteria.append(
        _criterion(
            "К2",
            "У каждой границы есть оценки по всем критериям, k* и источник",
            problems_k2,
            "Все границы имеют оценки по всем критериям, k* и источник",
        )
    )

    # К3. ООА и ступени внутри ОЭП.
    problems_k3: list[str] = []
    if not pairs:
        problems_k3.append("Пары не сформированы")
    for pair in pairs:
        for attribute in attributes_by_pair.get(pair.id, []):
            label = f"Пара {pair.code}, атрибут {attribute.attribute_code} {attribute.condition_operator}"
            lower = attribute.condition_operator in LOWER_OPERATORS
            if attribute.theta_final is None:
                problems_k3.append(f"{label}: не определён порог θ*")
                continue
            if attribute.theta_oa is None:
                problems_k3.append(f"{label}: не определено условие ОА")
            else:
                oa_condition = attribute.oa_condition if isinstance(attribute.oa_condition, dict) else {}
                if oa_condition.get("nested") is False or (
                    lower and attribute.theta_oa < attribute.theta_final - EPS
                ) or (
                    not lower and attribute.theta_oa > attribute.theta_final + EPS
                ):
                    problems_k3.append(
                        f"{label}: условие ОА θ_ОА = {_fmt(attribute.theta_oa)} не вложено в ОЭП "
                        f"θ* = {_fmt(attribute.theta_final)}"
                    )
            for step_item in attribute.steps or []:
                if not isinstance(step_item, dict):
                    continue
                step_attribute = clean_text(step_item.get("attribute_code"))
                if step_attribute and step_attribute != attribute.attribute_code:
                    continue
                for raw in _step_values(step_item, attribute.attribute_code):
                    value = _num(raw)
                    if value is None:
                        continue
                    if lower and value < attribute.theta_final - EPS:
                        problems_k3.append(
                            f"{label}: ступень {_fmt(value)} вне области ОЭП "
                            f"(должна быть не меньше θ* = {_fmt(attribute.theta_final)})"
                        )
                    if not lower and value > attribute.theta_final + EPS:
                        problems_k3.append(
                            f"{label}: ступень {_fmt(value)} вне области ОЭП "
                            f"(должна быть не больше θ* = {_fmt(attribute.theta_final)})"
                        )
    criteria.append(
        _criterion(
            "К3",
            "ООА и ступени внутри ОЭП (θ_ОА не менее строгий, чем θ*)",
            problems_k3,
            "Условие ОА вложено в ОЭП, ступени находятся внутри ОЭП",
        )
    )

    # К4. Для каждой ситуации ООА КСР > МВР + Δ.
    problems_k4: list[str] = []
    if not pairs:
        problems_k4.append("Пары не сформированы")
    ooa_true_count = 0
    for pair in pairs:
        record = ooa_by_pair.get(pair.id)
        if record is None:
            problems_k4.append(f"Пара {pair.code}: не заполнена форма 5.7 (события, КСР и ООА)")
            continue
        if record.ksr_sec is None or record.mvr_sec is None or record.delta_sec is None:
            problems_k4.append(f"Пара {pair.code}: не рассчитан КСР или не заданы МВР и Δ")
            continue
        if record.ooa:
            ooa_true_count += 1
            if not record.ksr_sec > record.mvr_sec + record.delta_sec + EPS:
                problems_k4.append(
                    f"Пара {pair.code}: ООА = да, но КСР = {_fmt(record.ksr_sec)} с ≤ "
                    f"МВР + Δ = {_fmt(record.mvr_sec + record.delta_sec)} с"
                )
        if record.mode == "ОА" and not record.ooa:
            problems_k4.append(
                f"Пара {pair.code}: режим ОА не допускается при невыполненном условии ОА"
            )
    criteria.append(
        _criterion(
            "К4",
            "Для каждой ситуации ООА КСР > МВР + Δ",
            problems_k4,
            f"Условие ОА выполнено. Ситуаций ОА: {ooa_true_count}",
        )
    )

    # К5. Заданы класс, буфер, h ≥ 2σ, стратегия.
    problems_k5: list[str] = []
    total_entries = sum(len(items) for items in register_by_pair.values())
    if not pairs:
        problems_k5.append("Пары не сформированы")
    elif total_entries == 0:
        problems_k5.append("Реестр границ не заполнен")
    for pair in pairs:
        for entry in register_by_pair.get(pair.id, []):
            label = f"Пара {pair.code}, атрибут {entry.attribute_code} {entry.condition_operator}"
            if entry.boundary_class not in BOUNDARY_CLASSES:
                problems_k5.append(f"{label}: не задан класс границы")
            if entry.buffer_beta is None:
                problems_k5.append(f"{label}: не рассчитан буфер β")
            if entry.hysteresis_h is None:
                problems_k5.append(f"{label}: не рассчитан гистерезис h")
            else:
                trace = _traceability(entry)
                sigma_a = _num(trace.get("sigma_a"), 0.0) or 0.0
                if entry.hysteresis_h < 2.0 * sigma_a - EPS:
                    problems_k5.append(
                        f"{label}: h = {_fmt(entry.hysteresis_h)} < 2·σ_A = {_fmt(2 * sigma_a)}"
                    )
            if entry.theta_return is None:
                problems_k5.append(f"{label}: не рассчитан порог возврата θ_возвр")
            tokens, _invalid = _parse_strategy(entry.strategy or "")
            if not tokens:
                problems_k5.append(f"{label}: не задана стратегия удержания")
    criteria.append(
        _criterion(
            "К5",
            "Заданы класс, буфер, h ≥ 2σ, стратегия",
            problems_k5,
            f"Свойства границ заданы. Записей реестра: {total_entries}",
        )
    )

    # К6. Есть способ контроля; время и точность выполнены или применена мера.
    problems_k6: list[str] = []
    if total_entries == 0:
        problems_k6.append("Реестр границ не заполнен")
    for pair in pairs:
        for entry in register_by_pair.get(pair.id, []):
            label = f"Пара {pair.code}, атрибут {entry.attribute_code} {entry.condition_operator}"
            if not clean_text(entry.control_method):
                problems_k6.append(f"{label}: не задан способ контроля")
            if not entry.observability_ok and not clean_text(entry.measure):
                problems_k6.append(
                    f"{label}: наблюдаемость не обеспечена и мера не указана"
                )
    criteria.append(
        _criterion(
            "К6",
            "Есть способ контроля; время и точность выполнены или применена мера",
            problems_k6,
            "Для всех границ задан способ контроля, наблюдаемость обеспечена или применена мера",
        )
    )

    # К7. Режимы согласованы с ФО₀ или ФО₀ скорректирована.
    problems_k7: list[str] = []
    if not pairs:
        problems_k7.append("Пары не сформированы")
    for pair in pairs:
        view = evaluate_alignment(db, pair)
        if view["boundary_mode"] is None:
            problems_k7.append(f"Пара {pair.code}: не определён режим по границам")
            continue
        saved = alignment_by_pair.get(pair.id)
        if saved is None:
            problems_k7.append(f"Пара {pair.code}: не заполнена форма 5.9 (согласование с ФО₀)")
            continue
        if not view["has_discrepancy"]:
            continue
        if not clean_text(saved.decision):
            problems_k7.append(f"Пара {pair.code}: не указано решение по расхождению режимов")
        if not clean_text(saved.target_stage):
            problems_k7.append(f"Пара {pair.code}: не указан этап устранения расхождения")
        if not saved.done:
            problems_k7.append(f"Пара {pair.code}: расхождение не отмечено выполненным")
    criteria.append(
        _criterion(
            "К7",
            "Режимы согласованы с ФО₀ или ФО₀ скорректирована",
            problems_k7,
            "Режимы согласованы с ФО₀ либо каждое расхождение имеет решение, этап и отметку выполнения",
        )
    )

    # К8. Каждая граница связана с нормой, расчётом или моделью и версией данных.
    problems_k8: list[str] = []
    if total_entries == 0:
        problems_k8.append("Реестр границ не заполнен")
    for pair in pairs:
        for entry in register_by_pair.get(pair.id, []):
            label = f"Пара {pair.code}, атрибут {entry.attribute_code} {entry.condition_operator}"
            trace = _traceability(entry)
            norm = clean_text(trace.get("norm"))
            calculation = clean_text(trace.get("calculation"))
            version = clean_text(trace.get("classification_version"))
            if not norm and not calculation:
                problems_k8.append(f"{label}: не указана норма или расчёт")
            if not version:
                problems_k8.append(f"{label}: не указана версия классификации")
    criteria.append(
        _criterion(
            "К8",
            "Каждая граница связана с нормой, расчётом или моделью и версией данных",
            problems_k8,
            "Прослеживаемость указана для всех границ",
        )
    )
    return criteria


def _pair_snapshot(db: Session, pair: BoundaryPair) -> dict[str, Any]:
    return {
        "pair_id": pair.id,
        "pair_code": pair.code,
        "function_code": pair.function_code,
        "phase_code": pair.phase_code,
        "fo_mode": pair.fo_mode,
        "ooa": ooa_to_dict(
            db.query(OoaAssessment).filter(OoaAssessment.pair_id == pair.id).first(),
            pair,
            {},
        ),
        "boundary_register": [
            boundary_register_to_dict(entry)
            for entry in list_boundary_register(db, pair)
        ],
        "alignment": evaluate_alignment(db, pair),
    }


def stage5_ooa_snapshot(db: Session, project: Project) -> dict[str, Any]:
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    return {
        "pairs": [_pair_snapshot(db, pair) for pair in pairs],
        "reviews": [review5_to_dict(review) for review in list_reviews5(db, project.id)],
    }


def approve_stage5(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 5 версии 1.0.0 при выполнении К1–К8."""
    criteria = evaluate_stage5(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage5Error([f"Не выполнены критерии этапа 5. {details}"])
    open_reviews = [
        review for review in list_reviews5(db, project.id) if review.status != "closed"
    ]
    if open_reviews:
        raise Stage5Error(
            [
                f"Не сняты замечания экспертов этапа 5: {len(open_reviews)}. "
                "Закройте все замечания перед утверждением"
            ]
        )
    snapshot = stage5_ooa_snapshot(db, project)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "5")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="5")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = {
        "criteria": criteria,
        "snapshot": snapshot,
        "version": "1.0.0",
    }
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage5_approve_result(progress: StageProgress) -> dict[str, Any]:
    criteria = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "5",
        "status": progress.status,
        "version": criteria.get("version") or "1.0.0",
        "criteria": criteria.get("criteria") or [],
        "snapshot": criteria.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


def stage5_extras(db: Session, project: Project) -> dict[str, Any]:
    """Дополнение сводки этапа 5 критериями К1–К8 и данными форм 5.7–5.10."""
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "5")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    if criteria is None:
        criteria = evaluate_stage5(db, project)
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .all()
    )
    pair_ids = [pair.id for pair in pairs]
    ooa_count = 0
    register_count = 0
    alignment_count = 0
    if pair_ids:
        ooa_count = (
            db.query(OoaAssessment).filter(OoaAssessment.pair_id.in_(pair_ids)).count()
        )
        register_count = (
            db.query(BoundaryRegisterEntry)
            .filter(BoundaryRegisterEntry.pair_id.in_(pair_ids))
            .count()
        )
        alignment_count = (
            db.query(FoAlignment).filter(FoAlignment.pair_id.in_(pair_ids)).count()
        )
    reviews = list_reviews5(db, project.id)
    return {
        "final_criteria": criteria,
        "ooa_count": ooa_count,
        "boundary_register_count": register_count,
        "alignment_count": alignment_count,
        "expert_reviews_count": len(reviews),
        "open_reviews_count": len([item for item in reviews if item.status != "closed"]),
        "approved": approved,
        "progress": {
            "stage": "5",
            "status": progress.status if progress is not None else "draft",
            "version": stored.get("version") if approved else None,
            "approved_by_id": progress.approved_by_id if progress is not None else None,
            "approved_at": _iso(progress.approved_at) if progress is not None else None,
        },
        "ooa_defaults": ooa_defaults(db, project),
        "expert_questions": EXPERT_QUESTIONS,
    }


__all__ = [
    "BOUNDARY_CLASSES",
    "BOUNDARY_CLASS_LABELS",
    "CONDITION_OPERATORS",
    "EXPERT_QUESTIONS",
    "MODES",
    "STAGE5_REVIEW_RETURN_STEPS",
    "STAGE5_REVIEW_STATUSES",
    "STAGE5_REVIEW_STATUS_LABELS",
    "STAGE5_REVIEW_TYPES",
    "STAGE5_REVIEW_TYPE_LABELS",
    "STRATEGY_CODES",
    "STRATEGY_LABELS",
    "approve_stage5",
    "boundary_register_to_dict",
    "compute_boundary_properties",
    "compute_ksr",
    "create_boundary_register_entry",
    "evaluate_alignment",
    "evaluate_stage5",
    "generate_boundary_register",
    "get_ooa",
    "list_boundary_register",
    "list_reviews5",
    "ooa_defaults",
    "ooa_to_dict",
    "review5_to_dict",
    "save_alignment",
    "save_ooa",
    "stage5_approve_result",
    "stage5_extras",
    "stage5_ooa_snapshot",
    "update_boundary_register_entry",
    "validate_review5",
]
