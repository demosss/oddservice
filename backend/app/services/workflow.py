import csv
import io
import math
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    Function,
    FunctionParameter,
    Parameter,
    Project,
    SystemElement,
    TripPhase,
)
from app.services.stage2_statements import active_classification
from app.services.stage3 import PHASE_CODE_PREFIX, next_code
from app.services.stage4 import next_element_code, next_function_code
from app.services.stage5 import (
    CRITERION_LABELS,
    DYNAMIC_MODEL_LABELS,
    Stage5Error,
    compute_dynamic,
    next_pair_code,
    project_stage5_settings,
    resolve_dynamic_model,
)
from app.services.stage5_risk import (
    K_STAR_PRIORITY,
    compute_risk,
    compute_technical,
    round_safe,
)

CRITERIA = ("normative", "dynamic", "technical", "risk")
CRITERION_COLUMNS = {
    "normative": "theta_norm",
    "dynamic": "theta_dynamic",
    "technical": "theta_technical",
    "risk": "theta_risk",
}
OPERATORS = (">=", "<=", ">", "<")
LOWER_OPERATORS = (">=", ">")
DEFAULT_IMPLEMENTATION_STAGES = {
    "obtain": "А",
    "analyze": "А",
    "decide": "А",
    "execute": "А",
}


class WorkflowError(ValueError):
    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__(". ".join(errors))


def _clean(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _odd_parameters(db: Session, project_id: int) -> list[Parameter]:
    classification = active_classification(db, project_id)
    if classification is None:
        return []
    return (
        db.query(Parameter)
        .filter(
            Parameter.classification_id == classification.id,
            Parameter.level.in_((1, 2)),
        )
        .order_by(Parameter.layer_code, Parameter.code, Parameter.id)
        .all()
    )


def _numeric_parameters(db: Session, project_id: int) -> list[Parameter]:
    classification = active_classification(db, project_id)
    if classification is None:
        return []
    return (
        db.query(Parameter)
        .filter(
            Parameter.classification_id == classification.id,
            Parameter.level.in_((1, 2)),
            Parameter.data_type == "num",
        )
        .order_by(Parameter.layer_code, Parameter.code, Parameter.id)
        .all()
    )


def phase_to_dict(phase: TripPhase) -> dict[str, Any]:
    return {
        "id": phase.id,
        "project_id": phase.project_id,
        "code": phase.code,
        "name": phase.name,
        "phase_order": phase.phase_order,
        "tasks": phase.tasks,
        "notes": phase.notes,
    }


def system_to_dict(system: SystemElement) -> dict[str, Any]:
    return {
        "id": system.id,
        "project_id": system.project_id,
        "parent_id": system.parent_id,
        "code": system.code,
        "name": system.name,
        "kind": system.kind,
        "notes": system.notes,
    }


def function_parameter_codes(db: Session, function_id: int) -> list[str]:
    return [
        row[0]
        for row in db.query(FunctionParameter.parameter_code)
        .filter(FunctionParameter.function_id == function_id)
        .order_by(FunctionParameter.parameter_code, FunctionParameter.id)
        .all()
    ]


def function_to_dict(db: Session, function: Function) -> dict[str, Any]:
    system = db.get(SystemElement, function.system_id) if function.system_id is not None else None
    return {
        "id": function.id,
        "project_id": function.project_id,
        "system_id": function.system_id,
        "system_name": system.name if system is not None else "",
        "code": function.code,
        "name": function.name,
        "tasks": function.tasks,
        "phase_codes": list(function.phase_codes or []),
        "parameter_codes": function_parameter_codes(db, function.id),
        "sort_order": function.sort_order,
        "notes": function.notes,
    }


def list_phases(db: Session, project_id: int) -> list[dict[str, Any]]:
    records = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == project_id)
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
    )
    return [phase_to_dict(record) for record in records]


