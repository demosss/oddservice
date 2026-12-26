import math
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    DegradationEvent,
    DegradedCharacteristic,
    Detector,
    LimitedFunctionalityIndicator,
    PathSet,
    Project,
    RecoveryCondition,
    RodAssessment,
    StageExpertReview,
    StageProgress,
    TransportProfile,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stage4 import project_phase_codes

EPS = 1e-9

GROUP_CODES = (
    "sensors",
    "actuators_power",
    "computers_software",
    "communication",
    "human_agent",
    "external_systems",
    "cyber",
)
GROUP_LABELS = {
    "sensors": "Датчики",
    "actuators_power": "Исполнительные устройства и питание",
    "computers_software": "Вычислители и ПО",
    "communication": "Связь",
    "human_agent": "Человек-агент",
    "external_systems": "Внешние системы",
    "cyber": "Компьютерные инциденты",
}
PRIORITY_LABELS = {
    "high": "Высокий",
    "medium": "Средний",
    "low": "Низкий",
}
EVENT_CLASSES = ("жёсткая", "оценочная", "плановая")
REACTIONS = (
    "continue_rod",
    "change_mode",
    "hand_to_human",
    "fallback_state",
)
REACTION_LABELS = {
    "continue_rod": "Продолжить в СОЭП",
    "change_mode": "Сменить режим",
    "hand_to_human": "Передать человеку",
    "fallback_state": "Перейти в резервное состояние",
}
NUD_TYPES = (
    "not_provided",
    "unsafe_provided",
    "wrong_timing",
    "stopped_too_soon",
    "none",
)
NUD_TYPE_LABELS = {
    "not_provided": "Не предоставлено управляющее действие",
    "unsafe_provided": "Предоставлено небезопасное действие",
    "wrong_timing": "Неверный момент или порядок",
    "stopped_too_soon": "Слишком раннее прекращение",
    "none": "НУД не выявлено",
}
MODES = ("ВЫКЛ", "НУ", "КУ", "ОА")
MODE_RANK = {"ВЫКЛ": -1, "НУ": 0, "КУ": 1, "ОА": 2}
BOUNDARY_CLASSES = ("жёсткая", "оценочная", "плановая")
LOWER_OPERATORS = (">=", ">")
UPPER_OPERATORS = ("<=", "<")

MARKOV_TRANSITIONS = ("0->1", "1->0", "1->2", "2->3")
MARKOV_TRANSITION_KEYS = {
    "0->1": "lambda",
    "1->0": "mu",
    "1->2": "nu",
    "2->3": "xi",
}
MARKOV_KEY_LABELS = {
    "lambda": "λ (0 → 1)",
    "mu": "μ (1 → 0)",
    "nu": "ν (1 → 2)",
    "xi": "ξ (2 → 3)",
}

CHI2_DEFAULT_ALPHA = 0.001
CHI2_DEFAULT = 13.8

DEFAULT_STAGE6_SETTINGS = {
    "double_failure_p_star": 1e-7,
    "chi2": CHI2_DEFAULT,
    "n_consecutive": 3,
    "t_end_hours": 1.0,
    "detector_alpha": CHI2_DEFAULT_ALPHA,
}

DEFAULT_MVR_SEC = 90.0
DEFAULT_DELTA_SEC = 90.0

STAGE6_REVIEW_TYPES = (
    "completeness",
    "consistency",
    "failures",
    "detectors",
    "markov",
    "other",
)
STAGE6_REVIEW_TYPE_LABELS = {
    "completeness": "Полнота событий и покрытие элементов",
    "consistency": "Согласованность СОЭП и монотонность",
    "failures": "Значимые двойные отказы",
    "detectors": "Детекторы и время обнаружения",
    "markov": "Интенсивности и марковская модель",
    "other": "Иное замечание",
}
STAGE6_REVIEW_STATUSES = ("open", "closed")
STAGE6_REVIEW_STATUS_LABELS = {"open": "Открыто", "closed": "Закрыто"}
STAGE6_REVIEW_RETURN_STEPS = (
    "6.1",
    "6.2",
    "6.3",
    "6.4",
    "6.5",
    "6.6",
    "6.7",
    "6.8",
    "6.9",
    "other",
)

EXPERT_QUESTIONS = [
    {"code": "completeness", "text": "Покрыты ли все элементы наборов путей событиями деградации?"},
    {"code": "consistency", "text": "Выполнены ли монотонность и композиция СОЭП?"},
    {"code": "failures", "text": "Проанализированы ли значимые двойные отказы явно?"},
    {"code": "detectors", "text": "Успевают ли детекторы до МВР + Δ?"},
    {"code": "markov", "text": "Обоснованы ли интенсивности и вероятности состояний?"},
]


class Stage6Error(ValueError):
    """Ошибка проверки данных этапа 6."""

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


# ---------------------------------------------------------------------------
# Настройки этапа 6
# ---------------------------------------------------------------------------


