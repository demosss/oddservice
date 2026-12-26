"""Этап 9: верификация и валидация, покрытие, сходимость итераций."""

import math
from datetime import date
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryCheckPoint,
    BoundaryPair,
    BoundaryRegisterEntry,
    ChangeLogEntry,
    Classification,
    CoverageAssessment,
    OperationalDataCheck,
    Parameter,
    Project,
    ScenarioFamily,
    Specification,
    StageProgress,
    TestPlanItem,
    TestProtocol,
    TransportProfile,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stage2_statements import clean_text

EPS = 1e-9

DEFAULT_STAGE9_SETTINGS: dict[str, Any] = {
    "runs_per_point": 100,
    "nmin": 20,
    "cov_target": 0.9,
    "p_fail": 0.001,
    "cl": 0.95,
    "p_unseen_max": 0.001,
    "t_hours": None,
}

GROUPS = ("inside", "buffer", "outside")
GROUP_LABELS = {
    "inside": "Внутри",
    "buffer": "Буфер",
    "outside": "Снаружи",
}
GROUP_ORDER = {"inside": 0, "buffer": 1, "outside": 2}

RESULTS = ("passed", "failed", "partial")
RESULT_LABELS = {
    "passed": "Пройдено",
    "failed": "Не пройдено",
    "partial": "Пройдено частично",
}

CELL_STATUSES = ("passed", "partial", "failed", "not_applicable")
CELL_STATUS_LABELS = {
    "passed": "Пройдено",
    "partial": "Пройдено частично",
    "failed": "Не пройдено",
    "not_applicable": "Не применимо",
}
CHECKED_CELL_STATUSES = ("passed", "partial")

LEVELS = ("digital_twin", "onboard_stand", "model_tests", "full_scale", "trial_operation")
LEVEL_LABELS = {
    "digital_twin": "Цифровой двойник",
    "onboard_stand": "Бортовой стенд",
    "model_tests": "Модельные испытания",
    "full_scale": "Натурные испытания",
    "trial_operation": "Опытная или теневая эксплуатация",
}

CAUSES = (
    "overestimated_boundary",
    "system_defect",
    "model_error",
    "criterion_error",
    "classification_gap",
    "other",
)
CAUSE_LABELS = {
    "overestimated_boundary": "Завышенная граница",
    "system_defect": "Дефект системы",
    "model_error": "Ошибка модели",
    "criterion_error": "Ошибка критерия",
    "classification_gap": "Пробел классификации",
    "other": "Прочее",
}

MODES = ("", "ОА", "КУ", "НУ")
OPERATORS_GE = (">=", ">", "≥")
OPERATORS_LE = ("<=", "<", "≤")
VALID_OPERATORS = OPERATORS_GE + OPERATORS_LE

ML_MESSAGE = "Раздел 2.11 реализуется отдельной задачей разработки"

FORMS = {
    "family": "9.1",
    "check_point": "9.2",
    "plan_item": "9.3",
    "protocol": "9.4",
    "change_log": "9.5",
    "operational_check": "9.6",
}


class Stage9Error(Exception):
    def __init__(self, errors: list[str] | str):
        self.errors = [errors] if isinstance(errors, str) else list(errors)
        super().__init__("; ".join(self.errors))


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        number = float(value)
    elif isinstance(value, str):
        try:
            number = float(value.replace(",", ".").strip())
        except ValueError:
            return None
    else:
        return None
    return number if math.isfinite(number) else None


def _get(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _round(value: float, digits: int = 6) -> float:
    return round(float(value), digits)


def _parse_date(value: Any, field: str) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value.strip())
        except ValueError as exc:
            raise Stage9Error([f"Поле «{field}» должно быть датой в формате ГГГГ-ММ-ДД"]) from exc
    raise Stage9Error([f"Поле «{field}» должно быть датой в формате ГГГГ-ММ-ДД"])


def _parse_int(value: Any, field: str, minimum: int | None = None) -> int:
    if isinstance(value, bool):
        raise Stage9Error([f"Поле «{field}» должно быть целым числом"])
    if isinstance(value, int):
        number = value
    elif isinstance(value, float) and value.is_integer():
        number = int(value)
    elif isinstance(value, str) and value.strip().lstrip("+-").isdigit():
        number = int(value.strip())
    else:
        raise Stage9Error([f"Поле «{field}» должно быть целым числом"])
    if minimum is not None and number < minimum:
        raise Stage9Error([f"Поле «{field}» должно быть не меньше {minimum}"])
    return number


def _parse_float(value: Any, field: str, minimum: float | None = None) -> float:
    number = _num(value)
    if number is None:
        raise Stage9Error([f"Поле «{field}» должно быть числом"])
    if minimum is not None and number < minimum:
        raise Stage9Error([f"Поле «{field}» должно быть не меньше {minimum}"])
    return number


# ---------------------------------------------------------------------------
# Настройки этапа 9
# ---------------------------------------------------------------------------