def save_phase(
    db: Session,
    project: Project,
    data: dict[str, Any],
    phase: TripPhase | None = None,
) -> TripPhase:
    name = _clean(data.get("name"))
    if not name:
        raise WorkflowError(["Укажите наименование фазы"])
    code = _clean(data.get("code")) or (phase.code if phase is not None else "")
    if not code:
        code = next_code(db, TripPhase, project.id, PHASE_CODE_PREFIX)
    if phase is not None and code != phase.code:
        raise WorkflowError(["Код фазы нельзя изменить после создания"])
    duplicate = db.query(TripPhase).filter(
        TripPhase.project_id == project.id,
        TripPhase.code == code,
    )
    if phase is not None:
        duplicate = duplicate.filter(TripPhase.id != phase.id)
    if duplicate.first() is not None:
        raise WorkflowError([f"Фаза с кодом «{code}» уже существует"])
    values = {
        "code": code,
        "name": name,
        "phase_order": data.get("phase_order", 0),
        "tasks": _clean(data.get("tasks")),
        "notes": _clean(data.get("notes")),
    }
    if phase is None:
        phase = TripPhase(project_id=project.id, **values)
        db.add(phase)
    else:
        for key, value in values.items():
            setattr(phase, key, value)
        phase.updated_at = utcnow()
    db.flush()
    return phase


def delete_phase(db: Session, phase: TripPhase) -> None:
    linked = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == phase.project_id, BoundaryPair.phase_code == phase.code)
        .all()
    )
    for pair in linked:
        db.delete(pair)
    db.delete(phase)
    db.flush()


def list_systems(db: Session, project_id: int) -> list[dict[str, Any]]:
    records = (
        db.query(SystemElement)
        .filter(SystemElement.project_id == project_id)
        .order_by(SystemElement.code, SystemElement.id)
        .all()
    )
    return [system_to_dict(record) for record in records]


def _validate_parent(
    db: Session,
    project_id: int,
    parent_id: int | None,
    system_id: int | None,
) -> SystemElement | None:
    if parent_id is None:
        return None
    parent = db.get(SystemElement, parent_id)
    if parent is None or parent.project_id != project_id:
        raise WorkflowError(["Родительская система не найдена"])
    if system_id is not None and parent_id == system_id:
        raise WorkflowError(["Система не может быть родителем самой себя"])
    visited: set[int] = set()
    current: SystemElement | None = parent
    while current is not None:
        if current.id == system_id:
            raise WorkflowError(["Привязка родителя образует цикл систем"])
        if current.id in visited:
            break
        visited.add(current.id)
        current = db.get(SystemElement, current.parent_id) if current.parent_id is not None else None
    return parent


def save_system(
    db: Session,
    project: Project,
    data: dict[str, Any],
    system: SystemElement | None = None,
) -> SystemElement:
    name = _clean(data.get("name"))
    if not name:
        raise WorkflowError(["Укажите наименование системы"])
    parent_id = data.get("parent_id")
    _validate_parent(db, project.id, parent_id, system.id if system is not None else None)
    code = _clean(data.get("code")) or (system.code if system is not None else "")
    if not code:
        code = next_element_code(db, project.id)
    duplicate = db.query(SystemElement).filter(
        SystemElement.project_id == project.id,
        SystemElement.code == code,
    )
    if system is not None:
        duplicate = duplicate.filter(SystemElement.id != system.id)
    if duplicate.first() is not None:
        raise WorkflowError([f"Система с кодом «{code}» уже существует"])
    values = {
        "code": code,
        "parent_id": parent_id,
        "name": name,
        "kind": _clean(data.get("kind")) or "system",
        "notes": _clean(data.get("notes")),
    }
    if system is None:
        system = SystemElement(project_id=project.id, **values)
        db.add(system)
    else:
        for key, value in values.items():
            setattr(system, key, value)
    db.flush()
    return system


def delete_system(db: Session, system: SystemElement) -> None:
    children = db.query(SystemElement.id).filter(SystemElement.parent_id == system.id).first()
    functions = db.query(Function.id).filter(Function.system_id == system.id).first()
    if children is not None or functions is not None:
        raise WorkflowError(["Сначала переместите или удалите подсистемы и функции"])
    db.delete(system)
    db.flush()