def project_stage6_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры этапа 6: p*, χ², n и горизонт операции T."""
    settings = project.settings if isinstance(project.settings, dict) else {}
    nested = settings.get("stage6") if isinstance(settings.get("stage6"), dict) else {}
    result: dict[str, Any] = dict(DEFAULT_STAGE6_SETTINGS)
    for key in DEFAULT_STAGE6_SETTINGS:
        raw = nested.get(key)
        if raw is None:
            raw = settings.get(key)
        value = _num(raw)
        if value is not None:
            result[key] = value
    n_value = result.get("n_consecutive", 3)
    result["n_consecutive"] = int(n_value) if isinstance(n_value, int | float) and n_value >= 1 else 3
    if result["double_failure_p_star"] < 0:
        result["double_failure_p_star"] = DEFAULT_STAGE6_SETTINGS["double_failure_p_star"]
    if result["chi2"] <= 0:
        result["chi2"] = CHI2_DEFAULT
    if result["t_end_hours"] <= 0:
        result["t_end_hours"] = DEFAULT_STAGE6_SETTINGS["t_end_hours"]
    alpha = result.get("detector_alpha", CHI2_DEFAULT_ALPHA)
    if not 0 < alpha < 1:
        result["detector_alpha"] = CHI2_DEFAULT_ALPHA
    return result


def project_mvr_delta(db: Session, project: Project) -> tuple[float, float]:
    """Предварительные МВР и Δ из профиля транспорта и настроек проекта."""
    profile = db.get(TransportProfile, project.transport_profile_id)
    config = profile.config if profile is not None and isinstance(profile.config, dict) else {}
    effective = merge_settings(
        config, project.settings if isinstance(project.settings, dict) else {}
    )
    mvr = _num(effective.get("preliminary_tmr_remote_seconds"))
    delta = _num(effective.get("time_margin_delta_seconds"))
    return (
        mvr if mvr is not None else DEFAULT_MVR_SEC,
        delta if delta is not None else DEFAULT_DELTA_SEC,
    )


# ---------------------------------------------------------------------------
# Шаг 6.1. События деградации
# ---------------------------------------------------------------------------


def next_event_code(db: Session, project_id: int) -> str:
    codes = [
        code
        for (code,) in db.query(DegradationEvent.code)
        .filter(DegradationEvent.project_id == project_id)
        .all()
    ]
    maximum = 0
    for code in codes:
        text = clean_text(code)
        if text.upper().startswith("Z-"):
            suffix = text[2:]
            if suffix.isdigit():
                maximum = max(maximum, int(suffix))
    return f"Z-{maximum + 1:02d}"


def next_detector_code(db: Session, project_id: int) -> str:
    codes = [
        code
        for (code,) in db.query(Detector.code).filter(Detector.project_id == project_id).all()
    ]
    maximum = 0
    for code in codes:
        text = clean_text(code)
        if text.upper().startswith("ДТ-"):
            suffix = text[3:]
            if suffix.isdigit():
                maximum = max(maximum, int(suffix))
    return f"ДТ-{maximum + 1:02d}"


def event_priority(s: int, o: int, d: int) -> tuple[int, str]:
    """Возвращает RPN = S · O · D и приоритет по правилам шага 6.2."""
    for label, value in (("S", s), ("O", o), ("D", d)):
        if isinstance(value, bool) or not isinstance(value, int):
            raise Stage6Error([f"Балл {label} должен быть целым числом от 1 до 10"])
        if not 1 <= value <= 10:
            raise Stage6Error([f"Балл {label} должен быть от 1 до 10"])
    rpn = s * o * d
    if s >= 9 or rpn >= 120:
        priority = "high"
    elif rpn >= 60:
        priority = "medium"
    else:
        priority = "low"
    return rpn, priority


def event_coverage(db: Session, project: Project) -> dict[str, Any]:
    """Проверка 6.1а: каждый элемент наборов путей покрыт событием деградации."""
    path_sets = (
        db.query(PathSet).filter(PathSet.project_id == project.id).order_by(PathSet.id).all()
    )
    elements: list[str] = []
    for path_set in path_sets:
        for raw in path_set.elements or []:
            code = clean_text(raw)
            if code and code not in elements:
                elements.append(code)
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .order_by(DegradationEvent.code, DegradationEvent.id)
        .all()
    )
    covered: set[str] = set()
    for event in events:
        for raw in event.failed_elements or []:
            code = clean_text(raw)
            if code:
                covered.add(code)
    uncovered = [element for element in elements if element not in covered]
    return {
        "path_sets_count": len(path_sets),
        "elements_total": len(elements),
        "elements": elements,
        "covered_elements": [element for element in elements if element in covered],
        "uncovered_elements": uncovered,
        "complete": len(path_sets) > 0 and len(uncovered) == 0,
        "events_count": len(events),
    }


def event_to_dict(event: DegradationEvent) -> dict[str, Any]:
    return {
        "id": event.id,
        "project_id": event.project_id,
        "code": event.code,
        "group": event.group,
        "group_label": GROUP_LABELS.get(event.group, event.group),
        "name": event.name,
        "failed_elements": list(event.failed_elements or []),
        "detection_method": event.detection_method,
        "affected_functions": list(event.affected_functions or []),
        "phase_codes": list(event.phase_codes or []),
        "consequence_cascade": event.consequence_cascade,
        "severity_s": event.severity_s,
        "occurrence_o": event.occurrence_o,
        "detection_d": event.detection_d,
        "rpn": event.rpn,
        "priority": event.priority,
        "priority_label": PRIORITY_LABELS.get(event.priority, event.priority),
        "nud_type": event.nud_type,
        "nud_label": NUD_TYPE_LABELS.get(event.nud_type or "", ""),
        "nud_agent": event.nud_agent,
        "reaction": event.reaction,
        "reaction_label": REACTION_LABELS.get(event.reaction or "", ""),
        "event_class": event.event_class,
        "notes": event.notes,
        "created_at": _iso(event.created_at),
        "updated_at": _iso(event.updated_at),
    }


def validate_event_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    group = clean_text(data.get("group"))
    if group not in GROUP_CODES:
        errors.append("Группа события должна быть одной из: " + ", ".join(GROUP_CODES))
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование события")
    try:
        severity = int(data.get("severity_s", 1))
        occurrence = int(data.get("occurrence_o", 1))
        detection = int(data.get("detection_d", 1))
        rpn, priority = event_priority(severity, occurrence, detection)
    except (TypeError, ValueError) as exc:
        errors.append(str(exc) if isinstance(exc, Stage6Error) else "Баллы S, O, D должны быть числами")
        severity, occurrence, detection, rpn, priority = 1, 1, 1, 1, "low"
    if isinstance(data.get("severity_s"), bool) or isinstance(data.get("occurrence_o"), bool) or isinstance(
        data.get("detection_d"), bool
    ):
        errors.append("Баллы S, O, D должны быть целыми числами от 1 до 10")
    nud_type = clean_text(data.get("nud_type")) or None
    if nud_type is not None and nud_type not in NUD_TYPES:
        errors.append("Тип НУД должен быть одним из: " + ", ".join(NUD_TYPES))
    reaction = clean_text(data.get("reaction")) or None
    if reaction is not None and reaction not in REACTIONS:
        errors.append("Реакция должна быть одной из: " + ", ".join(REACTIONS))
    event_class = clean_text(data.get("event_class")) or None
    if event_class is not None and event_class not in EVENT_CLASSES:
        errors.append("Класс события должен быть одним из: " + ", ".join(EVENT_CLASSES))
    if errors:
        raise Stage6Error(errors)
    return {
        "group": group,
        "name": name,
        "failed_elements": _clean_list(data.get("failed_elements")),
        "detection_method": clean_text(data.get("detection_method")),
        "affected_functions": _clean_list(data.get("affected_functions")),
        "phase_codes": _clean_list(data.get("phase_codes")),
        "consequence_cascade": clean_text(data.get("consequence_cascade")),
        "severity_s": severity,
        "occurrence_o": occurrence,
        "detection_d": detection,
        "rpn": rpn,
        "priority": priority,
        "nud_type": nud_type,
        "nud_agent": clean_text(data.get("nud_agent")) or None,
        "reaction": reaction,
        "event_class": event_class,
        "notes": clean_text(data.get("notes")),
    }


# ---------------------------------------------------------------------------
# Шаг 6.2. АВПО (FMEA) и STPA
# ---------------------------------------------------------------------------


def double_failure_significant(
    lam_i: float, lam_j: float, t_operation: float, p_star: float = 1e-7
) -> bool:
    """Значимость двойного отказа: λ_i · λ_j · T² ≥ p*."""
    for label, value in (
        ("λ_i", lam_i),
        ("λ_j", lam_j),
        ("T", t_operation),
        ("p*", p_star),
    ):
        if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(float(value)):
            raise Stage6Error([f"Параметр «{label}» должен быть числом"])
        if float(value) < 0:
            raise Stage6Error([f"Параметр «{label}» должен быть неотрицательным числом"])
    return float(lam_i) * float(lam_j) * float(t_operation) ** 2 >= float(p_star)


# ---------------------------------------------------------------------------
# Шаг 6.3. Ухудшенные характеристики и значимые двойные отказы
# ---------------------------------------------------------------------------


def characteristic_to_dict(record: DegradedCharacteristic) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "state_code": record.state_code,
        "event_codes": list(record.event_codes or []),
        "function_code": record.function_code,
        "remaining_path_set": record.remaining_path_set,
        "range_value": record.range_value,
        "accuracy_value": record.accuracy_value,
        "delay_value": record.delay_value,
        "single_sensor_factor": record.single_sensor_factor,
        "double_failure_prob": record.double_failure_prob,
        "double_failure_common_cause": record.double_failure_common_cause,
        "is_significant": record.is_significant,
        "lambda_i": record.lambda_i,
        "lambda_j": record.lambda_j,
        "t_operation": record.t_operation,
        "p_star": record.p_star,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def evaluate_characteristic_significance(
    *,
    lambda_i: float | None,
    lambda_j: float | None,
    t_operation: float | None,
    p_star: float | None,
    common_cause: bool,
    manual_significant: bool,
    default_p_star: float,
) -> tuple[float | None, bool]:
    """Возвращает вероятность двойного отказа и признак значимости."""
    probability: float | None = None
    if lambda_i is not None and lambda_j is not None and t_operation is not None:
        probability = lambda_i * lambda_j * t_operation ** 2
    if common_cause:
        return probability, True
    if probability is not None:
        threshold = p_star if p_star is not None else default_p_star
        return probability, probability >= threshold
    return probability, manual_significant


# ---------------------------------------------------------------------------
# Шаг 6.4 и 6.5. Правила сужения, СОЭП, монотонность и композиция
# ---------------------------------------------------------------------------


def rod_to_dict(record: RodAssessment) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "state_code": record.state_code,
        "event_codes": list(record.event_codes or []),
        "function_code": record.function_code,
        "phase_code": record.phase_code,
        "recalculated_threshold": record.recalculated_threshold,
        "rule_expression": record.rule_expression,
        "mode": record.mode,
        "ooa_in_rod": record.ooa_in_rod,
        "boundary_class": record.boundary_class,
        "strategy": record.strategy,
        "rod_empty": record.rod_empty,
        "monotonicity_ok": record.monotonicity_ok,
        "composition_ok": record.composition_ok,
        "reaction": record.reaction,
        "reaction_label": REACTION_LABELS.get(record.reaction, record.reaction),
        "required_fallback": record.required_fallback,
        "functioning_functions": list(record.functioning_functions or []),
        "requirement_ref": record.requirement_ref,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def _pair_operator_map(db: Session, project_id: int) -> dict[tuple[str, str], str]:
    pairs = db.query(BoundaryPair).filter(BoundaryPair.project_id == project_id).all()
    result: dict[tuple[str, str], str] = {}
    for pair in pairs:
        attribute = (
            db.query(BoundaryAttribute)
            .filter(BoundaryAttribute.pair_id == pair.id)
            .order_by(BoundaryAttribute.id)
            .first()
        )
        operator = attribute.condition_operator if attribute is not None else ">="
        result[(pair.function_code, pair.phase_code)] = operator
    return result


def _rule_operator(row: RodAssessment, operator: str) -> str:
    rule = row.rule_expression if isinstance(row.rule_expression, dict) else {}
    raw = clean_text(rule.get("operator"))
    if raw in LOWER_OPERATORS or raw in UPPER_OPERATORS:
        return raw
    return operator


def _threshold_at_least_as_strict(a: float, b: float, operator: str) -> bool:
    if operator in UPPER_OPERATORS:
        return a <= b + EPS
    return a >= b - EPS


def _cell_subset_problem(
    row_a: RodAssessment, row_b: RodAssessment | None, operator: str
) -> str | None:
    """Проверяет, что ограничения клетки a не шире ограничений клетки b."""
    if row_a.rod_empty:
        return None
    if row_b is None:
        return None
    cell = f"{row_a.function_code}/{row_a.phase_code}"
    if row_b.rod_empty:
        return f"клетка {cell}: СОЭП более сильного состояния не пуста, а базового состояния пуста"
    if MODE_RANK.get(row_a.mode, 0) > MODE_RANK.get(row_b.mode, 0):
        return (
            f"клетка {cell}: режим {row_a.mode} шире режима {row_b.mode}"
        )
    if row_a.ooa_in_rod and not row_b.ooa_in_rod:
        return f"клетка {cell}: ОА разрешён в более сильном состоянии, но запрещён в базовом"
    if row_b.recalculated_threshold is not None:
        if row_a.recalculated_threshold is None:
            return f"клетка {cell}: пересчитанный порог не сужает порог базового состояния"
        effective_operator = _rule_operator(row_b, operator)
        if not _threshold_at_least_as_strict(
            row_a.recalculated_threshold, row_b.recalculated_threshold, effective_operator
        ):
            return (
                f"клетка {cell}: порог {row_a.recalculated_threshold:g} не строже "
                f"порога {row_b.recalculated_threshold:g} базового состояния"
            )
    base_rule = row_b.rule_expression if isinstance(row_b.rule_expression, dict) else {}
    current_rule = row_a.rule_expression if isinstance(row_a.rule_expression, dict) else {}
    if base_rule and not current_rule:
        return f"клетка {cell}: правило сужения базового состояния не учтено"
    return None


def _rod_state_groups(db: Session, project: Project) -> dict[str, dict[str, Any]]:
    rows = (
        db.query(RodAssessment)
        .filter(RodAssessment.project_id == project.id)
        .order_by(
            RodAssessment.state_code,
            RodAssessment.function_code,
            RodAssessment.phase_code,
            RodAssessment.id,
        )
        .all()
    )
    states: dict[str, dict[str, Any]] = {}
    for row in rows:
        state = states.setdefault(row.state_code, {"event_codes": [], "cells": {}})
        for raw in row.event_codes or []:
            code = clean_text(raw)
            if code and code not in state["event_codes"]:
                state["event_codes"].append(code)
        state["cells"][(row.function_code, row.phase_code)] = row
    return states


def _state_subset_violations(
    state_a: dict[str, Any],
    state_b: dict[str, Any],
    operators: dict[tuple[str, str], str],
) -> list[dict[str, Any]]:
    violations: list[dict[str, Any]] = []
    for cell, row_a in state_a["cells"].items():
        row_b = state_b["cells"].get(cell)
        operator = operators.get(cell, ">=")
        problem = _cell_subset_problem(row_a, row_b, operator)
        if problem:
            violations.append(
                {
                    "function_code": row_a.function_code,
                    "phase_code": row_a.phase_code,
                    "message": problem,
                }
            )
    return violations


def check_rod_consistency(db: Session, project: Project) -> dict[str, Any]:
    """Проверяет монотонность и композицию СОЭП по состояниям и событиям."""
    states = _rod_state_groups(db, project)
    operators = _pair_operator_map(db, project.id)
    monotonicity_violations: list[dict[str, Any]] = []
    composition_violations: list[dict[str, Any]] = []
    checked_monotonicity = 0
    checked_composition = 0

    state_items = list(states.items())
    for code_a, state_a in state_items:
        set_a = set(state_a["event_codes"])
        for code_b, state_b in state_items:
            if code_a == code_b:
                continue
            set_b = set(state_b["event_codes"])
            if set_b > set_a:
                checked_monotonicity += 1
                for violation in _state_subset_violations(state_b, state_a, operators):
                    monotonicity_violations.append(
                        {
                            "type": "monotonicity",
                            "state": code_b,
                            "base_state": code_a,
                            "message": (
                                f"СОЭП({code_b}) ⊄ СОЭП({code_a}): {violation['message']}"
                            ),
                            **violation,
                        }
                    )

    for code_double, state_double in state_items:
        event_codes = state_double["event_codes"]
        if len(event_codes) != 2:
            continue
        checked_composition += 1
        for event_code in event_codes:
            single = next(
                (
                    (code, state)
                    for code, state in state_items
                    if set(state["event_codes"]) == {event_code}
                ),
                None,
            )
            if single is None:
                composition_violations.append(
                    {
                        "type": "composition",
                        "state": code_double,
                        "base_state": "",
                        "function_code": "",
                        "phase_code": "",
                        "message": (
                            f"СОЭП({code_double}): не найдено состояние для одиночного "
                            f"события {event_code}"
                        ),
                    }
                )
                continue
            code_single, state_single = single
            for violation in _state_subset_violations(
                state_double, state_single, operators
            ):
                composition_violations.append(
                    {
                        "type": "composition",
                        "state": code_double,
                        "base_state": code_single,
                        "message": (
                            f"СОЭП({code_double}) ⊄ СОЭП({code_single}): "
                            f"{violation['message']}"
                        ),
                        **violation,
                    }
                )

    violations = monotonicity_violations + composition_violations
    return {
        "monotonicity_ok": len(monotonicity_violations) == 0,
        "composition_ok": len(composition_violations) == 0,
        "violations": violations,
        "monotonicity_violations": monotonicity_violations,
        "composition_violations": composition_violations,
        "states_count": len(states),
        "checked_monotonicity_pairs": checked_monotonicity,
        "checked_composition_states": checked_composition,
    }


# ---------------------------------------------------------------------------
# Шаг 6.6. Условия восстановления
# ---------------------------------------------------------------------------


def recovery_to_dict(record: RecoveryCondition) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "event_code": record.event_code,
        "return_condition_text": record.return_condition_text,
        "t_rec_sec": record.t_rec_sec,
        "hysteresis": record.hysteresis,
        "confirmation_who": record.confirmation_who,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


# ---------------------------------------------------------------------------
# Шаг 6.7. Детекторы рассогласования и подмены
# ---------------------------------------------------------------------------


def chi2_for_alpha(alpha: float) -> float:
    """Квантиль χ²: 13,8 при α = 10⁻³, иначе −2·ln(α)."""
    if abs(alpha - CHI2_DEFAULT_ALPHA) < 1e-12:
        return CHI2_DEFAULT
    return -2.0 * math.log(alpha)


def compute_detector(inputs: dict[str, Any]) -> dict[str, Any]:
    """Порог детектора, время обнаружения и смещение к моменту обнаружения."""
    if not isinstance(inputs, dict):
        raise Stage6Error(["Входные данные детектора должны быть объектом"])
    errors: list[str] = []

    source1 = _num(inputs.get("source1_sigma"))
    source2 = _num(inputs.get("source2_sigma"))
    if inputs.get("source1_sigma") in (None, ""):
        errors.append("Не задано СКО источника 1 (σ₁)")
    elif source1 is None:
        errors.append("СКО источника 1 должно быть числом")
    elif source1 < 0:
        errors.append("СКО источника 1 должно быть неотрицательным числом")
    if inputs.get("source2_sigma") in (None, ""):
        errors.append("Не задано СКО источника 2 (σ₂)")
    elif source2 is None:
        errors.append("СКО источника 2 должно быть числом")
    elif source2 < 0:
        errors.append("СКО источника 2 должно быть неотрицательным числом")

    alpha = _num(inputs.get("alpha"), CHI2_DEFAULT_ALPHA)
    if alpha is None or not 0 < alpha < 1:
        errors.append("Уровень значимости α должен быть числом в интервале (0; 1)")
        alpha = CHI2_DEFAULT_ALPHA

    n_raw = inputs.get("n_consecutive", 3)
    if isinstance(n_raw, bool) or not isinstance(n_raw, int) or n_raw < 1:
        errors.append("Число последовательных превышений n должно быть целым числом не меньше 1")
        n_value = 3
    else:
        n_value = n_raw

    tick = _num(inputs.get("tick_sec"))
    if inputs.get("tick_sec") in (None, ""):
        errors.append("Не задан такт обнаружения")
        tick = 0.0
    elif tick is None:
        errors.append("Такт обнаружения должен быть числом")
        tick = 0.0
    elif tick < 0:
        errors.append("Такт обнаружения должен быть неотрицательным числом")

    drift = _num(inputs.get("drift_rate"))
    if inputs.get("drift_rate") in (None, ""):
        errors.append("Не задана скорость увода")
        drift = 0.0
    elif drift is None:
        errors.append("Скорость увода должна быть числом")
        drift = 0.0
    elif drift <= 0:
        errors.append("Скорость увода должна быть положительным числом")

    mvr = _num(inputs.get("mvr_sec"), 0.0)
    if mvr is None or mvr < 0:
        errors.append("МВР должно быть неотрицательным числом")
        mvr = 0.0
    delta = _num(inputs.get("delta_sec"), 0.0)
    if delta is None or delta < 0:
        errors.append("Запас Δ должен быть неотрицательным числом")
        delta = 0.0

    width = _num(inputs.get("width_margin"))
    if inputs.get("width_margin") not in (None, "") and width is None:
        errors.append("Свободный запас ширины должен быть числом")
    if width is not None and width < 0:
        errors.append("Свободный запас ширины должен быть неотрицательным числом")

    chi2 = _num(inputs.get("chi2"))
    if chi2 is None:
        chi2 = chi2_for_alpha(alpha) if 0 < alpha < 1 else CHI2_DEFAULT
    if chi2 <= 0:
        errors.append("χ² должен быть положительным числом")

    if errors:
        raise Stage6Error(errors)

    assert source1 is not None and source2 is not None
    threshold = math.sqrt(chi2 * (source1**2 + source2**2))
    detection_time = threshold / drift + n_value * tick
    drift_at_detection = drift * detection_time
    mvr_plus_delta = mvr + delta
    condition_ok = detection_time < mvr_plus_delta - 1e-12
    width_margin_ok = None if width is None else drift_at_detection < width - 1e-12
    formula = (
        f"Порог = sqrt(χ² · (σ₁² + σ₂²)) = sqrt({chi2:g} · ({source1:g}² + {source2:g}²)) = "
        f"{threshold:.6g}. t_обн = порог / скорость увода + n · такт = "
        f"{threshold:.6g} / {drift:g} + {n_value} · {tick:g} = {detection_time:.6g} с. "
        f"Смещение к моменту обнаружения = {drift_at_detection:.6g}. "
        f"МВР + Δ = {mvr_plus_delta:.6g} с. Условие t_обн < МВР + Δ: "
        f"{'выполнено' if condition_ok else 'не выполнено'}."
    )
    return {
        "threshold_value": _round(threshold),
        "detection_time_sec": _round(detection_time),
        "drift_at_detection": _round(drift_at_detection),
        "chi2": _round(chi2),
        "alpha": alpha,
        "n_consecutive": n_value,
        "tick_sec": _round(tick),
        "drift_rate": _round(drift),
        "mvr_sec": _round(mvr),
        "delta_sec": _round(delta),
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "condition_ok": condition_ok,
        "width_margin": _round(width),
        "width_margin_ok": width_margin_ok,
        "formula": formula,
    }


def detector_to_dict(record: Detector, defaults: tuple[float, float] | None = None) -> dict[str, Any]:
    mvr = record.mvr_sec
    delta = record.delta_sec
    if defaults is not None:
        if mvr is None:
            mvr = defaults[0]
        if delta is None:
            delta = defaults[1]
    mvr_plus_delta = mvr + delta if mvr is not None and delta is not None else None
    condition_ok = (
        record.detection_time_sec < mvr_plus_delta - 1e-12
        if mvr_plus_delta is not None
        else None
    )
    width_margin_ok = (
        record.drift_at_detection < record.width_margin - 1e-12
        if record.width_margin is not None
        else None
    )
    return {
        "id": record.id,
        "project_id": record.project_id,
        "code": record.code,
        "quantity": record.quantity,
        "source1_sigma": record.source1_sigma,
        "source2_sigma": record.source2_sigma,
        "alpha": record.alpha,
        "n_consecutive": record.n_consecutive,
        "tick_sec": record.tick_sec,
        "drift_rate": record.drift_rate,
        "threshold_value": record.threshold_value,
        "detection_time_sec": record.detection_time_sec,
        "drift_at_detection": record.drift_at_detection,
        "width_margin": record.width_margin,
        "mvr_sec": mvr,
        "delta_sec": delta,
        "mvr_plus_delta_sec": _round(mvr_plus_delta),
        "condition_ok": condition_ok,
        "width_margin_ok": width_margin_ok,
        "requirement_text": record.requirement_text,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


# ---------------------------------------------------------------------------
# Шаг 6.8. Показатели ограниченной функциональности и марковская модель
# ---------------------------------------------------------------------------


def indicator_to_dict(record: LimitedFunctionalityIndicator) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "transition": record.transition,
        "intensity_per_hour": record.intensity_per_hour,
        "source": record.source,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def _mat_mul(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    size = len(a)
    return [
        [sum(a[i][k] * b[k][j] for k in range(size)) for j in range(size)]
        for i in range(size)
    ]


def _mat_add(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    size = len(a)
    return [[a[i][j] + b[i][j] for j in range(size)] for i in range(size)]


def _mat_scale(a: list[list[float]], factor: float) -> list[list[float]]:
    return [[value * factor for value in row] for row in a]


def _identity(size: int) -> list[list[float]]:
    return [[1.0 if i == j else 0.0 for j in range(size)] for i in range(size)]


def matrix_exponential(matrix: list[list[float]]) -> list[list[float]]:
    """Матричная экспонента через масштабирование и ряд Тейлора."""
    size = len(matrix)
    norm = max((sum(abs(value) for value in row) for row in matrix), default=0.0)
    squarings = 0
    if norm > 0.5:
        squarings = max(0, int(math.ceil(math.log2(norm))) + 1)
    factor = 2.0**squarings
    scaled = _mat_scale(matrix, 1.0 / factor)
    result = _identity(size)
    term = _identity(size)
    for order in range(1, 40):
        term = _mat_scale(_mat_mul(term, scaled), 1.0 / order)
        result = _mat_add(result, term)
        max_term = max(abs(value) for row in term for value in row)
        if max_term < 1e-16:
            break
    for _ in range(squarings):
        result = _mat_mul(result, result)
    return result


def compute_markov(intensities: dict[str, Any], t_end: float) -> dict[str, Any]:
    """Марковская модель состояний 0 (норма), 1 (СОЭП), 2 (СМР), 3 (авария)."""
    if not isinstance(intensities, dict):
        raise Stage6Error(["Интенсивности переходов должны быть объектом"])
    errors: list[str] = []
    values: dict[str, float] = {}
    for key in ("lambda", "mu", "nu", "xi"):
        raw = intensities.get(key)
        value = _num(raw)
        if raw is None:
            errors.append(f"Не задана интенсивность «{key}»")
            value = 0.0
        elif value is None:
            errors.append(f"Интенсивность «{key}» должна быть числом")
            value = 0.0
        elif value < 0:
            errors.append(f"Интенсивность «{key}» должна быть неотрицательным числом")
        values[key] = value
    t_value = _num(t_end)
    if t_value is None:
        errors.append("Горизонт операции T должен быть числом")
        t_value = 0.0
    elif t_value < 0:
        errors.append("Горизонт операции T должен быть неотрицательным числом")
    if errors:
        raise Stage6Error(errors)

    lam = values["lambda"]
    mu = values["mu"]
    nu = values["nu"]
    xi = values["xi"]
    generator = [
        [-lam, lam, 0.0, 0.0],
        [mu, -(mu + nu), nu, 0.0],
        [0.0, 0.0, -xi, xi],
        [0.0, 0.0, 0.0, 0.0],
    ]
    scaled = [[value * t_value for value in row] for row in generator]
    transition_matrix = matrix_exponential(scaled)
    probabilities = [max(0.0, transition_matrix[0][j]) for j in range(4)]
    p0, p1, p2, p3 = probabilities
    return {
        "t_end": _round(t_value),
        "lambda": _round(lam),
        "mu": _round(mu),
        "nu": _round(nu),
        "xi": _round(xi),
        "probabilities": {
            "p0": _round(p0),
            "p1": _round(p1),
            "p2": _round(p2),
            "p3": _round(p3),
        },
        "p0": _round(p0),
        "p1": _round(p1),
        "p2": _round(p2),
        "p3": _round(p3),
        "p_fallback": _round(p2 + p3),
        "expected_transitions": _round(lam * t_value),
        "probability_sum": _round(p0 + p1 + p2 + p3),
        "formula": (
            "dp/dt = Q·p; Q: 0→1 λ, 1→0 μ, 1→2 ν, 2→3 ξ. "
            "P(T) = exp(Q·T); P_рез = P2 + P3; E[N_СОЭП] = λ · T."
        ),
    }


def markov_intensities(db: Session, project: Project) -> tuple[dict[str, float], list[str]]:
    indicators = (
        db.query(LimitedFunctionalityIndicator)
        .filter(LimitedFunctionalityIndicator.project_id == project.id)
        .all()
    )
    by_transition = {record.transition: record for record in indicators}
    intensities: dict[str, float] = {}
    missing: list[str] = []
    for transition in MARKOV_TRANSITIONS:
        record = by_transition.get(transition)
        if record is None:
            missing.append(transition)
            continue
        intensities[MARKOV_TRANSITION_KEYS[transition]] = record.intensity_per_hour
    return intensities, missing


# ---------------------------------------------------------------------------
# Шаг 6.9. Экспертиза и критерии К1–К7
# ---------------------------------------------------------------------------


def validate_review6(data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    expert = clean_text(data.get("expert"))
    if not expert:
        errors.append("Укажите эксперта или проверку")
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "other"
    if remark_type not in STAGE6_REVIEW_TYPES:
        errors.append(
            "Вопрос экспертизы должен быть одним из: " + ", ".join(STAGE6_REVIEW_TYPES)
        )
    status = clean_text(data.get("status")) or "open"
    if status not in STAGE6_REVIEW_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    return_step = clean_text(data.get("return_step"))
    if return_step and return_step not in STAGE6_REVIEW_RETURN_STEPS:
        errors.append(
            "Возврат к шагу должен быть одним из: "
            + ", ".join(STAGE6_REVIEW_RETURN_STEPS)
        )
    normalized = {
        "stage": "6",
        "expert": expert,
        "remark": remark,
        "remark_type": remark_type,
        "action": clean_text(data.get("action")),
        "return_step": return_step,
        "status": status,
    }
    return normalized, errors


def review6_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "remark_type_label": STAGE6_REVIEW_TYPE_LABELS.get(
            review.remark_type, review.remark_type
        ),
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
        "status_label": STAGE6_REVIEW_STATUS_LABELS.get(review.status, review.status),
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


def list_reviews6(db: Session, project_id: int) -> list[StageExpertReview]:
    return (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "6",
        )
        .order_by(StageExpertReview.id)
        .all()
    )


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def evaluate_stage6(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет критерии завершения К1–К7 этапа 6."""
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .order_by(DegradationEvent.code, DegradationEvent.id)
        .all()
    )
    rods = (
        db.query(RodAssessment)
        .filter(RodAssessment.project_id == project.id)
        .order_by(RodAssessment.state_code, RodAssessment.id)
        .all()
    )
    characteristics = (
        db.query(DegradedCharacteristic)
        .filter(DegradedCharacteristic.project_id == project.id)
        .order_by(DegradedCharacteristic.state_code, DegradedCharacteristic.id)
        .all()
    )
    recovery = (
        db.query(RecoveryCondition)
        .filter(RecoveryCondition.project_id == project.id)
        .all()
    )
    detectors = (
        db.query(Detector)
        .filter(Detector.project_id == project.id)
        .order_by(Detector.code, Detector.id)
        .all()
    )
    coverage = event_coverage(db, project)
    settings = project_stage6_settings(db, project)
    mvr_default, delta_default = project_mvr_delta(db, project)

    criteria: list[dict[str, Any]] = []

    # К1. Каждый элемент наборов путей покрыт событием. НУД рассмотрены.
    problems_k1: list[str] = []
    if coverage["path_sets_count"] == 0:
        problems_k1.append("Наборы путей этапа 4 не заданы")
    if not events:
        problems_k1.append("События деградации не заданы")
    if coverage["uncovered_elements"]:
        problems_k1.append(
            "Элементы без события деградации: " + ", ".join(coverage["uncovered_elements"])
        )
    for event in events:
        if not event.nud_type or event.nud_type not in NUD_TYPES:
            problems_k1.append(f"Событие {event.code}: не рассмотрен НУД")
    criteria.append(
        _criterion(
            "К1",
            "Каждый элемент наборов путей покрыт событием. НУД рассмотрены",
            problems_k1,
            f"Покрыты все элементы наборов путей: {coverage['elements_total']}. "
            f"Событий: {len(events)}",
        )
    )

    # К2. У каждого события есть реакция, класс и правило сужения или резервное состояние.
    problems_k2: list[str] = []
    if not events:
        problems_k2.append("События деградации не заданы")
    for event in events:
        if event.reaction not in REACTIONS:
            problems_k2.append(f"Событие {event.code}: не задана реакция")
        if event.event_class not in EVENT_CLASSES:
            problems_k2.append(f"Событие {event.code}: не задан класс события")
        matching = [rod for rod in rods if event.code in (rod.event_codes or [])]
        if not matching:
            problems_k2.append(
                f"Событие {event.code}: нет правила сужения или резервного состояния"
            )
            continue
        if event.reaction == "fallback_state" and not any(
            clean_text(rod.required_fallback) for rod in matching
        ):
            problems_k2.append(
                f"Событие {event.code}: выбрано резервное состояние, но оно не задано"
            )
        for rod in matching:
            if rod.rod_empty and not clean_text(rod.required_fallback):
                problems_k2.append(
                    f"Событие {event.code}, состояние {rod.state_code}, "
                    f"{rod.function_code}/{rod.phase_code}: СОЭП пуста, резервное состояние не задано"
                )
    criteria.append(
        _criterion(
            "К2",
            "У каждого события есть реакция, класс и правило сужения или резервное состояние",
            problems_k2,
            "Для всех событий заданы реакция, класс и правило сужения или резервное состояние",
        )
    )

    # К3. Монотонность и композиция СОЭП выполнены, значимые двойные отказы проанализированы.
    problems_k3: list[str] = []
    consistency = check_rod_consistency(db, project)
    for violation in consistency["monotonicity_violations"]:
        problems_k3.append(f"Монотонность: {violation['message']}")
    for violation in consistency["composition_violations"]:
        problems_k3.append(f"Композиция: {violation['message']}")
    if not characteristics:
        problems_k3.append("Ухудшенные характеристики не заданы")
    for record in characteristics:
        if record.is_significant and not any(
            rod.state_code == record.state_code for rod in rods
        ):
            problems_k3.append(
                f"Значимый двойной отказ {record.state_code} "
                f"({record.function_code}): анализ СОЭП не выполнен явно"
            )
    criteria.append(
        _criterion(
            "К3",
            "Монотонность и композиция СОЭП выполнены, значимые двойные отказы проанализированы явно",
            problems_k3,
            "Монотонность и композиция СОЭП выполнены, значимые двойные отказы проанализированы",
        )
    )

    # К4. Для каждого события есть СОЭП или подходящее резервное состояние на каждой фазе.
    problems_k4: list[str] = []
    phases_default = project_phase_codes(db, project.id)
    if not events:
        problems_k4.append("События деградации не заданы")
    for event in events:
        phases = _clean_list(event.phase_codes) or phases_default
        if not phases:
            problems_k4.append(f"Событие {event.code}: не заданы фазы")
            continue
        for phase in phases:
            matching = [
                rod
                for rod in rods
                if event.code in (rod.event_codes or []) and rod.phase_code == phase
            ]
            has_rod = any(not rod.rod_empty for rod in matching)
            has_fallback = any(clean_text(rod.required_fallback) for rod in matching)
            if not has_rod and not has_fallback:
                problems_k4.append(
                    f"Событие {event.code}, фаза {phase}: нет СОЭП или резервного состояния"
                )
    criteria.append(
        _criterion(
            "К4",
            "Для каждого события есть СОЭП или подходящее резервное состояние на каждой фазе",
            problems_k4,
            "Для каждого события на каждой фазе заданы СОЭП или резервное состояние",
        )
    )

    # К5. Заданы условия восстановления, t_вост и подтверждение.
    problems_k5: list[str] = []
    recovery_by_code = {record.event_code: record for record in recovery}
    if not events:
        problems_k5.append("События деградации не заданы")
    for event in events:
        record = recovery_by_code.get(event.code)
        if record is None:
            problems_k5.append(f"Событие {event.code}: не задано условие восстановления")
            continue
        if not clean_text(record.return_condition_text):
            problems_k5.append(f"Событие {event.code}: не задано условие возврата к полной ОЭП")
        if record.t_rec_sec is None or record.t_rec_sec <= 0:
            problems_k5.append(f"Событие {event.code}: не задано t_вост")
        if not clean_text(record.confirmation_who):
            problems_k5.append(f"Событие {event.code}: не указано, кто подтверждает возврат")
    criteria.append(
        _criterion(
            "К5",
            "Заданы условия восстановления, t_вост и подтверждение",
            problems_k5,
            "Условия восстановления, t_вост и подтверждение заданы для всех событий",
        )
    )

    # К6. Для каждого детектора t_обн < МВР + Δ, порог и источники заданы.
    problems_k6: list[str] = []
    if not detectors:
        problems_k6.append("Детекторы не заданы")
    for detector in detectors:
        if detector.source1_sigma is None or detector.source2_sigma is None:
            problems_k6.append(f"Детектор {detector.code}: не заданы источники")
        if detector.threshold_value is None:
            problems_k6.append(f"Детектор {detector.code}: не рассчитан порог")
        if detector.detection_time_sec is None:
            problems_k6.append(f"Детектор {detector.code}: не рассчитано время обнаружения")
            continue
        mvr = detector.mvr_sec if detector.mvr_sec is not None else mvr_default
        delta = detector.delta_sec if detector.delta_sec is not None else delta_default
        if not detector.detection_time_sec < mvr + delta - 1e-12:
            problems_k6.append(
                f"Детектор {detector.code}: t_обн = {detector.detection_time_sec:g} с "
                f"не меньше МВР + Δ = {mvr + delta:g} с"
            )
        if (
            detector.width_margin is not None
            and detector.drift_at_detection >= detector.width_margin - 1e-12
        ):
            problems_k6.append(
                f"Детектор {detector.code}: смещение {detector.drift_at_detection:g} "
                f"не меньше свободного запаса ширины {detector.width_margin:g}"
            )
    criteria.append(
        _criterion(
            "К6",
            "Для каждого детектора t_обн < МВР + Δ. Порог и источники заданы",
            problems_k6,
            "Для всех детекторов порог и источники заданы, условие t_обн < МВР + Δ выполнено",
        )
    )

    # К7. Рассчитаны вероятности состояний и ожидаемое число переходов.
    problems_k7: list[str] = []
    intensities, missing = markov_intensities(db, project)
    if missing:
        problems_k7.append(
            "Не заданы интенсивности переходов: " + ", ".join(missing)
        )
    else:
        try:
            markov = compute_markov(intensities, settings["t_end_hours"])
            probability_sum = markov.get("probability_sum") or 0.0
            if abs(probability_sum - 1.0) > 1e-6:
                problems_k7.append(
                    f"Сумма вероятностей состояний равна {probability_sum:g}, а не 1"
                )
        except Stage6Error as exc:
            problems_k7.extend(exc.errors)
    criteria.append(
        _criterion(
            "К7",
            "Рассчитаны вероятности состояний и ожидаемое число переходов",
            problems_k7,
            "Вероятности состояний и ожидаемое число переходов рассчитаны",
        )
    )
    return criteria


