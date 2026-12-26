import heapq
import math
import re
from statistics import NormalDist
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    AutomatonTransition,
    BoundaryAttribute,
    BoundaryPair,
    DegradationEvent,
    ExpansionMeasure,
    FallbackState,
    FormalCheckReport,
    Function,
    FunctionalMappingCell,
    OaShareResult,
    OddMapCell,
    OoaAssessment,
    Project,
    PueCell,
    RequestPoint,
    RodAssessment,
    RouteGraphEdge,
    RouteGraphNode,
    RouteProfileCell,
    RouteSection,
    Stage7Requirement,
    StageExpertReview,
    StageProgress,
    TmrMeasurement,
    TransportProfile,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stage3 import DEFAULT_FACTOR, coverage_check
from app.services.stage4 import project_phase_codes

EPS = 1e-9

AUTOMATON_STATES = ("НУ", "КУ", "ОА", "ОАЗ", "ПУ", "СМР", "АСт")
FALLBACK_STATE_CODES = ("СМР", "АСт")
MODE_AREAS = ("ooa", "oep_non_ooa", "outside_oep")
MODE_AREA_LABELS = {
    "ooa": "ООА",
    "oep_non_ooa": "ОЭП вне ООА",
    "outside_oep": "Вне ОЭП",
}
SYSTEM_MODES = ("ВЫКЛ", "НУ", "КУ", "ОА")
SYSTEM_MODE_RANK = {"ВЫКЛ": 0, "НУ": 1, "КУ": 2, "ОА": 3}
AREA_MODE = {"ooa": "ОА", "oep_non_ooa": "КУ", "outside_oep": "ВЫКЛ"}
DEFAULT_SITUATION = "Штатная ситуация"

FALLBACK_LEVELS = ("mrc", "emergency")
FALLBACK_LEVEL_LABELS = {"mrc": "СМР", "emergency": "АСт"}
LEVEL_TO_STATE = {"mrc": "СМР", "emergency": "АСт"}

TIMER_NAMES = ("", "x", "hold")
REQUIRED_TRANSITIONS = (
    ("ОА", "ОАЗ"),
    ("ОАЗ", "СМР"),
    ("СМР", "АСт"),
    ("ОАЗ", "ПУ"),
    ("ПУ", "КУ"),
)
HUMAN_CONFIRMATION_TRANSITIONS = {
    ("НУ", "КУ"),
    ("КУ", "НУ"),
    ("КУ", "ОА"),
    ("ОА", "КУ"),
    ("ОАЗ", "ПУ"),
    ("СМР", "НУ"),
    ("АСт", "НУ"),
}

DEFAULT_Q = 0.95
DEFAULT_Q_HARD = 0.99
DEFAULT_DELTA_SEC = 90.0
DEFAULT_T_PER_SEC = 60.0
DEFAULT_PRELIMINARY_MVR_SEC = 90.0
DEFAULT_MAP_CELL_SIZE = 500.0
DEFAULT_L_MIN = 1000.0
DEFAULT_TMR_MODEL = {
    "beta0": 0.0,
    "beta1": 0.0,
    "beta2": 0.0,
    "beta3": 0.0,
    "sigma": 0.0,
    "q": DEFAULT_Q,
}

ZQ_TABLE = {0.95: 1.645, 0.99: 2.326}
PROPERTIES = (
    ("У1", "Полнота: для каждой ситуации и нужной функции заданы агент и режим"),
    ("У2", "Однозначность: у ситуации ровно один режим"),
    ("У3", "Вне ПУЭ и при каждом событии есть применимое достижимое резервное состояние"),
    ("У4", "Во всех состояниях ОА КСР > МВР + Δ, нет негарантированных переходов"),
    ("У5", "Нет тупиков: из любого состояния достижимы НУ или резервное состояние"),
)


class Stage7Error(ValueError):
    """Ошибка проверки данных этапа 7."""

    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__("; ".join(errors))


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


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


def _clean_list(values: Any) -> list[str]:
    result: list[str] = []
    if not isinstance(values, list):
        return result
    for item in values:
        text = clean_text(item) if isinstance(item, str) else str(item).strip()
        if text and text not in result:
            result.append(text)
    return result


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


# ---------------------------------------------------------------------------
# Настройки этапа 7
# ---------------------------------------------------------------------------


def _profile_defaults(db: Session, project: Project) -> dict[str, Any]:
    profile = db.get(TransportProfile, project.transport_profile_id)
    config = profile.config if profile is not None and isinstance(profile.config, dict) else {}
    return merge_settings(config, project.settings if isinstance(project.settings, dict) else {})