def list_functions(db: Session, project_id: int) -> list[dict[str, Any]]:
    records = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    return [function_to_dict(db, record) for record in records]


def save_function(
    db: Session,
    project: Project,
    data: dict[str, Any],
    function: Function | None = None,
) -> Function:
    name = _clean(data.get("name"))
    if not name:
        raise WorkflowError(["Укажите наименование функции"])
    system = db.get(SystemElement, data.get("system_id"))
    if system is None or system.project_id != project.id:
        raise WorkflowError(["Выберите систему для функции"])
    existing_phases = {
        code
        for (code,) in db.query(TripPhase.code).filter(TripPhase.project_id == project.id).all()
    }
    phase_codes = list(dict.fromkeys(_clean(code) for code in data.get("phase_codes", []) if _clean(code)))
    if not phase_codes:
        raise WorkflowError(["Выберите хотя бы одну фазу функции"])
    unknown_phases = [code for code in phase_codes if code not in existing_phases]
    if unknown_phases:
        raise WorkflowError(["Фазы не найдены: " + ", ".join(unknown_phases)])
    parameters = {parameter.code: parameter for parameter in _odd_parameters(db, project.id)}
    parameter_codes = list(
        dict.fromkeys(_clean(code) for code in data.get("parameter_codes", []) if _clean(code))
    )
    if not parameter_codes:
        raise WorkflowError(["Выберите хотя бы один параметр функции"])
    unknown_parameters = [code for code in parameter_codes if code not in parameters]
    if unknown_parameters:
        raise WorkflowError(["Параметры не найдены: " + ", ".join(unknown_parameters)])

    if function is None:
        function = Function(
            project_id=project.id,
            system_id=system.id,
            code=next_function_code(db, project.id),
            name=name,
            tasks=_clean(data.get("tasks")),
            phase_codes=phase_codes,
            implementation_stages=DEFAULT_IMPLEMENTATION_STAGES,
            mode="ОА",
            sort_order=data.get("sort_order", 0),
            notes=_clean(data.get("notes")),
        )
        db.add(function)
        db.flush()
    else:
        function.system_id = system.id
        function.name = name
        function.tasks = _clean(data.get("tasks"))
        function.phase_codes = phase_codes
        function.mode = "ОА"
        function.sort_order = data.get("sort_order", 0)
        function.notes = _clean(data.get("notes"))
        function.updated_at = utcnow()
    db.query(FunctionParameter).filter(FunctionParameter.function_id == function.id).delete(
        synchronize_session=False
    )
    for code in parameter_codes:
        db.add(FunctionParameter(function_id=function.id, parameter_code=code))
    db.flush()
    return function


def delete_function(db: Session, function: Function) -> None:
    linked = (
        db.query(BoundaryPair)
        .filter(
            BoundaryPair.project_id == function.project_id,
            BoundaryPair.function_code == function.code,
        )
        .all()
    )
    for pair in linked:
        db.delete(pair)
    db.query(FunctionParameter).filter(FunctionParameter.function_id == function.id).delete(
        synchronize_session=False
    )
    db.delete(function)
    db.flush()