def stage6_snapshot(db: Session, project: Project) -> dict[str, Any]:
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .order_by(DegradationEvent.code, DegradationEvent.id)
        .all()
    )
    characteristics = (
        db.query(DegradedCharacteristic)
        .filter(DegradedCharacteristic.project_id == project.id)
        .order_by(DegradedCharacteristic.state_code, DegradedCharacteristic.id)
        .all()
    )
    rods = (
        db.query(RodAssessment)
        .filter(RodAssessment.project_id == project.id)
        .order_by(RodAssessment.state_code, RodAssessment.id)
        .all()
    )
    recovery = (
        db.query(RecoveryCondition)
        .filter(RecoveryCondition.project_id == project.id)
        .order_by(RecoveryCondition.event_code, RecoveryCondition.id)
        .all()
    )
    detectors = (
        db.query(Detector)
        .filter(Detector.project_id == project.id)
        .order_by(Detector.code, Detector.id)
        .all()
    )
    indicators = (
        db.query(LimitedFunctionalityIndicator)
        .filter(LimitedFunctionalityIndicator.project_id == project.id)
        .order_by(LimitedFunctionalityIndicator.transition, LimitedFunctionalityIndicator.id)
        .all()
    )
    intensities, missing = markov_intensities(db, project)
    settings = project_stage6_settings(db, project)
    markov = None
    if not missing:
        try:
            markov = compute_markov(intensities, settings["t_end_hours"])
        except Stage6Error:
            markov = None
    return {
        "events": [event_to_dict(event) for event in events],
        "characteristics": [characteristic_to_dict(item) for item in characteristics],
        "rod_assessments": [rod_to_dict(item) for item in rods],
        "recovery_conditions": [recovery_to_dict(item) for item in recovery],
        "detectors": [detector_to_dict(item, project_mvr_delta(db, project)) for item in detectors],
        "indicators": [indicator_to_dict(item) for item in indicators],
        "markov": markov,
        "reviews": [review6_to_dict(review) for review in list_reviews6(db, project.id)],
    }