def project_stage7_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры этапа 7: модель МВР, Δ, t_пер и предварительное МВР этапа 5."""
    effective = _profile_defaults(db, project)
    settings = project.settings if isinstance(project.settings, dict) else {}
    nested = settings.get("stage7") if isinstance(settings.get("stage7"), dict) else {}

    model = dict(DEFAULT_TMR_MODEL)
    raw_model = nested.get("tmr_model") if isinstance(nested.get("tmr_model"), dict) else {}
    for key in DEFAULT_TMR_MODEL:
        value = _num(raw_model.get(key))
        if value is not None:
            model[key] = value
    if model["sigma"] < 0:
        model["sigma"] = DEFAULT_TMR_MODEL["sigma"]
    if not 0 < model["q"] < 1:
        model["q"] = DEFAULT_Q

    def _resolve(nested_key: str, flat_key: str, fallback: float) -> float:
        value = _num(nested.get(nested_key))
        if value is None:
            value = _num(effective.get(flat_key))
        return value if value is not None and value >= 0 else fallback

    return {
        "tmr_model": model,
        "delta_sec": _resolve("delta_sec", "time_margin_delta_seconds", DEFAULT_DELTA_SEC),
        "t_per_sec": _resolve("t_per_sec", "transfer_time_seconds", DEFAULT_T_PER_SEC),
        "preliminary_mvr_sec": _resolve(
            "preliminary_mvr_sec", "preliminary_tmr_remote_seconds", DEFAULT_PRELIMINARY_MVR_SEC
        ),
        "q_hard": DEFAULT_Q_HARD,
        "map_cell_size": _positive(nested.get("map_cell_size"), DEFAULT_MAP_CELL_SIZE),
        "target_oa_share": _share_or_none(nested.get("target_oa_share")),
        "condition_keys": _clean_list(nested.get("condition_keys")),
        "l_min": _positive(effective.get("l_min"), DEFAULT_L_MIN),
    }


def _positive(value: Any, fallback: float) -> float:
    number = _num(value)
    return number if number is not None and number > 0 else fallback


def _share_or_none(value: Any) -> float | None:
    number = _num(value)
    if number is None or number < 0 or number > 1:
        return None
    return number


def save_stage7_settings(project: Project, settings: dict[str, Any]) -> dict[str, Any]:
    """Сохраняет настройки этапа 7 в project.settings.stage7."""
    current = dict(project.settings) if isinstance(project.settings, dict) else {}
    nested = dict(current.get("stage7")) if isinstance(current.get("stage7"), dict) else {}
    nested.update(settings)
    current["stage7"] = nested
    project.settings = current
    return current


def project_mvr_delta7(db: Session, project: Project) -> tuple[float, float]:
    """Подтверждённое (или предварительное) МВР и Δ для этапа 7."""
    settings = project_stage7_settings(db, project)
    accepted = [
        value
        for (value,) in db.query(TmrMeasurement.accepted_mvr_sec)
        .filter(
            TmrMeasurement.project_id == project.id,
            TmrMeasurement.accepted_mvr_sec.isnot(None),
        )
        .all()
        if value is not None and value > 0
    ]
    mvr = max(accepted) if accepted else settings["preliminary_mvr_sec"]
    return float(mvr), float(settings["delta_sec"])


# ---------------------------------------------------------------------------
# Шаг 7.1. Композиция ПУЭ (форма 7.1)
# ---------------------------------------------------------------------------


def pue_cell_to_dict(cell: PueCell) -> dict[str, Any]:
    return {
        "id": cell.id,
        "project_id": cell.project_id,
        "phase_code": cell.phase_code,
        "situation_text": cell.situation_text,
        "function_code": cell.function_code,
        "agent": cell.agent,
        "mode_area": cell.mode_area,
        "mode_area_label": MODE_AREA_LABELS.get(cell.mode_area, cell.mode_area),
        "system_mode": cell.system_mode,
        "ksr_system_sec": cell.ksr_system_sec,
        "y1_ok": cell.y1_ok,
        "y2_ok": cell.y2_ok,
        "notes": cell.notes,
        "updated_at": _iso(cell.updated_at),
    }


def validate_pue_cell(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите фазу")
    function_code = clean_text(data.get("function_code"))
    if not function_code:
        errors.append("Укажите функцию")
    mode_area = clean_text(data.get("mode_area")) or "ooa"
    if mode_area not in MODE_AREAS:
        errors.append("Область режима должна быть одной из: " + ", ".join(MODE_AREAS))
    system_mode = clean_text(data.get("system_mode"))
    if system_mode and system_mode not in SYSTEM_MODES:
        errors.append("Режим системы должен быть одним из: " + ", ".join(SYSTEM_MODES))
    ksr_raw = data.get("ksr_system_sec")
    ksr: float | None = None
    if ksr_raw not in (None, ""):
        ksr = _num(ksr_raw)
        if ksr is None:
            errors.append("КСР системы должен быть числом")
        elif ksr < 0:
            errors.append("КСР системы должен быть неотрицательным числом")
    if errors:
        raise Stage7Error(errors)
    return {
        "phase_code": phase_code,
        "situation_text": clean_text(data.get("situation_text")) or DEFAULT_SITUATION,
        "function_code": function_code,
        "agent": clean_text(data.get("agent")),
        "mode_area": mode_area,
        "system_mode": system_mode,
        "ksr_system_sec": ksr,
        "notes": clean_text(data.get("notes")),
    }


def _derive_mode_area(fo: FunctionalMappingCell | None, oa: OoaAssessment | None) -> str:
    if oa is not None:
        return "ooa" if oa.ooa else "oep_non_ooa"
    if fo is not None:
        if fo.mode == "ОА":
            return "ooa"
        if fo.mode == "ВЫКЛ":
            return "outside_oep"
    return "oep_non_ooa"


def _function_mode(
    cell: PueCell, fo_by_pair: dict[tuple[str, str], FunctionalMappingCell]
) -> str:
    if cell.mode_area == "ooa":
        return "ОА"
    if cell.mode_area == "outside_oep":
        return "ВЫКЛ"
    fo = fo_by_pair.get((cell.function_code, cell.phase_code))
    if fo is not None and fo.mode in ("НУ", "КУ"):
        return fo.mode
    return "КУ"


def _strictest_mode(modes: list[str]) -> str:
    valid = [mode for mode in modes if mode in SYSTEM_MODE_RANK]
    if not valid:
        return ""
    return min(valid, key=lambda mode: SYSTEM_MODE_RANK[mode])


def _ooa_map(db: Session, project_id: int) -> dict[tuple[str, str], OoaAssessment]:
    result: dict[tuple[str, str], OoaAssessment] = {}
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project_id)
        .all()
    )
    for pair in pairs:
        assessment = (
            db.query(OoaAssessment).filter(OoaAssessment.pair_id == pair.id).first()
        )
        if assessment is not None:
            result[(pair.function_code, pair.phase_code)] = assessment
    return result


def _fo_map(db: Session, project_id: int) -> dict[tuple[str, str], FunctionalMappingCell]:
    cells = (
        db.query(FunctionalMappingCell)
        .filter(FunctionalMappingCell.project_id == project_id)
        .all()
    )
    return {(cell.function_code, cell.phase_code): cell for cell in cells}


def _evaluate_pue_groups(
    cells: list[PueCell],
    fo_by_pair: dict[tuple[str, str], FunctionalMappingCell],
    ooa_by_pair: dict[tuple[str, str], OoaAssessment],
) -> dict[str, Any]:
    groups: dict[tuple[str, str], list[PueCell]] = {}
    for cell in cells:
        groups.setdefault((cell.phase_code, cell.situation_text or DEFAULT_SITUATION), []).append(cell)
    violations: list[dict[str, Any]] = []
    results: list[dict[str, Any]] = []
    for (phase_code, situation), group in groups.items():
        y1_ok = True
        y2_ok = True
        modes: list[str] = []
        seen_functions: dict[str, str] = {}
        for cell in group:
            if not clean_text(cell.function_code) or not clean_text(cell.agent):
                y1_ok = False
                violations.append(
                    {
                        "code": "У1",
                        "phase_code": phase_code,
                        "situation_text": situation,
                        "function_code": cell.function_code,
                        "message": f"Фаза {phase_code}, ситуация «{situation}»: "
                        "не заданы функция или агент",
                    }
                )
            if cell.mode_area not in MODE_AREAS:
                y2_ok = False
                violations.append(
                    {
                        "code": "У2",
                        "phase_code": phase_code,
                        "situation_text": situation,
                        "function_code": cell.function_code,
                        "message": f"Фаза {phase_code}, ситуация «{situation}»: "
                        f"неизвестная область режима «{cell.mode_area}»",
                    }
                )
                continue
            modes.append(_function_mode(cell, fo_by_pair))
            if cell.function_code in seen_functions:
                y2_ok = False
                violations.append(
                    {
                        "code": "У2",
                        "phase_code": phase_code,
                        "situation_text": situation,
                        "function_code": cell.function_code,
                        "message": f"Фаза {phase_code}, ситуация «{situation}»: "
                        f"функция {cell.function_code} указана повторно",
                    }
                )
            seen_functions[cell.function_code] = cell.mode_area
        system_mode = _strictest_mode(modes)
        if not system_mode:
            y1_ok = False
            violations.append(
                {
                    "code": "У1",
                    "phase_code": phase_code,
                    "situation_text": situation,
                    "function_code": "",
                    "message": f"Фаза {phase_code}, ситуация «{situation}»: "
                    "не определён режим системы",
                }
            )
        oa_ksrs = []
        for cell in group:
            assessment = ooa_by_pair.get((cell.function_code, cell.phase_code))
            if assessment is not None and assessment.ksr_sec is not None:
                oa_ksrs.append(assessment.ksr_sec)
        if oa_ksrs:
            ksr_system: float | None = min(oa_ksrs)
        else:
            stored = [
                cell.ksr_system_sec for cell in group if cell.ksr_system_sec is not None
            ]
            ksr_system = min(stored) if stored else None
        results.append(
            {
                "phase_code": phase_code,
                "situation_text": situation,
                "system_mode": system_mode,
                "ksr_system_sec": _round(ksr_system),
                "y1_ok": y1_ok,
                "y2_ok": y2_ok,
                "functions": [
                    {
                        "function_code": cell.function_code,
                        "mode_area": cell.mode_area,
                        "function_mode": _function_mode(cell, fo_by_pair),
                    }
                    for cell in group
                    if cell.mode_area in MODE_AREAS
                ],
            }
        )
    results.sort(key=lambda item: (item["phase_code"], item["situation_text"]))
    return {
        "groups": results,
        "violations": violations,
        "y1_ok": all(item["y1_ok"] for item in results) if results else False,
        "y2_ok": all(item["y2_ok"] for item in results) if results else False,
    }


def compose_pue(db: Session, project: Project) -> dict[str, Any]:
    """Собирает ПУЭ: режим системы и КСР системы по правилам композиции."""
    phases = project_phase_codes(db, project.id)
    fo_by_pair = _fo_map(db, project.id)
    ooa_by_pair = _ooa_map(db, project.id)
    functions = (
        db.query(Function)
        .filter(Function.project_id == project.id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    cells = db.query(PueCell).filter(PueCell.project_id == project.id).all()
    by_key = {
        (cell.phase_code, cell.situation_text or DEFAULT_SITUATION, cell.function_code): cell
        for cell in cells
    }
    for phase in phases:
        codes: list[str] = []
        for function in functions:
            if phase in (function.phase_codes or []) and function.code not in codes:
                codes.append(function.code)
        for function_code, phase_code in fo_by_pair:
            if phase_code == phase and function_code not in codes:
                codes.append(function_code)
        for code in codes:
            key = (phase, DEFAULT_SITUATION, code)
            cell = by_key.get(key)
            if cell is None:
                cell = PueCell(
                    project_id=project.id,
                    phase_code=phase,
                    situation_text=DEFAULT_SITUATION,
                    function_code=code,
                    agent="",
                    mode_area="oep_non_ooa",
                    system_mode="",
                )
                db.add(cell)
                cells.append(cell)
                by_key[key] = cell
            fo = fo_by_pair.get((code, phase))
            oa = ooa_by_pair.get((code, phase))
            if fo is not None and clean_text(fo.agent):
                cell.agent = fo.agent
            cell.mode_area = _derive_mode_area(fo, oa)
            if oa is not None and oa.ksr_sec is not None:
                cell.ksr_system_sec = oa.ksr_sec
    db.flush()
    evaluation = _evaluate_pue_groups(cells, fo_by_pair, ooa_by_pair)
    group_lookup = {
        (item["phase_code"], item["situation_text"]): item for item in evaluation["groups"]
    }
    now = utcnow()
    for cell in cells:
        key = (cell.phase_code, cell.situation_text or DEFAULT_SITUATION)
        group = group_lookup.get(key)
        if group is None:
            continue
        cell.system_mode = group["system_mode"]
        cell.ksr_system_sec = group["ksr_system_sec"]
        cell.y1_ok = group["y1_ok"]
        cell.y2_ok = group["y2_ok"]
        cell.updated_at = now
    db.commit()
    ordered = (
        db.query(PueCell)
        .filter(PueCell.project_id == project.id)
        .order_by(PueCell.phase_code, PueCell.situation_text, PueCell.id)
        .all()
    )
    return {
        "cells": [pue_cell_to_dict(cell) for cell in ordered],
        "violations": evaluation["violations"],
        "y1_ok": evaluation["y1_ok"],
        "y2_ok": evaluation["y2_ok"],
        "groups": evaluation["groups"],
        "phases_count": len(phases),
        "cells_count": len(ordered),
    }


def pue_check(db: Session, project: Project) -> dict[str, Any]:
    """Проверяет текущие клетки ПУЭ без изменения данных."""
    cells = db.query(PueCell).filter(PueCell.project_id == project.id).all()
    return _evaluate_pue_groups(cells, _fo_map(db, project.id), _ooa_map(db, project.id))


# ---------------------------------------------------------------------------
# Шаг 7.2. Экспериментальное МВР (форма 7.2)
# ---------------------------------------------------------------------------


def normal_quantile(q: float) -> float:
    if isinstance(q, bool) or not isinstance(q, int | float):
        raise Stage7Error(["Квантиль q должен быть числом"])
    value = float(q)
    if not 0 < value < 1:
        raise Stage7Error(["Квантиль q должен быть в интервале (0; 1)"])
    for key, z_value in ZQ_TABLE.items():
        if abs(value - key) < 1e-9:
            return z_value
    return round(NormalDist().inv_cdf(value), 3)


def encode_notification_type(value: Any) -> int:
    """Кодирует тип оповещения: 0 – штатное (только визуальное), 1 – с дополнительным сигналом."""
    if value is None:
        return 0
    if isinstance(value, bool):
        return 1 if value else 0
    if isinstance(value, int | float):
        return 1 if value != 0 else 0
    text = str(value).strip().lower()
    if not text:
        return 0
    if text in {
        "0",
        "false",
        "visual",
        "visual_only",
        "visual-only",
        "только визуальное",
        "визуальное",
        "штатное",
        "штатный",
        "standard",
    }:
        return 0
    if any(
        token in text
        for token in (
            "звук",
            "sound",
            "audio",
            "аудио",
            "доп",
            "additional",
            "combined",
            "сигнал",
            "signal",
        )
    ) or text in {"1", "true"}:
        return 1
    return 0


def encode_parallel_task(value: Any) -> int:
    """Кодирует параллельную задачу: 0 – нет, 1 – есть."""
    if value is None:
        return 0
    if isinstance(value, bool):
        return 1 if value else 0
    if isinstance(value, int | float):
        return 1 if value != 0 else 0
    text = str(value).strip().lower()
    if text in {"1", "true", "да", "yes", "есть", "parallel", "on"}:
        return 1
    return 0


def validate_tmr_model(model: Any) -> dict[str, float]:
    if not isinstance(model, dict):
        raise Stage7Error(["Модель МВР должна быть объектом"])
    errors: list[str] = []
    result: dict[str, float] = {}
    for key, label in (
        ("beta0", "β0"),
        ("beta1", "β1"),
        ("beta2", "β2"),
        ("beta3", "β3"),
        ("sigma", "σ"),
    ):
        value = _num(model.get(key))
        if value is None:
            errors.append(f"Не задан коэффициент {label} модели МВР")
            continue
        if key == "sigma" and value < 0:
            errors.append("Стандартное отклонение σ должно быть неотрицательным числом")
        result[key] = value
    q_raw = model.get("q")
    if q_raw in (None, ""):
        result["q"] = DEFAULT_Q
    else:
        q_value = _num(q_raw)
        if q_value is None or not 0 < q_value < 1:
            errors.append("Квантиль q должен быть числом в интервале (0; 1)")
        else:
            result["q"] = q_value
    if errors:
        raise Stage7Error(errors)
    return result


def compute_tmr(measurement: dict[str, Any], model: dict[str, Any]) -> dict[str, Any]:
    """Модель логарифма времени реакции: ln t = β0 + β1·(N − 1) + β2·x_тип + β3·x_нагр + z_q·σ."""
    params = validate_tmr_model(model)
    errors: list[str] = []
    factors = measurement.get("factors") if isinstance(measurement.get("factors"), dict) else {}
    n_raw = factors.get("n_vehicles")
    n_vehicles = _num(n_raw)
    if n_vehicles is None:
        errors.append("Не задано число транспортных средств N")
        n_vehicles = 1.0
    elif n_vehicles < 1:
        errors.append("Число транспортных средств N должно быть не меньше 1")
    q_raw = measurement.get("q")
    q_value = params["q"]
    if q_raw not in (None, ""):
        parsed_q = _num(q_raw)
        if parsed_q is None or not 0 < parsed_q < 1:
            errors.append("Квантиль q должен быть числом в интервале (0; 1)")
        else:
            q_value = parsed_q
    if errors:
        raise Stage7Error(errors)
    x_type = encode_notification_type(factors.get("notification_type"))
    x_load = encode_parallel_task(factors.get("parallel_task"))
    z_q = normal_quantile(q_value)
    n_minus_1 = n_vehicles - 1
    ln_mvr = (
        params["beta0"]
        + params["beta1"] * n_minus_1
        + params["beta2"] * x_type
        + params["beta3"] * x_load
        + z_q * params["sigma"]
    )
    raw = math.exp(ln_mvr)
    model_mvr = float(math.ceil(raw - 1e-9))
    substitution = (
        f"ln t = {params['beta0']:g} + {params['beta1']:g}·({n_vehicles:g} − 1) "
        f"+ {params['beta2']:g}·{x_type} + {params['beta3']:g}·{x_load} "
        f"+ {z_q:g}·{params['sigma']:g} = {ln_mvr:.4f}; "
        f"МВР = exp({ln_mvr:.4f}) = {raw:.2f} с ≈ {model_mvr:g} с"
    )
    return {
        "x_type": x_type,
        "x_load": x_load,
        "z_q": z_q,
        "q": q_value,
        "n_vehicles": n_vehicles,
        "ln_mvr": _round(ln_mvr),
        "model_mvr_raw_sec": _round(raw),
        "model_mvr_sec": model_mvr,
        "formula": "ln t = β0 + β1·(N − 1) + β2·x_тип + β3·x_нагр + z_q·σ; МВР = exp(ln t)",
        "substitution": substitution,
    }


def _ceil_sec(value: float | None) -> float | None:
    if value is None:
        return None
    return float(math.ceil(value - 1e-9))


def tmr_to_dict(record: TmrMeasurement) -> dict[str, Any]:
    factors = record.factors if isinstance(record.factors, dict) else {}
    preliminary = record.preliminary_mvr_sec
    accepted = record.accepted_mvr_sec
    return {
        "id": record.id,
        "project_id": record.project_id,
        "factors": {
            "n_vehicles": factors.get("n_vehicles"),
            "notification_type": factors.get("notification_type"),
            "parallel_task": factors.get("parallel_task"),
        },
        "trials": record.trials,
        "median_sec": record.median_sec,
        "empirical_quantile_sec": record.empirical_quantile_sec,
        "model_mvr_sec": record.model_mvr_sec,
        "model_mvr_raw_sec": record.model_mvr_raw_sec,
        "ln_mvr": record.ln_mvr,
        "z_q": record.z_q,
        "x_type": record.x_type,
        "x_load": record.x_load,
        "accepted_mvr_sec": accepted,
        "delta_sec": record.delta_sec,
        "preliminary_mvr_sec": preliminary,
        "exceeds_preliminary": (
            None
            if accepted is None or preliminary is None
            else accepted > preliminary + EPS
        ),
        "q": record.q,
        "notes": record.notes,
        "created_at": _iso(record.created_at),
        "updated_at": _iso(record.updated_at),
    }


def apply_tmr_calculation(
    record: TmrMeasurement, data: dict[str, Any], model: dict[str, Any], settings: dict[str, Any]
) -> None:
    factors = data.get("factors") if isinstance(data.get("factors"), dict) else {}
    result = compute_tmr({"factors": factors, "q": data.get("q")}, model)
    record.factors = {
        "n_vehicles": factors.get("n_vehicles"),
        "notification_type": factors.get("notification_type"),
        "parallel_task": factors.get("parallel_task"),
    }
    record.x_type = result["x_type"]
    record.x_load = result["x_load"]
    record.z_q = result["z_q"]
    record.ln_mvr = result["ln_mvr"]
    record.model_mvr_raw_sec = result["model_mvr_raw_sec"]
    record.model_mvr_sec = result["model_mvr_sec"]
    record.q = result["q"]
    record.preliminary_mvr_sec = settings["preliminary_mvr_sec"]
    delta_raw = data.get("delta_sec")
    delta = _num(delta_raw)
    if delta_raw in (None, ""):
        delta = settings["delta_sec"]
    if delta is None or delta < 0:
        raise Stage7Error(["Δ должно быть неотрицательным числом"])
    record.delta_sec = delta
    accepted_raw = data.get("accepted_mvr_sec")
    accepted = _num(accepted_raw)
    if accepted_raw in (None, ""):
        empirical = _ceil_sec(record.empirical_quantile_sec)
        accepted = empirical if empirical is not None else record.model_mvr_sec
    if accepted is None or accepted <= 0:
        raise Stage7Error(["Принятое МВР должно быть положительным числом"])
    record.accepted_mvr_sec = accepted


# ---------------------------------------------------------------------------
# Шаг 7.3. Каталог резервных состояний (форма 7.3)
# ---------------------------------------------------------------------------


def next_fallback_code(db: Session, project_id: int) -> str:
    numbers: list[int] = []
    for (code,) in (
        db.query(FallbackState.code).filter(FallbackState.project_id == project_id).all()
    ):
        text = clean_text(code)
        if text.upper().startswith("РС-"):
            try:
                numbers.append(int(text.split("-", 1)[1]))
            except ValueError:
                continue
    return f"РС-{(max(numbers) + 1) if numbers else 1}"


def fallback_to_dict(state: FallbackState) -> dict[str, Any]:
    return {
        "id": state.id,
        "project_id": state.project_id,
        "code": state.code,
        "name": state.name,
        "level": state.level,
        "level_label": FALLBACK_LEVEL_LABELS.get(state.level, state.level),
        "phase_codes": list(state.phase_codes or []),
        "required_functions": list(state.required_functions or []),
        "time_to_reach_sec": state.time_to_reach_sec,
        "hold_time_sec": state.hold_time_sec,
        "next_on_expiry": state.next_on_expiry,
        "independent_functions_ok": state.independent_functions_ok,
        "notes": state.notes,
        "updated_at": _iso(state.updated_at),
    }


def validate_fallback_state(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование резервного состояния")
    level = clean_text(data.get("level")) or "mrc"
    if level not in FALLBACK_LEVELS:
        errors.append("Уровень должен быть одним из: " + ", ".join(FALLBACK_LEVELS))
    numbers: dict[str, float | None] = {}
    for key, label in (
        ("time_to_reach_sec", "Время достижения"),
        ("hold_time_sec", "Допустимое время удержания"),
    ):
        raw = data.get(key)
        if raw in (None, ""):
            numbers[key] = None
            continue
        value = _num(raw)
        if value is None:
            errors.append(f"Поле «{label}» должно быть числом")
        elif value < 0:
            errors.append(f"Поле «{label}» должно быть неотрицательным числом")
        numbers[key] = value
    if errors:
        raise Stage7Error(errors)
    return {
        "name": name,
        "level": level,
        "phase_codes": _clean_list(data.get("phase_codes")),
        "required_functions": _clean_list(data.get("required_functions")),
        "time_to_reach_sec": numbers["time_to_reach_sec"],
        "hold_time_sec": numbers["hold_time_sec"],
        "next_on_expiry": clean_text(data.get("next_on_expiry")),
        "independent_functions_ok": bool(data.get("independent_functions_ok", True)),
        "notes": clean_text(data.get("notes")),
    }


def _independent_functions(mrc: FallbackState, emergency: FallbackState) -> bool:
    emergency_functions = set(_clean_list(emergency.required_functions))
    mrc_functions = set(_clean_list(mrc.required_functions))
    if not emergency_functions:
        return False
    return not emergency_functions.issubset(mrc_functions)


def check_fallback_catalog(db: Session, project: Project) -> dict[str, Any]:
    """Проверка 7.3: СМР и АСт на каждой фазе, независимость функций, переход СМР → АСт."""
    states = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == project.id)
        .order_by(FallbackState.code, FallbackState.id)
        .all()
    )
    phases = project_phase_codes(db, project.id)
    violations: list[dict[str, Any]] = []
    phase_details: list[dict[str, Any]] = []
    for phase in phases:
        mrc = [
            state
            for state in states
            if state.level == "mrc" and phase in (state.phase_codes or [])
        ]
        emergency = [
            state
            for state in states
            if state.level == "emergency" and phase in (state.phase_codes or [])
        ]
        if not mrc:
            violations.append(
                {
                    "type": "missing_mrc",
                    "phase_code": phase,
                    "message": f"Фаза {phase}: нет резервного состояния уровня СМР",
                }
            )
        if not emergency:
            violations.append(
                {
                    "type": "missing_emergency",
                    "phase_code": phase,
                    "message": f"Фаза {phase}: нет резервного состояния уровня АСт",
                }
            )
        independent = True
        for mrc_state in mrc:
            for emergency_state in emergency:
                if not _independent_functions(mrc_state, emergency_state):
                    independent = False
                    violations.append(
                        {
                            "type": "not_independent",
                            "phase_code": phase,
                            "message": f"Фаза {phase}: {emergency_state.code} не опирается "
                            f"на другие функции, чем {mrc_state.code}",
                        }
                    )
        phase_details.append(
            {
                "phase_code": phase,
                "has_mrc": bool(mrc),
                "has_emergency": bool(emergency),
                "mrc_codes": [state.code for state in mrc],
                "emergency_codes": [state.code for state in emergency],
                "independent_functions_ok": independent,
            }
        )
    for state in states:
        if not state.independent_functions_ok:
            violations.append(
                {
                    "type": "manual_not_independent",
                    "message": f"{state.code}: отмечена зависимость функций достижения и удержания",
                }
            )
        if state.level == "mrc" and not clean_text(state.next_on_expiry):
            violations.append(
                {
                    "type": "missing_next",
                    "message": f"{state.code}: не задан переход при истечении удержания",
                }
            )
    transitions = (
        db.query(AutomatonTransition)
        .filter(
            AutomatonTransition.project_id == project.id,
            AutomatonTransition.enabled.is_(True),
        )
        .all()
    )
    has_mrc_to_emergency = any(
        item.from_state == "СМР" and item.to_state == "АСт" for item in transitions
    )
    if any(state.level == "mrc" for state in states) and not has_mrc_to_emergency:
        violations.append(
            {
                "type": "missing_transition",
                "message": "В автомате режимов нет перехода СМР → АСт",
            }
        )
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .order_by(DegradationEvent.code, DegradationEvent.id)
        .all()
    )
    rods = (
        db.query(RodAssessment)
        .filter(RodAssessment.project_id == project.id)
        .all()
    )
    catalog_refs: list[str] = []
    for state in states:
        catalog_refs.append(state.code)
        if clean_text(state.name):
            catalog_refs.append(state.name)
    uncovered_events: list[str] = []
    for event in events:
        refs = [
            clean_text(rod.required_fallback)
            for rod in rods
            if event.code in (rod.event_codes or []) and clean_text(rod.required_fallback)
        ]
        if event.reaction == "fallback_state" and not refs:
            uncovered_events.append(event.code)
            violations.append(
                {
                    "type": "event_without_fallback",
                    "message": f"Событие {event.code}: реакция «резервное состояние», "
                    "но резервное состояние не указано",
                }
            )
        for ref in refs:
            if not any(reference in ref for reference in catalog_refs):
                uncovered_events.append(event.code)
                violations.append(
                    {
                        "type": "event_fallback_not_in_catalog",
                        "message": f"Событие {event.code}: резервное состояние «{ref}» "
                        "не найдено в каталоге",
                    }
                )
    return {
        "ok": not violations,
        "phases": phase_details,
        "violations": violations,
        "states_count": len(states),
        "events_uncovered": sorted(set(uncovered_events)),
    }


# ---------------------------------------------------------------------------
# Шаг 7.4. Автомат режимов (форма 7.4)
# ---------------------------------------------------------------------------


def next_transition_number(db: Session, project_id: int) -> int:
    numbers = [
        number
        for (number,) in db.query(AutomatonTransition.number)
        .filter(AutomatonTransition.project_id == project_id)
        .all()
    ]
    return (max(numbers) + 1) if numbers else 1


def transition_to_dict(transition: AutomatonTransition) -> dict[str, Any]:
    return {
        "id": transition.id,
        "project_id": transition.project_id,
        "number": transition.number,
        "from_state": transition.from_state,
        "to_state": transition.to_state,
        "condition_text": transition.condition_text,
        "condition_expr": transition.condition_expr,
        "timer_name": transition.timer_name,
        "min_time_sec": transition.min_time_sec,
        "action": transition.action,
        "human_confirmation": transition.human_confirmation,
        "automaton_scope": transition.automaton_scope,
        "enabled": transition.enabled,
        "notes": transition.notes,
        "updated_at": _iso(transition.updated_at),
    }


def validate_transition_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    from_state = clean_text(data.get("from_state"))
    to_state = clean_text(data.get("to_state"))
    if from_state not in AUTOMATON_STATES:
        errors.append("Состояние «из» должно быть одним из: " + ", ".join(AUTOMATON_STATES))
    if to_state not in AUTOMATON_STATES:
        errors.append("Состояние «в» должно быть одним из: " + ", ".join(AUTOMATON_STATES))
    timer_name = clean_text(data.get("timer_name"))
    if timer_name and timer_name not in TIMER_NAMES:
        errors.append("Таймер должен быть одним из: " + ", ".join(t for t in TIMER_NAMES if t))
    min_time_raw = data.get("min_time_sec", 0.0)
    min_time = _num(min_time_raw)
    if min_time_raw in (None, ""):
        min_time = 0.0
    if min_time is None:
        errors.append("Длительность перехода должна быть числом")
    elif min_time < 0:
        errors.append("Длительность перехода должна быть неотрицательным числом")
    condition_expr = data.get("condition_expr")
    if condition_expr is not None and not isinstance(condition_expr, dict):
        errors.append("Условие перехода должно быть объектом")
        condition_expr = None
    if errors:
        raise Stage7Error(errors)
    return {
        "from_state": from_state,
        "to_state": to_state,
        "condition_text": clean_text(data.get("condition_text")),
        "condition_expr": condition_expr,
        "timer_name": timer_name,
        "min_time_sec": float(min_time or 0.0),
        "action": clean_text(data.get("action")),
        "human_confirmation": bool(data.get("human_confirmation")),
        "automaton_scope": clean_text(data.get("automaton_scope")) or "ТС",
        "enabled": bool(data.get("enabled", True)),
        "notes": clean_text(data.get("notes")),
    }


def validate_transitions(db: Session, project: Project) -> dict[str, Any]:
    """Проверка допустимости состояний, таймеров и номеров переходов."""
    transitions = (
        db.query(AutomatonTransition)
        .filter(AutomatonTransition.project_id == project.id)
        .order_by(AutomatonTransition.number, AutomatonTransition.id)
        .all()
    )
    violations: list[dict[str, Any]] = []
    numbers: dict[int, int] = {}
    for transition in transitions:
        if transition.from_state not in AUTOMATON_STATES:
            violations.append(
                {
                    "type": "invalid_state",
                    "message": f"Переход {transition.number}: неизвестное состояние «{transition.from_state}»",
                }
            )
        if transition.to_state not in AUTOMATON_STATES:
            violations.append(
                {
                    "type": "invalid_state",
                    "message": f"Переход {transition.number}: неизвестное состояние «{transition.to_state}»",
                }
            )
        if transition.timer_name and transition.timer_name not in TIMER_NAMES:
            violations.append(
                {
                    "type": "invalid_timer",
                    "message": f"Переход {transition.number}: неизвестный таймер «{transition.timer_name}»",
                }
            )
        if transition.min_time_sec is None or transition.min_time_sec < 0:
            violations.append(
                {
                    "type": "invalid_duration",
                    "message": f"Переход {transition.number}: некорректная длительность",
                }
            )
        numbers[transition.number] = numbers.get(transition.number, 0) + 1
    for number, count in numbers.items():
        if count > 1:
            violations.append(
                {
                    "type": "duplicate_number",
                    "message": f"Номер перехода {number} указан {count} раз",
                }
            )
    return {
        "valid": not violations,
        "violations": violations,
        "transitions_count": len(transitions),
        "states": list(AUTOMATON_STATES),
    }


# ---------------------------------------------------------------------------
# Шаг 7.5 и проверка 7.5а. КСР и точки запроса (форма 7.5)
# ---------------------------------------------------------------------------


def state_ksr(
    transitions: list[Any], fallback_states: list[Any] | None = None
) -> dict[str, float | None]:
    """КСР состояния: длительность кратчайшего пути до резервного состояния (Дейкстра)."""
    targets = set(FALLBACK_STATE_CODES)
    for state in fallback_states or []:
        level = (
            state.get("level")
            if isinstance(state, dict)
            else getattr(state, "level", None)
        )
        if level in LEVEL_TO_STATE:
            targets.add(LEVEL_TO_STATE[level])
    states: set[str] = set(targets)
    reverse: dict[str, list[tuple[str, float]]] = {}
    for item in transitions:
        if isinstance(item, dict):
            enabled = item.get("enabled", True)
            from_state = item.get("from_state")
            to_state = item.get("to_state")
            weight = item.get("min_time_sec", 0.0)
        else:
            enabled = getattr(item, "enabled", True)
            from_state = getattr(item, "from_state", None)
            to_state = getattr(item, "to_state", None)
            weight = getattr(item, "min_time_sec", 0.0)
        if not enabled:
            continue
        from_state = clean_text(from_state)
        to_state = clean_text(to_state)
        if not from_state or not to_state:
            continue
        value = _num(weight, 0.0)
        if value is None or value < 0:
            raise Stage7Error(
                [f"Переход {from_state} → {to_state}: длительность должна быть неотрицательной"]
            )
        states.add(from_state)
        states.add(to_state)
        reverse.setdefault(to_state, []).append((from_state, value))
    distance: dict[str, float] = {state: math.inf for state in states}
    heap: list[tuple[float, str]] = []
    for target in targets:
        distance[target] = 0.0
        heapq.heappush(heap, (0.0, target))
    while heap:
        current, node = heapq.heappop(heap)
        if current > distance[node] + EPS:
            continue
        for previous, weight in reverse.get(node, []):
            candidate = current + weight
            if candidate < distance[previous] - EPS:
                distance[previous] = candidate
                heapq.heappush(heap, (candidate, previous))
    return {
        state: (None if math.isinf(value) else _round(value))
        for state, value in sorted(distance.items())
    }


def ksr_for_project(db: Session, project: Project) -> dict[str, Any]:
    transitions = (
        db.query(AutomatonTransition)
        .filter(
            AutomatonTransition.project_id == project.id,
            AutomatonTransition.enabled.is_(True),
        )
        .all()
    )
    states = (
        db.query(FallbackState).filter(FallbackState.project_id == project.id).all()
    )
    ksr = state_ksr(transitions, states)
    return {
        "states": ksr,
        "targets": list(FALLBACK_STATE_CODES),
        "transitions_count": len(transitions),
        "formula": "КСР(s) = min по путям s → СМР/АСт суммы min_time_sec переходов",
    }


def compute_request_point(
    v: Any,
    mvr: Any,
    delta: Any,
    t_per: Any,
    d_rs: Any,
    ksr: Any = None,
) -> dict[str, Any]:
    """Точка запроса: d_req = v·(МВР + Δ) + max(v·t_пер; d_рс)."""
    errors: list[str] = []
    values: dict[str, float] = {}
    for key, label, raw, minimum in (
        ("v", "Скорость v", v, 0.0),
        ("mvr", "МВР", mvr, 0.0),
        ("delta", "Δ", delta, 0.0),
        ("t_per", "Время передачи t_пер", t_per, 0.0),
        ("d_rs", "Путь до резервного состояния d_рс", d_rs, 0.0),
    ):
        number = _num(raw)
        if number is None:
            errors.append(f"Поле «{label}» должно быть числом")
            continue
        if key == "v" and number <= 0:
            errors.append("Скорость v должна быть положительным числом")
        elif number < minimum:
            errors.append(f"Поле «{label}» должно быть неотрицательным числом")
        values[key] = number
    ksr_value: float | None = None
    if ksr not in (None, ""):
        ksr_value = _num(ksr)
        if ksr_value is None:
            errors.append("Поле «КСР» должно быть числом")
        elif ksr_value < 0:
            errors.append("КСР должно быть неотрицательным числом")
    if errors:
        raise Stage7Error(errors)
    v_value = values["v"]
    mvr_plus_delta = values["mvr"] + values["delta"]
    reaction_distance = v_value * mvr_plus_delta
    transfer_distance = v_value * values["t_per"]
    maneuver_distance = max(transfer_distance, values["d_rs"])
    d_req = reaction_distance + maneuver_distance
    satisfied = None if ksr_value is None else ksr_value > mvr_plus_delta + EPS
    transfer_ok = None if ksr_value is None else ksr_value >= values["mvr"] + values["t_per"] - EPS
    substitution = (
        f"d_req = {v_value:g}·({values['mvr']:g} + {values['delta']:g}) + "
        f"max({v_value:g}·{values['t_per']:g}; {values['d_rs']:g}) = "
        f"{_round(reaction_distance):g} + {_round(maneuver_distance):g} = {_round(d_req):g} м"
    )
    return {
        "v": _round(v_value),
        "mvr_sec": _round(values["mvr"]),
        "delta_sec": _round(values["delta"]),
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "t_per_sec": _round(values["t_per"]),
        "d_rs_m": _round(values["d_rs"]),
        "reaction_distance_m": _round(reaction_distance),
        "transfer_distance_m": _round(transfer_distance),
        "maneuver_distance_m": _round(maneuver_distance),
        "d_req_m": _round(d_req),
        "ksr_sec": _round(ksr_value),
        "satisfied": satisfied,
        "transfer_ok": transfer_ok,
        "formula": "d_req = v·(МВР + Δ) + max(v·t_пер; d_рс); условие КСР > МВР + Δ",
        "substitution": substitution,
    }


def request_point_to_dict(point: RequestPoint) -> dict[str, Any]:
    return {
        "id": point.id,
        "project_id": point.project_id,
        "boundary_or_state": point.boundary_or_state,
        "pair_id": point.pair_id,
        "v": point.v,
        "d_rs": point.d_rs,
        "t_per": point.t_per,
        "d_req": point.d_req,
        "ksr_sec": point.ksr_sec,
        "mvr_plus_delta_sec": point.mvr_plus_delta_sec,
        "satisfied": point.satisfied,
        "measure": point.measure,
        "notes": point.notes,
        "updated_at": _iso(point.updated_at),
    }


def apply_request_point_calculation(
    record: RequestPoint, data: dict[str, Any], mvr: float, delta: float
) -> None:
    v = _num(data.get("v"))
    d_rs = _num(data.get("d_rs"))
    t_per = _num(data.get("t_per"))
    ksr = _num(data.get("ksr_sec"))
    if v is None or d_rs is None or t_per is None:
        raise Stage7Error(["Скорость v, путь d_рс и время t_пер должны быть числами"])
    if data.get("mvr_sec") not in (None, ""):
        parsed_mvr = _num(data.get("mvr_sec"))
        if parsed_mvr is None:
            raise Stage7Error(["МВР должно быть числом"])
        mvr = parsed_mvr
    if data.get("delta_sec") not in (None, ""):
        parsed_delta = _num(data.get("delta_sec"))
        if parsed_delta is None:
            raise Stage7Error(["Δ должно быть числом"])
        delta = parsed_delta
    result = compute_request_point(v, mvr, delta, t_per, d_rs, ksr)
    record.v = float(v)
    record.d_rs = float(d_rs)
    record.t_per = float(t_per)
    record.d_req = result["d_req_m"]
    record.mvr_plus_delta_sec = result["mvr_plus_delta_sec"]
    record.ksr_sec = result["ksr_sec"]
    record.satisfied = result["satisfied"]


# ---------------------------------------------------------------------------
# Шаг 7.6 и проверка 7.6а. Формальная проверка (форма 7.6)
# ---------------------------------------------------------------------------


def _adjacency(transitions: list[AutomatonTransition]) -> dict[str, list[tuple[str, float]]]:
    adjacency: dict[str, list[tuple[str, float]]] = {}
    for transition in transitions:
        weight = transition.min_time_sec if transition.min_time_sec is not None else 0.0
        adjacency.setdefault(transition.from_state, []).append((transition.to_state, weight))
    return adjacency


def _reachable(
    adjacency: dict[str, list[tuple[str, float]]], start: str
) -> dict[str, float]:
    distance: dict[str, float] = {start: 0.0}
    heap: list[tuple[float, str]] = [(0.0, start)]
    while heap:
        current, node = heapq.heappop(heap)
        if current > distance.get(node, math.inf) + EPS:
            continue
        for target, weight in adjacency.get(node, []):
            candidate = current + weight
            if candidate < distance.get(target, math.inf) - EPS:
                distance[target] = candidate
                heapq.heappush(heap, (candidate, target))
    return distance


def _states_in_graph(transitions: list[AutomatonTransition]) -> list[str]:
    seen: list[str] = []
    for transition in transitions:
        for state in (transition.from_state, transition.to_state):
            if state not in seen:
                seen.append(state)
    return seen


def _automaton_checks(
    transitions: list[AutomatonTransition], ksr_states: dict[str, float | None]
) -> list[dict[str, Any]]:
    adjacency = _adjacency(transitions)
    states = _states_in_graph(transitions)
    checks: list[dict[str, Any]] = []

    # У5. Нет тупиков: из любого состояния достижимы НУ или резервное состояние.
    if not transitions:
        checks.append(
            {
                "property_code": "У5",
                "name": "Нет тупиков: из любого состояния достижимы НУ или резервное состояние",
                "result": False,
                "details": "Переходы автомата не заданы",
            }
        )
    else:
        exits = {"НУ", "СМР", "АСт"}
        stuck: list[str] = []
        for state in states:
            reachable = _reachable(adjacency, state)
            if not any(target in reachable for target in exits):
                stuck.append(state)
        checks.append(
            {
                "property_code": "У5",
                "name": "Нет тупиков: из любого состояния достижимы НУ или резервное состояние",
                "result": not stuck,
                "details": (
                    "Тупиковые состояния: " + ", ".join(stuck)
                    if stuck
                    else "Из каждого состояния достижимы НУ, СМР или АСт"
                ),
            }
        )

    # С1. Допустимые состояния.
    invalid = sorted(
        {
            state
            for state in states
            if state not in AUTOMATON_STATES
        }
    )
    checks.append(
        {
            "property_code": "С1",
            "name": "Все состояния переходов принадлежат допустимому множеству",
            "result": not invalid,
            "details": (
                "Недопустимые состояния: " + ", ".join(invalid)
                if invalid
                else "Все состояния допустимы"
            ),
        }
    )

    # С2. Обязательные переходы автомата.
    pairs = {(item.from_state, item.to_state) for item in transitions}
    missing = [
        f"{source} → {target}"
        for source, target in REQUIRED_TRANSITIONS
        if (source, target) not in pairs
    ]
    checks.append(
        {
            "property_code": "С2",
            "name": "Обязательные переходы автомата заданы",
            "result": not missing,
            "details": (
                "Отсутствуют переходы: " + ", ".join(missing)
                if missing
                else "Обязательные переходы заданы"
            ),
        }
    )

    # С3. Из ОА есть путь в КУ, НУ или СМР не дольше КСР.
    if "ОА" not in states:
        checks.append(
            {
                "property_code": "С3",
                "name": "Из ОА есть путь в КУ, НУ или СМР не дольше КСР",
                "result": False,
                "details": "Состояние ОА отсутствует в автомате",
            }
        )
    else:
        reachable = _reachable(adjacency, "ОА")
        candidates = [
            reachable[target]
            for target in ("КУ", "НУ", "СМР")
            if target in reachable
        ]
        ksr_oa = ksr_states.get("ОА")
        if not candidates:
            result = False
            details = "Из ОА нет пути в КУ, НУ или СМР"
        elif ksr_oa is None:
            result = False
            details = "КСР состояния ОА не рассчитано: резервное состояние недостижимо"
        else:
            shortest = min(candidates)
            result = shortest <= ksr_oa + EPS
            details = f"Кратчайший путь из ОА: {shortest:g} с, КСР ОА: {ksr_oa:g} с"
        checks.append(
            {
                "property_code": "С3",
                "name": "Из ОА есть путь в КУ, НУ или СМР не дольше КСР",
                "result": result,
                "details": details,
            }
        )

    # С4. Режим ОА только в ООА: входы в ОА только из КУ или ОАЗ.
    bad_incoming = sorted(
        {
            item.from_state
            for item in transitions
            if item.to_state == "ОА" and item.from_state not in ("КУ", "ОАЗ")
        }
    )
    checks.append(
        {
            "property_code": "С4",
            "name": "Режим ОА включается только из КУ или ОАЗ",
            "result": not bad_incoming,
            "details": (
                "Недопустимые переходы в ОА из: " + ", ".join(bad_incoming)
                if bad_incoming
                else "Входы в ОА допустимы"
            ),
        }
    )

    # С5. Смена ответственности только с подтверждением человека.
    missing_confirmation = [
        f"{item.number}: {item.from_state} → {item.to_state}"
        for item in transitions
        if (item.from_state, item.to_state) in HUMAN_CONFIRMATION_TRANSITIONS
        and not item.human_confirmation
    ]
    checks.append(
        {
            "property_code": "С5",
            "name": "Смена ответственности автоматика ↔ человек подтверждается человеком",
            "result": not missing_confirmation,
            "details": (
                "Нет подтверждения: " + ", ".join(missing_confirmation)
                if missing_confirmation
                else "Все переходы смены ответственности подтверждаются"
            ),
        }
    )

    # С6. Достижимость аварийного состояния.
    start = "НУ" if "НУ" in states else ("СМР" if "СМР" in states else "")
    if not start or "АСт" not in states:
        checks.append(
            {
                "property_code": "С6",
                "name": "Аварийное состояние АСт достижимо",
                "result": False,
                "details": "В автомате отсутствуют НУ/СМР или АСт",
            }
        )
    else:
        reachable = _reachable(adjacency, start)
        checks.append(
            {
                "property_code": "С6",
                "name": "Аварийное состояние АСт достижимо",
                "result": "АСт" in reachable,
                "details": (
                    f"АСт достижимо из {start}"
                    if "АСт" in reachable
                    else f"Из {start} невозможно достичь АСт"
                ),
            }
        )
    return checks


def formal_report_to_dict(report: FormalCheckReport) -> dict[str, Any]:
    return {
        "id": report.id,
        "project_id": report.project_id,
        "automaton": report.automaton,
        "property_code": report.property_code,
        "property_text": report.property_text,
        "result": report.result,
        "counterexample": report.counterexample,
        "fix": report.fix,
        "rechecked": report.rechecked,
        "checked_at": _iso(report.checked_at),
    }


def check_automaton(db: Session, project: Project, scope: str | None = None) -> list[dict[str, Any]]:
    """Проверяет автомат режимов и сохраняет отчёт формы 7.6."""
    query = db.query(AutomatonTransition).filter(
        AutomatonTransition.project_id == project.id,
        AutomatonTransition.enabled.is_(True),
    )
    transitions = query.order_by(AutomatonTransition.number, AutomatonTransition.id).all()
    if scope:
        transitions = [item for item in transitions if (item.automaton_scope or "ТС") == scope]
    groups: dict[str, list[AutomatonTransition]] = {}
    for transition in transitions:
        groups.setdefault(transition.automaton_scope or "ТС", []).append(transition)
    if not groups:
        groups[scope or "ТС"] = []
    ksr_states = ksr_for_project(db, project)["states"]
    now = utcnow()
    reports: list[dict[str, Any]] = []
    for automaton, group in groups.items():
        for check in _automaton_checks(group, ksr_states):
            report = (
                db.query(FormalCheckReport)
                .filter(
                    FormalCheckReport.project_id == project.id,
                    FormalCheckReport.automaton == automaton,
                    FormalCheckReport.property_code == check["property_code"],
                )
                .order_by(FormalCheckReport.id.desc())
                .first()
            )
            if report is None:
                report = FormalCheckReport(
                    project_id=project.id,
                    automaton=automaton,
                    property_code=check["property_code"],
                    property_text=check["name"],
                    result=check["result"],
                    counterexample="" if check["result"] else check["details"],
                    fix="",
                    rechecked=False,
                    checked_at=now,
                )
                db.add(report)
                db.flush()
            else:
                if report.result is False and check["result"] is True:
                    report.rechecked = True
                report.property_text = check["name"]
                report.result = check["result"]
                report.counterexample = "" if check["result"] else check["details"]
                report.checked_at = now
            reports.append(
                {
                    **formal_report_to_dict(report),
                    "name": check["name"],
                    "details": check["details"],
                }
            )
    db.commit()
    return reports


def latest_formal_reports(
    db: Session, project_id: int
) -> dict[tuple[str, str], FormalCheckReport]:
    reports = (
        db.query(FormalCheckReport)
        .filter(FormalCheckReport.project_id == project_id)
        .order_by(FormalCheckReport.checked_at, FormalCheckReport.id)
        .all()
    )
    latest: dict[tuple[str, str], FormalCheckReport] = {}
    for report in reports:
        latest[(report.automaton, report.property_code)] = report
    return latest


# ---------------------------------------------------------------------------
# Шаг 7.7. Карта ОЭП (форма 7.7)
# ---------------------------------------------------------------------------

MAP_MODES = ("ОА", "КУ", "НУ", "РС", "×")
# Чем меньше ранг, тем строже режим: × ≺ РС ≺ НУ ≺ КУ ≺ ОА.
MAP_MODE_RANK = {"×": 0, "РС": 1, "НУ": 2, "КУ": 3, "ОА": 4}
MAP_MODE_LABELS = {
    "ОА": "ОА – ограниченная автономность",
    "КУ": "КУ – косвенное управление",
    "НУ": "НУ – непосредственное управление",
    "РС": "РС – резервное состояние",
    "×": "× – вне ОЭП (режим ВЫКЛ)",
}
MAX_MAP_CELLS = 20000
MAP_CONDITION_SOURCES = ("settings", "stage3")


def map_mode_label(mode: str) -> str:
    return MAP_MODE_LABELS.get(mode, mode)


def map_mode_from_functions(function_modes: list[str]) -> str:
    """Режим ячейки по режимам функций фазы: × ≺ РС ≺ НУ ≺ КУ ≺ ОА.

    Если все функции вне ОЭП (режим ВЫКЛ), режим ячейки «×». Если вне ОЭП только часть функций,
    система обязана находиться в резервном состоянии, режим ячейки «РС». Иначе берётся самый
    строгий режим из НУ, КУ и ОА.
    """
    valid = [mode for mode in function_modes if mode in SYSTEM_MODE_RANK]
    if not valid:
        return ""
    off = [mode for mode in valid if mode == "ВЫКЛ"]
    if len(off) == len(valid):
        return "×"
    if off:
        return "РС"
    return _strictest_mode(valid)


def map_condition_keys(db: Session, project: Project) -> tuple[list[str], str]:
    """Расчётные условия карты: настройка проекта или расчётные факторы участков этапа 3."""
    configured = project_stage7_settings(db, project)["condition_keys"]
    if configured:
        return list(configured), "settings"
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project.id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    keys: list[str] = []
    for section in sections:
        factor = clean_text(section.design_factor) or DEFAULT_FACTOR
        if factor not in keys:
            keys.append(factor)
    return (keys or [DEFAULT_FACTOR]), "stage3"


def _section_phase_map(
    db: Session, project: Project, coverage: dict[str, Any]
) -> tuple[dict[int, str], list[str]]:
    """Фаза каждого участка по рёбрам графа маршрута и покрытию фаз этапа 3."""
    phases_by_edge = {
        item["element_id"]: item["phases"]
        for item in coverage["elements"]
        if item["element_kind"] == "edge"
    }
    edges = (
        db.query(RouteGraphEdge)
        .filter(RouteGraphEdge.project_id == project.id, RouteGraphEdge.section_id.isnot(None))
        .order_by(RouteGraphEdge.code, RouteGraphEdge.id)
        .all()
    )
    result: dict[int, str] = {}
    warnings: list[str] = []
    for edge in edges:
        phases = phases_by_edge.get(edge.id) or []
        if not phases or edge.section_id in result:
            continue
        result[edge.section_id] = phases[0]
        if len(phases) > 1:
            warnings.append(
                f"Ребро {edge.code}: фаза неоднозначна ({', '.join(phases)}), принята {phases[0]}"
            )
    return result, warnings


def _node_marks(
    db: Session, project: Project, coverage: dict[str, Any]
) -> tuple[list[dict[str, Any]], list[str]]:
    """Узлы маршрута с позицией. Позиция задаётся атрибутом узла `position` (и `extent`)."""
    phases_by_node = {
        item["element_id"]: item["phases"]
        for item in coverage["elements"]
        if item["element_kind"] == "node"
    }
    nodes = (
        db.query(RouteGraphNode)
        .filter(RouteGraphNode.project_id == project.id)
        .order_by(RouteGraphNode.code, RouteGraphNode.id)
        .all()
    )
    marks: list[dict[str, Any]] = []
    without_position: list[str] = []
    for node in nodes:
        attributes = node.attributes if isinstance(node.attributes, dict) else {}
        position = _num(attributes.get("position"))
        if position is None:
            position = _num(attributes.get("pos"))
        if position is None:
            without_position.append(node.code)
            continue
        extent = _num(attributes.get("extent"), 0.0) or 0.0
        phases = phases_by_node.get(node.id) or []
        marks.append(
            {
                "code": node.code,
                "start": position,
                "end": position + max(extent, 0.0),
                "phase_code": phases[0] if phases else None,
            }
        )
    warnings: list[str] = []
    if without_position:
        warnings.append(
            "Узлы без позиции не учтены в карте (задайте атрибут `position`): "
            + ", ".join(without_position)
        )
    return marks, warnings


def _condition_spans(
    db: Session, project: Project, condition_key: str, section_phases: dict[int, str]
) -> list[dict[str, Any]]:
    """Участки расчётного условия с позициями из профиля маршрута. Ошибки собираются списком."""
    cells = (
        db.query(RouteProfileCell)
        .filter(RouteProfileCell.project_id == project.id)
        .all()
    )
    factor_cells = [
        cell for cell in cells if (clean_text(cell.factor) or DEFAULT_FACTOR) == condition_key
    ]
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project.id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    sections = [
        section
        for section in sections
        if (clean_text(section.design_factor) or DEFAULT_FACTOR) == condition_key
    ]
    errors: list[str] = []
    if not sections:
        raise Stage7Error(
            [
                f"Для условия «{condition_key}» нет участков маршрута с расчётным фактором "
                f"«{condition_key}». Задайте участки на этапе 3 (форма 3.5)"
            ]
        )
    spans: list[dict[str, Any]] = []
    for section in sections:
        in_range = [
            cell
            for cell in factor_cells
            if section.first_cell <= cell.cell_number <= section.last_cell
        ]
        if not in_range:
            errors.append(
                f"Участок {section.code}: в профиле маршрута нет ячеек "
                f"{section.first_cell}–{section.last_cell} для фактора «{condition_key}». "
                "Недостаточно данных о позициях (этап 3, форма 3.4)"
            )
            continue
        phase_code = section_phases.get(section.id)
        if not phase_code:
            errors.append(
                f"Участок {section.code}: не определена фаза. Свяжите участок с ребром графа "
                "и проверьте покрытие фаз (этап 3, формы 3.6 и 3.9)"
            )
            continue
        spans.append(
            {
                "section_code": section.code,
                "phase_code": phase_code,
                "start": min(cell.start_pos for cell in in_range),
                "end": max(cell.end_pos for cell in in_range),
            }
        )
    if errors:
        raise Stage7Error(errors)
    return spans


def build_cell_grid(
    spans: list[dict[str, Any]],
    node_marks: list[dict[str, Any]],
    cell_size: float,
) -> list[dict[str, Any]]:
    """Разбивает маршрут на ячейки: сетка шага `cell_size`, разрезанная по границам участков."""
    if cell_size <= 0:
        raise Stage7Error(["Размер ячейки карты должен быть больше нуля"])
    ordered = sorted(spans, key=lambda item: (item["start"], item["end"]))
    if not ordered:
        raise Stage7Error(["Нет участков для построения карты"])
    errors: list[str] = []
    for previous, current in zip(ordered, ordered[1:], strict=False):
        gap = current["start"] - previous["end"]
        if gap > EPS * max(1.0, abs(previous["end"])):
            errors.append(
                f"Разрыв маршрута между участками {previous['section_code']} и "
                f"{current['section_code']}: {previous['end']:g} – {current['start']:g}"
            )
        elif gap < -EPS * max(1.0, abs(previous["end"])):
            errors.append(
                f"Участки {previous['section_code']} и {current['section_code']} перекрываются"
            )
    if errors:
        raise Stage7Error(errors)
    origin = ordered[0]["start"]
    total = ordered[-1]["end"] - origin
    if total <= 0:
        raise Stage7Error(["Длина маршрута должна быть больше нуля"])
    if total / cell_size > MAX_MAP_CELLS:
        raise Stage7Error(
            [
                f"Слишком мелкая ячейка: карта содержала бы более {MAX_MAP_CELLS} ячеек. "
                "Увеличите размер ячейки"
            ]
        )
    cells: list[dict[str, Any]] = []
    for span in ordered:
        position = span["start"]
        while position < span["end"] - EPS:
            steps = math.floor((position - origin) / cell_size + EPS) + 1
            boundary = origin + steps * cell_size
            end = min(span["end"], boundary)
            cells.append(
                {
                    "start_pos": round(position, 6),
                    "end_pos": round(end, 6),
                    "phase_code": span["phase_code"],
                    "section_code": span["section_code"],
                    "node_code": None,
                }
            )
            position = end
    route_end = ordered[-1]["end"]
    for mark in node_marks:
        start, end = mark["start"], mark["end"]
        for cell in cells:
            if end > start:
                hit = start < cell["end_pos"] - EPS and end > cell["start_pos"] + EPS
            else:
                hit = cell["start_pos"] - EPS <= start < cell["end_pos"] - EPS or (
                    abs(start - route_end) <= EPS and abs(cell["end_pos"] - route_end) <= EPS
                )
            if not hit:
                continue
            if cell["node_code"] is None:
                cell["node_code"] = mark["code"]
            if mark["phase_code"]:
                cell["phase_code"] = mark["phase_code"]
    return cells


def phase_mode_table(db: Session, project: Project) -> dict[str, dict[str, Any]]:
    """Режим и предельная скорость каждой фазы по ПУЭ (форма 7.1) или матрице ФО₀."""
    fo_by_pair = _fo_map(db, project.id)
    ooa_by_pair = _ooa_map(db, project.id)
    function_modes: dict[str, list[str]] = {}
    source: dict[str, str] = {}
    pue_cells = db.query(PueCell).filter(PueCell.project_id == project.id).all()
    for cell in pue_cells:
        if (cell.situation_text or DEFAULT_SITUATION) != DEFAULT_SITUATION:
            continue
        if cell.mode_area not in MODE_AREAS:
            continue
        function_modes.setdefault(cell.phase_code, []).append(_function_mode(cell, fo_by_pair))
        source[cell.phase_code] = "pue"
    for (_, phase_code), fo in fo_by_pair.items():
        if phase_code in source or fo.is_stale or fo.mode not in SYSTEM_MODE_RANK:
            continue
        function_modes.setdefault(phase_code, []).append(fo.mode)
    speeds: dict[str, float] = {}
    for (_, phase_code), assessment in ooa_by_pair.items():
        value = assessment.v_lim
        if value is not None and value > 0:
            speeds[phase_code] = min(value, speeds.get(phase_code, value))
    table: dict[str, dict[str, Any]] = {}
    for phase_code, modes in function_modes.items():
        mode = map_mode_from_functions(modes)
        if not mode:
            continue
        table[phase_code] = {
            "mode": mode,
            "v_lim": speeds.get(phase_code),
            "source": source.get(phase_code, "fo"),
            "functions_count": len(modes),
        }
    return table


def _segments(cells: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Режимные участки: подряд идущие ячейки с одинаковым режимом."""
    result: list[dict[str, Any]] = []
    for index, cell in enumerate(cells):
        if result and result[-1]["mode"] == cell["mode"]:
            result[-1]["last"] = index
            result[-1]["end"] = cell["end_pos"]
            result[-1]["length"] += cell["end_pos"] - cell["start_pos"]
        else:
            result.append(
                {
                    "first": index,
                    "last": index,
                    "mode": cell["mode"],
                    "start": cell["start_pos"],
                    "end": cell["end_pos"],
                    "length": cell["end_pos"] - cell["start_pos"],
                }
            )
    return result