def _active_links(
    db: Session,
    project_id: int,
) -> tuple[dict[tuple[str, str], Function], dict[str, list[str]]]:
    functions = (
        db.query(Function)
        .filter(Function.project_id == project_id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    links: dict[tuple[str, str], Function] = {}
    parameters: dict[str, list[str]] = {}
    numeric_codes = {parameter.code for parameter in _numeric_parameters(db, project_id)}
    for function in functions:
        codes = [code for code in function_parameter_codes(db, function.id) if code in numeric_codes]
        parameters[function.code] = codes
        for phase_code in function.phase_codes or []:
            links[(function.code, phase_code)] = function
    return links, parameters


def sync_boundaries(db: Session, project: Project) -> dict[str, int]:
    links, parameters = _active_links(db, project.id)
    existing = {
        (pair.function_code, pair.phase_code): pair
        for pair in db.query(BoundaryPair).filter(BoundaryPair.project_id == project.id).all()
    }
    parameter_map = {parameter.code: parameter for parameter in _numeric_parameters(db, project.id)}
    created = 0
    updated = 0
    for key, function in links.items():
        pair = existing.get(key)
        if pair is None:
            pair = BoundaryPair(
                project_id=project.id,
                code=next_pair_code(db, project.id),
                function_code=function.code,
                phase_code=key[1],
                fo_mode="ОА",
            )
            db.add(pair)
            db.flush()
            existing[key] = pair
            created += 1
        else:
            updated += 1
        pair.is_critical = function.is_critical
        pair.significant_attributes = parameters[function.code]
        pair.updated_at = utcnow()
        for code in parameters[function.code]:
            parameter = parameter_map[code]
            row = (
                db.query(BoundaryAttribute)
                .filter(
                    BoundaryAttribute.pair_id == pair.id,
                    BoundaryAttribute.attribute_code == code,
                )
                .first()
            )
            if row is None:
                row = BoundaryAttribute(
                    pair_id=pair.id,
                    attribute_code=code,
                    condition_operator="<=",
                    unit=parameter.unit,
                    criterion_details={},
                )
                db.add(row)
                db.flush()
    db.flush()
    return {"created": created, "updated": updated, "total": len(links)}


def _criterion_value(record: BoundaryAttribute, criterion: str) -> dict[str, Any]:
    details = record.criterion_details if isinstance(record.criterion_details, dict) else {}
    detail = details.get(criterion) if isinstance(details.get(criterion), dict) else {}
    return {
        "value": getattr(record, CRITERION_COLUMNS[criterion]),
        "method": detail.get("method"),
        "source": _clean(detail.get("source")),
        "inputs": detail.get("inputs") if isinstance(detail.get("inputs"), dict) else {},
        "outputs": detail.get("outputs") if isinstance(detail.get("outputs"), dict) else {},
        "updated_at": detail.get("updated_at"),
    }


def _boundary_row_to_dict(record: BoundaryAttribute, parameter: Parameter | None) -> dict[str, Any]:
    values = [getattr(record, CRITERION_COLUMNS[criterion]) for criterion in CRITERIA]
    complete = all(value is not None for value in values) and record.theta_final is not None
    return {
        "id": record.id,
        "pair_id": record.pair_id,
        "parameter_code": record.attribute_code,
        "parameter_name": parameter.name if parameter is not None else record.attribute_code,
        "unit": record.unit or (parameter.unit if parameter is not None else None),
        "condition_operator": record.condition_operator,
        "rounding_step": record.rounding_step,
        **{criterion: _criterion_value(record, criterion) for criterion in CRITERIA},
        "final_value": record.theta_final,
        "determining_criterion": record.k_star,
        "complete": complete,
        "notes": record.notes,
    }


def boundary_workspace(db: Session, project: Project) -> dict[str, Any]:
    links, expected_parameters = _active_links(db, project.id)
    functions = {
        function.code: function
        for function in db.query(Function).filter(Function.project_id == project.id).all()
    }
    phases = {
        phase.code: phase
        for phase in db.query(TripPhase).filter(TripPhase.project_id == project.id).all()
    }
    systems = {
        system.id: system
        for system in db.query(SystemElement).filter(SystemElement.project_id == project.id).all()
    }
    parameters = {parameter.code: parameter for parameter in _numeric_parameters(db, project.id)}
    pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == project.id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.code, BoundaryPair.id)
        .all()
    )
    pair_ids = [pair.id for pair in pairs]
    rows_by_pair: dict[int, list[BoundaryAttribute]] = {pair_id: [] for pair_id in pair_ids}
    if pair_ids:
        records = (
            db.query(BoundaryAttribute)
            .filter(BoundaryAttribute.pair_id.in_(pair_ids))
            .order_by(BoundaryAttribute.attribute_code, BoundaryAttribute.id)
            .all()
        )
        for record in records:
            rows_by_pair[record.pair_id].append(record)
    result_pairs: list[dict[str, Any]] = []
    total_rows = 0
    complete_rows = 0
    active_pairs = 0
    for pair in pairs:
        key = (pair.function_code, pair.phase_code)
        is_active = key in links
        function = functions.get(pair.function_code)
        phase = phases.get(pair.phase_code)
        system = systems.get(function.system_id) if function is not None else None
        expected = set(expected_parameters.get(pair.function_code, [])) if is_active else set()
        rows = [
            record
            for record in rows_by_pair[pair.id]
            if not is_active or record.attribute_code in expected
        ]
        serialized_rows = [
            _boundary_row_to_dict(record, parameters.get(record.attribute_code)) for record in rows
        ]
        if is_active:
            active_pairs += 1
            total_rows += len(serialized_rows)
            complete_rows += sum(1 for row in serialized_rows if row["complete"])
        result_pairs.append(
            {
                "id": pair.id,
                "code": pair.code,
                "function_code": pair.function_code,
                "function_name": function.name if function is not None else pair.function_code,
                "system_name": system.name if system is not None else "",
                "phase_code": pair.phase_code,
                "phase_name": phase.name if phase is not None else pair.phase_code,
                "is_active": is_active,
                "rows": serialized_rows,
            }
        )
    return {
        "pairs": result_pairs,
        "metrics": {
            "pairs": active_pairs,
            "parameters": total_rows,
            "complete": complete_rows,
            "stale_pairs": len(pairs) - active_pairs,
        },
        "dynamic_models": [
            {"code": code, "name": name} for code, name in DYNAMIC_MODEL_LABELS.items()
        ],
        "default_dynamic_model": resolve_dynamic_model(db, project),
    }