def project_stage9_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры этапа 9 с учётом значений по умолчанию и переопределений проекта."""
    profile = db.get(TransportProfile, project.transport_profile_id)
    config = profile.config if profile is not None and isinstance(profile.config, dict) else {}
    raw_project = project.settings if isinstance(project.settings, dict) else {}
    merge_settings(config, raw_project)
    nested = raw_project.get("stage9") if isinstance(raw_project.get("stage9"), dict) else {}
    settings = dict(DEFAULT_STAGE9_SETTINGS)
    for key in DEFAULT_STAGE9_SETTINGS:
        if key not in nested:
            continue
        if key in ("runs_per_point", "nmin"):
            value = _parse_int(nested[key], key, minimum=1)
            settings[key] = value
        elif key == "t_hours":
            if nested[key] is None:
                settings[key] = None
            else:
                settings[key] = _parse_float(nested[key], key, minimum=EPS)
        else:
            value = _parse_float(nested[key], key, minimum=0.0)
            if value > 1:
                raise Stage9Error([f"Параметр «{key}» должен быть числом от 0 до 1"])
            settings[key] = value
    return settings


# ---------------------------------------------------------------------------
# Формулы этапа 9
# ---------------------------------------------------------------------------


def generate_boundary_points(
    theta: float, beta: float, sigma: float, operator: str
) -> list[dict[str, Any]]:
    """Шесть базовых точек проверки границы для утверждения A ≥ θ или A ≤ θ."""
    op = (operator or "").strip()
    if op not in VALID_OPERATORS:
        raise Stage9Error(
            ["Оператор границы должен быть одним из: >=, >, <=, <, ≥, ≤"]
        )
    theta = float(theta)
    beta = float(beta)
    sigma = float(sigma)
    if op in OPERATORS_GE:
        rows = [
            ("inside", theta + beta + sigma, "θ + β + σ"),
            ("inside", theta + beta + 2 * sigma, "θ + β + 2σ"),
            ("buffer", theta + beta / 2.0, "θ + β/2"),
            ("buffer", theta + beta - sigma, "θ + β − σ"),
            ("outside", theta - sigma, "θ − σ"),
            ("outside", theta - 2 * sigma, "θ − 2σ"),
        ]
    else:
        rows = [
            ("inside", theta - beta - sigma, "θ − β − σ"),
            ("inside", theta - beta - 2 * sigma, "θ − β − 2σ"),
            ("buffer", theta - beta / 2.0, "θ − β/2"),
            ("buffer", theta - beta + sigma, "θ − β + σ"),
            ("outside", theta + sigma, "θ + σ"),
            ("outside", theta + 2 * sigma, "θ + 2σ"),
        ]
    return [
        {"group": group, "value": _round(value), "label": label}
        for group, value, label in rows
    ]


def required_failure_free_tests(cl: float, p: float) -> int:
    """Число безотказных испытаний n ≥ ln(1 − CL) / ln(1 − p)."""
    cl = float(cl)
    p = float(p)
    if p <= 0:
        return 0
    if p >= 1:
        raise Stage9Error(["Допустимая вероятность отказа p должна быть меньше 1"])
    if cl <= 0:
        return 0
    if cl >= 1:
        raise Stage9Error(["Уровень доверия CL должен быть меньше 1"])
    value = math.log(1.0 - cl) / math.log(1.0 - p)
    return int(math.ceil(value - 1e-12))


def mtbf_required(t_hours: float, cl: float) -> float:
    """Требуемая наработка на отказ MTBF ≥ 2T / χ²(CL; 2), χ² = −2·ln(1 − CL)."""
    t_hours = float(t_hours)
    cl = float(cl)
    if t_hours <= 0:
        return 0.0
    if cl <= 0:
        raise Stage9Error(["Уровень доверия CL должен быть больше 0"])
    if cl >= 1:
        raise Stage9Error(["Уровень доверия CL должен быть меньше 1"])
    chi2 = -2.0 * math.log(1.0 - cl)
    return _round(2.0 * t_hours / chi2)


def _modifier_name(item: Any) -> str:
    if isinstance(item, str):
        return item.strip()
    if isinstance(item, dict):
        for key in ("name", "code", "key", "title"):
            value = item.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return ""


def _modifier_names(family: Any) -> list[str]:
    raw = _get(family, "modifiers", []) or []
    if not isinstance(raw, list):
        return []
    names: list[str] = []
    for item in raw:
        name = _modifier_name(item)
        if name and name not in names:
            names.append(name)
    return names


def _family_checked(family: Any, check_points: list[Any], protocols: list[Any]) -> bool:
    family_id = _get(family, "id")
    code = clean_text(_get(family, "code", ""))
    name = clean_text(_get(family, "name", ""))
    tokens = [token for token in (code, name) if token]
    for point in check_points:
        if family_id is not None and _get(point, "family_id") == family_id:
            if _get(point, "result") in CHECKED_CELL_STATUSES:
                return True
        point_ref = clean_text(_get(point, "boundary_ref", ""))
        if point_ref and any(token == point_ref for token in tokens):
            if _get(point, "result") in CHECKED_CELL_STATUSES:
                return True
    for protocol in protocols:
        if _get(protocol, "result") not in CHECKED_CELL_STATUSES:
            continue
        scenario = clean_text(_get(protocol, "scenario", ""))
        boundary_ref = clean_text(_get(protocol, "boundary_ref", ""))
        haystack = f"{scenario} {boundary_ref}".lower()
        if any(token.lower() in haystack for token in tokens if len(token) >= 2):
            return True
    return False


def compute_coverage(
    families: list[Any],
    check_points: list[Any],
    protocols: list[Any],
    operational_checks: list[Any],
    settings: dict[str, Any] | None,
) -> dict[str, Any]:
    """Расчёт покрытия cov₂, Covw, числа испытаний по границам и флагов достаточности."""
    settings = {**DEFAULT_STAGE9_SETTINGS, **(settings or {})}
    nmin = int(settings.get("nmin") or DEFAULT_STAGE9_SETTINGS["nmin"])
    cov_target = float(settings.get("cov_target") if settings.get("cov_target") is not None else 0.9)
    cl = float(settings.get("cl") if settings.get("cl") is not None else 0.95)
    p_fail = float(settings.get("p_fail") if settings.get("p_fail") is not None else 0.001)
    t_hours = settings.get("t_hours")
    n_required = required_failure_free_tests(cl, p_fail)
    mtbf_hours = (
        mtbf_required(float(t_hours), cl) if t_hours not in (None, "") and float(t_hours) > 0 else None
    )

    # Комбинаторное покрытие пар модификаторов.
    applicable: dict[tuple[str, str], list[Any]] = {}
    for family in families:
        names = _modifier_names(family)
        for index, first in enumerate(names):
            for second in names[index + 1 :]:
                pair = tuple(sorted((first, second)))
                applicable.setdefault(pair, []).append(family)
    checked: set[tuple[str, str]] = set()
    if applicable:
        for pair, owners in applicable.items():
            if any(_family_checked(owner, check_points, protocols) for owner in owners):
                checked.add(pair)
        cov2 = len(checked) / len(applicable)
    else:
        cov2 = 0.0 if not families else 1.0
    cov2 = _round(cov2)
    cov2_ok = cov2 >= 1.0 - EPS

    # Покрытие по экспозиции.
    covw = 0.0
    uncovered: list[dict[str, Any]] = []
    for check in operational_checks:
        wc = float(_get(check, "wc", 0.0) or 0.0)
        nc = int(_get(check, "nc", 0) or 0)
        if nc >= nmin:
            covw += wc
        else:
            uncovered.append(
                {
                    "condition_cell": clean_text(_get(check, "condition_cell", "")),
                    "wc": wc,
                    "nc": nc,
                    "targeted_plan": clean_text(_get(check, "targeted_plan", "")),
                }
            )
    covw = _round(covw)
    covw_ok = covw >= cov_target - EPS
    has_plan = bool(uncovered) and all(
        bool(item["targeted_plan"]) for item in uncovered
    )
    if not uncovered:
        has_plan = False
    covw_or_plan_ok = covw_ok or has_plan

    # Испытания по границам.
    by_boundary: dict[str, dict[str, Any]] = {}

    def boundary_bucket(ref: str) -> dict[str, Any]:
        if ref not in by_boundary:
            by_boundary[ref] = {
                "boundary_ref": ref,
                "groups": set(),
                "has_dynamic": False,
                "runs": 0,
                "protocols": 0,
                "model_confirmed": False,
            }
        return by_boundary[ref]

    for point in check_points:
        ref = clean_text(_get(point, "boundary_ref", "")) or "–"
        bucket = boundary_bucket(ref)
        group = _get(point, "group")
        if group:
            bucket["groups"].add(group)
        rate = _get(point, "dynamic_rate")
        if rate is not None:
            bucket["has_dynamic"] = True
        bucket["runs"] += int(_get(point, "runs", 0) or 0)
    for protocol in protocols:
        ref = clean_text(_get(protocol, "boundary_ref", "")) or clean_text(
            _get(protocol, "scenario", "")
        )
        if not ref:
            continue
        bucket = boundary_bucket(ref)
        bucket["protocols"] += 1
        metrics = _get(protocol, "quality_metrics") or {}
        if isinstance(metrics, dict) and metrics.get("model_confirmed"):
            if _get(protocol, "result") in CHECKED_CELL_STATUSES:
                bucket["model_confirmed"] = True

    boundaries: list[dict[str, Any]] = []
    for ref in sorted(by_boundary):
        bucket = by_boundary[ref]
        runs = bucket["runs"] + bucket["protocols"]
        sufficient = runs >= n_required or bucket["model_confirmed"]
        boundaries.append(
            {
                "boundary_ref": ref,
                "groups": sorted(bucket["groups"], key=lambda item: GROUP_ORDER.get(item, 9)),
                "has_dynamic": bucket["has_dynamic"],
                "runs": runs,
                "protocols": bucket["protocols"],
                "required": n_required,
                "model_confirmed": bucket["model_confirmed"],
                "sufficient": sufficient,
            }
        )
    boundaries_ok = all(item["sufficient"] for item in boundaries)
    sufficient_all = cov2_ok and covw_or_plan_ok and boundaries_ok

    return {
        "cov2": cov2,
        "covw": covw,
        "cov_target": cov_target,
        "cov2_ok": cov2_ok,
        "covw_ok": covw_ok,
        "has_plan": has_plan,
        "covw_or_plan_ok": covw_or_plan_ok,
        "nmin": nmin,
        "n_required": n_required,
        "cl": cl,
        "p_fail": p_fail,
        "mtbf_required_hours": mtbf_hours,
        "applicable_pairs": [" × ".join(pair) for pair in sorted(applicable)],
        "checked_pairs": [" × ".join(pair) for pair in sorted(checked)],
        "uncovered_cells": sorted(uncovered, key=lambda item: -item["wc"]),
        "boundaries": boundaries,
        "boundaries_ok": boundaries_ok,
        "sufficient": sufficient_all,
    }


def compute_convergence(iteration_rows: list[Any]) -> dict[str, Any]:
    """Сходимость итераций: Δk = 0 и Punseen = f1 / N ≤ P*u."""
    if not iteration_rows:
        return {
            "delta_k": 0,
            "f1": 0,
            "N": 0,
            "p_unseen": 1.0,
            "p_unseen_max": DEFAULT_STAGE9_SETTINGS["p_unseen_max"],
            "converged": False,
            "unseen_situations": 0,
            "iterations": 0,
            "latest_iteration": None,
        }
    normalized: list[dict[str, Any]] = []
    for index, row in enumerate(iteration_rows, start=1):
        iteration = _get(row, "iteration", index)
        delta = _get(row, "delta_k", _get(row, "delta", _get(row, "changes", 0)))
        observations = _get(
            row,
            "N",
            _get(
                row,
                "observations_total",
                _get(row, "total_observations", _get(row, "observations")),
            ),
        )
        new_scenarios = _get(row, "Nk", _get(row, "new_scenarios", _get(row, "n_k", 0)))
        f1 = _get(row, "f1", _get(row, "f1_classes", 0))
        p_max = _get(row, "p_unseen_max", _get(row, "p_u_max", DEFAULT_STAGE9_SETTINGS["p_unseen_max"]))
        unseen = _get(
            row,
            "unseen_situations",
            _get(row, "unexplained", _get(row, "unseen", 0)),
        )
        normalized.append(
            {
                "iteration": int(iteration) if iteration is not None else index,
                "delta_k": int(delta or 0),
                "N": int(observations) if observations is not None else None,
                "Nk": int(new_scenarios or 0),
                "f1": int(f1 or 0),
                "p_unseen_max": float(p_max) if p_max is not None else 0.001,
                "unseen_situations": int(unseen or 0),
            }
        )
    normalized.sort(key=lambda item: item["iteration"])
    latest = normalized[-1]
    total_n = latest["N"]
    if total_n is None:
        total_n = sum(item["Nk"] for item in normalized)
    delta_k = latest["delta_k"]
    f1 = latest["f1"]
    p_unseen = (f1 / total_n) if total_n > 0 else 1.0
    p_unseen = _round(p_unseen, 6)
    converged = (
        delta_k == 0
        and p_unseen <= latest["p_unseen_max"] + EPS
        and latest["unseen_situations"] <= 0
        and total_n > 0
    )
    return {
        "delta_k": delta_k,
        "f1": f1,
        "N": total_n,
        "p_unseen": p_unseen,
        "p_unseen_max": latest["p_unseen_max"],
        "converged": converged,
        "unseen_situations": latest["unseen_situations"],
        "iterations": len(normalized),
        "latest_iteration": latest["iteration"],
    }


# ---------------------------------------------------------------------------
# Сериализация
# ---------------------------------------------------------------------------


def family_to_dict(family: ScenarioFamily) -> dict[str, Any]:
    return {
        "id": family.id,
        "project_id": family.project_id,
        "code": family.code,
        "name": family.name,
        "base_situation": family.base_situation,
        "competence": family.competence,
        "modifiers": family.modifiers if isinstance(family.modifiers, list) else [],
        "mode": family.mode,
        "phase_code": family.phase_code,
        "system_state": family.system_state,
        "scenario_count": family.scenario_count,
        "cell_status": family.cell_status if isinstance(family.cell_status, dict) else {},
        "notes": family.notes,
        "updated_at": _iso(family.updated_at),
    }


def point_to_dict(point: BoundaryCheckPoint) -> dict[str, Any]:
    return {
        "id": point.id,
        "project_id": point.project_id,
        "family_id": point.family_id,
        "boundary_ref": point.boundary_ref,
        "boundary_class": point.boundary_class,
        "theta": point.theta,
        "beta": point.beta,
        "sigma": point.sigma,
        "group": point.group,
        "group_label": GROUP_LABELS.get(point.group, point.group),
        "attribute_value": point.attribute_value,
        "expected_reaction": point.expected_reaction,
        "dynamic_rate": point.dynamic_rate,
        "runs": point.runs,
        "result": point.result,
        "result_label": RESULT_LABELS.get(point.result or "", ""),
        "notes": point.notes,
    }


def plan_item_to_dict(item: TestPlanItem) -> dict[str, Any]:
    return {
        "id": item.id,
        "project_id": item.project_id,
        "family_or_point": item.family_or_point,
        "level": item.level,
        "level_label": LEVEL_LABELS.get(item.level, item.level),
        "test_environment": item.test_environment,
        "models_calibration": item.models_calibration,
        "tests_count": item.tests_count,
        "due_date": _iso(item.due_date),
        "responsible": item.responsible,
        "notes": item.notes,
    }


def protocol_to_dict(protocol: TestProtocol) -> dict[str, Any]:
    return {
        "id": protocol.id,
        "project_id": protocol.project_id,
        "scenario": protocol.scenario,
        "level": protocol.level,
        "level_label": LEVEL_LABELS.get(protocol.level, protocol.level),
        "zone": protocol.zone,
        "zone_label": GROUP_LABELS.get(protocol.zone, protocol.zone),
        "success_criterion": protocol.success_criterion,
        "result": protocol.result,
        "result_label": RESULT_LABELS.get(protocol.result, protocol.result),
        "failure_factor": protocol.failure_factor,
        "quality_metrics": protocol.quality_metrics if isinstance(protocol.quality_metrics, dict) else {},
        "system_version": protocol.system_version,
        "spec_version": protocol.spec_version,
        "statement_code": protocol.statement_code,
        "boundary_ref": protocol.boundary_ref,
        "notes": protocol.notes,
        "created_at": _iso(protocol.created_at),
    }


def change_log_to_dict(entry: ChangeLogEntry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "project_id": entry.project_id,
        "iteration": entry.iteration,
        "cause": entry.cause,
        "cause_label": CAUSE_LABELS.get(entry.cause, entry.cause),
        "change_description": entry.change_description,
        "scenarios": entry.scenarios if isinstance(entry.scenarios, list) else [],
        "return_stage": entry.return_stage,
        "new_version": entry.new_version,
        "entry_date": _iso(entry.entry_date),
        "notes": entry.notes,
    }


def operational_check_to_dict(check: OperationalDataCheck) -> dict[str, Any]:
    return {
        "id": check.id,
        "project_id": check.project_id,
        "condition_cell": check.condition_cell,
        "wc": check.wc,
        "nc": check.nc,
        "trips_in_data": check.trips_in_data,
        "nc_ge_nmin": check.nc_ge_nmin,
        "required_tests": check.required_tests,
        "targeted_plan": check.targeted_plan,
        "notes": check.notes,
        "updated_at": _iso(check.updated_at),
    }


def coverage_to_dict(record: CoverageAssessment) -> dict[str, Any]:
    cov2_ok = record.cov2 >= 1.0 - EPS
    covw_ok = record.covw >= record.cov_target - EPS
    return {
        "id": record.id,
        "project_id": record.project_id,
        "specification_version": record.specification_version,
        "cov2": record.cov2,
        "covw": record.covw,
        "cov_target": record.cov_target,
        "cov2_ok": cov2_ok,
        "covw_ok": covw_ok,
        "n_required": record.n_required,
        "cl": record.cl,
        "p_fail": record.p_fail,
        "mtbf_required_hours": record.mtbf_required_hours,
        "observations_total": record.observations_total,
        "delta_k": record.delta_k,
        "f1": record.f1,
        "p_unseen": record.p_unseen,
        "p_unseen_max": record.p_unseen_max,
        "converged": record.converged,
        "sufficient": cov2_ok and covw_ok and record.converged,
        "computed_at": _iso(record.computed_at),
    }


# ---------------------------------------------------------------------------
# Выборки и валидация
# ---------------------------------------------------------------------------


def _project_query(db: Session, model: Any, project_id: int) -> list[Any]:
    return db.query(model).filter(model.project_id == project_id).order_by(model.id).all()


def list_families(db: Session, project_id: int) -> list[ScenarioFamily]:
    return _project_query(db, ScenarioFamily, project_id)


def list_check_points(db: Session, project_id: int) -> list[BoundaryCheckPoint]:
    return _project_query(db, BoundaryCheckPoint, project_id)


def list_plan_items(db: Session, project_id: int) -> list[TestPlanItem]:
    return _project_query(db, TestPlanItem, project_id)


def list_protocols(db: Session, project_id: int) -> list[TestProtocol]:
    return (
        db.query(TestProtocol)
        .filter(TestProtocol.project_id == project_id)
        .order_by(TestProtocol.id)
        .all()
    )


def list_change_log(db: Session, project_id: int) -> list[ChangeLogEntry]:
    return _project_query(db, ChangeLogEntry, project_id)


def list_operational_checks(db: Session, project_id: int) -> list[OperationalDataCheck]:
    return _project_query(db, OperationalDataCheck, project_id)


def list_coverage_assessments(db: Session, project_id: int) -> list[CoverageAssessment]:
    return (
        db.query(CoverageAssessment)
        .filter(CoverageAssessment.project_id == project_id)
        .order_by(CoverageAssessment.id)
        .all()
    )


def latest_coverage_assessment(db: Session, project_id: int) -> CoverageAssessment | None:
    return (
        db.query(CoverageAssessment)
        .filter(CoverageAssessment.project_id == project_id)
        .order_by(CoverageAssessment.id.desc())
        .first()
    )


def next_family_code(db: Session, project_id: int) -> str:
    numbers: list[int] = []
    for family in list_families(db, project_id):
        text = clean_text(family.code)
        if text.upper().startswith("СЦ-"):
            try:
                numbers.append(int(text[3:]))
            except ValueError:
                continue
    number = max(numbers, default=0) + 1
    return f"СЦ-{number:02d}"


def _normalize_modifiers(raw: Any) -> list[Any]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise Stage9Error(["Модификаторы должны быть списком"])
    result: list[Any] = []
    for index, item in enumerate(raw, start=1):
        if isinstance(item, str):
            text = item.strip()
            if not text:
                raise Stage9Error([f"Модификатор {index} не может быть пустым"])
            result.append(text)
            continue
        if isinstance(item, dict):
            name = _modifier_name(item)
            if not name:
                raise Stage9Error([f"Модификатор {index}: не задано имя или код"])
            result.append(dict(item))
            continue
        raise Stage9Error([f"Модификатор {index} должен быть строкой или объектом"])
    return result


def _validate_status(value: Any, where: str) -> str:
    status = clean_text(value)
    if not status:
        return ""
    if status not in CELL_STATUSES:
        raise Stage9Error(
            [f"{where}: недопустимый статус клетки «{status}». Допустимы: {', '.join(CELL_STATUSES)}"]
        )
    return status


def _normalize_cell_status(raw: Any) -> dict[str, dict[str, str]]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise Stage9Error(["Матрица статусов клеток должна быть объектом"])
    matrix: dict[str, dict[str, str]] = {}
    for row_key, row_value in raw.items():
        base = clean_text(row_key)
        if not base:
            raise Stage9Error(["Строка матрицы статусов не может быть пустой"])
        if not isinstance(row_value, dict):
            raise Stage9Error([f"Строка матрицы «{base}» должна быть объектом «модификатор → статус»"])
        cells: dict[str, str] = {}
        for column_key, status in row_value.items():
            modifier = clean_text(column_key)
            if not modifier:
                raise Stage9Error([f"Строка матрицы «{base}»: пустой модификатор"])
            cells[modifier] = _validate_status(status, f"Клетка «{base} × {modifier}»")
        matrix[base] = cells
    return matrix


def validate_family_payload(
    data: dict[str, Any], existing: ScenarioFamily | None = None
) -> dict[str, Any]:
    merged = {
        "code": existing.code if existing is not None else data.get("code", ""),
        "name": existing.name if existing is not None else data.get("name", ""),
        "base_situation": existing.base_situation if existing is not None else data.get("base_situation", ""),
        "competence": existing.competence if existing is not None else data.get("competence", ""),
        "modifiers": existing.modifiers if existing is not None else data.get("modifiers", []),
        "mode": existing.mode if existing is not None else data.get("mode", ""),
        "phase_code": existing.phase_code if existing is not None else data.get("phase_code", ""),
        "system_state": existing.system_state if existing is not None else data.get("system_state", "healthy"),
        "scenario_count": existing.scenario_count if existing is not None else data.get("scenario_count", 0),
        "cell_status": existing.cell_status if existing is not None else data.get("cell_status", {}),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in (
        "code",
        "name",
        "base_situation",
        "competence",
        "mode",
        "phase_code",
        "system_state",
        "notes",
    ):
        if key in data:
            merged[key] = data[key]
    for key in ("modifiers", "scenario_count", "cell_status"):
        if key in data:
            merged[key] = data[key]
    name = clean_text(merged["name"])
    base_situation = clean_text(merged["base_situation"])
    competence = clean_text(merged["competence"])
    mode = clean_text(merged["mode"])
    if mode and mode not in MODES:
        raise Stage9Error([f"Режим управления «{mode}» недопустим. Допустимы: ОА, КУ, НУ"])
    if not name and not base_situation:
        raise Stage9Error(["Укажите название семейства или базовую ситуацию"])
    if not competence:
        raise Stage9Error(["Укажите поведенческую компетенцию семейства"])
    scenario_count = _parse_int(merged["scenario_count"] or 0, "scenario_count", minimum=0)
    return {
        "code": clean_text(merged["code"]),
        "name": name,
        "base_situation": base_situation,
        "competence": competence,
        "modifiers": _normalize_modifiers(merged["modifiers"]),
        "mode": mode,
        "phase_code": clean_text(merged["phase_code"]),
        "system_state": clean_text(merged["system_state"]) or "healthy",
        "scenario_count": scenario_count,
        "cell_status": _normalize_cell_status(merged["cell_status"]),
        "notes": clean_text(merged["notes"]),
    }


def create_family(db: Session, project: Project, data: dict[str, Any]) -> ScenarioFamily:
    fields = validate_family_payload(data)
    code = fields["code"] or next_family_code(db, project.id)
    if any(item.code == code for item in list_families(db, project.id)):
        raise Stage9Error([f"Семейство с кодом {code} уже существует"])
    fields["code"] = code
    family = ScenarioFamily(project_id=project.id, **fields)
    db.add(family)
    db.flush()
    return family


def update_family(
    db: Session, project: Project, family: ScenarioFamily, data: dict[str, Any]
) -> ScenarioFamily:
    fields = validate_family_payload(data, existing=family)
    code = fields["code"] or family.code
    if any(item.code == code and item.id != family.id for item in list_families(db, project.id)):
        raise Stage9Error([f"Семейство с кодом {code} уже существует"])
    fields["code"] = code
    for key, value in fields.items():
        setattr(family, key, value)
    family.updated_at = utcnow()
    db.flush()
    return family


def update_family_cells(
    db: Session, family: ScenarioFamily, cells: Any
) -> ScenarioFamily:
    if not isinstance(cells, dict):
        raise Stage9Error(["Поле cells должно быть объектом «базовая ситуация → модификатор → статус»"])
    normalized = _normalize_cell_status(cells)
    current = dict(family.cell_status) if isinstance(family.cell_status, dict) else {}
    for base, row in normalized.items():
        existing_row = current.get(base) if isinstance(current.get(base), dict) else {}
        current[base] = {**existing_row, **row}
    family.cell_status = current
    family.updated_at = utcnow()
    db.flush()
    return family


def validate_point_payload(
    data: dict[str, Any], existing: BoundaryCheckPoint | None = None
) -> dict[str, Any]:
    merged = {
        "family_id": existing.family_id if existing is not None else data.get("family_id"),
        "boundary_ref": existing.boundary_ref if existing is not None else data.get("boundary_ref", ""),
        "boundary_class": existing.boundary_class if existing is not None else data.get("boundary_class", ""),
        "theta": existing.theta if existing is not None else data.get("theta", 0.0),
        "beta": existing.beta if existing is not None else data.get("beta", 0.0),
        "sigma": existing.sigma if existing is not None else data.get("sigma", 0.0),
        "group": existing.group if existing is not None else data.get("group", ""),
        "attribute_value": existing.attribute_value
        if existing is not None
        else data.get("attribute_value", 0.0),
        "expected_reaction": existing.expected_reaction
        if existing is not None
        else data.get("expected_reaction", ""),
        "dynamic_rate": existing.dynamic_rate if existing is not None else data.get("dynamic_rate"),
        "runs": existing.runs if existing is not None else data.get("runs", 100),
        "result": existing.result if existing is not None else data.get("result"),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in merged:
        if key in data:
            merged[key] = data[key]
    boundary_ref = clean_text(merged["boundary_ref"])
    if not boundary_ref:
        raise Stage9Error(["Укажите границу boundary_ref"])
    group = clean_text(merged["group"])
    if group not in GROUPS:
        raise Stage9Error(["Группа точки должна быть одной из: inside, buffer, outside"])
    result = merged["result"]
    if result is not None and result != "" and result not in RESULTS:
        raise Stage9Error(["Результат точки должен быть одним из: passed, failed, partial"])
    runs = _parse_int(merged["runs"] if merged["runs"] not in (None, "") else 100, "runs", minimum=1)
    family_id = merged["family_id"]
    if family_id in ("", 0):
        family_id = None
    elif family_id is not None:
        family_id = _parse_int(family_id, "family_id", minimum=1)
    return {
        "family_id": family_id,
        "boundary_ref": boundary_ref,
        "boundary_class": clean_text(merged["boundary_class"]),
        "theta": _parse_float(merged["theta"], "theta"),
        "beta": _parse_float(merged["beta"], "beta"),
        "sigma": _parse_float(merged["sigma"], "sigma"),
        "group": group,
        "attribute_value": _parse_float(merged["attribute_value"], "attribute_value"),
        "expected_reaction": clean_text(merged["expected_reaction"]),
        "dynamic_rate": None
        if merged["dynamic_rate"] in (None, "")
        else _parse_float(merged["dynamic_rate"], "dynamic_rate"),
        "runs": runs,
        "result": result or None,
        "notes": clean_text(merged["notes"]),
    }


def generate_points(
    db: Session, project: Project, data: dict[str, Any]
) -> list[BoundaryCheckPoint]:
    boundary_ref = clean_text(data.get("boundary_ref"))
    if not boundary_ref:
        raise Stage9Error(["Укажите границу boundary_ref для генерации точек"])
    operator = clean_text(data.get("operator"))
    theta = _parse_float(data.get("theta"), "theta")
    beta = _parse_float(data.get("beta"), "beta")
    sigma = _parse_float(data.get("sigma"), "sigma")
    if beta < 0 or sigma < 0:
        raise Stage9Error(["Буфер β и ошибка σ должны быть неотрицательными"])
    settings = project_stage9_settings(db, project)
    runs = data.get("runs")
    runs_value = (
        settings["runs_per_point"] if runs in (None, "") else _parse_int(runs, "runs", minimum=1)
    )
    family_id = data.get("family_id")
    if family_id in ("", 0):
        family_id = None
    elif family_id is not None:
        family_id = _parse_int(family_id, "family_id", minimum=1)
    points = generate_boundary_points(theta, beta, sigma, operator)
    created: list[BoundaryCheckPoint] = []
    for item in points:
        point = BoundaryCheckPoint(
            project_id=project.id,
            family_id=family_id,
            boundary_ref=boundary_ref,
            boundary_class=clean_text(data.get("boundary_class")),
            theta=theta,
            beta=beta,
            sigma=sigma,
            group=item["group"],
            attribute_value=item["value"],
            expected_reaction=clean_text(data.get("expected_reaction")),
            dynamic_rate=None
            if data.get("dynamic_rate") in (None, "")
            else _parse_float(data.get("dynamic_rate"), "dynamic_rate"),
            runs=runs_value,
            result=None,
            notes=clean_text(data.get("notes")),
        )
        db.add(point)
        created.append(point)
    db.flush()
    return created


def create_point(db: Session, project: Project, data: dict[str, Any]) -> BoundaryCheckPoint:
    fields = validate_point_payload(data)
    point = BoundaryCheckPoint(project_id=project.id, **fields)
    db.add(point)
    db.flush()
    return point


def update_point(
    db: Session, point: BoundaryCheckPoint, data: dict[str, Any]
) -> BoundaryCheckPoint:
    fields = validate_point_payload(data, existing=point)
    for key, value in fields.items():
        setattr(point, key, value)
    db.flush()
    return point


def validate_plan_item_payload(
    data: dict[str, Any], existing: TestPlanItem | None = None
) -> dict[str, Any]:
    merged = {
        "family_or_point": existing.family_or_point if existing is not None else data.get("family_or_point", ""),
        "level": existing.level if existing is not None else data.get("level", ""),
        "test_environment": existing.test_environment if existing is not None else data.get("test_environment", ""),
        "models_calibration": existing.models_calibration
        if existing is not None
        else data.get("models_calibration", ""),
        "tests_count": existing.tests_count if existing is not None else data.get("tests_count", 0),
        "due_date": existing.due_date if existing is not None else data.get("due_date"),
        "responsible": existing.responsible if existing is not None else data.get("responsible", ""),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in merged:
        if key in data:
            merged[key] = data[key]
    family_or_point = clean_text(merged["family_or_point"])
    if not family_or_point:
        raise Stage9Error(["Укажите семейство или точку для плана испытаний"])
    level = clean_text(merged["level"])
    if level not in LEVELS:
        raise Stage9Error([f"Ступень испытаний «{level}» недопустима"])
    return {
        "family_or_point": family_or_point,
        "level": level,
        "test_environment": clean_text(merged["test_environment"]),
        "models_calibration": clean_text(merged["models_calibration"]),
        "tests_count": _parse_int(merged["tests_count"] or 0, "tests_count", minimum=0),
        "due_date": _parse_date(merged["due_date"], "due_date"),
        "responsible": clean_text(merged["responsible"]),
        "notes": clean_text(merged["notes"]),
    }


def create_plan_item(db: Session, project: Project, data: dict[str, Any]) -> TestPlanItem:
    fields = validate_plan_item_payload(data)
    item = TestPlanItem(project_id=project.id, **fields)
    db.add(item)
    db.flush()
    return item


def update_plan_item(
    db: Session, item: TestPlanItem, data: dict[str, Any]
) -> TestPlanItem:
    fields = validate_plan_item_payload(data, existing=item)
    for key, value in fields.items():
        setattr(item, key, value)
    db.flush()
    return item


def validate_protocol_payload(
    data: dict[str, Any], existing: TestProtocol | None = None
) -> dict[str, Any]:
    merged = {
        "scenario": existing.scenario if existing is not None else data.get("scenario", ""),
        "level": existing.level if existing is not None else data.get("level", ""),
        "zone": existing.zone if existing is not None else data.get("zone", ""),
        "success_criterion": existing.success_criterion if existing is not None else data.get("success_criterion", ""),
        "result": existing.result if existing is not None else data.get("result", ""),
        "failure_factor": existing.failure_factor if existing is not None else data.get("failure_factor", ""),
        "quality_metrics": existing.quality_metrics if existing is not None else data.get("quality_metrics", {}),
        "system_version": existing.system_version if existing is not None else data.get("system_version", ""),
        "spec_version": existing.spec_version if existing is not None else data.get("spec_version", ""),
        "statement_code": existing.statement_code if existing is not None else data.get("statement_code"),
        "boundary_ref": existing.boundary_ref if existing is not None else data.get("boundary_ref"),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in merged:
        if key in data:
            merged[key] = data[key]
    scenario = clean_text(merged["scenario"])
    if not scenario:
        raise Stage9Error(["Укажите сценарий испытания"])
    level = clean_text(merged["level"])
    if level not in LEVELS:
        raise Stage9Error([f"Ступень испытаний «{level}» недопустима"])
    zone = clean_text(merged["zone"])
    if zone not in GROUPS:
        raise Stage9Error(["Зона должна быть одной из: inside, buffer, outside"])
    result = clean_text(merged["result"])
    if result not in RESULTS:
        raise Stage9Error(["Результат испытания должен быть одним из: passed, failed, partial"])
    failure_factor = clean_text(merged["failure_factor"])
    if result == "failed" and not failure_factor:
        raise Stage9Error(["Для неуспешного сценария укажите определяющий фактор отказа"])
    quality_metrics = merged["quality_metrics"]
    if quality_metrics is None:
        quality_metrics = {}
    if not isinstance(quality_metrics, dict):
        raise Stage9Error(["Показатели качества управления должны быть объектом"])
    statement_code = clean_text(merged["statement_code"])
    boundary_ref = clean_text(merged["boundary_ref"])
    return {
        "scenario": scenario,
        "level": level,
        "zone": zone,
        "success_criterion": clean_text(merged["success_criterion"]),
        "result": result,
        "failure_factor": failure_factor,
        "quality_metrics": quality_metrics,
        "system_version": clean_text(merged["system_version"]),
        "spec_version": clean_text(merged["spec_version"]),
        "statement_code": statement_code or None,
        "boundary_ref": boundary_ref or None,
        "notes": clean_text(merged["notes"]),
    }


def create_protocol(db: Session, project: Project, data: dict[str, Any]) -> TestProtocol:
    fields = validate_protocol_payload(data)
    protocol = TestProtocol(project_id=project.id, **fields)
    db.add(protocol)
    db.flush()
    return protocol


def update_protocol(
    db: Session, protocol: TestProtocol, data: dict[str, Any]
) -> TestProtocol:
    fields = validate_protocol_payload(data, existing=protocol)
    for key, value in fields.items():
        setattr(protocol, key, value)
    db.flush()
    return protocol


def validate_change_log_payload(
    data: dict[str, Any], existing: ChangeLogEntry | None = None
) -> dict[str, Any]:
    merged = {
        "iteration": existing.iteration if existing is not None else data.get("iteration", 1),
        "cause": existing.cause if existing is not None else data.get("cause", ""),
        "change_description": existing.change_description
        if existing is not None
        else data.get("change_description", ""),
        "scenarios": existing.scenarios if existing is not None else data.get("scenarios", []),
        "return_stage": existing.return_stage if existing is not None else data.get("return_stage", ""),
        "new_version": existing.new_version if existing is not None else data.get("new_version", ""),
        "entry_date": existing.entry_date if existing is not None else data.get("entry_date"),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in merged:
        if key in data:
            merged[key] = data[key]
    iteration = _parse_int(merged["iteration"] or 1, "iteration", minimum=1)
    cause = clean_text(merged["cause"])
    if cause not in CAUSES:
        raise Stage9Error([f"Причина изменения «{cause}» недопустима"])
    description = clean_text(merged["change_description"])
    if not description:
        raise Stage9Error(["Опишите изменение"])
    scenarios = merged["scenarios"]
    if scenarios is None:
        scenarios = []
    if not isinstance(scenarios, list):
        raise Stage9Error(["Поле scenarios должно быть списком"])
    normalized_scenarios = [
        item.strip() if isinstance(item, str) else item
        for item in scenarios
        if (isinstance(item, str) and item.strip()) or isinstance(item, dict)
    ]
    return_stage = clean_text(str(merged["return_stage"])) if merged["return_stage"] not in (None, "") else ""
    if cause == "classification_gap" and return_stage not in ("1", "этап 1"):
        raise Stage9Error(["Неописуемая ситуация передаётся на этап 1: укажите return_stage = 1"])
    return {
        "iteration": iteration,
        "cause": cause,
        "change_description": description,
        "scenarios": normalized_scenarios,
        "return_stage": return_stage,
        "new_version": clean_text(merged["new_version"]),
        "entry_date": _parse_date(merged["entry_date"], "entry_date"),
        "notes": clean_text(merged["notes"]),
    }


def create_change_log_entry(
    db: Session, project: Project, data: dict[str, Any]
) -> ChangeLogEntry:
    fields = validate_change_log_payload(data)
    entry = ChangeLogEntry(project_id=project.id, **fields)
    db.add(entry)
    db.flush()
    return entry


def update_change_log_entry(
    db: Session, entry: ChangeLogEntry, data: dict[str, Any]
) -> ChangeLogEntry:
    fields = validate_change_log_payload(data, existing=entry)
    for key, value in fields.items():
        setattr(entry, key, value)
    db.flush()
    return entry


def validate_operational_check_payload(
    data: dict[str, Any], settings: dict[str, Any], existing: OperationalDataCheck | None = None
) -> dict[str, Any]:
    merged = {
        "condition_cell": existing.condition_cell if existing is not None else data.get("condition_cell", ""),
        "wc": existing.wc if existing is not None else data.get("wc", 0.0),
        "nc": existing.nc if existing is not None else data.get("nc", 0),
        "trips_in_data": existing.trips_in_data if existing is not None else data.get("trips_in_data", 0),
        "required_tests": existing.required_tests if existing is not None else data.get("required_tests"),
        "targeted_plan": existing.targeted_plan if existing is not None else data.get("targeted_plan", ""),
        "notes": existing.notes if existing is not None else data.get("notes", ""),
    }
    for key in merged:
        if key in data:
            merged[key] = data[key]
    cell = clean_text(merged["condition_cell"])
    if not cell:
        raise Stage9Error(["Укажите ячейку условий"])
    wc = _parse_float(merged["wc"] if merged["wc"] not in (None, "") else 0.0, "wc", minimum=0.0)
    nc = _parse_int(merged["nc"] if merged["nc"] not in (None, "") else 0, "nc", minimum=0)
    trips = _parse_int(
        merged["trips_in_data"] if merged["trips_in_data"] not in (None, "") else 0,
        "trips_in_data",
        minimum=0,
    )
    nmin = int(settings["nmin"])
    required = merged["required_tests"]
    if required in (None, ""):
        required_tests = max(0, nmin - nc)
    else:
        required_tests = _parse_int(required, "required_tests", minimum=0)
    return {
        "condition_cell": cell,
        "wc": wc,
        "nc": nc,
        "trips_in_data": trips,
        "nc_ge_nmin": nc >= nmin,
        "required_tests": required_tests,
        "targeted_plan": clean_text(merged["targeted_plan"]),
        "notes": clean_text(merged["notes"]),
    }


def create_operational_check(
    db: Session, project: Project, data: dict[str, Any]
) -> OperationalDataCheck:
    settings = project_stage9_settings(db, project)
    fields = validate_operational_check_payload(data, settings)
    record = OperationalDataCheck(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_operational_check(
    db: Session, project: Project, record: OperationalDataCheck, data: dict[str, Any]
) -> OperationalDataCheck:
    settings = project_stage9_settings(db, project)
    fields = validate_operational_check_payload(data, settings, existing=record)
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    db.flush()
    return record


def operational_gaps(db: Session, project: Project) -> list[dict[str, Any]]:
    settings = project_stage9_settings(db, project)
    nmin = int(settings["nmin"])
    rows = [
        operational_check_to_dict(check)
        for check in list_operational_checks(db, project.id)
        if check.nc < nmin
    ]
    rows.sort(key=lambda item: (-float(item["wc"]), item["condition_cell"]))
    for row in rows:
        row["required_tests"] = max(0, nmin - int(row["nc"]))
        row["nmin"] = nmin
    return rows


# ---------------------------------------------------------------------------
# Покрытие и сходимость
# ---------------------------------------------------------------------------


def _spec_version(db: Session, project_id: int) -> str:
    spec = (
        db.query(Specification)
        .filter(Specification.project_id == project_id)
        .order_by(Specification.id.desc())
        .first()
    )
    return spec.version if spec is not None else ""


def convergence_from_db(
    db: Session, project: Project, settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    settings = settings or project_stage9_settings(db, project)
    entries = list_change_log(db, project.id)
    checks = list_operational_checks(db, project.id)
    families = list_families(db, project.id)
    latest_iteration = max((entry.iteration for entry in entries), default=0)
    delta_k = sum(1 for entry in entries if entry.iteration == latest_iteration) if entries else 0
    observations = sum(int(family.scenario_count or 0) for family in families) + sum(
        int(check.trips_in_data or 0) if check.trips_in_data else int(check.nc or 0)
        for check in checks
    )
    f1 = sum(1 for check in checks if check.nc == 1)
    row = {
        "iteration": latest_iteration or 1,
        "delta_k": delta_k,
        "f1": f1,
        "N": observations,
        "p_unseen_max": settings["p_unseen_max"],
        "unseen_situations": 0,
    }
    return compute_convergence([row])


def compute_and_save_coverage(
    db: Session, project: Project, convergence_override: dict[str, Any] | None = None
) -> tuple[CoverageAssessment, dict[str, Any], dict[str, Any]]:
    settings = project_stage9_settings(db, project)
    families = list_families(db, project.id)
    points = list_check_points(db, project.id)
    protocols = list_protocols(db, project.id)
    checks = list_operational_checks(db, project.id)
    coverage = compute_coverage(families, points, protocols, checks, settings)
    convergence = convergence_override or convergence_from_db(db, project, settings)
    record = CoverageAssessment(
        project_id=project.id,
        specification_version=_spec_version(db, project.id),
        cov2=coverage["cov2"],
        covw=coverage["covw"],
        cov_target=coverage["cov_target"],
        n_required=coverage["n_required"],
        cl=coverage["cl"],
        p_fail=coverage["p_fail"],
        mtbf_required_hours=coverage["mtbf_required_hours"],
        observations_total=int(convergence.get("N") or 0),
        delta_k=int(convergence.get("delta_k") or 0),
        f1=int(convergence.get("f1") or 0),
        p_unseen=float(convergence.get("p_unseen") or 0.0),
        p_unseen_max=float(convergence.get("p_unseen_max") or settings["p_unseen_max"]),
        converged=bool(convergence.get("converged")),
        computed_at=utcnow(),
    )
    db.add(record)
    db.flush()
    return record, coverage, convergence


def save_convergence(
    db: Session, project: Project, convergence: dict[str, Any]
) -> CoverageAssessment:
    record = latest_coverage_assessment(db, project.id)
    if record is None:
        record, _, _ = compute_and_save_coverage(db, project, convergence_override=convergence)
        return record
    record.observations_total = int(convergence.get("N") or 0)
    record.delta_k = int(convergence.get("delta_k") or 0)
    record.f1 = int(convergence.get("f1") or 0)
    record.p_unseen = float(convergence.get("p_unseen") or 0.0)
    record.p_unseen_max = float(convergence.get("p_unseen_max") or DEFAULT_STAGE9_SETTINGS["p_unseen_max"])
    record.converged = bool(convergence.get("converged"))
    record.computed_at = utcnow()
    db.flush()
    return record


def protocol_stats(db: Session, project_id: int) -> dict[str, Any]:
    protocols = list_protocols(db, project_id)
    total = len(protocols)

    def bucket(rows: list[TestProtocol]) -> dict[str, Any]:
        count = len(rows)
        passed = sum(1 for item in rows if item.result == "passed")
        failed = sum(1 for item in rows if item.result == "failed")
        partial = sum(1 for item in rows if item.result == "partial")
        return {
            "total": count,
            "passed": passed,
            "failed": failed,
            "partial": partial,
            "success_rate": _round(passed / count) if count else 0.0,
        }

    return {
        "total": total,
        "passed": sum(1 for item in protocols if item.result == "passed"),
        "failed": sum(1 for item in protocols if item.result == "failed"),
        "partial": sum(1 for item in protocols if item.result == "partial"),
        "success_rate": _round(
            sum(1 for item in protocols if item.result == "passed") / total
        )
        if total
        else 0.0,
        "by_zone": {zone: bucket([item for item in protocols if item.zone == zone]) for zone in GROUPS},
        "by_level": {
            level: bucket([item for item in protocols if item.level == level]) for level in LEVELS
        },
    }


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


def _cell_status_value(value: Any) -> str:
    if isinstance(value, dict):
        return clean_text(value.get("status"))
    return clean_text(value)


def _required_boundaries(
    db: Session, project: Project, points: list[BoundaryCheckPoint]
) -> list[str]:
    refs: list[str] = []
    pairs = (
        db.query(BoundaryPair).filter(BoundaryPair.project_id == project.id).all()
    )
    pair_codes = {pair.id: pair.code for pair in pairs}
    entries = (
        db.query(BoundaryRegisterEntry)
        .filter(BoundaryRegisterEntry.pair_id.in_(pair_codes.keys()))
        .all()
        if pair_codes
        else []
    )
    for entry in entries:
        boundary_class = (entry.boundary_class or "").lower()
        if "жёстк" in boundary_class or "жестк" in boundary_class or boundary_class == "hard":
            pair_code = pair_codes.get(entry.pair_id) or f"pair:{entry.pair_id}"
            refs.append(pair_code)
            refs.append(f"{pair_code}/{entry.attribute_code}")
    attributes = (
        db.query(BoundaryAttribute)
        .filter(
            BoundaryAttribute.pair_id.in_(pair_codes.keys()),
            BoundaryAttribute.theta_oa.isnot(None),
        )
        .all()
        if pair_codes
        else []
    )
    for attribute in attributes:
        pair_code = pair_codes.get(attribute.pair_id) or f"pair:{attribute.pair_id}"
        refs.append(pair_code)
        refs.append(f"{pair_code}/{attribute.attribute_code}")
    unique = sorted({ref for ref in refs if ref})
    if unique:
        return unique
    return sorted({point.boundary_ref for point in points if point.boundary_ref})


def _point_matches(point_ref: str, required_ref: str) -> bool:
    if point_ref == required_ref:
        return True
    return point_ref.startswith(required_ref + "/") or required_ref.startswith(point_ref + "/")


def registered_ml_functions(db: Session, project_id: int) -> list[Parameter]:
    """Функции МО, зарегистрированные в параметрах классификаций проекта."""
    rows = (
        db.query(Parameter)
        .join(Classification, Parameter.classification_id == Classification.id)
        .filter(Classification.project_id == project_id)
        .all()
    )
    result: list[Parameter] = []
    for parameter in rows:
        measurement = parameter.measurement if isinstance(parameter.measurement, dict) else {}
        if (
            measurement.get("ml_function")
            or measurement.get("is_ml_function")
            or measurement.get("function_type") in ("ml", "mo", "мо")
        ):
            result.append(parameter)
    return result


def evaluate_stage9(db: Session, project: Project) -> list[dict[str, Any]]:
    """Критерии завершения этапа 9 К1–К7."""
    families = list_families(db, project.id)
    points = list_check_points(db, project.id)
    protocols = list_protocols(db, project.id)
    checks = list_operational_checks(db, project.id)
    entries = list_change_log(db, project.id)
    settings = project_stage9_settings(db, project)
    criteria: list[dict[str, Any]] = []

    # К1. Клетки ОЭП проверены.
    problems_k1: list[str] = []
    if not families:
        problems_k1.append("Семейства сценариев не заданы (шаг 9.1)")
    checked_cells = 0
    for family in families:
        matrix = family.cell_status if isinstance(family.cell_status, dict) else {}
        if not matrix:
            problems_k1.append(f"Семейство {family.code}: матрица статусов клеток не заполнена")
            continue
        for base, row in matrix.items():
            if not isinstance(row, dict):
                problems_k1.append(f"Семейство {family.code}: строка «{base}» не является матрицей")
                continue
            for modifier, raw_status in row.items():
                status = _cell_status_value(raw_status)
                if status == "failed":
                    problems_k1.append(f"Семейство {family.code}: клетка «{base} × {modifier}» не пройдена")
                elif status not in CELL_STATUSES:
                    problems_k1.append(
                        f"Семейство {family.code}: клетка «{base} × {modifier}» не имеет статуса"
                    )
                elif status in CHECKED_CELL_STATUSES:
                    checked_cells += 1
    if families and checked_cells == 0:
        problems_k1.append("Нет ни одной пройденной клетки ОЭП")
    criteria.append(
        _criterion(
            "К1",
            "Все клетки ОЭП проверены: пройдены или обоснованно сужены",
            problems_k1,
            "Все клетки ОЭП проверены, непройденных клеток нет",
        )
    )

    # К2. Границы проверены в трёх группах точек и динамически.
    problems_k2: list[str] = []
    required_refs = _required_boundaries(db, project, points)
    if not required_refs:
        problems_k2.append("Границы для проверки не заданы")
    for ref in required_refs:
        matching = [point for point in points if _point_matches(point.boundary_ref, ref)]
        if not matching:
            problems_k2.append(f"Граница {ref}: точки проверки не заданы")
            continue
        groups = {point.group for point in matching}
        missing = [GROUP_LABELS[group] for group in GROUPS if group not in groups]
        if missing:
            problems_k2.append(f"Граница {ref}: нет точек групп «{'», «'.join(missing)}»")
        if not any(point.dynamic_rate is not None for point in matching):
            problems_k2.append(f"Граница {ref}: не задано динамическое пересечение")
    criteria.append(
        _criterion(
            "К2",
            "Каждая жёсткая граница и граница ОА проверена в трёх группах точек и динамически",
            problems_k2,
            "Все границы проверены в группах «внутри», «буфер», «снаружи» и динамически",
        )
    )

    # К3. Отказы разобраны, неописуемые ситуации переданы на этап 1.
    problems_k3: list[str] = []
    for protocol in protocols:
        if protocol.result != "failed" or protocol.zone != "inside":
            continue
        if not clean_text(protocol.failure_factor):
            problems_k3.append(f"Сценарий «{protocol.scenario}»: не указан определяющий фактор отказа")
        scenario = clean_text(protocol.scenario)
        linked = False
        for entry in entries:
            scenarios = entry.scenarios if isinstance(entry.scenarios, list) else []
            scenario_texts = [
                item.strip() if isinstance(item, str) else str(item.get("scenario", ""))
                for item in scenarios
                if isinstance(item, str | dict)
            ]
            if scenario and (
                scenario in scenario_texts
                or scenario in clean_text(entry.change_description)
                or scenario in clean_text(entry.notes)
            ):
                linked = True
                break
        if not linked:
            problems_k3.append(f"Сценарий «{scenario}»: отказ не занесён в журнал изменений")
    for entry in entries:
        if entry.cause == "classification_gap" and clean_text(entry.return_stage) not in ("1", "этап 1"):
            problems_k3.append(
                f"Запись журнала № {entry.id}: неописуемая ситуация не передана на этап 1"
            )
    criteria.append(
        _criterion(
            "К3",
            "Каждый отказ внутри ОЭП разобран; неописуемые ситуации переданы на этап 1",
            problems_k3,
            "Отказы внутри ОЭП разобраны, неописуемые ситуации переданы на этап 1",
        )
    )

    # К4. Покрытие.
    coverage = compute_coverage(families, points, protocols, checks, settings)
    problems_k4: list[str] = []
    if not families:
        problems_k4.append("Семейства сценариев не заданы")
    if not coverage["cov2_ok"]:
        problems_k4.append(f"cov₂ = {coverage['cov2']:g} меньше 1")
    if not coverage["covw_or_plan_ok"]:
        problems_k4.append(
            f"Covw = {coverage['covw']:g} ниже цели {coverage['cov_target']:g}, план целевых испытаний не задан"
        )
    if not coverage["boundaries_ok"]:
        insufficient = [
            item["boundary_ref"] for item in coverage["boundaries"] if not item["sufficient"]
        ]
        problems_k4.append(
            "Недостаточно испытаний для границ: " + ", ".join(insufficient)
        )
    criteria.append(
        _criterion(
            "К4",
            "cov₂ = 1, Covw ≥ Cov* или есть план целевых испытаний",
            problems_k4,
            "Покрытие достаточно: cov₂ = 1, Covw или план целевых испытаний выполнены",
        )
    )

    # К5. Проверка функций МО.
    problems_k5: list[str] = []
    ml_functions = registered_ml_functions(db, project.id)
    if ml_functions:
        problems_k5.append(
            f"Зарегистрировано функций МО: {len(ml_functions)}. {ML_MESSAGE}"
        )
    criteria.append(
        _criterion(
            "К5",
            "Критерии раздела 2.11 выполнены для всех функций МО",
            problems_k5,
            "Функции МО не зарегистрированы, раздел 2.11 реализуется отдельной задачей разработки",
        )
    )

    # К6. Сходимость.
    problems_k6: list[str] = []
    stored_assessment = latest_coverage_assessment(db, project.id)
    if stored_assessment is not None:
        convergence = {
            "delta_k": stored_assessment.delta_k,
            "f1": stored_assessment.f1,
            "N": stored_assessment.observations_total,
            "p_unseen": stored_assessment.p_unseen,
            "p_unseen_max": stored_assessment.p_unseen_max,
            "converged": stored_assessment.converged,
            "unseen_situations": 0,
        }
    else:
        convergence = convergence_from_db(db, project, settings)
    if convergence["delta_k"] != 0:
        problems_k6.append(f"Δk = {convergence['delta_k']} (требуется 0)")
    if convergence["p_unseen"] > convergence["p_unseen_max"] + EPS:
        problems_k6.append(
            f"Punseen = {convergence['p_unseen']:g} выше порога {convergence['p_unseen_max']:g}"
        )
    if convergence["N"] <= 0:
        problems_k6.append("Нет накопленных наблюдений")
    if convergence["unseen_situations"] > 0:
        problems_k6.append("Продолжают появляться неописуемые ситуации")
    criteria.append(
        _criterion(
            "К6",
            "Δk = 0, Punseen ≤ P*u",
            problems_k6,
            f"Сходимость достигнута: Δk = 0, Punseen = {convergence['p_unseen']:g}",
        )
    )

    # К7. Изменения и трассировочная матрица.
    problems_k7: list[str] = []
    for entry in entries:
        if not clean_text(entry.new_version):
            problems_k7.append(f"Запись журнала № {entry.id}: не указана новая версия")
        scenarios = entry.scenarios if isinstance(entry.scenarios, list) else []
        if not scenarios:
            problems_k7.append(f"Запись журнала № {entry.id}: не указаны сценарии")
    spec = (
        db.query(Specification)
        .filter(Specification.project_id == project.id)
        .order_by(Specification.id.desc())
        .first()
    )
    statements = list(spec.statements) if spec is not None else []
    if statements:
        protocol_codes = {
            clean_text(item.statement_code) for item in protocols if clean_text(item.statement_code)
        }
        for statement in statements:
            if statement.code not in protocol_codes:
                problems_k7.append(
                    f"Утверждение {statement.code}: столбец испытаний трассировочной матрицы не заполнен"
                )
    elif not any(clean_text(item.statement_code) for item in protocols):
        problems_k7.append("Столбец испытаний трассировочной матрицы не заполнен")
    criteria.append(
        _criterion(
            "К7",
            "Каждое изменение имеет версию и сценарии; столбец испытаний трассировочной матрицы заполнен",
            problems_k7,
            "Все изменения имеют версию и сценарии, столбец испытаний трассировочной матрицы заполнен",
        )
    )
    return criteria


def stage9_snapshot(db: Session, project: Project) -> dict[str, Any]:
    coverage = latest_coverage_assessment(db, project.id)
    return {
        "families": [family_to_dict(item) for item in list_families(db, project.id)],
        "check_points": [point_to_dict(item) for item in list_check_points(db, project.id)],
        "plan_items": [plan_item_to_dict(item) for item in list_plan_items(db, project.id)],
        "protocols": [protocol_to_dict(item) for item in list_protocols(db, project.id)],
        "change_log": [change_log_to_dict(item) for item in list_change_log(db, project.id)],
        "operational_checks": [
            operational_check_to_dict(item) for item in list_operational_checks(db, project.id)
        ],
        "coverage": coverage_to_dict(coverage) if coverage is not None else None,
    }


def stage9_progress(db: Session, project_id: int) -> StageProgress | None:
    return (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "9")
        .first()
    )


def stage9_approved(db: Session, project_id: int) -> bool:
    progress = stage9_progress(db, project_id)
    return progress is not None and progress.status == "approved"


def approve_stage9(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 9 версией 1.0.0 при выполнении К1–К7."""
    criteria = evaluate_stage9(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage9Error([f"Не выполнены критерии этапа 9. {details}"])
    snapshot = stage9_snapshot(db, project)
    progress = stage9_progress(db, project.id)
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="9")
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


