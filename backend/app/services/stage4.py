import copy
import math
import re
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import (
    ChannelAdmissibility,
    ControlLink,
    ExternalSystem,
    Function,
    FunctionalMappingCell,
    OperationModeRequirement,
    Parameter,
    PathSet,
    Project,
    StageExpertReview,
    StageProgress,
    SystemElement,
    TripPhase,
    WorkloadPhase,
)
from app.services.stage2_statements import active_classification
from app.services.stage3 import project_settings

FUNCTION_CODE_PREFIX = "ФН-"
ELEMENT_CODE_PREFIX = "ЭЛ-"

IMPLEMENTATION_STAGE_KEYS = ("obtain", "analyze", "decide", "execute")
IMPLEMENTATION_STAGE_LABELS = {
    "obtain": "Получение данных",
    "analyze": "Анализ",
    "decide": "Решение",
    "execute": "Исполнение",
}
EXECUTOR_VALUES = ("Ч", "Совм.", "А")
EXECUTOR_LABELS = {"Ч": "Человек", "Совм.": "Совместно", "А": "Автоматика"}

AGENTS = ("A", "R", "L", "E")
AGENT_LABELS = {
    "A": "Автоматика",
    "R": "Удалённый оператор",
    "L": "Оператор на борту",
    "E": "Внешняя служба",
}

FUNCTION_MODES = ("ВЫКЛ", "НУ", "КУ", "ОА")
LINK_KINDS = ("control", "feedback", "organizational")
LINK_KIND_LABELS = {
    "control": "Управляющее воздействие",
    "feedback": "Обратная связь",
    "organizational": "Организационная",
}
CONTROL_METHODS = ("измерение", "прогноз", "суррогат", "запрет")
CONTROL_METHOD_LABELS = {
    "измерение": "Измерение",
    "прогноз": "Прогноз",
    "суррогат": "Суррогат",
    "запрет": "Запрет",
}

DEFAULT_STAGE4_THRESHOLDS = {
    "l_max_nu_sec": 2.0,
    "l_max_ku_sec": 2.0,
    "b_min_mbps": 0.1,
    "eta_min": 0.95,
}

MEASUREMENT_KEYS = (
    "sources",
    "accuracy_operating",
    "update_rate_hz",
    "latency_sec",
    "receiver",
    "forecast_horizon_sec",
    "surrogate",
    "control_by_phase",
    "expansion_measure",
)


class Stage4Error(ValueError):
    """Ошибка проверки данных или критериев этапа 4."""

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
        try:
            number = float(value.replace(",", ".").strip())
        except ValueError:
            return default
        return number if math.isfinite(number) else default
    return default


def _next_code(db: Session, model: type, project_id: int, prefix: str) -> str:
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    max_number = 0
    for (code,) in db.query(model.code).filter(model.project_id == project_id).all():
        match = pattern.match(code or "")
        if match:
            max_number = max(max_number, int(match.group(1)))
    return f"{prefix}{max_number + 1:02d}"