def _refresh_final(record: BoundaryAttribute) -> None:
    values = {
        criterion: getattr(record, CRITERION_COLUMNS[criterion]) for criterion in CRITERIA
    }
    if any(value is None for value in values.values()):
        record.theta_final = None
        record.k_star = None
        record.sources = []
        return
    is_lower = record.condition_operator in LOWER_OPERATORS
    raw_value = max(values.values()) if is_lower else min(values.values())
    record.theta_final = round_safe(raw_value, record.rounding_step, record.condition_operator)
    record.k_star = next(
        (
            criterion
            for criterion in K_STAR_PRIORITY
            if criterion in values and math.isclose(values[criterion], raw_value, abs_tol=1e-9)
        ),
        None,
    )
    details = record.criterion_details if isinstance(record.criterion_details, dict) else {}
    record.sources = [
        {
            "criterion": criterion,
            "label": CRITERION_LABELS[criterion],
            "value": values[criterion],
            "source": _clean((details.get(criterion) or {}).get("source")),
        }
        for criterion in CRITERIA
    ]


def update_boundary(
    db: Session,
    record: BoundaryAttribute,
    data: dict[str, Any],
) -> BoundaryAttribute:
    if "condition_operator" in data and data["condition_operator"] is not None:
        operator = data["condition_operator"]
        if operator not in OPERATORS:
            raise WorkflowError(["Недопустимый оператор условия"])
        record.condition_operator = operator
    if "rounding_step" in data and data["rounding_step"] is not None:
        record.rounding_step = data["rounding_step"]
    if "notes" in data and data["notes"] is not None:
        record.notes = _clean(data["notes"])
    _refresh_final(record)
    record.updated_at = utcnow()
    db.flush()
    return record


def _is_speed_parameter(record: BoundaryAttribute) -> bool:
    code = record.attribute_code.casefold().split(".")[-1]
    unit = _clean(record.unit).casefold()
    return code in {"v", "speed", "velocity"} and unit in {"м/с", "m/s"}