def stage9_approve_result(progress: StageProgress) -> dict[str, Any]:
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "9",
        "status": progress.status,
        "version": stored.get("version") or "1.0.0",
        "criteria": stored.get("criteria") or [],
        "snapshot": stored.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


def stage9_summary(db: Session, project: Project) -> dict[str, Any]:
    families = list_families(db, project.id)
    points = list_check_points(db, project.id)
    plan_items = list_plan_items(db, project.id)
    protocols = list_protocols(db, project.id)
    entries = list_change_log(db, project.id)
    checks = list_operational_checks(db, project.id)
    coverage_record = latest_coverage_assessment(db, project.id)
    progress = stage9_progress(db, project.id)
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    if criteria is None:
        criteria = evaluate_stage9(db, project)
    settings = project_stage9_settings(db, project)
    coverage = compute_coverage(families, points, protocols, checks, settings)
    convergence = convergence_from_db(db, project, settings)
    if coverage_record is not None:
        convergence = {
            "delta_k": coverage_record.delta_k,
            "f1": coverage_record.f1,
            "N": coverage_record.observations_total,
            "p_unseen": coverage_record.p_unseen,
            "p_unseen_max": coverage_record.p_unseen_max,
            "converged": coverage_record.converged,
            "unseen_situations": 0,
            "iterations": convergence.get("iterations", 0),
            "latest_iteration": convergence.get("latest_iteration"),
        }
    stats = protocol_stats(db, project.id)
    return {
        "criteria": criteria,
        "approved": approved,
        "approved_at": _iso(progress.approved_at) if progress is not None else None,
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "version": stored.get("version") or ("1.0.0" if approved else None),
        "families_count": len(families),
        "check_points_count": len(points),
        "plan_items_count": len(plan_items),
        "protocols_count": len(protocols),
        "protocols_passed": stats["passed"],
        "protocols_failed": stats["failed"],
        "protocols_partial": stats["partial"],
        "success_rate": stats["success_rate"],
        "change_log_count": len(entries),
        "operational_checks_count": len(checks),
        "gaps_count": len([item for item in checks if item.nc < int(settings["nmin"])]),
        "coverage": coverage,
        "convergence": convergence,
        "coverage_assessment": coverage_to_dict(coverage_record) if coverage_record is not None else None,
        "settings": settings,
        "ml_message": ML_MESSAGE,
        "ml_functions_registered": len(registered_ml_functions(db, project.id)),
    }


