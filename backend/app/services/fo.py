import math
import re
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    ChannelAdmissibility,
    ExternalSystem,
    Function,
    FunctionalMappingCell,
    OperationModeRequirement,
    PathSet,
    Project,
    StageExpertReview,
    StageProgress,
    SystemElement,
    User,
    WorkloadPhase,
)
from app.services.project_settings import (
    SettingsValidationError,
    validate_stage4_settings,
)
from app.services.stage2_statements import active_parameters, validate_expression
from app.services.stage3 import project_settings
from app.services.stage4 import (
    AGENT_LABELS,
    AGENTS,
    CONTROL_METHODS,
    FUNCTION_MODES,
    Stage4Error,
    _as_float,
    classification_parameters,
    clean_text,
    evaluate_stage4_part1,
    project_phase_codes,
)
from app.services.stage4_expert import (
    expert_assessment_problems,
    expertise_snapshot,
    function_significant_parameter_codes,
)

MODE_RANK = {"ВЫКЛ": 0, "НУ": 1, "КУ": 2, "ОА": 3}
CONSTRAINT_CODES = {
    "О1": "Ф1",
    "О2": "Ф2",
    "О3": "Ф3",
    "О4": "Ф4",
    "О5": "Ф5",
    "О6": "Ф6",
    "О7": "Ф7",
}
VIOLATION_LABELS = {
    "Ф1": "О1. Полнота матрицы ФО₀: клетка отсутствует",
    "Ф2": "О2. Один ответственный агент из A, R, L, E и режим из ВЫКЛ, НУ, КУ, ОА",
    "Ф3": "О3. Зависимая функция не автономнее используемой",
    "Ф4": "О4. Канал фазы не допускает заявленный режим",
    "Ф5": "О5. Для режима не ВЫКЛ нет набора путей агента",
    "Ф6": "О6. Режим превышает наибольший режим по норме",
    "Ф7": "О7. Для ОА значимый параметр не контролируется автоматикой",
}
DA_VALUES = ("DA0", "DA1", "DA3")
DA_BY_MODE = {"НУ": "DA0", "КУ": "DA1", "ОА": "DA3"}
DA_LABELS = {"DA0": "DA0 – НУ", "DA1": "DA1 – КУ", "DA3": "DA3 – ОА"}

DEFAULT_OMEGA = {"НУ": 1.0, "КУ": 0.5, "ОА": 0.05, "ВЫКЛ": 0.1}
DEFAULT_W_STAR = 0.7
DEFAULT_P_STAR = 0.05
DEFAULT_P = 0.1
DEFAULT_Q = 0.1
DEFAULT_N = 1

EXTERNAL_ROLES = ("boundary", "degradation_event")
EXTERNAL_ROLE_LABELS = {
    "boundary": "Граница ОЭП",
    "degradation_event": "Событие деградации",
}
EXTERNAL_ROLE_MEANINGS = {
    "boundary": "Система входит во все наборы путей функции и становится границей ОЭП на этапе 5",
    "degradation_event": "Система входит только в часть наборов путей и является источником события деградации на этапе 6",
}

LNRN_PATTERN = re.compile(r"^L[0-3]R[0-3]\*?$")

STAGE4_REVIEW_TYPES = ("completeness", "realism", "normative", "methodology", "other")
STAGE4_REVIEW_TYPE_LABELS = {
    "completeness": "Полнота информационных потоков",
    "realism": "Реалистичность агентов, режимов и LnRn",
    "normative": "Соответствие нормам",
    "methodology": "Соблюдение методики",
    "other": "Иное замечание",
}
STAGE4_REVIEW_STATUSES = ("open", "closed")
STAGE4_REVIEW_STATUS_LABELS = {"open": "Открыто", "closed": "Закрыто"}
STAGE4_REVIEW_RETURN_STEPS = (
    "4.1",
    "4.2",
    "4.3",
    "4.4",
    "4.5",
    "4.6",
    "4.7",
    "4.8",
    "4.9",
    "other",
)

TOLERANCE = 1e-9


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def _normalized(value: Any) -> str:
    return " ".join(clean_text(value).replace("ё", "е").replace("Ё", "Е").casefold().split())


def is_f6_function(function: Function | None) -> bool:
    """Определяет функцию управления движением/полётом (Ф6) для назначения DA."""
    if function is None:
        return False
    code = clean_text(function.code).upper()
    if code in ("F6", "Ф6"):
        return True
    text = f"{_normalized(function.typical_function)} {_normalized(function.name)}"
    if "управление движением" in text or "управление полетом" in text:
        return True
    return text.startswith("удержание") or " удержание на " in text


def da_for_mode(mode: str) -> str | None:
    return DA_BY_MODE.get(clean_text(mode))


# ---------------------------------------------------------------------------
# Матрица ФО₀: генерация и проверки О1–О7
# ---------------------------------------------------------------------------


def _applicable_phases(function: Function, all_phases: list[str]) -> list[str]:
    if function.phase_codes:
        wanted = set(clean_text(item) for item in function.phase_codes)
        return [code for code in all_phases if code in wanted]
    return list(all_phases)


def generate_cells(db: Session, project: Project) -> int:
    """Создаёт недостающие клетки «функция × фаза» и помечает устаревшие."""
    project_id = project.id
    all_phases = project_phase_codes(db, project_id)
    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    cells = (
        db.query(FunctionalMappingCell)
        .filter(FunctionalMappingCell.project_id == project_id)
        .all()
    )
    existing = {(cell.function_code, cell.phase_code): cell for cell in cells}
    expected: set[tuple[str, str]] = set()
    created = 0
    for function in functions:
        stages = function.implementation_stages if isinstance(function.implementation_stages, dict) else {}
        default_agent = "A" if clean_text(stages.get("execute")) == "А" else "L"
        for phase_code in _applicable_phases(function, all_phases):
            key = (function.code, phase_code)
            expected.add(key)
            if key in existing:
                continue
            cell = FunctionalMappingCell(
                project_id=project_id,
                function_code=function.code,
                phase_code=phase_code,
                agent=default_agent,
                mode="ВЫКЛ",
                backup_agent="",
                max_norm_mode=None,
                violation_code=None,
                correction="",
                lnrn="",
                da=None,
                notes="",
                is_stale=False,
                updated_at=utcnow(),
            )
            db.add(cell)
            existing[key] = cell
            created += 1
    for key, cell in existing.items():
        cell.is_stale = key not in expected
    db.flush()
    return created