def save_criterion(
    db: Session,
    project: Project,
    record: BoundaryAttribute,
    criterion: str,
    data: dict[str, Any],
) -> BoundaryAttribute:
    if criterion not in CRITERIA:
        raise WorkflowError(["Неизвестный критерий границы"])
    method = data.get("method", "manual")
    inputs = data.get("inputs") if isinstance(data.get("inputs"), dict) else {}
    outputs: dict[str, Any] = {}
    if method == "manual":
        value = data.get("value")
        if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
            raise WorkflowError(["Укажите конечное числовое значение границы"])
        source = _clean(data.get("source"))
        if not source:
            raise WorkflowError(["Укажите основание ручного значения"])
        value = float(value)
    elif method == "calculated":
        try:
            if criterion == "normative":
                raise WorkflowError(
                    ["Для нормативного критерия в упрощённой версии используется ручной ввод"]
                )
            if criterion == "dynamic":
                if not _is_speed_parameter(record):
                    raise WorkflowError(["Динамическая модель применима только к скорости"])
                model_code = _clean(data.get("model_code")) or resolve_dynamic_model(db, project)
                outputs = compute_dynamic(model_code, inputs)
                if not outputs.get("ok"):
                    raise WorkflowError(["Динамическая модель не прошла проверки исходных данных"])
                value = outputs.get("theta_dyn")
            elif criterion == "technical":
                if not _is_speed_parameter(record):
                    raise WorkflowError(["Техническая модель применима только к скорости в м/с"])
                settings = project_stage5_settings(db, project)
                calculation_inputs = {
                    "model_code": resolve_dynamic_model(db, project),
                    "mode": "ОА",
                    "parameter_code": record.attribute_code,
                    "unit": record.unit,
                    "operator": record.condition_operator,
                    "epsilon_r": settings.get("epsilon_r", 0.1),
                    **inputs,
                }
                outputs = compute_technical(calculation_inputs)
                if not outputs.get("ok"):
                    raise WorkflowError(["Технический критерий не прошёл проверки"])
                value = outputs.get("theta_technical")
            else:
                if not _is_speed_parameter(record):
                    raise WorkflowError(["Рисковая модель применима только к скорости"])
                outputs = compute_risk(inputs, inputs.get("f_pr"), inputs.get("f_nd"), for_oa=True)
                value = outputs.get("theta_risk")
        except Stage5Error as exc:
            raise WorkflowError(exc.errors) from exc
        if value is None:
            raise WorkflowError(["Модель не вернула числовое значение границы"])
        source = _clean(data.get("source")) or CRITERION_LABELS[criterion]
    else:
        raise WorkflowError(["Способ задания должен быть manual или calculated"])

    setattr(record, CRITERION_COLUMNS[criterion], float(value))
    details = dict(record.criterion_details or {})
    details[criterion] = {
        "method": method,
        "source": source,
        "inputs": inputs,
        "outputs": outputs,
        "updated_at": utcnow().isoformat(),
    }
    record.criterion_details = details
    record.updated_at = utcnow()
    _refresh_final(record)
    db.flush()
    return record