def merge_short_segments(
    cells: list[dict[str, Any]], l_min: float
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Устраняет режимные участки короче `l_min`.

    Короткий участок присоединяется к соседнему участку с более строгим режимом. Режим
    участка только понижается: если короткий участок строже обоих соседей, он сохраняется,
    поскольку смягчение режима нарушило бы требования функций. Функция изменяет ячейки на месте.
    Возвращает списки устранённых и сохранённых коротких участков.
    """
    removed: list[dict[str, Any]] = []
    if l_min <= 0 or not cells:
        return removed, []
    while True:
        segments = _segments(cells)
        candidate: tuple[dict[str, Any], dict[str, Any]] | None = None
        order = sorted(range(len(segments)), key=lambda index: segments[index]["length"])
        for index in order:
            segment = segments[index]
            if segment["length"] >= l_min - EPS:
                break
            neighbors = []
            if index > 0:
                neighbors.append(segments[index - 1])
            if index + 1 < len(segments):
                neighbors.append(segments[index + 1])
            if not neighbors:
                continue
            target = min(neighbors, key=lambda item: MAP_MODE_RANK[item["mode"]])
            if MAP_MODE_RANK[target["mode"]] < MAP_MODE_RANK[segment["mode"]]:
                candidate = (segment, target)
                break
        if candidate is None:
            break
        segment, target = candidate
        for cell in cells[segment["first"] : segment["last"] + 1]:
            cell["mode"] = target["mode"]
        removed.append(
            {
                "start": segment["start"],
                "end": segment["end"],
                "length": round(segment["length"], 6),
                "from_mode": segment["mode"],
                "to_mode": target["mode"],
            }
        )
    final = _segments(cells)
    kept = (
        [
            {
                "start": segment["start"],
                "end": segment["end"],
                "length": round(segment["length"], 6),
                "mode": segment["mode"],
            }
            for segment in final
            if segment["length"] < l_min - EPS
        ]
        if len(final) > 1
        else []
    )
    return removed, kept


def assign_request_points(
    cells: list[dict[str, Any]],
    d_req_by_phase: dict[str, float],
    d_req_default: float | None,
) -> None:
    """Точка запроса: за `d_req` до границы, где режим становится более строгим."""
    for index in range(len(cells) - 1):
        current, following = cells[index], cells[index + 1]
        if current["mode"] not in ("ОА", "КУ"):
            continue
        if MAP_MODE_RANK[following["mode"]] >= MAP_MODE_RANK[current["mode"]]:
            continue
        distance = d_req_by_phase.get(following["phase_code"], d_req_default)
        if distance is None:
            continue
        boundary = following["start_pos"]
        position = max(boundary - distance, cells[0]["start_pos"])
        for cell in cells:
            if cell["start_pos"] - EPS <= position < cell["end_pos"] - EPS:
                value = round(position, 6)
                if cell["request_point"] is None or value < cell["request_point"]:
                    cell["request_point"] = value
                break


def _d_req_values(db: Session, project: Project) -> tuple[dict[str, float], float | None]:
    """Расстояния запроса d_req из формы 7.5 по фазам пары и наибольшее значение."""
    points = (
        db.query(RequestPoint)
        .filter(RequestPoint.project_id == project.id, RequestPoint.d_req.isnot(None))
        .all()
    )
    pairs = {
        pair.id: pair.phase_code
        for pair in db.query(BoundaryPair).filter(BoundaryPair.project_id == project.id).all()
    }
    by_phase: dict[str, float] = {}
    values: list[float] = []
    for point in points:
        if point.d_req is None or point.d_req < 0:
            continue
        values.append(point.d_req)
        phase_code = pairs.get(point.pair_id) if point.pair_id is not None else None
        if phase_code:
            by_phase[phase_code] = max(point.d_req, by_phase.get(phase_code, point.d_req))
    return by_phase, (max(values) if values else None)


def map_cell_to_dict(cell: OddMapCell) -> dict[str, Any]:
    return {
        "id": cell.id,
        "project_id": cell.project_id,
        "condition_key": cell.condition_key,
        "start_pos": cell.start_pos,
        "end_pos": cell.end_pos,
        "length": cell.length,
        "phase_code": cell.phase_code,
        "section_code": cell.section_code,
        "node_code": cell.node_code,
        "mode": cell.mode,
        "mode_label": map_mode_label(cell.mode),
        "v_lim": cell.v_lim,
        "request_point": cell.request_point,
        "time_sec": cell.time_sec,
        "created_at": _iso(cell.created_at),
    }


def _cell_time(length: float, v_lim: float | None) -> float | None:
    if v_lim is None or v_lim <= 0:
        return None
    return length / v_lim


def list_map_cells(
    db: Session, project_id: int, condition_key: str | None = None
) -> list[OddMapCell]:
    query = db.query(OddMapCell).filter(OddMapCell.project_id == project_id)
    if condition_key is not None:
        query = query.filter(OddMapCell.condition_key == condition_key)
    return query.order_by(OddMapCell.condition_key, OddMapCell.start_pos, OddMapCell.id).all()


# ---------------------------------------------------------------------------
# Шаг 7.8. Доля ОА и меры расширения (форма 7.8)
# ---------------------------------------------------------------------------

K_STAR_VALUES = ("normative", "dynamic", "technical", "risk")
K_STAR_LABELS = {
    "normative": "Нормативный",
    "dynamic": "Динамический",
    "technical": "Технический",
    "risk": "Риск-ориентированный",
}
K_STAR_PRIORITY = ("normative", "technical", "dynamic", "risk")
K_STAR_HINTS = {
    "normative": (
        "Предложить регулятору изменение нормы через этап 10, если технические и "
        "организационные меры не решают задачу"
    ),
    "technical": "Улучшить датчики, связь, свежесть данных и поправки измерений",
    "dynamic": "Снизить скорость, изменить загрузку или параметры транспортного средства",
    "risk": "Оповещение участников движения, инфраструктурные меры, снижение последствий",
}
ADDRESSEES = ("3", "4", "5", "10", "external")
ADDRESSEE_LABELS = {
    "3": "Этап 3 (фазы и участки)",
    "4": "Этап 4 (ФО₀)",
    "5": "Этап 5 (границы)",
    "10": "Этап 10 (регулятор)",
    "external": "Внешний адресат (владелец инфраструктуры, эксплуатант)",
}
MEASURE_STATUSES = ("proposed", "accepted", "rejected")
MEASURE_STATUS_LABELS = {
    "proposed": "Предложена",
    "accepted": "Принята",
    "rejected": "Отклонена",
}


def compute_oa_share(
    cells: list[Any], target_rho: float | None, fallback_speed: float | None = None
) -> dict[str, Any]:
    """Доля ОА по длине и по времени, число передач управления и достижение цели ρ*.

    Ячейки могут быть словарями или объектами с полями `mode`, `length` и `v_lim`. Время
    ячейки равно длине, делённой на `v_lim`. Если у части ячеек `v_lim` не задана, для них
    используется средняя скорость по ячейкам с известной скоростью, а если неизвестна у всех,
    скорости считаются равными.
    """

    def _get(cell: Any, name: str) -> Any:
        return cell.get(name) if isinstance(cell, dict) else getattr(cell, name, None)

    items = [
        (
            str(_get(cell, "mode") or ""),
            float(_get(cell, "length") or 0.0),
            _num(_get(cell, "v_lim")),
        )
        for cell in cells
    ]
    known_length = sum(length for _, length, speed in items if speed and speed > 0)
    known_time = sum(length / speed for _, length, speed in items if speed and speed > 0)
    speed_default = fallback_speed
    if speed_default is None or speed_default <= 0:
        speed_default = known_length / known_time if known_time > 0 else 1.0
    total_length = sum(length for _, length, _ in items)
    oa_length = sum(length for mode, length, _ in items if mode == "ОА")
    total_time = 0.0
    oa_time = 0.0
    for mode, length, speed in items:
        time_value = length / speed if speed and speed > 0 else length / speed_default
        total_time += time_value
        if mode == "ОА":
            oa_time += time_value
    rho_length = oa_length / total_length if total_length > 0 else 0.0
    rho_time = oa_time / total_time if total_time > 0 else 0.0
    modes = [mode for mode, _, _ in items]
    transitions = 0
    handovers = 0
    for previous, current in zip(modes, modes[1:], strict=False):
        if previous == current:
            continue
        transitions += 1
        if MAP_MODE_RANK.get(current, 0) < MAP_MODE_RANK.get(previous, 0):
            handovers += 1
    target_defined = target_rho is not None
    meets = target_defined and rho_time + EPS >= float(target_rho)  # type: ignore[arg-type]
    return {
        "rho_time": _round(rho_time) or 0.0,
        "rho_length": _round(rho_length) or 0.0,
        "target_rho": float(target_rho) if target_defined else None,  # type: ignore[arg-type]
        "target_defined": target_defined,
        "n_ho": handovers,
        "n_transitions": transitions,
        "meets_target": bool(meets),
        "total_length": _round(total_length) or 0.0,
        "total_time_sec": _round(total_time) or 0.0,
        "cells_count": len(items),
    }


def share_to_dict(
    project_id: int,
    condition_key: str,
    result: OaShareResult | None,
    cells_count: int,
    target_rho: float | None,
    totals: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if result is None or cells_count == 0:
        return {
            "id": result.id if result is not None else None,
            "project_id": project_id,
            "condition_key": condition_key,
            "has_map": cells_count > 0,
            "rho_time": 0.0,
            "rho_length": 0.0,
            "target_rho": target_rho,
            "target_defined": target_rho is not None,
            "n_ho": 0,
            "n_transitions": 0,
            "meets_target": False,
            "total_length": 0.0,
            "total_time_sec": 0.0,
            "cells_count": cells_count,
            "notes": result.notes if result is not None else "",
            "updated_at": _iso(result.updated_at) if result is not None else None,
        }
    totals = totals or {}
    return {
        "id": result.id,
        "project_id": project_id,
        "condition_key": condition_key,
        "has_map": True,
        "rho_time": result.rho_time,
        "rho_length": result.rho_length,
        "target_rho": target_rho,
        "target_defined": target_rho is not None,
        "n_ho": result.n_ho,
        "n_transitions": result.n_transitions,
        "meets_target": result.meets_target,
        "total_length": totals.get("total_length", 0.0),
        "total_time_sec": totals.get("total_time_sec", 0.0),
        "cells_count": cells_count,
        "notes": result.notes,
        "updated_at": _iso(result.updated_at),
    }


def save_oa_share(db: Session, project: Project, condition_key: str) -> dict[str, Any]:
    """Пересчитывает и сохраняет доли ОА по сохранённой карте условия."""
    cells = list_map_cells(db, project.id, condition_key)
    target = project_stage7_settings(db, project)["target_oa_share"]
    existing = (
        db.query(OaShareResult)
        .filter(
            OaShareResult.project_id == project.id,
            OaShareResult.condition_key == condition_key,
        )
        .first()
    )
    if not cells:
        if existing is not None:
            db.delete(existing)
            db.flush()
        return share_to_dict(project.id, condition_key, None, 0, target)
    computed = compute_oa_share(cells, target)
    if existing is None:
        existing = OaShareResult(project_id=project.id, condition_key=condition_key)
        db.add(existing)
    existing.rho_time = computed["rho_time"]
    existing.rho_length = computed["rho_length"]
    existing.target_rho = computed["target_rho"] if computed["target_rho"] is not None else 0.0
    existing.n_ho = computed["n_ho"]
    existing.n_transitions = computed["n_transitions"]
    existing.meets_target = computed["meets_target"]
    existing.notes = "" if computed["target_defined"] else "Целевая доля ρ* не задана"
    existing.updated_at = utcnow()
    db.flush()
    return share_to_dict(project.id, condition_key, existing, len(cells), target, computed)


def build_odd_map(
    db: Session,
    project: Project,
    condition_key: str,
    cell_size: float | None = None,
) -> dict[str, Any]:
    """Строит и сохраняет карту ОЭП маршрута для расчётного условия."""
    key = clean_text(condition_key)
    if not key:
        raise Stage7Error(["Укажите расчётное условие карты"])
    settings = project_stage7_settings(db, project)
    size = _num(cell_size) if cell_size is not None else settings["map_cell_size"]
    if size is None or size <= 0:
        raise Stage7Error(["Размер ячейки карты должен быть положительным числом"])
    l_min = settings["l_min"]

    coverage = coverage_check(db, project)
    section_phases, warnings = _section_phase_map(db, project, coverage)
    spans = _condition_spans(db, project, key, section_phases)
    marks, node_warnings = _node_marks(db, project, coverage)
    warnings.extend(node_warnings)
    grid = build_cell_grid(spans, marks, size)

    table = phase_mode_table(db, project)
    missing = sorted({cell["phase_code"] for cell in grid if cell["phase_code"] not in table})
    if missing:
        raise Stage7Error(
            [
                "Для фаз нет режимов ПУЭ: "
                + ", ".join(missing)
                + ". Выполните композицию ПУЭ (шаг 7.1) и задайте режимы ФО₀ (этап 4)"
            ]
        )
    for cell in grid:
        info = table[cell["phase_code"]]
        cell["mode"] = info["mode"]
        cell["v_lim"] = info["v_lim"]
        cell["request_point"] = None
    removed, kept = merge_short_segments(grid, l_min)
    d_by_phase, d_default = _d_req_values(db, project)
    assign_request_points(grid, d_by_phase, d_default)
    if d_default is None and any(
        MAP_MODE_RANK[nxt["mode"]] < MAP_MODE_RANK[cur["mode"]] and cur["mode"] in ("ОА", "КУ")
        for cur, nxt in zip(grid, grid[1:], strict=False)
    ):
        warnings.append("Точки запроса не размещены: расстояния d_req не рассчитаны (форма 7.5)")
    if kept:
        warnings.append(
            "Сохранены короткие участки строже соседей: смягчение режима недопустимо. "
            "Рассмотрите меры расширения ОЭП"
        )

    db.query(OddMapCell).filter(
        OddMapCell.project_id == project.id, OddMapCell.condition_key == key
    ).delete(synchronize_session=False)
    now = utcnow()
    for cell in grid:
        length = round(cell["end_pos"] - cell["start_pos"], 6)
        time_value = _cell_time(length, cell["v_lim"])
        db.add(
            OddMapCell(
                project_id=project.id,
                condition_key=key,
                start_pos=cell["start_pos"],
                end_pos=cell["end_pos"],
                phase_code=cell["phase_code"],
                section_code=cell["section_code"],
                node_code=cell["node_code"],
                mode=cell["mode"],
                v_lim=cell["v_lim"],
                request_point=cell["request_point"],
                length=length,
                time_sec=_round(time_value),
                created_at=now,
            )
        )
    db.flush()
    share = save_oa_share(db, project, key)
    stored = list_map_cells(db, project.id, key)
    return {
        "condition_key": key,
        "cell_size": size,
        "l_min": l_min,
        "cells": [map_cell_to_dict(cell) for cell in stored],
        "share": share,
        "removed_short": removed,
        "kept_short": kept,
        "warnings": warnings,
    }


def update_map_cell(
    db: Session, project: Project, cell: OddMapCell, data: dict[str, Any]
) -> dict[str, Any]:
    """Ручная правка режима, скорости и точки запроса ячейки с пересчётом долей."""
    errors: list[str] = []
    if "mode" in data and data["mode"] is not None:
        mode = clean_text(data["mode"])
        if mode not in MAP_MODES:
            errors.append("Режим ячейки должен быть одним из: " + ", ".join(MAP_MODES))
        else:
            cell.mode = mode
    if "v_lim" in data:
        raw = data["v_lim"]
        if raw is None:
            cell.v_lim = None
        else:
            speed = _num(raw)
            if speed is None or speed <= 0:
                errors.append("Предельная скорость v_lim должна быть положительным числом")
            else:
                cell.v_lim = speed
    if "request_point" in data:
        raw = data["request_point"]
        if raw is None:
            cell.request_point = None
        else:
            point = _num(raw)
            if point is None:
                errors.append("Точка запроса должна быть числом")
            elif point < cell.start_pos - EPS or point > cell.end_pos + EPS:
                errors.append("Точка запроса должна лежать внутри ячейки")
            else:
                cell.request_point = point
    if errors:
        raise Stage7Error(errors)
    cell.time_sec = _round(_cell_time(cell.length, cell.v_lim))
    db.flush()
    return save_oa_share(db, project, cell.condition_key)


def conditions_overview(db: Session, project: Project) -> list[dict[str, Any]]:
    """Доли ОА по каждому расчётному условию, включая условия без построенной карты."""
    keys, _ = map_condition_keys(db, project)
    target = project_stage7_settings(db, project)["target_oa_share"]
    stored = {
        item.condition_key: item
        for item in db.query(OaShareResult).filter(OaShareResult.project_id == project.id).all()
    }
    cells_by_key: dict[str, list[OddMapCell]] = {}
    for cell in list_map_cells(db, project.id):
        cells_by_key.setdefault(cell.condition_key, []).append(cell)
    result: list[dict[str, Any]] = []
    for key in keys:
        cells = cells_by_key.get(key, [])
        totals = compute_oa_share(cells, target) if cells else None
        result.append(share_to_dict(project.id, key, stored.get(key), len(cells), target, totals))
    return result


def validate_measure(
    data: dict[str, Any], condition_keys: list[str] | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    condition_key = clean_text(data.get("condition_key"))
    if not condition_key:
        errors.append("Укажите расчётное условие")
    elif condition_keys is not None and condition_key not in condition_keys:
        errors.append("Расчётное условие должно быть одним из: " + ", ".join(condition_keys))
    k_star = clean_text(data.get("k_star"))
    if k_star and k_star not in K_STAR_VALUES:
        errors.append("Определяющий критерий должен быть одним из: " + ", ".join(K_STAR_VALUES))
    measure = clean_text(data.get("measure"))
    if not measure:
        errors.append("Опишите меру расширения ОЭП")
    expected_effect = clean_text(data.get("expected_effect"))
    if not expected_effect:
        errors.append("Укажите ожидаемый эффект меры")
    addressee = clean_text(data.get("addressee"))
    if not addressee:
        errors.append("Укажите адресата меры")
    elif addressee not in ADDRESSEES:
        errors.append("Адресат должен быть одним из: " + ", ".join(ADDRESSEES))
    status = clean_text(data.get("status")) or "proposed"
    if status not in MEASURE_STATUSES:
        errors.append("Статус меры должен быть одним из: " + ", ".join(MEASURE_STATUSES))
    normalized = {
        "condition_key": condition_key,
        "section_label": clean_text(data.get("section_label")),
        "k_star": k_star,
        "measure": measure,
        "expected_effect": expected_effect,
        "addressee": addressee,
        "status": status,
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def measure_to_dict(record: ExpansionMeasure) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "condition_key": record.condition_key,
        "section_label": record.section_label,
        "k_star": record.k_star,
        "k_star_label": K_STAR_LABELS.get(record.k_star, ""),
        "measure": record.measure,
        "expected_effect": record.expected_effect,
        "addressee": record.addressee,
        "addressee_label": ADDRESSEE_LABELS.get(record.addressee, record.addressee),
        "status": record.status,
        "status_label": MEASURE_STATUS_LABELS.get(record.status, record.status),
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def _dominant_k_star(db: Session, project: Project, phase_codes: list[str]) -> tuple[str, list[str]]:
    """Определяющий критерий k* по границам пар на указанных фазах."""
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id, BoundaryPair.phase_code.in_(phase_codes))
        .all()
    )
    if not pairs:
        return "", []
    pair_ids = {pair.id: pair for pair in pairs}
    ooa_flags = {
        assessment.pair_id: assessment.ooa
        for assessment in db.query(OoaAssessment)
        .filter(OoaAssessment.pair_id.in_(list(pair_ids)))
        .all()
    }
    blocking = [pair_id for pair_id in pair_ids if not ooa_flags.get(pair_id, False)]
    scope = blocking or list(pair_ids)
    counts: dict[str, int] = {}
    for attribute in (
        db.query(BoundaryAttribute).filter(BoundaryAttribute.pair_id.in_(scope)).all()
    ):
        if attribute.k_star in K_STAR_VALUES:
            counts[attribute.k_star] = counts.get(attribute.k_star, 0) + 1
    codes = [pair_ids[pair_id].code for pair_id in scope]
    if not counts:
        return "", codes
    best = max(counts.values())
    for value in K_STAR_PRIORITY:
        if counts.get(value) == best:
            return value, codes
    return "", codes


def expand_measures(db: Session, project: Project, condition_key: str) -> list[dict[str, Any]]:
    """Подсказки мер расширения ОЭП для участков карты без ОА."""
    cells = list_map_cells(db, project.id, condition_key)
    if not cells:
        raise Stage7Error([f"Карта для условия «{condition_key}» не построена"])
    total_length = sum(cell.length for cell in cells) or 1.0
    runs: list[list[OddMapCell]] = []
    for cell in cells:
        if cell.mode == "ОА":
            continue
        if runs and abs(runs[-1][-1].end_pos - cell.start_pos) <= EPS:
            runs[-1].append(cell)
        else:
            runs.append([cell])
    corrected_by_phase: dict[str, list[str]] = {}
    for fo in (
        db.query(FunctionalMappingCell)
        .filter(
            FunctionalMappingCell.project_id == project.id,
            FunctionalMappingCell.is_stale.is_(False),
        )
        .all()
    ):
        if clean_text(fo.correction):
            corrected_by_phase.setdefault(fo.phase_code, []).append(fo.function_code)
    suggestions: list[dict[str, Any]] = []
    for run in runs:
        start, end = run[0].start_pos, run[-1].end_pos
        phases = sorted({cell.phase_code for cell in run})
        sections = []
        for cell in run:
            if cell.section_code and cell.section_code not in sections:
                sections.append(cell.section_code)
        modes = sorted({cell.mode for cell in run}, key=lambda item: MAP_MODE_RANK[item])
        k_star, pair_codes = _dominant_k_star(db, project, phases)
        reserve = any(mode in ("РС", "×") for mode in modes)
        if reserve:
            addressee = "4"
            hint = "Пересмотреть ФО₀: функция вне ОЭП на фазе участка (этап 4), при необходимости фазы (этап 3)"
        elif k_star == "normative":
            addressee = "10"
            hint = K_STAR_HINTS["normative"]
        elif k_star:
            addressee = "5"
            hint = K_STAR_HINTS[k_star]
        else:
            addressee = "5"
            hint = "Определяющий критерий k* не найден: завершите этап 5 для пар этих фаз"
        corrected = sorted(
            {code for phase in phases for code in corrected_by_phase.get(phase, [])}
        )
        if corrected:
            hint += ". Первые кандидаты: исправленные клетки ФО₀ функций " + ", ".join(corrected)
        length = sum(cell.length for cell in run)
        share = length / total_length
        label = ", ".join(sections) if sections else "без участка"
        suggestions.append(
            {
                "condition_key": condition_key,
                "section_label": f"{label} ({start:g}–{end:g})",
                "start": start,
                "end": end,
                "length": round(length, 6),
                "length_share": round(share, 6),
                "phase_codes": phases,
                "modes": modes,
                "k_star": k_star,
                "k_star_label": K_STAR_LABELS.get(k_star, ""),
                "pair_codes": pair_codes,
                "corrected_functions": corrected,
                "measure": hint,
                "expected_effect": (
                    f"Перевод участка в ОА увеличит долю ОА по длине не более чем на "
                    f"{share * 100:.1f} %"
                ),
                "addressee": addressee,
                "addressee_label": ADDRESSEE_LABELS[addressee],
            }
        )
    return suggestions


# ---------------------------------------------------------------------------
# Шаг 7.9. Требования к центру управления, ЧМИ и связи (форма 7.9)
# ---------------------------------------------------------------------------

REQUIREMENT_GROUPS = ("control_center", "hmi", "communication")
REQUIREMENT_GROUP_LABELS = {
    "control_center": "Центр управления",
    "hmi": "ЧМИ",
    "communication": "Связь",
}
COMM_LEVELS = (1, 2, 3)
COMM_LEVEL_LABELS = {
    1: "Уровень 1 – номинальное качество связи",
    2: "Уровень 2 – деградация связи",
    3: "Уровень 3 – потеря связи",
}


def next_requirement_number(db: Session, project_id: int) -> int:
    current = (
        db.query(Stage7Requirement.number)
        .filter(Stage7Requirement.project_id == project_id)
        .order_by(Stage7Requirement.number.desc())
        .first()
    )
    return (current[0] if current else 0) + 1


def validate_requirement(
    data: dict[str, Any], phase_codes: list[str] | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    group = clean_text(data.get("group"))
    if group not in REQUIREMENT_GROUPS:
        errors.append("Группа должна быть одной из: " + ", ".join(REQUIREMENT_GROUPS))
    requirement = clean_text(data.get("requirement"))
    if not requirement:
        errors.append("Сформулируйте требование")
    justification = clean_text(data.get("justification"))
    if not justification:
        errors.append("Укажите обоснование требования: нагрузка, эксперимент, автомат или канал")
    level_raw = data.get("comm_quality_level")
    level: int | None = None
    if level_raw not in (None, ""):
        number = _num(level_raw)
        if number is None or number != int(number) or int(number) not in COMM_LEVELS:
            errors.append("Уровень качества связи должен быть целым числом от 1 до 3")
        else:
            level = int(number)
    if group == "communication" and level is None and not errors:
        errors.append("Для группы «Связь» укажите уровень качества связи от 1 до 3")
    if group in ("control_center", "hmi") and level is not None:
        errors.append("Уровень качества связи задаётся только для группы «Связь»")
    phases = _clean_list(data.get("allowed_phases"))
    if phase_codes is not None:
        unknown = [code for code in phases if code not in phase_codes]
        if unknown:
            errors.append("Неизвестные фазы: " + ", ".join(unknown))
    normalized = {
        "group": group,
        "requirement": requirement,
        "justification": justification,
        "comm_quality_level": level,
        "allowed_phases": phases,
        "alternative": clean_text(data.get("alternative")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def requirement_to_dict(record: Stage7Requirement) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "number": record.number,
        "group": record.group,
        "group_label": REQUIREMENT_GROUP_LABELS.get(record.group, record.group),
        "requirement": record.requirement,
        "justification": record.justification,
        "comm_quality_level": record.comm_quality_level,
        "allowed_phases": list(record.allowed_phases or []),
        "alternative": record.alternative,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


_ROD_LEVEL_PATTERN = re.compile(r"(?:связ|comm)\w*[^\d]{0,24}([123])(?!\d)", re.IGNORECASE)


def _rod_comm_levels(db: Session, project: Project) -> dict[int, list[str]]:
    """Правила сужения СОЭП по связи: состояния со словом «связь» и номером уровня."""
    result: dict[int, list[str]] = {}
    rods = db.query(RodAssessment).filter(RodAssessment.project_id == project.id).all()
    for rod in rods:
        if not (rod.rule_expression or rod.required_fallback or rod.recalculated_threshold is not None):
            continue
        text = " ".join([rod.state_code or "", rod.requirement_ref or "", rod.notes or ""])
        match = _ROD_LEVEL_PATTERN.search(text)
        if match is None:
            continue
        codes = result.setdefault(int(match.group(1)), [])
        if rod.state_code not in codes:
            codes.append(rod.state_code)
    return result


def comm_narrowing_check(db: Session, project: Project) -> dict[str, Any]:
    """Проверяет, что для каждого уровня качества связи задано правило сужения ПУЭ."""
    requirements = (
        db.query(Stage7Requirement)
        .filter(
            Stage7Requirement.project_id == project.id,
            Stage7Requirement.group == "communication",
        )
        .order_by(Stage7Requirement.number)
        .all()
    )
    rod_levels = _rod_comm_levels(db, project)
    levels: list[dict[str, Any]] = []
    gaps: list[int] = []
    messages: list[str] = []
    for level in COMM_LEVELS:
        matching = [item for item in requirements if item.comm_quality_level == level]
        defined = [
            item
            for item in matching
            if clean_text(item.requirement) and (item.allowed_phases or clean_text(item.alternative))
        ]
        rods = rod_levels.get(level, [])
        if defined:
            source = "requirements"
        elif rods:
            source = "rod_assessments"
        else:
            source = None
        allowed: list[str] = []
        for item in defined:
            for code in item.allowed_phases or []:
                if code not in allowed:
                    allowed.append(code)
        has_rule = source is not None
        if not has_rule:
            gaps.append(level)
            messages.append(
                f"{COMM_LEVEL_LABELS[level]}: нет правила сужения ПУЭ. Укажите допустимые фазы "
                "или альтернативу в требованиях группы «Связь»"
            )
        levels.append(
            {
                "level": level,
                "label": COMM_LEVEL_LABELS[level],
                "has_rule": has_rule,
                "source": source,
                "requirement_numbers": [item.number for item in matching],
                "allowed_phases": allowed,
                "rod_states": rods,
            }
        )
    return {"ok": not gaps, "levels": levels, "gaps": gaps, "messages": messages}


# ---------------------------------------------------------------------------
# Шаг 7.10. Экспертиза (форма 7.10)
# ---------------------------------------------------------------------------

STAGE7_REVIEW_TYPES = (
    "mode_practice",
    "tmr_experiment",
    "fallback_safe",
    "handover",
    "map_realistic",
    "requirements_feasible",
    "other",
)
STAGE7_REVIEW_TYPE_LABELS = {
    "mode_practice": "Соответствие режима системы практике эксплуатации",
    "tmr_experiment": "Представительность условий эксперимента МВР",
    "fallback_safe": "Достижимость и безопасность резервных состояний",
    "handover": "Понятность передачи управления и успеваемость оператора",
    "map_realistic": "Реалистичность карты и частота смен режимов",
    "requirements_feasible": "Выполнимость требований центра управления и связи",
    "other": "Иное замечание",
}
STAGE7_REVIEW_STATUSES = ("open", "closed")
STAGE7_REVIEW_STATUS_LABELS = {"open": "Открыто", "closed": "Закрыто"}
STAGE7_REVIEW_RETURN_STEPS = (
    "7.1",
    "7.2",
    "7.3",
    "7.4",
    "7.5",
    "7.6",
    "7.7",
    "7.8",
    "7.9",
    "7.10",
    "other",
)
EXPERT_QUESTIONS7 = [
    {
        "code": "mode_practice",
        "text": "Соответствует ли режим системы практике эксплуатации?",
        "return_step": "7.1",
    },
    {
        "code": "tmr_experiment",
        "text": "Представительны ли условия эксперимента центра управления?",
        "return_step": "7.2",
    },
    {
        "code": "fallback_safe",
        "text": "Достижимы и безопасны ли резервные состояния?",
        "return_step": "7.3",
    },
    {
        "code": "handover",
        "text": "Понятна ли передача управления и успевает ли оператор?",
        "return_step": "7.4–7.5",
    },
    {
        "code": "map_realistic",
        "text": "Реалистична ли карта, не слишком ли часты смены режимов?",
        "return_step": "7.7",
    },
    {
        "code": "requirements_feasible",
        "text": "Выполнимы ли требования центра управления и связи?",
        "return_step": "7.9",
    },
]


def validate_review7(data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    expert = clean_text(data.get("expert"))
    if not expert:
        errors.append("Укажите эксперта или проверку")
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "other"
    if remark_type not in STAGE7_REVIEW_TYPES:
        errors.append(
            "Вопрос экспертизы должен быть одним из: " + ", ".join(STAGE7_REVIEW_TYPES)
        )
    status = clean_text(data.get("status")) or "open"
    if status not in STAGE7_REVIEW_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    return_step = clean_text(data.get("return_step"))
    if return_step and return_step not in STAGE7_REVIEW_RETURN_STEPS:
        errors.append(
            "Возврат к шагу должен быть одним из: " + ", ".join(STAGE7_REVIEW_RETURN_STEPS)
        )
    normalized = {
        "stage": "7",
        "expert": expert,
        "remark": remark,
        "remark_type": remark_type,
        "action": clean_text(data.get("action")),
        "return_step": return_step,
        "status": status,
    }
    return normalized, errors


def review7_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "remark_type_label": STAGE7_REVIEW_TYPE_LABELS.get(review.remark_type, review.remark_type),
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
        "status_label": STAGE7_REVIEW_STATUS_LABELS.get(review.status, review.status),
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


def list_reviews7(db: Session, project_id: int) -> list[StageExpertReview]:
    return (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project_id, StageExpertReview.stage == "7")
        .order_by(StageExpertReview.id)
        .all()
    )


# ---------------------------------------------------------------------------
# Предварительные критерии этапа 7 и сводка
# ---------------------------------------------------------------------------


def evaluate_stage7_part1(db: Session, project: Project) -> list[dict[str, Any]]:
    """Предварительные проверки этапа 7: У1–У5, каталог РС, МВР, точки запроса, переходы."""
    criteria: list[dict[str, Any]] = []
    pue_cells = db.query(PueCell).filter(PueCell.project_id == project.id).all()
    pue_evaluation = pue_check(db, project)
    fallback_check = check_fallback_catalog(db, project)
    ksr_data = ksr_for_project(db, project)
    points = (
        db.query(RequestPoint)
        .filter(RequestPoint.project_id == project.id)
        .order_by(RequestPoint.id)
        .all()
    )
    measurements = (
        db.query(TmrMeasurement)
        .filter(TmrMeasurement.project_id == project.id)
        .order_by(TmrMeasurement.id)
        .all()
    )
    transitions = (
        db.query(AutomatonTransition)
        .filter(
            AutomatonTransition.project_id == project.id,
            AutomatonTransition.enabled.is_(True),
        )
        .all()
    )
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .all()
    )
    reports = latest_formal_reports(db, project.id)
    mvr, delta = project_mvr_delta7(db, project)
    mvr_plus_delta = mvr + delta

    # К1. У1–У5.
    problems_k1: list[str] = []
    if not pue_cells:
        problems_k1.append("Композиция ПУЭ не выполнена: клетки формы 7.1 не заданы")
    else:
        for violation in pue_evaluation["violations"]:
            problems_k1.append(f"{violation['code']}: {violation['message']}")
        if not pue_evaluation["y1_ok"]:
            problems_k1.append("У1: не все ситуации имеют агента и режим")
        if not pue_evaluation["y2_ok"]:
            problems_k1.append("У2: у ситуации не ровно один режим")
    if not fallback_check["ok"]:
        problems_k1.append("У3: " + "; ".join(item["message"] for item in fallback_check["violations"]))
    if not points:
        problems_k1.append("У4: точки запроса не рассчитаны")
    else:
        failed_points = [point for point in points if point.satisfied is not True]
        for point in failed_points:
            problems_k1.append(
                f"У4: {point.boundary_or_state or f'точка {point.id}'}: КСР не больше МВР + Δ"
            )
    property_y5 = reports.get(("ТС", "У5"))
    if not any(code == "У5" for _, code in reports):
        problems_k1.append("У5: формальная проверка автомата не выполнена")
    elif any(code == "У5" and not report.result for (_, code), report in reports.items()):
        problems_k1.append("У5: в автомате есть тупики")
    elif property_y5 is not None and not property_y5.result:
        problems_k1.append("У5: в автомате есть тупики")
    criteria.append(
        _criterion(
            "К1",
            "Свойства ПУЭ У1–У5 выполнены",
            problems_k1,
            "Свойства У1–У5 выполнены",
        )
    )

    # К2. Реакция и переход для каждой границы и события.
    problems_k2: list[str] = []
    if not transitions:
        problems_k2.append("Переходы автомата не заданы")
    else:
        pairs = {(item.from_state, item.to_state) for item in transitions}
        for source, target in (("ОА", "ОАЗ"), ("ОАЗ", "СМР"), ("СМР", "АСт")):
            if (source, target) not in pairs:
                problems_k2.append(f"Нет перехода {source} → {target}")
        conditions = " ".join(item.condition_text or "" for item in transitions)
        for event in events:
            if event.code and event.code not in conditions:
                problems_k2.append(f"Событие {event.code}: нет перехода с условием события")
    criteria.append(
        _criterion(
            "К2",
            "Каждая граница и событие этапа 6 имеют реакцию и переход",
            problems_k2,
            "Для границ и событий заданы реакции и переходы",
        )
    )

    # К3. Подтверждённое МВР и сравнение с этапом 5.
    problems_k3: list[str] = []
    if not measurements:
        problems_k3.append("Замеры экспериментального МВР не заданы")
    for record in measurements:
        if record.trials < 15:
            problems_k3.append(
                f"Замер {record.id}: число испытаний {record.trials} меньше 15"
            )
        if record.accepted_mvr_sec is None or record.accepted_mvr_sec <= 0:
            problems_k3.append(f"Замер {record.id}: не задано принятое МВР")
        if record.preliminary_mvr_sec is None:
            problems_k3.append(f"Замер {record.id}: нет сравнения с предварительным МВР этапа 5")
    criteria.append(
        _criterion(
            "К3",
            "МВР подтверждено экспериментом и сравнено с этапом 5",
            problems_k3,
            "МВР подтверждено экспериментом и сравнено с предварительным МВР этапа 5",
        )
    )

    # К4. КСР > МВР + Δ и точки запроса.
    problems_k4: list[str] = []
    if not points:
        problems_k4.append("Точки запроса не заданы")
    for point in points:
        if point.satisfied is not True:
            problems_k4.append(
                f"Точка «{point.boundary_or_state or point.id}»: условие КСР > МВР + Δ не выполнено"
            )
        if point.d_req is None:
            problems_k4.append(f"Точка «{point.boundary_or_state or point.id}»: не рассчитано d_req")
    ksr_oa = ksr_data["states"].get("ОА")
    if ksr_oa is None:
        problems_k4.append("КСР состояния ОА не рассчитано: резервное состояние недостижимо")
    elif ksr_oa <= mvr_plus_delta + EPS:
        problems_k4.append(
            f"КСР состояния ОА ({ksr_oa:g} с) не больше МВР + Δ ({mvr_plus_delta:g} с)"
        )
    criteria.append(
        _criterion(
            "К4",
            "КСР > МВР + Δ и точки запроса с учётом манёвра резервного состояния",
            problems_k4,
            f"КСР > МВР + Δ выполнено (МВР + Δ = {mvr_plus_delta:g} с), точки запроса рассчитаны",
        )
    )

    # К5. Свойства автоматов истинны.
    problems_k5: list[str] = []
    if not reports:
        problems_k5.append("Формальная проверка автомата не выполнена")
    for (automaton, code), report in sorted(reports.items()):
        if not report.result:
            problems_k5.append(f"{automaton}, {code}: {report.property_text} – ложно")
    criteria.append(
        _criterion(
            "К5",
            "Свойства автоматов судна и фаз истинны",
            problems_k5,
            "Все свойства автоматов истинны",
        )
    )
    return criteria


def evaluate_stage7(db: Session, project: Project) -> list[dict[str, Any]]:
    """Критерии завершения этапа 7 К1–К8."""
    criteria = evaluate_stage7_part1(db, project)
    settings = project_stage7_settings(db, project)

    # К6. СМР и АСт с независимыми функциями на каждой фазе.
    fallback = check_fallback_catalog(db, project)
    problems_k6: list[str] = []
    if not fallback["phases"]:
        problems_k6.append("Фазы маршрута не заданы (этап 3)")
    for item in fallback["phases"]:
        if not item["has_mrc"]:
            problems_k6.append(f"Фаза {item['phase_code']}: нет резервного состояния СМР")
        if not item["has_emergency"]:
            problems_k6.append(f"Фаза {item['phase_code']}: нет аварийного состояния АСт")
        if item["has_mrc"] and item["has_emergency"] and not item["independent_functions_ok"]:
            problems_k6.append(
                f"Фаза {item['phase_code']}: функции СМР и АСт не независимы"
            )
    criteria.append(
        _criterion(
            "К6",
            "СМР и аварийное состояние с независимыми функциями есть на каждой фазе",
            problems_k6,
            "На каждой фазе есть СМР и АСт с независимыми функциями",
        )
    )

    # К7. Карта построена для всех условий, доля ОА достигнута или меры предложены.
    problems_k7: list[str] = []
    keys, _ = map_condition_keys(db, project)
    target = settings["target_oa_share"]
    if target is None:
        problems_k7.append("Целевая доля ОА ρ* не задана в настройках проекта")
    shares = {
        item.condition_key: item
        for item in db.query(OaShareResult).filter(OaShareResult.project_id == project.id).all()
    }
    for key in keys:
        cells = list_map_cells(db, project.id, key)
        if not cells:
            problems_k7.append(f"Условие «{key}»: карта ОЭП не построена")
            continue
        grid = [
            {
                "start_pos": cell.start_pos,
                "end_pos": cell.end_pos,
                "mode": cell.mode,
            }
            for cell in cells
        ]
        removed, _ = merge_short_segments(grid, settings["l_min"])
        if removed:
            problems_k7.append(
                f"Условие «{key}»: на карте {len(removed)} коротких режимных участков "
                f"короче l_min = {settings['l_min']:g}. Перестройте карту"
            )
        share = shares.get(key)
        if share is None:
            problems_k7.append(f"Условие «{key}»: доля ОА не рассчитана")
            continue
        if target is None or share.meets_target:
            continue
        measures = [
            item
            for item in db.query(ExpansionMeasure)
            .filter(
                ExpansionMeasure.project_id == project.id,
                ExpansionMeasure.condition_key == key,
            )
            .all()
            if clean_text(item.measure)
            and clean_text(item.expected_effect)
            and clean_text(item.addressee)
        ]
        if not measures:
            problems_k7.append(
                f"Условие «{key}»: доля ОА по времени {share.rho_time:.3f} ниже цели "
                f"ρ* = {target:g}, меры расширения ОЭП не заданы"
            )
    criteria.append(
        _criterion(
            "К7",
            "Карта построена для всех условий, доля ОА достигнута или предложены меры",
            problems_k7,
            "Карта построена для всех условий, цель по доле ОА достигнута или заданы меры",
        )
    )

    # К8. Правила сужения ПУЭ для всех уровней связи.
    comm = comm_narrowing_check(db, project)
    criteria.append(
        _criterion(
            "К8",
            "Правила сужения ПУЭ заданы для всех уровней связи",
            comm["messages"],
            "Правила сужения ПУЭ заданы для трёх уровней качества связи",
        )
    )
    return criteria


def stage7_snapshot(db: Session, project: Project) -> dict[str, Any]:
    """Снимок результатов Р7.1–Р7.6: формы 7.1–7.10 на момент утверждения."""
    pue_cells = (
        db.query(PueCell)
        .filter(PueCell.project_id == project.id)
        .order_by(PueCell.phase_code, PueCell.situation_text, PueCell.id)
        .all()
    )
    measurements = (
        db.query(TmrMeasurement)
        .filter(TmrMeasurement.project_id == project.id)
        .order_by(TmrMeasurement.id)
        .all()
    )
    states = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == project.id)
        .order_by(FallbackState.code, FallbackState.id)
        .all()
    )
    transitions = (
        db.query(AutomatonTransition)
        .filter(AutomatonTransition.project_id == project.id)
        .order_by(AutomatonTransition.number)
        .all()
    )
    points = (
        db.query(RequestPoint)
        .filter(RequestPoint.project_id == project.id)
        .order_by(RequestPoint.id)
        .all()
    )
    reports = latest_formal_reports(db, project.id)
    cells = list_map_cells(db, project.id)
    shares = (
        db.query(OaShareResult)
        .filter(OaShareResult.project_id == project.id)
        .order_by(OaShareResult.condition_key)
        .all()
    )
    measures = (
        db.query(ExpansionMeasure)
        .filter(ExpansionMeasure.project_id == project.id)
        .order_by(ExpansionMeasure.condition_key, ExpansionMeasure.id)
        .all()
    )
    requirements = (
        db.query(Stage7Requirement)
        .filter(Stage7Requirement.project_id == project.id)
        .order_by(Stage7Requirement.number)
        .all()
    )
    target = project_stage7_settings(db, project)["target_oa_share"]
    return {
        "pue_cells": [pue_cell_to_dict(item) for item in pue_cells],
        "tmr": [tmr_to_dict(item) for item in measurements],
        "fallback_states": [fallback_to_dict(item) for item in states],
        "transitions": [transition_to_dict(item) for item in transitions],
        "request_points": [request_point_to_dict(item) for item in points],
        "formal_checks": [formal_report_to_dict(item) for item in reports.values()],
        "map_cells": [map_cell_to_dict(item) for item in cells],
        "oa_shares": [
            share_to_dict(
                project.id,
                item.condition_key,
                item,
                len([cell for cell in cells if cell.condition_key == item.condition_key]),
                target,
            )
            for item in shares
        ],
        "expansion_measures": [measure_to_dict(item) for item in measures],
        "requirements": [requirement_to_dict(item) for item in requirements],
        "comm_check": comm_narrowing_check(db, project),
        "reviews": [review7_to_dict(item) for item in list_reviews7(db, project.id)],
    }


def approve_stage7(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 7 версии 1.0.0 при выполнении К1–К8."""
    criteria = evaluate_stage7(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage7Error([f"Не выполнены критерии этапа 7. {details}"])
    open_reviews = [item for item in list_reviews7(db, project.id) if item.status != "closed"]
    if open_reviews:
        raise Stage7Error(
            [
                f"Не сняты замечания экспертов этапа 7: {len(open_reviews)}. "
                "Закройте все замечания перед утверждением"
            ]
        )
    snapshot = stage7_snapshot(db, project)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "7")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="7")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = {"criteria": criteria, "snapshot": snapshot, "version": "1.0.0"}
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage7_approve_result(progress: StageProgress) -> dict[str, Any]:
    criteria = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "7",
        "status": progress.status,
        "version": criteria.get("version") or "1.0.0",
        "criteria": criteria.get("criteria") or [],
        "snapshot": criteria.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