def _evaluate_cells(
    db: Session, project: Project
) -> tuple[list[dict[str, Any]], dict[tuple[str, str], tuple[list[str], list[str]]], dict[tuple[str, str], FunctionalMappingCell]]:
    project_id = project.id
    all_phases = project_phase_codes(db, project_id)
    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    cells = (
        db.query(FunctionalMappingCell)
        .filter(FunctionalMappingCell.project_id == project_id)
        .all()
    )
    cells_by_key = {(cell.function_code, cell.phase_code): cell for cell in cells}

    path_set_pairs = {
        (function_code, agent)
        for function_code, agent in db.query(PathSet.function_code, PathSet.agent)
        .filter(PathSet.project_id == project_id)
        .all()
    }
    admissibility = (
        db.query(ChannelAdmissibility)
        .filter(ChannelAdmissibility.project_id == project_id)
        .all()
    )
    nu_allowed_phases = {
        record.phase_code for record in admissibility if record.nu_from_center_allowed
    }
    ku_allowed_phases = {
        record.phase_code
        for record in admissibility
        if record.ku_with_center_supervision_allowed
    }
    parameters = classification_parameters(db, project_id)

    expected: set[tuple[str, str]] = set()
    violations: list[dict[str, Any]] = []
    per_cell: dict[tuple[str, str], tuple[list[str], list[str]]] = {}
    for function in functions:
        significant_codes = function_significant_parameter_codes(db, function)
        significant = [
            parameter for parameter in parameters if parameter.code in significant_codes
        ]
        for phase_code in _applicable_phases(function, all_phases):
            key = (function.code, phase_code)
            expected.add(key)
            cell = cells_by_key.get(key)
            if cell is None:
                message = (
                    f"Нет клетки ФО₀ для функции {function.code} на фазе {phase_code} "
                    f"(ограничение О1)"
                )
                violations.append(
                    {
                        "function_code": function.code,
                        "phase_code": phase_code,
                        "codes": ["Ф1"],
                        "messages": [message],
                    }
                )
                continue

            codes: list[str] = []
            messages: list[str] = []

            def add(
                code: str,
                message: str,
                target_codes: list[str] = codes,
                target_messages: list[str] = messages,
            ) -> None:
                if code not in target_codes:
                    target_codes.append(code)
                target_messages.append(message)

            agent = clean_text(cell.agent)
            mode = clean_text(cell.mode)

            # О2. Один ответственный агент и допустимый режим.
            if agent not in AGENTS:
                add(
                    "Ф2",
                    f"Функция {function.code}, фаза {phase_code}: агент «{agent or 'пусто'}» "
                    "должен быть одним из A, R, L, E (ограничение О2)",
                )
            if mode not in FUNCTION_MODES:
                add(
                    "Ф2",
                    f"Функция {function.code}, фаза {phase_code}: режим «{mode or 'пусто'}» "
                    "должен быть одним из ВЫКЛ, НУ, КУ, ОА (ограничение О2)",
                )

            # О3. Зависимая функция не автономнее используемой.
            if mode in MODE_RANK:
                for dependency in function.depends_on or []:
                    dep_cell = cells_by_key.get((dependency, phase_code))
                    if dep_cell is None:
                        continue
                    dep_mode = clean_text(dep_cell.mode)
                    if dep_mode not in MODE_RANK:
                        continue
                    if MODE_RANK[mode] > MODE_RANK[dep_mode]:
                        add(
                            "Ф3",
                            f"Функция {function.code} в режиме {mode} автономнее используемой "
                            f"функции {dependency} в режиме {dep_mode} на фазе {phase_code} "
                            "(ограничение О3)",
                        )

            # О4. Канал допускает заявленный режим.
            if agent == "R" and mode in ("НУ", "КУ"):
                if mode == "НУ" and phase_code not in nu_allowed_phases:
                    add(
                        "Ф4",
                        f"Для функции {function.code} на фазе {phase_code} режим НУ из центра "
                        "не допущен ни одним каналом формы 4.5 (ограничение О4)",
                    )
                if mode == "КУ" and phase_code not in ku_allowed_phases:
                    add(
                        "Ф4",
                        f"Для функции {function.code} на фазе {phase_code} режим КУ с надзором "
                        "центра не допущен ни одним каналом формы 4.5 (ограничение О4)",
                    )

            # О5. Для режима не ВЫКЛ есть набор путей агента.
            if mode in FUNCTION_MODES and mode != "ВЫКЛ" and agent in AGENTS:
                if (function.code, agent) not in path_set_pairs:
                    add(
                        "Ф5",
                        f"Для функции {function.code} и агента {agent} нет ни одного набора "
                        f"путей при режиме {mode} на фазе {phase_code} (ограничение О5)",
                    )

            # О6. Соответствие нормам.
            max_norm_mode = clean_text(cell.max_norm_mode)
            if mode in MODE_RANK and max_norm_mode in MODE_RANK:
                if MODE_RANK[mode] > MODE_RANK[max_norm_mode]:
                    add(
                        "Ф6",
                        f"Функция {function.code} на фазе {phase_code}: режим {mode} "
                        f"автономнее наибольшего режима по норме {max_norm_mode} "
                        "(ограничение О6)",
                    )

            # О7. Для ОА все значимые параметры контролируются не запретом и автоматикой.
            if mode == "ОА":
                o7_messages: list[str] = []
                for parameter in significant:
                    measurement = (
                        parameter.measurement if isinstance(parameter.measurement, dict) else {}
                    )
                    control = measurement.get("control_by_phase")
                    method = (
                        clean_text(control.get(phase_code))
                        if isinstance(control, dict)
                        else ""
                    )
                    if method not in CONTROL_METHODS or method == "запрет":
                        o7_messages.append(
                            f"параметр {parameter.code}: способ контроля на фазе {phase_code} "
                            f"«{method or 'не задан'}»"
                        )
                    receiver = _normalized(measurement.get("receiver"))
                    if receiver != "автоматика":
                        o7_messages.append(
                            f"параметр {parameter.code}: получатель значения "
                            f"«{clean_text(measurement.get('receiver')) or 'не задан'}»"
                        )
                for text in o7_messages:
                    add(
                        "Ф7",
                        f"Функция {function.code} в режиме ОА на фазе {phase_code}: {text} "
                        "(ограничение О7)",
                    )

            per_cell[key] = (codes, messages)
            if codes:
                violations.append(
                    {
                        "function_code": function.code,
                        "phase_code": phase_code,
                        "codes": codes,
                        "messages": messages,
                    }
                )
    for key, cell in cells_by_key.items():
        cell.is_stale = key not in expected
    return violations, per_cell, cells_by_key