def workflow_summary(db: Session, project: Project) -> dict[str, Any]:
    numeric_parameters = _numeric_parameters(db, project.id)
    phases_count = db.query(TripPhase).filter(TripPhase.project_id == project.id).count()
    systems_count = db.query(SystemElement).filter(SystemElement.project_id == project.id).count()
    functions = db.query(Function).filter(Function.project_id == project.id).all()
    valid_functions = sum(
        1
        for function in functions
        if function.system_id is not None
        and bool(function.phase_codes)
        and bool(function_parameter_codes(db, function.id))
    )
    workspace = boundary_workspace(db, project)
    boundary_metrics = workspace["metrics"]
    classification_exists = active_classification(db, project.id) is not None
    from app.services.dataset import dataset_workflow_metrics

    dataset_metrics = dataset_workflow_metrics(db, functions)

    def status(complete: bool, started: bool) -> str:
        if complete:
            return "complete"
        return "in_progress" if started else "draft"

    steps = [
        {
            "key": "classification",
            "number": 1,
            "title": "Классификация параметров",
            "route": f"/projects/{project.id}/classification",
            "status": status(bool(numeric_parameters), classification_exists),
            "completed": len(numeric_parameters),
            "total": len(numeric_parameters),
        },
        {
            "key": "phases",
            "number": 2,
            "title": "Фазы рейса",
            "route": f"/projects/{project.id}/phases",
            "status": status(phases_count > 0, False),
            "completed": phases_count,
            "total": phases_count,
        },
        {
            "key": "systems",
            "number": 3,
            "title": "Системы и функции",
            "route": f"/projects/{project.id}/systems",
            "status": status(
                systems_count > 0 and bool(functions) and valid_functions == len(functions),
                systems_count > 0 or bool(functions),
            ),
            "completed": valid_functions,
            "total": len(functions),
        },
        {
            "key": "boundaries",
            "number": 4,
            "title": "Граничные значения",
            "route": f"/projects/{project.id}/boundaries",
            "status": status(
                boundary_metrics["parameters"] > 0
                and boundary_metrics["complete"] == boundary_metrics["parameters"],
                boundary_metrics["pairs"] > 0,
            ),
            "completed": boundary_metrics["complete"],
            "total": boundary_metrics["parameters"],
        },
        {
            "key": "dataset",
            "number": 5,
            "title": "Требования к датасету",
            "route": f"/projects/{project.id}/dataset",
            "status": status(
                bool(functions) and dataset_metrics["completed"] == len(functions),
                dataset_metrics["started"],
            ),
            "completed": dataset_metrics["completed"],
            "total": dataset_metrics["total"],
        },
    ]
    next_step = next((step for step in steps if step["status"] != "complete"), None)
    return {
        "steps": steps,
        "next_route": next_step["route"] if next_step is not None else None,
        "metrics": {
            "parameters": len(numeric_parameters),
            "phases": phases_count,
            "systems": systems_count,
            "functions": len(functions),
            "boundary_pairs": boundary_metrics["pairs"],
            "complete_boundaries": boundary_metrics["complete"],
            "total_boundaries": boundary_metrics["parameters"],
        },
    }


def export_workflow(db: Session, project: Project) -> dict[str, Any]:
    classification = active_classification(db, project.id)
    workspace = boundary_workspace(db, project)
    return {
        "format": "oep.simplified",
        "format_version": 1,
        "project": {
            "id": project.id,
            "name": project.name,
            "description": project.description,
            "transport_profile": project.transport_profile.name,
        },
        "classification": (
            {
                "id": classification.id,
                "name": classification.name,
                "version": classification.version,
                "status": classification.status,
            }
            if classification is not None
            else None
        ),
        "parameters": [
            {
                "code": parameter.code,
                "name": parameter.name,
                "unit": parameter.unit,
                "definition": parameter.definition,
                "value_domain": parameter.value_domain,
            }
            for parameter in _numeric_parameters(db, project.id)
        ],
        "phases": list_phases(db, project.id),
        "systems": list_systems(db, project.id),
        "functions": list_functions(db, project.id),
        "boundaries": [pair for pair in workspace["pairs"] if pair["is_active"]],
    }


def workflow_csv(db: Session, project: Project) -> str:
    data = export_workflow(db, project)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Фаза",
            "Функция",
            "Система",
            "Параметр",
            "Единица",
            "Оператор",
            "Нормативный",
            "Динамический",
            "Технический",
            "Риск-ориентированный",
            "Итоговый",
            "Определяющий критерий",
        ]
    )
    for pair in data["boundaries"]:
        for row in pair["rows"]:
            writer.writerow(
                [
                    pair["phase_name"],
                    pair["function_name"],
                    pair["system_name"],
                    row["parameter_name"],
                    row["unit"] or "",
                    row["condition_operator"],
                    row["normative"]["value"],
                    row["dynamic"]["value"],
                    row["technical"]["value"],
                    row["risk"]["value"],
                    row["final_value"],
                    row["determining_criterion"] or "",
                ]
            )
    return "\ufeff" + output.getvalue()