def approve_stage6(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 6 версии 1.0.0 при выполнении К1–К7."""
    criteria = evaluate_stage6(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage6Error([f"Не выполнены критерии этапа 6. {details}"])
    open_reviews = [
        review for review in list_reviews6(db, project.id) if review.status != "closed"
    ]
    if open_reviews:
        raise Stage6Error(
            [
                f"Не сняты замечания экспертов этапа 6: {len(open_reviews)}. "
                "Закройте все замечания перед утверждением"
            ]
        )
    snapshot = stage6_snapshot(db, project)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "6")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="6")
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


def stage6_approve_result(progress: StageProgress) -> dict[str, Any]:
    criteria = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "6",
        "status": progress.status,
        "version": criteria.get("version") or "1.0.0",
        "criteria": criteria.get("criteria") or [],
        "snapshot": criteria.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


def stage6_summary(db: Session, project: Project) -> dict[str, Any]:
    """Сводка этапа 6: критерии, покрытие, результаты марковской модели."""
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "6")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    if criteria is None:
        criteria = evaluate_stage6(db, project)
    events = (
        db.query(DegradationEvent)
        .filter(DegradationEvent.project_id == project.id)
        .all()
    )
    characteristics = (
        db.query(DegradedCharacteristic)
        .filter(DegradedCharacteristic.project_id == project.id)
        .all()
    )
    rods = db.query(RodAssessment).filter(RodAssessment.project_id == project.id).all()
    recovery_count = (
        db.query(RecoveryCondition)
        .filter(RecoveryCondition.project_id == project.id)
        .count()
    )
    detectors = db.query(Detector).filter(Detector.project_id == project.id).all()
    indicators = (
        db.query(LimitedFunctionalityIndicator)
        .filter(LimitedFunctionalityIndicator.project_id == project.id)
        .all()
    )
    reviews = list_reviews6(db, project.id)
    settings = project_stage6_settings(db, project)
    intensities, missing = markov_intensities(db, project)
    markov = None
    if not missing:
        try:
            markov = compute_markov(intensities, settings["t_end_hours"])
        except Stage6Error:
            markov = None
    mvr_default, delta_default = project_mvr_delta(db, project)
    detector_views = [detector_to_dict(item, (mvr_default, delta_default)) for item in detectors]
    consistency = check_rod_consistency(db, project)
    return {
        "events_count": len(events),
        "coverage": event_coverage(db, project),
        "degraded_count": len(characteristics),
        "significant_double_failures": len(
            [item for item in characteristics if item.is_significant]
        ),
        "rod_count": len(rods),
        "recovery_count": recovery_count,
        "detectors_count": len(detectors),
        "detectors_ok_count": len([item for item in detector_views if item["condition_ok"]]),
        "indicators_count": len(indicators),
        "criteria": criteria,
        "rod_check": consistency,
        "markov": markov,
        "markov_missing": missing,
        "defaults": settings,
        "expert_reviews_count": len(reviews),
        "open_reviews_count": len([item for item in reviews if item.status != "closed"]),
        "approved": approved,
        "progress": {
            "stage": "6",
            "status": progress.status if progress is not None else "draft",
            "version": stored.get("version") if approved else None,
            "approved_by_id": progress.approved_by_id if progress is not None else None,
            "approved_at": _iso(progress.approved_at) if progress is not None else None,
        },
        "expert_questions": EXPERT_QUESTIONS,
    }


__all__ = [
    "BOUNDARY_CLASSES",
    "CHI2_DEFAULT",
    "CHI2_DEFAULT_ALPHA",
    "DEFAULT_STAGE6_SETTINGS",
    "EVENT_CLASSES",
    "EXPERT_QUESTIONS",
    "GROUP_CODES",
    "GROUP_LABELS",
    "MARKOV_TRANSITIONS",
    "MARKOV_TRANSITION_KEYS",
    "MODES",
    "NUD_TYPES",
    "NUD_TYPE_LABELS",
    "PRIORITY_LABELS",
    "REACTIONS",
    "REACTION_LABELS",
    "STAGE6_REVIEW_RETURN_STEPS",
    "STAGE6_REVIEW_STATUSES",
    "STAGE6_REVIEW_STATUS_LABELS",
    "STAGE6_REVIEW_TYPES",
    "STAGE6_REVIEW_TYPE_LABELS",
    "Stage6Error",
    "approve_stage6",
    "characteristic_to_dict",
    "check_rod_consistency",
    "chi2_for_alpha",
    "clean_text",
    "compute_detector",
    "compute_markov",
    "detector_to_dict",
    "double_failure_significant",
    "evaluate_characteristic_significance",
    "evaluate_stage6",
    "event_coverage",
    "event_priority",
    "event_to_dict",
    "indicator_to_dict",
    "list_reviews6",
    "markov_intensities",
    "matrix_exponential",
    "next_detector_code",
    "next_event_code",
    "project_mvr_delta",
    "project_stage6_settings",
    "recovery_to_dict",
    "review6_to_dict",
    "rod_to_dict",
    "stage6_approve_result",
    "stage6_snapshot",
    "stage6_summary",
    "validate_event_payload",
    "validate_review6",
]