def validate_cells(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет ограничения О1–О7 и записывает код первого нарушения в клетки."""
    violations, per_cell, cells_by_key = _evaluate_cells(db, project)
    for key, (codes, _messages) in per_cell.items():
        cell = cells_by_key.get(key)
        if cell is not None:
            cell.violation_code = codes[0] if codes else None
    db.flush()
    return violations


def fo_cell_to_dict(
    cell: FunctionalMappingCell,
    codes: list[str] | None = None,
    messages: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "id": cell.id,
        "project_id": cell.project_id,
        "function_code": cell.function_code,
        "phase_code": cell.phase_code,
        "agent": cell.agent,
        "agent_label": AGENT_LABELS.get(cell.agent, cell.agent),
        "mode": cell.mode,
        "backup_agent": cell.backup_agent,
        "max_norm_mode": cell.max_norm_mode,
        "violation_code": cell.violation_code,
        "violation_label": VIOLATION_LABELS.get(cell.violation_code or "", None),
        "correction": cell.correction,
        "lnrn": cell.lnrn,
        "da": cell.da,
        "da_label": DA_LABELS.get(cell.da or "", cell.da),
        "notes": cell.notes,
        "is_stale": cell.is_stale,
        "codes": list(codes or []),
        "messages": list(messages or []),
        "updated_at": _iso(cell.updated_at),
    }


def fo_cells_view(db: Session, project: Project) -> list[dict[str, Any]]:
    """Клетки проекта с вычисленными нарушениями без записи в БД."""
    _violations, per_cell, cells_by_key = _evaluate_cells(db, project)
    result: list[dict[str, Any]] = []
    for cell in sorted(
        cells_by_key.values(),
        key=lambda item: (item.function_code, item.phase_code, item.id),
    ):
        codes, messages = per_cell.get((cell.function_code, cell.phase_code), ([], []))
        result.append(fo_cell_to_dict(cell, codes, messages))
    return result


def validate_cell_payload(
    db: Session,
    project_id: int,
    cell: FunctionalMappingCell,
    updates: dict[str, Any],
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    normalized: dict[str, Any] = {}
    if "agent" in updates:
        agent = clean_text(updates.get("agent"))
        if agent and agent not in AGENTS:
            errors.append("Агент должен быть одним из: " + ", ".join(AGENTS))
        normalized["agent"] = agent
    if "mode" in updates:
        mode = clean_text(updates.get("mode"))
        if mode and mode not in FUNCTION_MODES:
            errors.append("Режим должен быть одним из: " + ", ".join(FUNCTION_MODES))
        normalized["mode"] = mode
    if "backup_agent" in updates:
        normalized["backup_agent"] = clean_text(updates.get("backup_agent"))
    if "max_norm_mode" in updates:
        raw = updates.get("max_norm_mode")
        max_norm = clean_text(raw)
        if max_norm and max_norm not in FUNCTION_MODES:
            errors.append(
                "Наибольший режим по норме должен быть одним из: " + ", ".join(FUNCTION_MODES)
            )
        normalized["max_norm_mode"] = max_norm or None
    if "correction" in updates:
        normalized["correction"] = clean_text(updates.get("correction"))
    if "lnrn" in updates:
        lnrn = clean_text(updates.get("lnrn"))
        if lnrn and not LNRN_PATTERN.match(lnrn):
            errors.append("Уровень LnRn должен иметь вид L0R1 или L2R0* (уровни 0–3)")
        normalized["lnrn"] = lnrn
    if "da" in updates:
        raw_da = updates.get("da")
        da = clean_text(raw_da)
        if da in ("DA2", "DA4"):
            errors.append(
                "Степень автоматизации DA2 не допускается методикой, DA4 на этапе 4 не назначается"
            )
        elif da and da not in DA_VALUES:
            errors.append("Степень автоматизации должна быть одной из: DA0, DA1, DA3")
        normalized["da"] = da or None
    if "notes" in updates:
        normalized["notes"] = clean_text(updates.get("notes"))
    del project_id
    return normalized, errors


# ---------------------------------------------------------------------------
# Нагрузка оператора удалённого центра (форма 4.8)
# ---------------------------------------------------------------------------


def default_omega(f6_mode: str, responsible_post: str = "") -> float:
    mode = clean_text(f6_mode)
    if mode in DEFAULT_OMEGA:
        return DEFAULT_OMEGA[mode]
    if clean_text(responsible_post):
        return 0.1
    return 0.0


def _stage4_nested(project: Project) -> dict[str, Any]:
    settings = project.settings if isinstance(project.settings, dict) else {}
    nested = settings.get("stage4")
    return nested if isinstance(nested, dict) else {}


def resolve_workload_settings(db: Session, project: Project) -> dict[str, Any]:
    """Настройки расчёта нагрузки: project.settings.stage4, параметры процедур, умолчания."""
    procedure = project_settings(db, project)
    nested = _stage4_nested(project)
    p = _as_float(nested.get("p"))
    q = _as_float(nested.get("q"))
    n_raw = nested.get("N")
    n_value = n_raw if isinstance(n_raw, int) and not isinstance(n_raw, bool) else None
    t_value = _as_float(nested.get("T"))
    w_star = _as_float(nested.get("w_star"))
    p_star = _as_float(nested.get("p_star"))
    if w_star is None:
        w_star = _as_float(procedure.get("workload_limit_w_star"))
    if p_star is None:
        p_star = _as_float(procedure.get("simultaneous_probability_max"))
    discrete_raw = nested.get("discrete_tasks")
    discrete_tasks: list[float] = []
    if isinstance(discrete_raw, list):
        for item in discrete_raw:
            value = _as_float(item)
            if value is not None and value >= 0:
                discrete_tasks.append(value)
    return {
        "p": p if p is not None else DEFAULT_P,
        "q": q if q is not None else DEFAULT_Q,
        "N": n_value if n_value is not None else DEFAULT_N,
        "T": t_value if t_value is not None and t_value > 0 else None,
        "w_star": w_star if w_star is not None else DEFAULT_W_STAR,
        "p_star": p_star if p_star is not None else DEFAULT_P_STAR,
        "discrete_tasks": discrete_tasks,
        "dispatch_schedule": clean_text(nested.get("dispatch_schedule")),
    }


def merge_workload_settings(db: Session, project: Project, updates: dict[str, Any]) -> dict[str, Any]:
    """Объединяет частичное обновление настроек нагрузки с сохранёнными значениями."""
    current = dict(_stage4_nested(project))
    for key, value in updates.items():
        if value is None and key != "dispatch_schedule":
            current.pop(key, None)
        else:
            current[key] = value
    try:
        return validate_stage4_settings(current)
    except SettingsValidationError as exc:
        raise Stage4Error([str(exc)]) from exc


def simultaneous_probability(n: int, p: float) -> float:
    """Вероятность не менее двух одновременных запросов из N средств с вероятностью p."""
    if n <= 1 or p <= 0:
        return 0.0
    if p >= 1:
        return 1.0
    return max(0.0, 1.0 - (1.0 - p) ** n - n * p * (1.0 - p) ** (n - 1))


def workload_summary(
    db: Session, project: Project, settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Расчёт средней нагрузки W̄, допустимого числа средств и проверки О8."""
    resolved = resolve_workload_settings(db, project)
    if isinstance(settings, dict):
        overrides = {
            key: settings[key]
            for key in ("p", "q", "N", "T", "w_star", "p_star", "discrete_tasks", "dispatch_schedule")
            if key in settings
        }
        if overrides:
            try:
                merged = validate_stage4_settings(
                    {
                        key: resolved[key]
                        for key in ("p", "q", "N", "w_star", "p_star", "dispatch_schedule")
                    }
                    | {"discrete_tasks": resolved["discrete_tasks"]}
                    | ({"T": resolved["T"]} if resolved["T"] is not None else {})
                    | overrides
                )
            except SettingsValidationError as exc:
                raise Stage4Error([str(exc)]) from exc
            resolved = resolve_workload_settings_with_overrides(db, project, merged)

    phase_order = {code: index for index, code in enumerate(project_phase_codes(db, project.id))}
    records = (
        db.query(WorkloadPhase)
        .filter(WorkloadPhase.project_id == project.id)
        .order_by(WorkloadPhase.phase_code, WorkloadPhase.id)
        .all()
    )
    rows: list[dict[str, Any]] = []
    sum_t_omega = 0.0
    sum_t = 0.0
    sum_tau = 0.0
    for record in records:
        omega = (
            float(record.omega)
            if record.omega is not None
            else default_omega(record.f6_mode, record.responsible_post)
        )
        t_hours = float(record.t_hours or 0.0)
        tau_hours = float(record.tau_hours or 0.0)
        t_omega = t_hours * omega
        sum_t_omega += t_omega
        sum_t += t_hours
        sum_tau += tau_hours
        rows.append(
            {
                "id": record.id,
                "phase_code": record.phase_code,
                "t_hours": t_hours,
                "responsible_post": record.responsible_post,
                "f6_mode": record.f6_mode,
                "omega": omega,
                "omega_explicit": record.omega is not None,
                "t_omega": t_omega,
                "tau_hours": tau_hours,
                "notes": record.notes,
            }
        )
    rows.sort(key=lambda item: (phase_order.get(item["phase_code"], 10_000), item["phase_code"]))
    discrete_tasks = list(resolved["discrete_tasks"])
    sum_tau += sum(discrete_tasks)
    t_total = resolved["T"] if resolved["T"] is not None and resolved["T"] > 0 else sum_t
    w_bar = (sum_t_omega + sum_tau) / t_total if t_total > 0 else 0.0
    w_star = float(resolved["w_star"])
    p_star = float(resolved["p_star"])
    n = int(resolved["N"])
    p = float(resolved["p"])
    q = float(resolved["q"])
    n_max = math.floor(w_star / w_bar) if w_bar > 0 else 0
    probability = simultaneous_probability(n, p)
    rho = n * q
    n_w_bar = n * w_bar
    n_w_bar_le_w_star = n_w_bar <= w_star + TOLERANCE
    p_le_p_star = probability <= p_star + TOLERANCE
    rho_ok = rho < 1.0
    o8_passed = n_w_bar_le_w_star and p_le_p_star
    dispatch_allowed = (not p_le_p_star) and n_w_bar_le_w_star and rho_ok
    dispatch_schedule = clean_text(resolved["dispatch_schedule"])
    o8_satisfied = o8_passed or (dispatch_allowed and dispatch_schedule != "")
    warnings: list[str] = []
    if not n_w_bar_le_w_star:
        warnings.append(
            f"Средняя нагрузка N·W̄ = {n_w_bar:.4g} превышает допустимый предел W* = {w_star:g}"
        )
    if not p_le_p_star:
        warnings.append(
            f"Вероятность не менее двух одновременных запросов P = {probability:.4g} "
            f"превышает P* = {p_star:g}"
        )
    if not rho_ok:
        warnings.append(f"Очередь недопустима: ρ = N·q = {rho:.4g} ≥ 1")
    if dispatch_allowed and not dispatch_schedule:
        warnings.append("Допускается ввести диспетчеризацию: укажите расписание диспетчеризации")
    if not rows:
        warnings.append("Форма 4.8 не заполнена: фазы для расчёта нагрузки не заданы")
    return {
        "phases": rows,
        "T": t_total,
        "sum_t_omega": sum_t_omega,
        "sum_tau": sum_tau,
        "discrete_tasks": discrete_tasks,
        "W_bar": w_bar,
        "N": n,
        "n_w_bar": n_w_bar,
        "N_max": n_max,
        "P": probability,
        "p": p,
        "p_star": p_star,
        "w_star": w_star,
        "q": q,
        "rho": rho,
        "rho_ok": rho_ok,
        "n_w_bar_le_w_star": n_w_bar_le_w_star,
        "p_le_p_star": p_le_p_star,
        "o8_passed": o8_passed,
        "dispatch_allowed": dispatch_allowed,
        "dispatch_schedule": dispatch_schedule,
        "o8_satisfied": o8_satisfied,
        "warnings": warnings,
        "settings": {
            "p": p,
            "q": q,
            "N": n,
            "T": t_total,
            "w_star": w_star,
            "p_star": p_star,
            "discrete_tasks": discrete_tasks,
            "dispatch_schedule": dispatch_schedule,
        },
    }


def resolve_workload_settings_with_overrides(
    db: Session, project: Project, nested_override: dict[str, Any]
) -> dict[str, Any]:
    procedure = project_settings(db, project)
    p = _as_float(nested_override.get("p"))
    q = _as_float(nested_override.get("q"))
    n_raw = nested_override.get("N")
    n_value = n_raw if isinstance(n_raw, int) and not isinstance(n_raw, bool) else None
    t_value = _as_float(nested_override.get("T"))
    w_star = _as_float(nested_override.get("w_star"))
    p_star = _as_float(nested_override.get("p_star"))
    if w_star is None:
        w_star = _as_float(procedure.get("workload_limit_w_star"))
    if p_star is None:
        p_star = _as_float(procedure.get("simultaneous_probability_max"))
    discrete_raw = nested_override.get("discrete_tasks")
    discrete_tasks: list[float] = []
    if isinstance(discrete_raw, list):
        for item in discrete_raw:
            value = _as_float(item)
            if value is not None and value >= 0:
                discrete_tasks.append(value)
    return {
        "p": p if p is not None else DEFAULT_P,
        "q": q if q is not None else DEFAULT_Q,
        "N": n_value if n_value is not None else DEFAULT_N,
        "T": t_value if t_value is not None and t_value > 0 else None,
        "w_star": w_star if w_star is not None else DEFAULT_W_STAR,
        "p_star": p_star if p_star is not None else DEFAULT_P_STAR,
        "discrete_tasks": discrete_tasks,
        "dispatch_schedule": clean_text(nested_override.get("dispatch_schedule")),
    }


def workload_to_dict(record: WorkloadPhase) -> dict[str, Any]:
    omega = (
        float(record.omega)
        if record.omega is not None
        else default_omega(record.f6_mode, record.responsible_post)
    )
    return {
        "id": record.id,
        "project_id": record.project_id,
        "phase_code": record.phase_code,
        "t_hours": record.t_hours,
        "responsible_post": record.responsible_post,
        "f6_mode": record.f6_mode,
        "omega": record.omega,
        "omega_effective": omega,
        "t_omega": float(record.t_hours or 0.0) * omega,
        "tau_hours": record.tau_hours,
        "notes": record.notes,
    }


def validate_workload_phase(
    db: Session,
    project_id: int,
    data: dict[str, Any],
    record_id: int | None = None,
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите фазу")
    elif phase_code not in set(project_phase_codes(db, project_id)):
        errors.append(f"Фаза «{phase_code}» не найдена в проекте")
    elif phase_code:
        query = db.query(WorkloadPhase).filter(
            WorkloadPhase.project_id == project_id,
            WorkloadPhase.phase_code == phase_code,
        )
        if record_id is not None:
            query = query.filter(WorkloadPhase.id != record_id)
        if query.first() is not None:
            errors.append(f"Запись нагрузки для фазы {phase_code} уже существует")

    t_hours = _as_float(data.get("t_hours"), 0.0)
    if t_hours is None or t_hours < 0:
        errors.append("Время фазы t должно быть неотрицательным числом")
        t_hours = 0.0
    tau_raw = data.get("tau_hours", 0.0)
    tau_hours = _as_float(tau_raw if tau_raw is not None else 0.0, 0.0)
    if tau_hours is None or tau_hours < 0:
        errors.append("Длительность дискретных задач τ должна быть неотрицательным числом")
        tau_hours = 0.0
    omega_raw = data.get("omega")
    omega: float | None
    if omega_raw is None or omega_raw == "":
        omega = None
    else:
        omega = _as_float(omega_raw)
        if omega is None or omega < 0 or omega > 1:
            errors.append("Доля внимания ω должна быть числом от 0 до 1")
            omega = None
    f6_mode = clean_text(data.get("f6_mode")) or "ВЫКЛ"
    if f6_mode not in FUNCTION_MODES:
        errors.append("Режим функции F6 должен быть одним из: " + ", ".join(FUNCTION_MODES))
    normalized = {
        "phase_code": phase_code,
        "t_hours": float(t_hours),
        "responsible_post": clean_text(data.get("responsible_post")),
        "f6_mode": f6_mode,
        "omega": omega,
        "tau_hours": float(tau_hours),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


# ---------------------------------------------------------------------------
# Внешние системы ПУЭ (форма 4.9)
# ---------------------------------------------------------------------------


def _compute_external_share(
    db: Session, project_id: int, name: str, functions: list[str]
) -> float | None:
    """Доля наборов путей функций, содержащих внешний элемент с именем системы."""
    all_elements = (
        db.query(SystemElement)
        .filter(SystemElement.project_id == project_id, SystemElement.is_external.is_(True))
        .all()
    )
    target_name = _normalized(name)
    if not target_name or not all_elements:
        return None
    matched_codes = {
        element.code
        for element in all_elements
        if _normalized(element.name) == target_name or _normalized(element.code) == target_name
    }
    if not matched_codes:
        return None
    query = db.query(PathSet).filter(PathSet.project_id == project_id)
    if functions:
        query = query.filter(PathSet.function_code.in_(functions))
    path_sets = query.all()
    if not path_sets:
        return 0.0
    with_system = sum(
        1 for record in path_sets if matched_codes & set(record.elements or [])
    )
    return with_system / len(path_sets)


def validate_external_system(
    db: Session,
    project_id: int,
    data: dict[str, Any],
    record_id: int | None = None,
) -> tuple[dict[str, Any], list[str]]:
    del record_id
    errors: list[str] = []
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование внешней системы")
    functions_raw = data.get("functions", [])
    functions: list[str] = []
    existing_functions = {
        code
        for (code,) in db.query(Function.code).filter(Function.project_id == project_id).all()
    }
    if functions_raw is None:
        functions_raw = []
    if not isinstance(functions_raw, list):
        errors.append("Функции внешней системы должны быть массивом кодов функций")
    else:
        for index, item in enumerate(functions_raw, start=1):
            code = clean_text(item)
            if not code:
                errors.append(f"Функция {index}: пустой код")
                continue
            if code not in existing_functions:
                errors.append(f"Функция «{code}» не найдена в проекте")
                continue
            if code not in functions:
                functions.append(code)
    phases_raw = data.get("phases", [])
    phases: list[str] = []
    existing_phases = set(project_phase_codes(db, project_id))
    if phases_raw is None:
        phases_raw = []
    if not isinstance(phases_raw, list):
        errors.append("Фазы внешней системы должны быть массивом кодов фаз")
    else:
        for index, item in enumerate(phases_raw, start=1):
            code = clean_text(item)
            if not code:
                errors.append(f"Фаза {index}: пустой код")
                continue
            if code not in existing_phases:
                errors.append(f"Фаза «{code}» не найдена в проекте")
                continue
            if code not in phases:
                phases.append(code)

    expression = data.get("condition_expression")
    if expression in ({}, ""):
        expression = None
    if expression is not None:
        parameters = active_parameters(db, project_id)
        expression_errors = validate_expression(expression, parameters, prefix="Условие ПУЭ")
        errors.extend(expression_errors)

    share_raw = data.get("pathset_share")
    share: float | None
    if share_raw is None or share_raw == "":
        share = None
    else:
        share = _as_float(share_raw)
        if share is None or share < 0 or share > 1:
            errors.append("Доля наборов путей с системой должна быть числом от 0 до 1")
            share = None
    if share is None and not errors:
        share = _compute_external_share(db, project_id, name, functions)
    if share is None:
        share = 0.0

    role = clean_text(data.get("role"))
    if role and role not in EXTERNAL_ROLES:
        errors.append("Роль системы должна быть одной из: " + ", ".join(EXTERNAL_ROLES))
    if not role:
        role = "boundary" if share >= 1.0 - TOLERANCE else "degradation_event"
    normalized = {
        "name": name,
        "functions": functions,
        "phases": phases,
        "condition_expression": expression,
        "pathset_share": float(share),
        "role": role,
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def external_system_to_dict(record: ExternalSystem) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "name": record.name,
        "functions": list(record.functions or []),
        "phases": list(record.phases or []),
        "condition_expression": record.condition_expression,
        "pathset_share": record.pathset_share,
        "role": record.role,
        "role_label": EXTERNAL_ROLE_LABELS.get(record.role, record.role),
        "role_meaning": EXTERNAL_ROLE_MEANINGS.get(record.role, ""),
        "notes": record.notes,
    }


# ---------------------------------------------------------------------------
# Режим эксплуатации и персонал (форма 4.10)
# ---------------------------------------------------------------------------


def validate_operation_mode(
    db: Session,
    project_id: int,
    data: dict[str, Any],
    record_id: int | None = None,
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите фазу")
    elif phase_code not in set(project_phase_codes(db, project_id)):
        errors.append(f"Фаза «{phase_code}» не найдена в проекте")
    else:
        query = db.query(OperationModeRequirement).filter(
            OperationModeRequirement.project_id == project_id,
            OperationModeRequirement.phase_code == phase_code,
        )
        if record_id is not None:
            query = query.filter(OperationModeRequirement.id != record_id)
        if query.first() is not None:
            errors.append(f"Режим эксплуатации для фазы {phase_code} уже задан")

    modes_raw = data.get("function_modes", {})
    function_modes: dict[str, str] = {}
    if modes_raw is None:
        modes_raw = {}
    if not isinstance(modes_raw, dict):
        errors.append("Режимы функций должны быть объектом вида {код функции: режим}")
    else:
        function_codes = {
            code
            for (code,) in db.query(Function.code).filter(Function.project_id == project_id).all()
        }
        for code, mode_value in modes_raw.items():
            function_code = clean_text(code)
            if function_code not in function_codes:
                errors.append(f"Функция «{function_code}» не найдена в проекте")
                continue
            mode = clean_text(mode_value)
            if mode not in FUNCTION_MODES:
                errors.append(
                    f"Режим функции {function_code} должен быть одним из: "
                    + ", ".join(FUNCTION_MODES)
                )
                continue
            function_modes[function_code] = mode

    lnrn = clean_text(data.get("lnrn"))
    if lnrn and not LNRN_PATTERN.match(lnrn):
        errors.append("Уровень LnRn должен иметь вид L0R1 или L2R0* (уровни 0–3)")
    normalized = {
        "phase_code": phase_code,
        "function_modes": function_modes,
        "lnrn": lnrn,
        "responsible_for_vehicle": clean_text(data.get("responsible_for_vehicle")),
        "onboard_requirements": clean_text(data.get("onboard_requirements")),
        "external_requirements": clean_text(data.get("external_requirements")),
        "compliance_norm": clean_text(data.get("compliance_norm")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def operation_mode_to_dict(record: OperationModeRequirement) -> dict[str, Any]:
    lnrn = clean_text(record.lnrn)
    match = re.match(r"^L(\d)R(\d)", lnrn)
    l_level = int(match.group(1)) if match else None
    r_level = int(match.group(2)) if match else None
    return {
        "id": record.id,
        "project_id": record.project_id,
        "phase_code": record.phase_code,
        "function_modes": dict(record.function_modes or {}),
        "lnrn": lnrn,
        "l_level": l_level,
        "r_level": r_level,
        "responsible_for_vehicle": record.responsible_for_vehicle,
        "onboard_requirements": record.onboard_requirements,
        "external_requirements": record.external_requirements,
        "compliance_norm": record.compliance_norm,
        "notes": record.notes,
    }


# ---------------------------------------------------------------------------
# Экспертная проверка (форма 4.11)
# ---------------------------------------------------------------------------


def validate_review4(
    data: dict[str, Any],
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    expert = clean_text(data.get("expert"))
    if not expert:
        errors.append("Укажите эксперта")
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "other"
    if remark_type not in STAGE4_REVIEW_TYPES:
        errors.append("Вид замечания должен быть одним из: " + ", ".join(STAGE4_REVIEW_TYPES))
    status = clean_text(data.get("status")) or "open"
    if status not in STAGE4_REVIEW_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    return_step = clean_text(data.get("return_step"))
    if return_step and return_step not in STAGE4_REVIEW_RETURN_STEPS:
        errors.append(
            "Возврат к шагу должен быть одним из: " + ", ".join(STAGE4_REVIEW_RETURN_STEPS)
        )
    normalized = {
        "stage": "4",
        "expert": expert,
        "remark": remark,
        "remark_type": remark_type,
        "action": clean_text(data.get("action")),
        "return_step": return_step,
        "status": status,
    }
    return normalized, errors


def review4_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "remark_type_label": STAGE4_REVIEW_TYPE_LABELS.get(
            review.remark_type, review.remark_type
        ),
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
        "status_label": STAGE4_REVIEW_STATUS_LABELS.get(review.status, review.status),
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


# ---------------------------------------------------------------------------
# Критерии К1–К10, снимок и утверждение
# ---------------------------------------------------------------------------


def _cell_violation_text(item: dict[str, Any]) -> str:
    messages = item.get("messages") or []
    text = messages[0] if messages else "нарушение ограничений О1–О7"
    return f"{item['function_code']} / {item['phase_code']}: {text}"


def evaluate_stage4(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет критерии завершения К1–К10 этапа 4."""
    project_id = project.id
    criteria = list(evaluate_stage4_part1(db, project))

    # К5. Нарушений О1–О7 нет.
    problems_k5: list[str] = []
    violations, _per_cell, _cells = _evaluate_cells(db, project)
    for item in violations:
        problems_k5.append(_cell_violation_text(item))
    criteria.append(
        _criterion(
            "К5",
            "Нарушений О1–О7 нет",
            problems_k5,
            "Нарушений ограничений О1–О7 нет, исправленные клетки отмечены",
        )
    )

    # К6. О8 выполнено или введена допустимая диспетчеризация.
    problems_k6: list[str] = []
    workload = workload_summary(db, project)
    if not workload["phases"]:
        problems_k6.append("Нагрузка оператора удалённого центра не рассчитана (форма 4.8)")
    elif workload["o8_satisfied"]:
        if not workload["o8_passed"]:
            problems_k6 = []
    else:
        for warning in workload["warnings"]:
            problems_k6.append(warning)
        if not problems_k6:
            problems_k6.append("Условие О8 не выполнено")
    if workload["phases"] and workload["o8_satisfied"]:
        success_k6 = (
            "О8 выполнено: N·W̄ ≤ W* и P ≤ P*"
            if workload["o8_passed"]
            else "О8 выполнено с диспетчеризацией: средняя нагрузка допустима, ρ < 1"
        )
    else:
        success_k6 = "О8 выполнено"
    criteria.append(
        _criterion(
            "К6",
            "О8 выполнено или введена обоснованная диспетчеризация",
            problems_k6,
            success_k6,
        )
    )

    # К7. Внешние системы описаны.
    problems_k7: list[str] = []
    systems = (
        db.query(ExternalSystem)
        .filter(ExternalSystem.project_id == project_id)
        .order_by(ExternalSystem.id)
        .all()
    )
    if not systems:
        problems_k7.append("Внешние системы ПУЭ не описаны (форма 4.9)")
    for system in systems:
        label = clean_text(system.name) or f"№ {system.id}"
        if not clean_text(system.name):
            problems_k7.append(f"Внешняя система № {system.id}: не указано наименование")
        if not (system.functions or []):
            problems_k7.append(f"Внешняя система «{label}»: не указаны функции")
        if not (system.phases or []):
            problems_k7.append(f"Внешняя система «{label}»: не указаны фазы")
        if system.condition_expression is None:
            problems_k7.append(f"Внешняя система «{label}»: не задано условие ПУЭ")
        if system.role not in EXTERNAL_ROLES:
            problems_k7.append(f"Внешняя система «{label}»: не указана роль")
    criteria.append(
        _criterion(
            "К7",
            "Внешние системы описаны",
            problems_k7,
            "Для всех внешних систем указаны функции, фазы, условие и роль",
        )
    )

    # К8. Режим эксплуатации и ответственный определены на каждой фазе.
    problems_k8: list[str] = []
    phase_codes = project_phase_codes(db, project_id)
    modes = (
        db.query(OperationModeRequirement)
        .filter(OperationModeRequirement.project_id == project_id)
        .order_by(OperationModeRequirement.phase_code, OperationModeRequirement.id)
        .all()
    )
    if not phase_codes:
        problems_k8.append("Фазы этапа 3 не заданы")
    if not modes:
        problems_k8.append("Режим эксплуатации и требования к персоналу не определены (форма 4.10)")
    modes_by_phase = {record.phase_code: record for record in modes}
    for phase_code in phase_codes:
        record = modes_by_phase.get(phase_code)
        if record is None:
            problems_k8.append(f"Фаза {phase_code}: не определён режим эксплуатации")
            continue
        if not clean_text(record.lnrn) or not LNRN_PATTERN.match(clean_text(record.lnrn)):
            problems_k8.append(f"Фаза {phase_code}: не указан корректный уровень LnRn")
        if not clean_text(record.responsible_for_vehicle):
            problems_k8.append(f"Фаза {phase_code}: не назначен ответственный за транспортное средство")
    criteria.append(
        _criterion(
            "К8",
            "Режим эксплуатации и ответственный определены",
            problems_k8,
            "На каждой фазе определены режим эксплуатации, LnRn и ответственный за транспортное средство",
        )
    )

    # К9. Экспертные замечания сняты.
    problems_k9: list[str] = []
    reviews = (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project_id, StageExpertReview.stage == "4")
        .order_by(StageExpertReview.id)
        .all()
    )
    open_reviews = [review for review in reviews if review.status != "closed"]
    if open_reviews:
        problems_k9.append(f"Не снято замечаний экспертов: {len(open_reviews)}")
    criteria.append(
        _criterion(
            "К9",
            "Замечания экспертов сняты, результаты утверждены версией 1.0.0",
            problems_k9,
            "Экспертные замечания сняты. Результаты этапа 4 готовы к утверждению версии 1.0.0",
        )
    )

    # К10. Для каждой функции принят тур и рассчитана значимость применимых параметров.
    criteria.append(
        _criterion(
            "К10",
            "Для каждой функции проведена и принята экспертная оценка значимости параметров",
            expert_assessment_problems(db, project),
            "Для каждой функции принят тур, рассчитаны оценки и значимость применимых параметров",
        )
    )
    return criteria


def stage4_fo_snapshot(db: Session, project: Project) -> dict[str, Any]:
    project_id = project.id
    cells = (
        db.query(FunctionalMappingCell)
        .filter(FunctionalMappingCell.project_id == project_id)
        .order_by(FunctionalMappingCell.function_code, FunctionalMappingCell.phase_code)
        .all()
    )
    workload = (
        db.query(WorkloadPhase)
        .filter(WorkloadPhase.project_id == project_id)
        .order_by(WorkloadPhase.phase_code, WorkloadPhase.id)
        .all()
    )
    systems = (
        db.query(ExternalSystem)
        .filter(ExternalSystem.project_id == project_id)
        .order_by(ExternalSystem.id)
        .all()
    )
    modes = (
        db.query(OperationModeRequirement)
        .filter(OperationModeRequirement.project_id == project_id)
        .order_by(OperationModeRequirement.phase_code, OperationModeRequirement.id)
        .all()
    )
    reviews = (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project_id, StageExpertReview.stage == "4")
        .order_by(StageExpertReview.id)
        .all()
    )
    return {
        "fo_cells": [fo_cell_to_dict(cell) for cell in cells],
        "workload_phases": [workload_to_dict(record) for record in workload],
        "workload": workload_summary(db, project),
        "external_systems": [external_system_to_dict(record) for record in systems],
        "operation_modes": [operation_mode_to_dict(record) for record in modes],
        "expert_reviews": [review4_to_dict(review) for review in reviews],
        "expert_assessment": expertise_snapshot(db, project),
    }


def approve_stage4(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 4 версии 1.0.0 при выполнении критериев К1–К10."""
    criteria = evaluate_stage4(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage4Error([f"Не выполнены критерии этапа 4. {details}"])
    snapshot = stage4_fo_snapshot(db, project)
    stored_criteria = []
    for item in criteria:
        if item["code"] == "К9":
            stored_criteria.append(
                {
                    **item,
                    "message": "Экспертные замечания сняты. Результаты этапа 4 утверждены в версии 1.0.0",
                }
            )
        else:
            stored_criteria.append(item)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "4")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="4")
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


__all__ = [
    "CONSTRAINT_CODES",
    "DA_BY_MODE",
    "DA_LABELS",
    "DA_VALUES",
    "DEFAULT_OMEGA",
    "EXTERNAL_ROLES",
    "EXTERNAL_ROLE_LABELS",
    "LNRN_PATTERN",
    "MODE_RANK",
    "STAGE4_REVIEW_RETURN_STEPS",
    "STAGE4_REVIEW_STATUSES",
    "STAGE4_REVIEW_STATUS_LABELS",
    "STAGE4_REVIEW_TYPES",
    "STAGE4_REVIEW_TYPE_LABELS",
    "VIOLATION_LABELS",
    "approve_stage4",
    "da_for_mode",
    "default_omega",
    "evaluate_stage4",
    "external_system_to_dict",
    "fo_cell_to_dict",
    "fo_cells_view",
    "generate_cells",
    "is_f6_function",
    "merge_workload_settings",
    "operation_mode_to_dict",
    "review4_to_dict",
    "simultaneous_probability",
    "stage4_fo_snapshot",
    "validate_cell_payload",
    "validate_cells",
    "validate_external_system",
    "validate_operation_mode",
    "validate_review4",
    "validate_workload_phase",
    "workload_summary",
    "workload_to_dict",
]