__all__ = [
    "CAUSES",
    "CAUSE_LABELS",
    "CELL_STATUSES",
    "CELL_STATUS_LABELS",
    "DEFAULT_STAGE9_SETTINGS",
    "GROUPS",
    "GROUP_LABELS",
    "LEVELS",
    "LEVEL_LABELS",
    "ML_MESSAGE",
    "RESULTS",
    "RESULT_LABELS",
    "Stage9Error",
    "approve_stage9",
    "change_log_to_dict",
    "compute_and_save_coverage",
    "compute_convergence",
    "compute_coverage",
    "convergence_from_db",
    "coverage_to_dict",
    "create_change_log_entry",
    "create_family",
    "create_operational_check",
    "create_plan_item",
    "create_point",
    "create_protocol",
    "evaluate_stage9",
    "family_to_dict",
    "generate_boundary_points",
    "generate_points",
    "latest_coverage_assessment",
    "list_change_log",
    "list_check_points",
    "list_coverage_assessments",
    "list_families",
    "list_operational_checks",
    "list_plan_items",
    "list_protocols",
    "mtbf_required",
    "next_family_code",
    "operational_check_to_dict",
    "operational_gaps",
    "plan_item_to_dict",
    "point_to_dict",
    "project_stage9_settings",
    "protocol_stats",
    "protocol_to_dict",
    "registered_ml_functions",
    "required_failure_free_tests",
    "save_convergence",
    "stage9_approve_result",
    "stage9_approved",
    "stage9_progress",
    "stage9_snapshot",
    "stage9_summary",
    "update_change_log_entry",
    "update_family",
    "update_family_cells",
    "update_operational_check",
    "update_plan_item",
    "update_point",
    "update_protocol",
    "validate_change_log_payload",
    "validate_family_payload",
    "validate_operational_check_payload",
    "validate_plan_item_payload",
    "validate_point_payload",
    "validate_protocol_payload",
]