def next_function_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код функции вида ФН-01."""
    return _next_code(db, Function, project_id, FUNCTION_CODE_PREFIX)


def next_element_code(db: Session, project_id: int) -> str:
    """Возвращает следующий свободный код элемента вида ЭЛ-01."""
    return _next_code(db, SystemElement, project_id, ELEMENT_CODE_PREFIX)


def next_path_set_number(
    db: Session, project_id: int, function_code: str, agent: str
) -> int:
    """Возвращает следующий номер набора путей для функции и агента."""
    numbers = [
        int(number or 0)
        for (number,) in db.query(PathSet.set_number)
        .filter(
            PathSet.project_id == project_id,
            PathSet.function_code == function_code,
            PathSet.agent == agent,
        )
        .all()
    ]
    return max(numbers, default=0) + 1


def next_link_number(db: Session, project_id: int) -> int:
    """Возвращает следующий номер связи структуры управления."""
    numbers = [
        int(number or 0)
        for (number,) in db.query(ControlLink.number)
        .filter(ControlLink.project_id == project_id)
        .all()
    ]
    return max(numbers, default=0) + 1


def project_phase_codes(db: Session, project_id: int) -> list[str]:
    """Коды фаз этапа 3 в порядке их следования."""
    return [
        code
        for (code,) in db.query(TripPhase.code)
        .filter(TripPhase.project_id == project_id)
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
        if clean_text(code)
    ]


def resolve_channel_thresholds(db: Session, project: Project) -> dict[str, float]:
    """Пороги допустимости каналов: project.settings.stage4, плоские ключи, профиль, умолчания."""
    settings = project_settings(db, project)
    thresholds = dict(DEFAULT_STAGE4_THRESHOLDS)
    for key in DEFAULT_STAGE4_THRESHOLDS:
        value = _as_float(settings.get(key))
        if value is not None:
            thresholds[key] = value
    project_settings_raw = project.settings if isinstance(project.settings, dict) else {}
    nested = project_settings_raw.get("stage4")
    if isinstance(nested, dict):
        for key in DEFAULT_STAGE4_THRESHOLDS:
            value = _as_float(nested.get(key))
            if value is not None:
                thresholds[key] = value
    return thresholds


# ---------------------------------------------------------------------------
# Сериализация
# ---------------------------------------------------------------------------


def function_to_dict(record: Function) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "code": record.code,
        "name": record.name,
        "tasks": record.tasks,
        "norm_requirement_code": record.norm_requirement_code,
        "is_critical": record.is_critical,
        "phase_codes": list(record.phase_codes or []),
        "implementation_stages": dict(record.implementation_stages or {}),
        "supervision": record.supervision,
        "mode": record.mode,
        "depends_on": list(record.depends_on or []),
        "typical_function": record.typical_function,
        "notes": record.notes,
        "sort_order": record.sort_order,
        "created_at": _iso(record.created_at),
        "updated_at": _iso(record.updated_at),
    }


def element_to_dict(record: SystemElement) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "code": record.code,
        "name": record.name,
        "kind": record.kind,
        "is_external": record.is_external,
        "power_source": record.power_source,
        "comm_channel": record.comm_channel,
        "notes": record.notes,
    }


def path_set_to_dict(record: PathSet) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "function_code": record.function_code,
        "agent": record.agent,
        "agent_label": AGENT_LABELS.get(record.agent, record.agent),
        "set_number": record.set_number,
        "elements": list(record.elements or []),
        "common_element": record.common_element,
        "redundancy": record.redundancy,
        "stability_method": record.stability_method,
        "designer_requirement": record.designer_requirement,
        "notes": record.notes,
    }


def link_to_dict(record: ControlLink) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "number": record.number,
        "kind": record.kind,
        "kind_label": LINK_KIND_LABELS.get(record.kind, record.kind),
        "from_agent": record.from_agent,
        "to_agent": record.to_agent,
        "content": record.content,
        "channel": record.channel,
        "l95_sec": record.l95_sec,
        "bandwidth_mbps": record.bandwidth_mbps,
        "availability_eta": record.availability_eta,
    }


def admissibility_to_dict(record: ChannelAdmissibility) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "phase_code": record.phase_code,
        "channel": record.channel,
        "l95_sec": record.l95_sec,
        "bandwidth_mbps": record.bandwidth_mbps,
        "availability_eta": record.availability_eta,
        "nu_from_center_allowed": record.nu_from_center_allowed,
        "ku_with_center_supervision_allowed": record.ku_with_center_supervision_allowed,
        "backup_channel": record.backup_channel,
        "notes": record.notes,
    }


# ---------------------------------------------------------------------------
# Валидация форм 4.1–4.5
# ---------------------------------------------------------------------------


def normalize_implementation_stages(value: Any) -> tuple[dict[str, str], list[str]]:
    """Проверяет этапы исполнения: ключи obtain, analyze, decide, execute."""
    errors: list[str] = []
    if not isinstance(value, dict):
        return {}, ["Этапы исполнения функции должны быть объектом"]
    normalized: dict[str, str] = {}
    for key in IMPLEMENTATION_STAGE_KEYS:
        if key not in value:
            errors.append(
                f"Не задан исполнитель этапа «{IMPLEMENTATION_STAGE_LABELS[key]}» ({key})"
            )
            continue
        executor = clean_text(value.get(key))
        if executor not in EXECUTOR_VALUES:
            errors.append(
                f"Исполнитель этапа «{IMPLEMENTATION_STAGE_LABELS[key]}» должен быть одним из: "
                + ", ".join(EXECUTOR_VALUES)
            )
            continue
        normalized[key] = executor
    for key in value:
        if key not in IMPLEMENTATION_STAGE_KEYS:
            errors.append(f"Неизвестный этап исполнения функции: {key}")
    return normalized, errors


def normalize_phase_codes(
    db: Session, project_id: int, value: Any
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Фазы функции должны быть массивом кодов фаз"]
    existing = set(project_phase_codes(db, project_id))
    codes: list[str] = []
    for index, item in enumerate(value, start=1):
        code = clean_text(item)
        if not code:
            errors.append(f"Фаза функции {index}: пустой код")
            continue
        if code not in existing:
            errors.append(f"Фаза «{code}» не найдена в проекте")
            continue
        if code not in codes:
            codes.append(code)
    return codes, errors


def _dependency_graph(
    db: Session, project_id: int, exclude_id: int | None = None
) -> dict[str, list[str]]:
    graph: dict[str, list[str]] = {}
    records = db.query(Function).filter(Function.project_id == project_id).all()
    for record in records:
        if exclude_id is not None and record.id == exclude_id:
            continue
        graph[record.code] = [clean_text(item) for item in (record.depends_on or [])]
    return graph


def _find_cycle(graph: dict[str, list[str]]) -> list[str] | None:
    state: dict[str, int] = {}
    stack: list[str] = []

    def visit(node: str) -> list[str] | None:
        state[node] = 1
        stack.append(node)
        for dependency in graph.get(node, []):
            if dependency not in graph:
                continue
            if state.get(dependency) == 1:
                start = stack.index(dependency)
                return stack[start:] + [dependency]
            if state.get(dependency, 0) == 0:
                found = visit(dependency)
                if found is not None:
                    return found
        stack.pop()
        state[node] = 2
        return None

    for node in graph:
        if state.get(node, 0) == 0:
            found = visit(node)
            if found is not None:
                return found
    return None


def normalize_depends_on(
    db: Session,
    project_id: int,
    value: Any,
    *,
    self_code: str | None = None,
    self_id: int | None = None,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Зависимости функции должны быть массивом кодов функций"]
    existing = {
        code
        for (code,) in db.query(Function.code)
        .filter(Function.project_id == project_id)
        .all()
    }
    dependencies: list[str] = []
    for index, item in enumerate(value, start=1):
        code = clean_text(item)
        if not code:
            errors.append(f"Зависимость {index}: пустой код функции")
            continue
        if self_code is not None and code == self_code:
            errors.append("Функция не может зависеть от самой себя")
            continue
        if code not in existing:
            errors.append(f"Зависимая функция «{code}» не найдена в проекте")
            continue
        if code not in dependencies:
            dependencies.append(code)
    if not errors:
        graph = _dependency_graph(db, project_id, exclude_id=self_id)
        if self_code is not None:
            graph[self_code] = dependencies
        else:
            graph[f"__new_{len(graph)}"] = dependencies
        cycle = _find_cycle(graph)
        if cycle is not None:
            errors.append("Зависимости функций образуют цикл: " + " → ".join(cycle))
    return dependencies, errors


def validate_function(
    db: Session, project_id: int, data: dict[str, Any], function_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    existing = db.get(Function, function_id) if function_id is not None else None
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование функции")
    code = clean_text(data.get("code"))
    if not code:
        code = existing.code if existing is not None else next_function_code(db, project_id)
    query = db.query(Function).filter(Function.project_id == project_id, Function.code == code)
    if function_id is not None:
        query = query.filter(Function.id != function_id)
    if query.first() is not None:
        errors.append(f"Функция с кодом «{code}» уже существует в проекте")

    is_critical = data.get("is_critical")
    if not isinstance(is_critical, bool):
        is_critical = bool(is_critical)
    phase_codes, phase_errors = normalize_phase_codes(db, project_id, data.get("phase_codes"))
    errors.extend(phase_errors)
    implementation_stages, stage_errors = normalize_implementation_stages(
        data.get("implementation_stages")
    )
    errors.extend(stage_errors)
    mode = clean_text(data.get("mode")) or "ВЫКЛ"
    if mode not in FUNCTION_MODES:
        errors.append("Режим функции должен быть одним из: " + ", ".join(FUNCTION_MODES))
    depends_on, dependency_errors = normalize_depends_on(
        db,
        project_id,
        data.get("depends_on"),
        self_code=code if existing is not None else None,
        self_id=function_id,
    )
    errors.extend(dependency_errors)
    norm_code = clean_text(data.get("norm_requirement_code"))
    sort_order = data.get("sort_order", 0)
    if isinstance(sort_order, bool) or not isinstance(sort_order, int) or sort_order < 0:
        errors.append("Порядок сортировки должен быть неотрицательным целым числом")
        sort_order = 0
    normalized = {
        "code": code,
        "name": name,
        "tasks": clean_text(data.get("tasks")),
        "norm_requirement_code": norm_code or None,
        "is_critical": is_critical,
        "phase_codes": phase_codes,
        "implementation_stages": implementation_stages,
        "supervision": clean_text(data.get("supervision")),
        "mode": mode,
        "depends_on": depends_on,
        "typical_function": clean_text(data.get("typical_function")),
        "notes": clean_text(data.get("notes")),
        "sort_order": sort_order,
    }
    return normalized, errors


def validate_element(
    db: Session, project_id: int, data: dict[str, Any], element_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    existing = db.get(SystemElement, element_id) if element_id is not None else None
    code = clean_text(data.get("code"))
    if not code:
        code = existing.code if existing is not None else next_element_code(db, project_id)
    query = db.query(SystemElement).filter(
        SystemElement.project_id == project_id, SystemElement.code == code
    )
    if element_id is not None:
        query = query.filter(SystemElement.id != element_id)
    if query.first() is not None:
        errors.append(f"Элемент с кодом «{code}» уже существует в проекте")
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование элемента")
    kind = clean_text(data.get("kind"))
    if not kind:
        errors.append("Укажите вид элемента")
    normalized = {
        "code": code,
        "name": name,
        "kind": kind,
        "is_external": bool(data.get("is_external", False)),
        "power_source": clean_text(data.get("power_source")),
        "comm_channel": clean_text(data.get("comm_channel")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def validate_path_set(
    db: Session, project_id: int, data: dict[str, Any], path_set_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    function_code = clean_text(data.get("function_code"))
    function = (
        db.query(Function)
        .filter(Function.project_id == project_id, Function.code == function_code)
        .first()
    )
    if not function_code:
        errors.append("Укажите функцию для набора путей")
    elif function is None:
        errors.append(f"Функция «{function_code}» не найдена в проекте")
    agent = clean_text(data.get("agent"))
    if agent not in AGENTS:
        errors.append("Агент набора путей должен быть одним из: " + ", ".join(AGENTS))
    set_number = data.get("set_number")
    if set_number is None or set_number == 0:
        if function_code and agent in AGENTS:
            set_number = next_path_set_number(db, project_id, function_code, agent)
        else:
            set_number = 1
    if isinstance(set_number, bool) or not isinstance(set_number, int) or set_number < 1:
        errors.append("Номер набора должен быть положительным целым числом")
        set_number = 1
    if function_code and agent in AGENTS:
        query = db.query(PathSet).filter(
            PathSet.project_id == project_id,
            PathSet.function_code == function_code,
            PathSet.agent == agent,
            PathSet.set_number == set_number,
        )
        if path_set_id is not None:
            query = query.filter(PathSet.id != path_set_id)
        if query.first() is not None:
            errors.append(
                f"Набор № {set_number} для функции «{function_code}» и агента {agent} уже существует"
            )
    elements_raw = data.get("elements")
    elements: list[str] = []
    if not isinstance(elements_raw, list):
        errors.append("Элементы набора путей должны быть массивом кодов элементов")
    else:
        existing_codes = {
            code
            for (code,) in db.query(SystemElement.code)
            .filter(SystemElement.project_id == project_id)
            .all()
        }
        for index, item in enumerate(elements_raw, start=1):
            code = clean_text(item)
            if not code:
                errors.append(f"Элемент {index}: пустой код")
                continue
            if code not in existing_codes:
                errors.append(f"Элемент «{code}» не найден в проекте")
                continue
            if code not in elements:
                elements.append(code)
        if not elements and not errors:
            errors.append("Укажите хотя бы один элемент набора путей")
    redundancy = data.get("redundancy", 1)
    if isinstance(redundancy, bool) or not isinstance(redundancy, int) or redundancy < 1:
        errors.append("Кратность резервирования r должна быть целым числом не меньше 1")
        redundancy = 1
    normalized = {
        "function_code": function_code,
        "agent": agent,
        "set_number": set_number,
        "elements": elements,
        "common_element": "",
        "redundancy": redundancy,
        "stability_method": clean_text(data.get("stability_method")),
        "designer_requirement": clean_text(data.get("designer_requirement")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def validate_control_link(
    db: Session, project_id: int, data: dict[str, Any], link_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    number = data.get("number")
    if number is None or number == 0:
        number = next_link_number(db, project_id)
    if isinstance(number, bool) or not isinstance(number, int) or number < 1:
        errors.append("Номер связи должен быть положительным целым числом")
        number = 1
    kind = clean_text(data.get("kind")) or "control"
    if kind not in LINK_KINDS:
        errors.append("Вид связи должен быть одним из: " + ", ".join(LINK_KINDS))
    from_agent = clean_text(data.get("from_agent"))
    to_agent = clean_text(data.get("to_agent"))
    if not from_agent:
        errors.append("Укажите источник связи")
    if not to_agent:
        errors.append("Укажите получателя связи")
    channel = clean_text(data.get("channel"))
    metrics: dict[str, float | None] = {}
    for field, label, minimum, maximum in (
        ("l95_sec", "Задержка l₉₅", 0.0, None),
        ("bandwidth_mbps", "Пропускная способность b", 0.0, None),
        ("availability_eta", "Доступность η", 0.0, 1.0),
    ):
        raw = data.get(field)
        if raw is None or raw == "":
            metrics[field] = None
            continue
        value = _as_float(raw)
        if value is None:
            errors.append(f"{label}: укажите число")
            metrics[field] = None
            continue
        if value < minimum or (maximum is not None and value > maximum):
            if maximum is not None:
                errors.append(f"{label} должна быть числом от {minimum:g} до {maximum:g}")
            else:
                errors.append(f"{label} не может быть отрицательной")
            metrics[field] = None
            continue
        metrics[field] = value
    normalized = {
        "number": number,
        "kind": kind,
        "from_agent": from_agent,
        "to_agent": to_agent,
        "content": clean_text(data.get("content")),
        "channel": channel,
        "l95_sec": metrics["l95_sec"],
        "bandwidth_mbps": metrics["bandwidth_mbps"],
        "availability_eta": metrics["availability_eta"],
    }
    return normalized, errors


def validate_admissibility(
    db: Session,
    project_id: int,
    data: dict[str, Any],
    record_id: int | None = None,
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите фазу (участок)")
    elif phase_code not in set(project_phase_codes(db, project_id)):
        errors.append(f"Фаза «{phase_code}» не найдена в проекте")
    channel = clean_text(data.get("channel"))
    if not channel:
        errors.append("Укажите канал связи")
    if phase_code and channel:
        query = db.query(ChannelAdmissibility).filter(
            ChannelAdmissibility.project_id == project_id,
            ChannelAdmissibility.phase_code == phase_code,
            ChannelAdmissibility.channel == channel,
        )
        if record_id is not None:
            query = query.filter(ChannelAdmissibility.id != record_id)
        if query.first() is not None:
            errors.append(f"Канал «{channel}» для фазы {phase_code} уже задан")
    metrics: dict[str, float | None] = {}
    for field, label, minimum, maximum in (
        ("l95_sec", "Задержка l₉₅", 0.0, None),
        ("bandwidth_mbps", "Пропускная способность b", 0.0, None),
        ("availability_eta", "Доступность η", 0.0, 1.0),
    ):
        raw = data.get(field)
        if raw is None or raw == "":
            metrics[field] = None
            continue
        value = _as_float(raw)
        if value is None:
            errors.append(f"{label}: укажите число")
            metrics[field] = None
            continue
        if value < minimum or (maximum is not None and value > maximum):
            if maximum is not None:
                errors.append(f"{label} должна быть числом от {minimum:g} до {maximum:g}")
            else:
                errors.append(f"{label} не может быть отрицательной")
            metrics[field] = None
            continue
        metrics[field] = value
    normalized = {
        "phase_code": phase_code,
        "channel": channel,
        "l95_sec": metrics["l95_sec"],
        "bandwidth_mbps": metrics["bandwidth_mbps"],
        "availability_eta": metrics["availability_eta"],
        "nu_from_center_allowed": bool(data.get("nu_from_center_allowed", False)),
        "ku_with_center_supervision_allowed": bool(
            data.get("ku_with_center_supervision_allowed", False)
        ),
        "backup_channel": clean_text(data.get("backup_channel")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


# ---------------------------------------------------------------------------
# Наборы путей, ЕТО и проверка 4.2а
# ---------------------------------------------------------------------------


def compute_common_elements(db: Session, project_id: int) -> dict[tuple[str, str], str]:
    """Пересчитывает ЕТО как пересечение элементов наборов функции и агента."""
    records = (
        db.query(PathSet)
        .filter(PathSet.project_id == project_id)
        .order_by(PathSet.function_code, PathSet.agent, PathSet.set_number, PathSet.id)
        .all()
    )
    groups: dict[tuple[str, str], list[PathSet]] = {}
    for record in records:
        groups.setdefault((record.function_code, record.agent), []).append(record)
    result: dict[tuple[str, str], str] = {}
    for key, items in groups.items():
        if len(items) < 2:
            common = ""
        else:
            sets = [list(dict.fromkeys(item.elements or [])) for item in items]
            shared = [code for code in sets[0] if all(code in other for other in sets[1:])]
            common = ", ".join(shared)
        result[key] = common
        for item in items:
            item.common_element = common
    db.flush()
    return result


def check_path_sets(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверка 4.2а: у критичных функций есть путь и r ≥ 2 либо компенсация."""
    functions = (
        db.query(Function)
        .filter(Function.project_id == project.id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    path_sets = (
        db.query(PathSet)
        .filter(PathSet.project_id == project.id)
        .order_by(PathSet.function_code, PathSet.agent, PathSet.set_number, PathSet.id)
        .all()
    )
    by_function: dict[str, list[PathSet]] = {}
    for record in path_sets:
        by_function.setdefault(record.function_code, []).append(record)
    violations: list[dict[str, Any]] = []
    for function in functions:
        if not function.is_critical:
            continue
        sets = by_function.get(function.code, [])
        if not sets:
            violations.append(
                {
                    "function_code": function.code,
                    "function_name": function.name,
                    "kind": "no_paths",
                    "message": (
                        f"Критичная функция {function.code} «{function.name}» не имеет набора путей"
                    ),
                }
            )
            continue
        effective_redundancy = 1 if any(item.common_element for item in sets) else max(
            int(item.redundancy or 1) for item in sets
        )
        compensation = any(clean_text(item.stability_method) for item in sets)
        if effective_redundancy < 2 and not compensation:
            violations.append(
                {
                    "function_code": function.code,
                    "function_name": function.name,
                    "kind": "low_redundancy",
                    "message": (
                        f"Критичная функция {function.code} «{function.name}» имеет r = "
                        f"{effective_redundancy} и не имеет способа компенсации"
                    ),
                    "redundancy": effective_redundancy,
                }
            )
    return violations


def path_set_check_result(db: Session, project: Project) -> dict[str, Any]:
    violations = check_path_sets(db, project)
    critical = (
        db.query(Function)
        .filter(Function.project_id == project.id, Function.is_critical.is_(True))
        .count()
    )
    return {
        "critical_count": critical,
        "violations": violations,
        "ok": len(violations) == 0,
    }


# ---------------------------------------------------------------------------
# Допустимость каналов
# ---------------------------------------------------------------------------


def evaluate_channel_flags(
    l95_sec: float | None,
    bandwidth_mbps: float | None,
    availability_eta: float | None,
    thresholds: dict[str, float],
) -> tuple[bool, bool]:
    """Флаги допустимости НУ и КУ из удалённого центра по порогам."""
    if l95_sec is None or bandwidth_mbps is None or availability_eta is None:
        return False, False
    eps = 1e-9
    bandwidth_ok = bandwidth_mbps >= thresholds["b_min_mbps"] - eps
    availability_ok = availability_eta >= thresholds["eta_min"] - eps
    nu_ok = l95_sec <= thresholds["l_max_nu_sec"] + eps and bandwidth_ok and availability_ok
    ku_ok = l95_sec <= thresholds["l_max_ku_sec"] + eps and bandwidth_ok and availability_ok
    return nu_ok, ku_ok


def compute_channel_admissibility(
    db: Session, project: Project, settings: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Пересчитывает и сохраняет флаги допустимости НУ и КУ для записей формы 4.5."""
    del settings  # пороги читаются из настроек проекта и профиля
    thresholds = resolve_channel_thresholds(db, project)
    records = (
        db.query(ChannelAdmissibility)
        .filter(ChannelAdmissibility.project_id == project.id)
        .order_by(
            ChannelAdmissibility.phase_code,
            ChannelAdmissibility.channel,
            ChannelAdmissibility.id,
        )
        .all()
    )
    result: list[dict[str, Any]] = []
    for record in records:
        nu_ok, ku_ok = evaluate_channel_flags(
            record.l95_sec, record.bandwidth_mbps, record.availability_eta, thresholds
        )
        record.nu_from_center_allowed = nu_ok
        record.ku_with_center_supervision_allowed = ku_ok
        result.append(admissibility_to_dict(record))
    db.flush()
    return result


# ---------------------------------------------------------------------------
# Паспорта измерений (форма 4.6)
# ---------------------------------------------------------------------------


def normalize_measurement_update(
    db: Session,
    project_id: int,
    existing: dict[str, Any] | None,
    payload: dict[str, Any],
) -> tuple[dict[str, Any], list[str]]:
    """Нормализует частичное обновление measurement с сохранением прочих ключей."""
    errors: list[str] = []
    merged = copy.deepcopy(existing or {})
    for key in payload:
        if key not in MEASUREMENT_KEYS:
            errors.append(f"Неизвестное поле сведений об измерении: {key}")
    if "sources" in payload:
        sources = payload.get("sources")
        if sources is None:
            merged["sources"] = {"main": "", "backup": []}
        elif not isinstance(sources, dict):
            errors.append("Источники данных должны быть объектом с полями main и backup")
        else:
            main = clean_text(sources.get("main"))
            backup_raw = sources.get("backup", [])
            backup: list[str] = []
            if backup_raw is None:
                backup_raw = []
            if not isinstance(backup_raw, list):
                errors.append("Резервные источники данных должны быть массивом")
            else:
                for index, item in enumerate(backup_raw, start=1):
                    text = clean_text(item)
                    if not text:
                        errors.append(f"Резервный источник {index}: пустое значение")
                        continue
                    backup.append(text)
            merged["sources"] = {"main": main, "backup": backup}
    for key in ("accuracy_operating", "receiver", "surrogate", "expansion_measure"):
        if key in payload:
            value = payload.get(key)
            if value is not None and not isinstance(value, str):
                errors.append(f"Поле «{key}» должно быть строкой")
                continue
            text = clean_text(value)
            merged[key] = text or None
    for key, label in (
        ("update_rate_hz", "Частота обновления"),
        ("latency_sec", "Задержка"),
        ("forecast_horizon_sec", "Горизонт прогноза"),
    ):
        if key in payload:
            raw = payload.get(key)
            if raw is None or raw == "":
                merged[key] = None
                continue
            value = _as_float(raw)
            if value is None or value < 0:
                errors.append(f"{label} должна быть неотрицательным числом")
                continue
            merged[key] = value
    if "control_by_phase" in payload:
        raw = payload.get("control_by_phase")
        if raw is None:
            merged["control_by_phase"] = {}
        elif not isinstance(raw, dict):
            errors.append("Способы контроля по фазам должны быть объектом")
        else:
            existing_phases = set(project_phase_codes(db, project_id))
            control: dict[str, str] = {}
            for phase_code, method in raw.items():
                code = clean_text(phase_code)
                if code not in existing_phases:
                    errors.append(f"Фаза «{code}» не найдена в проекте")
                    continue
                text = clean_text(method)
                if text not in CONTROL_METHODS:
                    errors.append(
                        f"Способ контроля для фазы {code} должен быть одним из: "
                        + ", ".join(CONTROL_METHODS)
                    )
                    continue
                control[code] = text
            merged["control_by_phase"] = control
    return merged, errors


def measurement_issues(
    parameter: Parameter, phase_codes: list[str]
) -> list[dict[str, str]]:
    """Список пробелов в паспорте измерения параметра."""
    measurement = parameter.measurement if isinstance(parameter.measurement, dict) else {}
    issues: list[dict[str, str]] = []
    sources = measurement.get("sources") if isinstance(measurement.get("sources"), dict) else {}
    if not clean_text(sources.get("main")):
        issues.append({"key": "sources.main", "label": "Основной источник данных"})
    if not clean_text(measurement.get("accuracy_operating")):
        issues.append(
            {"key": "accuracy_operating", "label": "Погрешность в рабочих условиях"}
        )
    if _as_float(measurement.get("update_rate_hz")) is None:
        issues.append({"key": "update_rate_hz", "label": "Частота обновления"})
    if not clean_text(measurement.get("receiver")):
        issues.append({"key": "receiver", "label": "Получатель значения"})
    control = (
        measurement.get("control_by_phase")
        if isinstance(measurement.get("control_by_phase"), dict)
        else {}
    )
    for phase_code in phase_codes:
        method = clean_text(control.get(phase_code))
        if method not in CONTROL_METHODS:
            issues.append(
                {
                    "key": f"control_by_phase.{phase_code}",
                    "label": f"Способ контроля для фазы {phase_code}",
                }
            )
    return issues


def classification_parameters(db: Session, project_id: int) -> list[Parameter]:
    classification = active_classification(db, project_id)
    if classification is None:
        return []
    return (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .order_by(Parameter.layer_code, Parameter.code, Parameter.id)
        .all()
    )


def measurement_completeness(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет полноту паспортов значимых параметров на всех фазах проекта."""
    from app.services.stage4_expert import significant_parameter_codes

    phase_codes = project_phase_codes(db, project.id)
    significant_codes = significant_parameter_codes(db, project.id)
    gaps: list[dict[str, Any]] = []
    for parameter in classification_parameters(db, project.id):
        if parameter.code not in significant_codes:
            continue
        issues = measurement_issues(parameter, phase_codes)
        if not issues:
            continue
        gaps.append(
            {
                "parameter_id": parameter.id,
                "parameter_code": parameter.code,
                "parameter_name": parameter.name,
                "missing": [item["key"] for item in issues],
                "labels": [item["label"] for item in issues],
                "message": (
                    f"Параметр {parameter.code} «{parameter.name}»: не заполнено – "
                    + ", ".join(item["label"] for item in issues)
                ),
            }
        )
    return gaps


def measurement_to_dict(
    parameter: Parameter, phase_codes: list[str], is_significant: bool
) -> dict[str, Any]:
    issues = measurement_issues(parameter, phase_codes)
    return {
        "id": parameter.id,
        "code": parameter.code,
        "name": parameter.name,
        "layer_code": parameter.layer_code,
        "is_significant": is_significant,
        "measurement": parameter.measurement or {},
        "missing": [item["key"] for item in issues],
        "missing_labels": [item["label"] for item in issues],
        "complete": len(issues) == 0,
    }


# ---------------------------------------------------------------------------
# Критерии К1–К4 (часть 1) и сводка
# ---------------------------------------------------------------------------


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def evaluate_stage4_part1(db: Session, project: Project) -> list[dict[str, Any]]:
    """Предварительные проверки К1–К4 этапа 4, относящиеся к части 1."""
    project_id = project.id
    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    path_sets = (
        db.query(PathSet)
        .filter(PathSet.project_id == project_id)
        .order_by(PathSet.function_code, PathSet.agent, PathSet.set_number, PathSet.id)
        .all()
    )
    links = (
        db.query(ControlLink)
        .filter(ControlLink.project_id == project_id)
        .order_by(ControlLink.number, ControlLink.id)
        .all()
    )
    admissibility = (
        db.query(ChannelAdmissibility)
        .filter(ChannelAdmissibility.project_id == project_id)
        .all()
    )
    phases = project_phase_codes(db, project_id)

    # К1. Функции заданы, режимы назначены на всех фазах.
    problems_k1: list[str] = []
    if not functions:
        problems_k1.append("Функции не заданы (форма 4.1)")
    if not phases:
        problems_k1.append("Фазы этапа 3 не заданы")
    function_codes = {function.code for function in functions}
    for function in functions:
        if not (function.phase_codes or []):
            problems_k1.append(f"Функция {function.code} не привязана ни к одной фазе")
        if function.mode not in FUNCTION_MODES:
            problems_k1.append(f"Функция {function.code}: недопустимый режим")
    for phase_code in phases:
        if functions and not any(phase_code in (item.phase_codes or []) for item in functions):
            problems_k1.append(f"Для фазы {phase_code} не заданы функции и режимы")
    for function in functions:
        for dependency in function.depends_on or []:
            if dependency not in function_codes:
                problems_k1.append(
                    f"Функция {function.code} зависит от несуществующей функции {dependency}"
                )

    # К2. У каждой функции есть путь, критичные имеют r ≥ 2 или компенсацию.
    problems_k2: list[str] = []
    function_with_paths = {item.function_code for item in path_sets}
    for function in functions:
        if function.code not in function_with_paths:
            problems_k2.append(f"У функции {function.code} нет набора путей (форма 4.3)")
    for violation in check_path_sets(db, project):
        problems_k2.append(violation["message"])

    # К3. Контуры замкнуты, каналы заданы по фазам.
    problems_k3: list[str] = []
    if not links:
        problems_k3.append("Связи структуры управления не заданы (форма 4.4)")
    for link in links:
        if not clean_text(link.channel):
            problems_k3.append(f"Связь № {link.number}: не указан канал")
        if not clean_text(link.from_agent) or not clean_text(link.to_agent):
            problems_k3.append(f"Связь № {link.number}: не указаны отправитель и получатель")
    if not admissibility:
        problems_k3.append("Допустимость каналов по фазам не задана (форма 4.5)")
    else:
        covered_phases = {record.phase_code for record in admissibility}
        for phase_code in phases:
            if phase_code not in covered_phases:
                problems_k3.append(f"Для фазы {phase_code} не заданы каналы (форма 4.5)")

    # К4. Паспорта и способы контроля заполнены для значимых параметров на каждой фазе.
    from app.services.stage4_expert import significant_parameter_codes

    problems_k4: list[str] = []
    significant_codes = significant_parameter_codes(db, project_id)
    significant = [
        parameter
        for parameter in classification_parameters(db, project_id)
        if parameter.code in significant_codes
    ]
    if not significant:
        problems_k4.append("Значимые параметры не определены экспертной оценкой этапа 4")
    for gap in measurement_completeness(db, project):
        problems_k4.append(gap["message"])

    return [
        _criterion(
            "К1",
            "Нормативные функции включены, режимы заданы на всех фазах",
            problems_k1,
            "Функции заданы, режимы назначены на всех фазах",
        ),
        _criterion(
            "К2",
            "У каждой функции есть путь, критичные имеют r ≥ 2 или компенсацию",
            problems_k2,
            "У каждой функции есть путь, критичные функции обеспечены резервированием или компенсацией",
        ),
        _criterion(
            "К3",
            "Контуры замкнуты, каналы заданы по фазам",
            problems_k3,
            "Связи структуры управления заданы, каналы допустимости заполнены по фазам",
        ),
        _criterion(
            "К4",
            "Паспорта и способы контроля заполнены для значимых параметров на каждой фазе",
            problems_k4,
            "Паспорта измерений значимых параметров заполнены на всех фазах",
        ),
    ]


def _stored_criteria(progress: StageProgress | None) -> list[dict] | None:
    if progress is None:
        return None
    criteria = progress.criteria
    if isinstance(criteria, dict) and isinstance(criteria.get("criteria"), list):
        return criteria["criteria"]
    if isinstance(criteria, list):
        return criteria
    return None


def stage4_summary(db: Session, project: Project) -> dict[str, Any]:
    """Сводка готовности этапа 4: метрики, проверки, нагрузка и критерии К1–К10."""
    from app.services.fo import evaluate_stage4, fo_cells_view, workload_summary

    project_id = project.id
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "4")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    criteria = _stored_criteria(progress) if approved else None
    if criteria is None:
        criteria = evaluate_stage4(db, project)
    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    functions_count = len(functions)
    elements_count = (
        db.query(SystemElement).filter(SystemElement.project_id == project_id).count()
    )
    path_sets_count = (
        db.query(PathSet).filter(PathSet.project_id == project_id).count()
    )
    links_count = (
        db.query(ControlLink).filter(ControlLink.project_id == project_id).count()
    )
    admissibility_count = (
        db.query(ChannelAdmissibility)
        .filter(ChannelAdmissibility.project_id == project_id)
        .count()
    )
    from app.services.stage4_expert import significant_parameter_codes

    parameters = classification_parameters(db, project_id)
    significant_codes = significant_parameter_codes(db, project_id)
    significant = [item for item in parameters if item.code in significant_codes]
    phase_codes = project_phase_codes(db, project_id)
    complete_count = sum(
        1
        for item in significant
        if not measurement_issues(item, phase_codes)
    )
    fo_violations = fo_cells_view(db, project)
    fo_violations = [item for item in fo_violations if item.get("codes")]
    workload = workload_summary(db, project)
    fo_cells_count = (
        db.query(FunctionalMappingCell)
        .filter(FunctionalMappingCell.project_id == project_id)
        .count()
    )
    workload_phases_count = (
        db.query(WorkloadPhase)
        .filter(WorkloadPhase.project_id == project_id)
        .count()
    )
    external_systems_count = (
        db.query(ExternalSystem)
        .filter(ExternalSystem.project_id == project_id)
        .count()
    )
    operation_modes_count = (
        db.query(OperationModeRequirement)
        .filter(OperationModeRequirement.project_id == project_id)
        .count()
    )
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "4",
        )
        .all()
    )
    open_reviews_count = sum(1 for review in reviews if review.status != "closed")
    has_data = bool(
        functions_count
        or elements_count
        or path_sets_count
        or links_count
        or admissibility_count
        or fo_cells_count
        or workload_phases_count
        or external_systems_count
        or operation_modes_count
        or reviews
    )
    if approved:
        status = "approved"
    elif has_data:
        status = "in_progress"
    else:
        status = "draft"
    version = None
    if approved and isinstance(progress.criteria, dict):
        version = progress.criteria.get("version") or "1.0.0"
    return {
        "progress": {
            "stage": "4",
            "status": status,
            "version": version,
            "approved_by_id": progress.approved_by_id if progress is not None else None,
            "approved_at": _iso(progress.approved_at) if progress is not None else None,
            "updated_at": _iso(progress.updated_at) if progress is not None else None,
        },
        "criteria": criteria,
        "approved": approved,
        "path_set_check": path_set_check_result(db, project),
        "measurement_gaps": measurement_completeness(db, project),
        "thresholds": resolve_channel_thresholds(db, project),
        "fo_violations": fo_violations,
        "workload": workload,
        "metrics": {
            "functions_count": functions_count,
            "critical_functions_count": sum(1 for item in functions if item.is_critical),
            "elements_count": elements_count,
            "path_sets_count": path_sets_count,
            "control_links_count": links_count,
            "channel_admissibility_count": admissibility_count,
            "phases_count": len(phase_codes),
            "parameters_count": len(parameters),
            "significant_parameters_count": len(significant),
            "measurement_complete_count": complete_count,
            "fo_cells_count": fo_cells_count,
            "fo_violations_count": len(fo_violations),
            "workload_phases_count": workload_phases_count,
            "external_systems_count": external_systems_count,
            "operation_modes_count": operation_modes_count,
            "expert_reviews_count": len(reviews),
            "open_reviews_count": open_reviews_count,
        },
    }