def stage7_approved(db: Session, project_id: int) -> bool:
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "7")
        .first()
    )
    return progress is not None and progress.status == "approved"


def stage7_summary(db: Session, project: Project) -> dict[str, Any]:
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "7")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    if criteria is None:
        criteria = evaluate_stage7(db, project)
    pue_cells = db.query(PueCell).filter(PueCell.project_id == project.id).all()
    measurements = (
        db.query(TmrMeasurement)
        .filter(TmrMeasurement.project_id == project.id)
        .order_by(TmrMeasurement.id)
        .all()
    )
    fallback_check = check_fallback_catalog(db, project)
    transitions = (
        db.query(AutomatonTransition)
        .filter(
            AutomatonTransition.project_id == project.id,
            AutomatonTransition.enabled.is_(True),
        )
        .all()
    )
    ksr_data = ksr_for_project(db, project)
    points = db.query(RequestPoint).filter(RequestPoint.project_id == project.id).all()
    reports = latest_formal_reports(db, project.id)
    settings = project_stage7_settings(db, project)
    mvr, delta = project_mvr_delta7(db, project)
    accepted_values = [
        record.accepted_mvr_sec
        for record in measurements
        if record.accepted_mvr_sec is not None
    ]
    keys, keys_source = map_condition_keys(db, project)
    all_cells = list_map_cells(db, project.id)
    conditions = conditions_overview(db, project)
    reviews = list_reviews7(db, project.id)
    defaults = dict(settings)
    defaults["condition_keys"] = keys
    defaults["condition_keys_source"] = keys_source
    return {
        "pue_cells_count": len(pue_cells),
        "y1_ok": bool(pue_cells) and all(cell.y1_ok for cell in pue_cells),
        "y2_ok": bool(pue_cells) and all(cell.y2_ok for cell in pue_cells),
        "tmr_count": len(measurements),
        "accepted_mvr_sec": max(accepted_values) if accepted_values else None,
        "mvr_sec": mvr,
        "delta_sec": delta,
        "mvr_plus_delta_sec": mvr + delta,
        "preliminary_mvr_sec": settings["preliminary_mvr_sec"],
        "fallback_count": fallback_check["states_count"],
        "fallback_check": fallback_check,
        "transitions_count": len(transitions),
        "states": list(AUTOMATON_STATES),
        "ksr_states": ksr_data["states"],
        "request_points_count": len(points),
        "request_points_ok": len([point for point in points if point.satisfied is True]),
        "formal_checks_count": len(reports),
        "formal_checks_passed": len([report for report in reports.values() if report.result]),
        "criteria": criteria,
        "defaults": defaults,
        "conditions": conditions,
        "map_cells_count": len(all_cells),
        "expansion_measures_count": db.query(ExpansionMeasure)
        .filter(ExpansionMeasure.project_id == project.id)
        .count(),
        "requirements_count": db.query(Stage7Requirement)
        .filter(Stage7Requirement.project_id == project.id)
        .count(),
        "comm_check": comm_narrowing_check(db, project),
        "expert_reviews_count": len(reviews),
        "open_reviews_count": len([item for item in reviews if item.status != "closed"]),
        "expert_questions": EXPERT_QUESTIONS7,
        "approved": approved,
        "progress": {
            "stage": "7",
            "status": progress.status if progress is not None else "draft",
            "version": stored.get("version") if approved else None,
            "approved_by_id": progress.approved_by_id if progress is not None else None,
            "approved_at": _iso(progress.approved_at) if progress is not None else None,
        },
    }


__all__ = [
    "ADDRESSEES",
    "AUTOMATON_STATES",
    "COMM_LEVELS",
    "DEFAULT_SITUATION",
    "DEFAULT_TMR_MODEL",
    "EXPERT_QUESTIONS7",
    "FALLBACK_LEVELS",
    "FALLBACK_STATE_CODES",
    "HUMAN_CONFIRMATION_TRANSITIONS",
    "K_STAR_VALUES",
    "MAP_MODES",
    "MAP_MODE_RANK",
    "MEASURE_STATUSES",
    "MODE_AREAS",
    "PROPERTIES",
    "REQUIRED_TRANSITIONS",
    "REQUIREMENT_GROUPS",
    "STAGE7_REVIEW_RETURN_STEPS",
    "STAGE7_REVIEW_STATUSES",
    "STAGE7_REVIEW_TYPES",
    "SYSTEM_MODES",
    "Stage7Error",
    "apply_request_point_calculation",
    "apply_tmr_calculation",
    "approve_stage7",
    "assign_request_points",
    "build_cell_grid",
    "conditions_overview",
    "build_odd_map",
    "check_automaton",
    "check_fallback_catalog",
    "clean_text",
    "comm_narrowing_check",
    "compose_pue",
    "compute_oa_share",
    "compute_request_point",
    "compute_tmr",
    "encode_notification_type",
    "encode_parallel_task",
    "evaluate_stage7",
    "evaluate_stage7_part1",
    "expand_measures",
    "fallback_to_dict",
    "formal_report_to_dict",
    "ksr_for_project",
    "latest_formal_reports",
    "list_map_cells",
    "list_reviews7",
    "map_cell_to_dict",
    "map_condition_keys",
    "map_mode_from_functions",
    "map_mode_label",
    "measure_to_dict",
    "merge_short_segments",
    "next_fallback_code",
    "next_requirement_number",
    "next_transition_number",
    "normal_quantile",
    "phase_mode_table",
    "project_mvr_delta7",
    "project_stage7_settings",
    "pue_cell_to_dict",
    "pue_check",
    "request_point_to_dict",
    "requirement_to_dict",
    "review7_to_dict",
    "save_oa_share",
    "save_stage7_settings",
    "share_to_dict",
    "stage7_approve_result",
    "stage7_approved",
    "stage7_snapshot",
    "stage7_summary",
    "state_ksr",
    "tmr_to_dict",
    "transition_to_dict",
    "update_map_cell",
    "validate_fallback_state",
    "validate_measure",
    "validate_pue_cell",
    "validate_requirement",
    "validate_review7",
    "validate_tmr_model",
    "validate_transition_payload",
    "validate_transitions",
]