def _merge(existing: Any, fields: tuple[str, ...], updates: dict[str, Any]) -> dict[str, Any]:
    data = {field: getattr(existing, field) for field in fields}
    for field, value in updates.items():
        if field in data:
            data[field] = value
    return data


__all__ = [
    "AGENTS",
    "AGENT_LABELS",
    "CONTROL_METHODS",
    "CONTROL_METHOD_LABELS",
    "DEFAULT_STAGE4_THRESHOLDS",
    "ELEMENT_CODE_PREFIX",
    "EXECUTOR_LABELS",
    "EXECUTOR_VALUES",
    "FUNCTION_CODE_PREFIX",
    "FUNCTION_MODES",
    "IMPLEMENTATION_STAGE_KEYS",
    "IMPLEMENTATION_STAGE_LABELS",
    "LINK_KINDS",
    "LINK_KIND_LABELS",
    "MEASUREMENT_KEYS",
    "Stage4Error",
    "_merge",
    "admissibility_to_dict",
    "check_path_sets",
    "classification_parameters",
    "clean_text",
    "compute_channel_admissibility",
    "compute_common_elements",
    "element_to_dict",
    "evaluate_channel_flags",
    "evaluate_stage4_part1",
    "function_to_dict",
    "link_to_dict",
    "measurement_completeness",
    "measurement_issues",
    "measurement_to_dict",
    "next_element_code",
    "next_function_code",
    "next_link_number",
    "next_path_set_number",
    "normalize_depends_on",
    "normalize_implementation_stages",
    "normalize_measurement_update",
    "normalize_phase_codes",
    "path_set_check_result",
    "path_set_to_dict",
    "project_phase_codes",
    "resolve_channel_thresholds",
    "stage4_summary",
    "validate_admissibility",
    "validate_control_link",
    "validate_element",
    "validate_function",
    "validate_path_set",
]
