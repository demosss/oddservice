import csv
import hashlib
import io
import itertools
import json
import re
from copy import deepcopy
from typing import Any

import yaml
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    DatasetObjectClass,
    DatasetRequirement,
    DatasetSituation,
    DatasetSpec,
    Function,
    FunctionParameter,
    Parameter,
    TripPhase,
)
from app.services.dataset_stats import (
    DEFAULT_DATASET_SETTINGS,
    DatasetStatsError,
    calculate_requirement,
    merged_settings,
)
from app.services.dataset_templates import RGB_LAYERS, RGB_OBJECT_CLASSES, RGB_PARAMETERS
from app.services.stage2_statements import active_classification

TAXONOMY_LAYER_NAMES = {
    "L1": "water_area",
    "L4": "dynamic_elements",
    "L5": "environmental_conditions",
    "L7": "own_vessel_and_sensors",
}
AXIS_ORDER = {"illumination_cat": 0, "visibility_degradation_cat": 1, "object_angular_size_pix": 2}


class DatasetError(ValueError):
    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__(". ".join(errors))


def _clean(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _short_code(code: str) -> str:
    return code.split(".")[-1]


SITUATION_VALUE_TRANSLATIONS = {
    "none": "no",
    "нет": "no",
    "отсутствует": "no",
    "да": "yes",
    "день": "day",
    "сумерки": "twilight",
    "ночь": "night",
    "ночь с искусственным освещением": "night_artificial",
    "ночь без освещения": "night_none",
    "маленький": "small",
    "малый": "small",
    "небольшой": "small",
    "средний": "medium",
    "большой": "large",
    "туман": "fog",
    "дымка": "haze",
    "дождь": "rain",
    "снег": "snow",
    "дым или мгла": "smoke_or_mist",
    "парение": "evaporation",
    "река": "river",
    "канал": "navigable_canal",
    "судоходный канал": "navigable_canal",
    "залив": "gulf",
}


def _english_value_code(value: Any) -> str:
    if isinstance(value, bool):
        return "yes" if value else "no"
    text = _clean(str(value)).casefold().replace("ё", "е")
    normalized = re.sub(r"\([^)]*\)", " ", text)
    normalized = re.sub(r"\[[^\]]*\]", " ", normalized)
    normalized = " ".join(normalized.split())
    translated = SITUATION_VALUE_TRANSLATIONS.get(
        normalized,
        SITUATION_VALUE_TRANSLATIONS.get(text, normalized),
    )
    ascii_slug = re.sub(r"[^a-z0-9]+", "_", translated).strip("_")
    if ascii_slug:
        return ascii_slug
    return "value_" + hashlib.sha256(text.encode()).hexdigest()[:8]


def function_parameters(db: Session, function: Function) -> list[Parameter]:
    codes = [
        row[0]
        for row in db.query(FunctionParameter.parameter_code)
        .filter(FunctionParameter.function_id == function.id)
        .order_by(FunctionParameter.parameter_code, FunctionParameter.id)
        .all()
    ]
    if not codes:
        return []
    classification = active_classification(db, function.project_id)
    if classification is None:
        return []
    records = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id, Parameter.code.in_(codes))
        .order_by(Parameter.layer_code, Parameter.code, Parameter.id)
        .all()
    )
    return records


def get_spec(db: Session, function: Function, *, persist: bool = True) -> DatasetSpec:
    spec = db.query(DatasetSpec).filter(DatasetSpec.function_id == function.id).first()
    if spec is None:
        spec = DatasetSpec(
            function_id=function.id,
            taxonomy_name=f"function_{function.id}_odd",
            temporal_extent="",
            spatial_extent="",
            settings=deepcopy(DEFAULT_DATASET_SETTINGS),
            measurement_values={},
        )
        if persist:
            db.add(spec)
            db.flush()
    return spec


def object_class_to_dict(record: DatasetObjectClass) -> dict[str, Any]:
    return {
        "id": record.id,
        "function_id": record.function_id,
        "code": record.code,
        "name": record.name,
        "geometry": record.geometry,
        "sotif_class": record.sotif_class,
        "p_star": record.p_star,
        "alpha": record.alpha,
        "sort_order": record.sort_order,
    }


def situation_to_dict(record: DatasetSituation) -> dict[str, Any]:
    return {
        "id": record.id,
        "function_id": record.function_id,
        "phase_code": record.phase_code,
        "code": record.code,
        "values": record.values or {},
        "sort_order": record.sort_order,
        "is_active": record.is_active,
        "is_excluded": record.is_excluded,
        "exclusion_reason": record.exclusion_reason,
    }


def _parameter_to_dict(parameter: Parameter, layer_names: dict[str, str]) -> dict[str, Any]:
    return {
        "code": parameter.code,
        "name": parameter.name,
        "layer_code": parameter.layer_code,
        "layer_name": layer_names.get(parameter.layer_code, parameter.layer_code),
        "data_type": parameter.data_type,
        "unit": parameter.unit,
        "value_domain": parameter.value_domain or {},
        "use_in_situations": parameter.use_in_situations,
        "dataset_granularity": parameter.dataset_granularity,
        "measurement": parameter.measurement or {},
    }


def spec_view(db: Session, function: Function) -> dict[str, Any]:
    spec = get_spec(db, function, persist=False)
    classification = active_classification(db, function.project_id)
    layer_names: dict[str, str] = {}
    if classification is not None:
        layer_names = {
            parameter.code: parameter.name
            for parameter in db.query(Parameter).filter(
                Parameter.classification_id == classification.id, Parameter.level == 0
            )
        }
    parameters = function_parameters(db, function)
    classes = (
        db.query(DatasetObjectClass)
        .filter(DatasetObjectClass.function_id == function.id)
        .order_by(DatasetObjectClass.sort_order, DatasetObjectClass.code, DatasetObjectClass.id)
        .all()
    )
    situations = db.query(DatasetSituation).filter(DatasetSituation.function_id == function.id)
    active_situations = situations.filter(DatasetSituation.is_active.is_(True)).count()
    included = situations.filter(
        DatasetSituation.is_active.is_(True), DatasetSituation.is_excluded.is_(False)
    ).count()
    requirements = (
        db.query(DatasetRequirement)
        .join(DatasetSituation, DatasetRequirement.situation_id == DatasetSituation.id)
        .filter(DatasetSituation.function_id == function.id)
        .count()
    )
    phases = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == function.project_id, TripPhase.code.in_(function.phase_codes or []))
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
    ) if function.phase_codes else []
    return {
        "id": spec.id or 0,
        "function_id": function.id,
        "function_code": function.code,
        "function_name": function.name,
        "taxonomy_name": spec.taxonomy_name,
        "temporal_extent": spec.temporal_extent,
        "spatial_extent": spec.spatial_extent,
        "measurement_values": spec.measurement_values or {},
        "settings": merged_settings(spec.settings),
        "phases": [{"code": phase.code, "name": phase.name} for phase in phases],
        "parameters": [_parameter_to_dict(parameter, layer_names) for parameter in parameters],
        "object_classes": [object_class_to_dict(record) for record in classes],
        "metrics": {
            "situations": active_situations,
            "included_situations": included,
            "excluded_situations": max(0, active_situations - included),
            "object_classes": len(classes),
            "requirements": requirements,
        },
    }


def update_spec(db: Session, function: Function, data: dict[str, Any]) -> DatasetSpec:
    spec = get_spec(db, function)
    for key in ("taxonomy_name", "temporal_extent", "spatial_extent"):
        if key in data and data[key] is not None:
            setattr(spec, key, _clean(data[key]))
    if "measurement_values" in data and data["measurement_values"] is not None:
        spec.measurement_values = data["measurement_values"]
    if "settings" in data and data["settings"] is not None:
        try:
            spec.settings = merged_settings(data["settings"])
        except DatasetStatsError as exc:
            raise DatasetError([str(exc)]) from exc
        situation_ids = [
            row[0]
            for row in db.query(DatasetSituation.id).filter(DatasetSituation.function_id == function.id)
        ]
        if situation_ids:
            db.query(DatasetRequirement).filter(DatasetRequirement.situation_id.in_(situation_ids)).delete(
                synchronize_session=False
            )
    spec.updated_at = utcnow()
    db.flush()
    return spec


def save_object_class(
    db: Session,
    function: Function,
    data: dict[str, Any],
    record: DatasetObjectClass | None = None,
) -> DatasetObjectClass:
    code = _clean(data.get("code"))
    name = _clean(data.get("name"))
    if not code or not re.fullmatch(r"[A-Za-z0-9_]+", code):
        raise DatasetError(["Код класса должен содержать латинские буквы, цифры и подчёркивание"])
    if not name:
        raise DatasetError(["Укажите название класса"])
    duplicate = db.query(DatasetObjectClass).filter(
        DatasetObjectClass.function_id == function.id, DatasetObjectClass.code == code
    )
    if record is not None:
        duplicate = duplicate.filter(DatasetObjectClass.id != record.id)
    if duplicate.first() is not None:
        raise DatasetError([f"Класс «{code}» уже существует"])
    values = {
        "code": code,
        "name": name,
        "geometry": data.get("geometry", "bbox"),
        "sotif_class": data.get("sotif_class", "unknown"),
        "p_star": data.get("p_star"),
        "alpha": data.get("alpha"),
        "sort_order": data.get("sort_order", 0),
    }
    if record is None:
        record = DatasetObjectClass(function_id=function.id, **values)
        db.add(record)
    else:
        for key, value in values.items():
            setattr(record, key, value)
    db.flush()
    return record


def delete_object_class(db: Session, record: DatasetObjectClass) -> None:
    db.query(DatasetRequirement).filter(DatasetRequirement.object_class_id == record.id).delete(
        synchronize_session=False
    )
    db.delete(record)
    db.flush()


def apply_rgb_template(db: Session, function: Function) -> DatasetSpec:
    classification = active_classification(db, function.project_id)
    if classification is None:
        raise DatasetError(["Сначала создайте классификацию параметров"])
    layers = {
        parameter.code: parameter
        for parameter in db.query(Parameter).filter(
            Parameter.classification_id == classification.id, Parameter.level == 0
        )
    }
    for code, name in RGB_LAYERS.items():
        if code not in layers:
            layer = Parameter(
                classification_id=classification.id,
                code=code,
                layer_code=code,
                level=0,
                name=name,
                data_type="layer",
                value_domain={},
            )
            db.add(layer)
            db.flush()
            layers[code] = layer
    existing = {
        parameter.code: parameter
        for parameter in db.query(Parameter).filter(Parameter.classification_id == classification.id)
    }
    measurement_values: dict[str, Any] = {}
    for item in RGB_PARAMETERS:
        code = item["code"]
        parameter = existing.get(code)
        values = {
            key: item[key]
            for key in (
                "name",
                "layer_code",
                "data_type",
                "unit",
                "value_domain",
                "use_in_situations",
                "dataset_granularity",
            )
        }
        if parameter is None:
            parameter = Parameter(
                classification_id=classification.id,
                code=code,
                level=1,
                parent_id=layers[item["layer_code"]].id,
                assignment_method="restrictive",
                measurement={"source": "dataset_template", "status": "observed"},
                origin_stage="dataset",
                **values,
            )
            db.add(parameter)
            db.flush()
            existing[code] = parameter
        else:
            for key, value in values.items():
                setattr(parameter, key, value)
        measurement_values[code] = item["measurement_value"]
        linked = db.query(FunctionParameter).filter(
            FunctionParameter.function_id == function.id,
            FunctionParameter.parameter_code == code,
        ).first()
        if linked is None:
            db.add(FunctionParameter(function_id=function.id, parameter_code=code))
    for index, (code, name, geometry, sotif_class) in enumerate(RGB_OBJECT_CLASSES, start=1):
        record = db.query(DatasetObjectClass).filter(
            DatasetObjectClass.function_id == function.id, DatasetObjectClass.code == code
        ).first()
        if record is None:
            db.add(
                DatasetObjectClass(
                    function_id=function.id,
                    code=code,
                    name=name,
                    geometry=geometry,
                    sotif_class=sotif_class,
                    sort_order=index,
                )
            )
    spec = get_spec(db, function)
    spec.taxonomy_name = "mosbek_rgb_odd"
    spec.temporal_extent = "2026-08-03T10:15:22+03:00"
    spec.spatial_extent = "55.6745 37.6951"
    spec.measurement_values = measurement_values
    spec.settings = deepcopy(DEFAULT_DATASET_SETTINGS)
    spec.updated_at = utcnow()
    db.flush()
    return spec


def taxonomy_document(db: Session, function: Function) -> dict[str, Any]:
    spec = get_spec(db, function, persist=False)
    layers: dict[str, dict[str, Any]] = {}
    for parameter in function_parameters(db, function):
        layer_name = TAXONOMY_LAYER_NAMES.get(parameter.layer_code, parameter.layer_code or "general")
        layer_key = f"{parameter.layer_code}({layer_name})"
        layer = layers.setdefault(layer_key, {})
        code = _short_code(parameter.code)
        domain = parameter.value_domain or {}
        if parameter.data_type == "num":
            unit = parameter.unit or "value"
            layer[code] = f"float {unit}"
            bins = domain.get("bins")
            if isinstance(bins, list) and bins:
                categories: dict[str, Any] = {}
                for item in bins:
                    left = "[" if item.get("include_min", True) else "("
                    right = "]" if item.get("include_max", False) else ")"
                    categories[item["code"]] = {
                        code: f"{left}{item['min']} .. {item['max']}{right} {unit}"
                    }
                layer[f"{code}_cat"] = categories
        elif parameter.data_type in ("cat", "ord"):
            layer[code] = list(domain.get("options") or [])
        elif parameter.data_type == "bool":
            layer[code] = [True, False]
    return {"TAXONOMY": {spec.taxonomy_name or f"function_{function.id}_odd": layers}}


def measurement_document(db: Session, function: Function) -> dict[str, Any]:
    spec = get_spec(db, function, persist=False)
    cod: dict[str, Any] = {
        "TEMPORAL_EXTENT": spec.temporal_extent,
        "SPATIAL_EXTENT": spec.spatial_extent,
    }
    metadata: dict[str, Any] = {}
    values = spec.measurement_values or {}
    for parameter in function_parameters(db, function):
        raw = values.get(parameter.code)
        if isinstance(raw, dict):
            value = raw.get("value")
            details = raw
        else:
            value = raw
            details = {}
        code = _short_code(parameter.code)
        if parameter.data_type == "num":
            key = f"{code};{parameter.unit or 'value'}"
        elif parameter.data_type == "bool":
            key = f"{code};boolean_literal"
        else:
            key = f"{code};categorical_literal"
        cod[key] = value
        metadata[code] = {
            **(parameter.measurement or {}),
            **{key: item for key, item in details.items() if key != "value"},
            "granularity": parameter.dataset_granularity,
        }
    cod["ANNOTATION_METADATA"] = metadata
    return {"COD": cod}


def yaml_text(document: dict[str, Any]) -> str:
    return yaml.safe_dump(document, allow_unicode=True, sort_keys=False, width=120)


def _axis_values(parameter: Parameter) -> list[dict[str, Any]]:
    domain = parameter.value_domain or {}
    if parameter.data_type == "num":
        bins = domain.get("bins")
        if not isinstance(bins, list) or not bins:
            raise DatasetError([f"Для числовой оси {parameter.code} не заданы интервалы"])
        return [
            {
                "code": _clean(item.get("code")),
                "label": _clean(item.get("code")),
                "min": item.get("min"),
                "max": item.get("max"),
            }
            for item in bins
            if isinstance(item, dict) and _clean(item.get("code"))
        ]
    if parameter.data_type in ("cat", "ord"):
        options = domain.get("options")
        if not isinstance(options, list) or not options:
            raise DatasetError([f"Для оси {parameter.code} не заданы значения"])
        return [
            {"code": _clean(item), "label": _clean(item)}
            for item in options
            if isinstance(item, str) and _clean(item)
        ]
    if parameter.data_type == "bool":
        return [{"code": True, "label": "true"}, {"code": False, "label": "false"}]
    raise DatasetError([f"Параметр {parameter.code} не может быть осью ситуаций"])


def generate_situations(db: Session, function: Function) -> dict[str, int]:
    get_spec(db, function)
    axes = [parameter for parameter in function_parameters(db, function) if parameter.use_in_situations]
    if not axes:
        raise DatasetError(["Отметьте хотя бы один параметр как ось ситуаций"])
    axes.sort(
        key=lambda parameter: (
            AXIS_ORDER.get(_short_code(parameter.code), 100),
            parameter.layer_code,
            parameter.code,
        )
    )
    value_sets = [_axis_values(parameter) for parameter in axes]
    combinations = list(itertools.product(*value_sets))
    if len(combinations) > 10000:
        raise DatasetError(["Число ситуаций превышает 10000; сократите число осей или их значений"])
    existing_records = db.query(DatasetSituation).filter(DatasetSituation.function_id == function.id).all()
    existing = {(record.phase_code, record.signature): record for record in existing_records}
    for record in existing_records:
        record.is_active = False
    created = 0
    updated = 0
    total = 0
    for phase_code in function.phase_codes or []:
        for index, combination in enumerate(combinations, start=1):
            values = {
                parameter.code: item["code"] for parameter, item in zip(axes, combination, strict=True)
            }
            signature_payload = json.dumps(values, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            signature = hashlib.sha256(signature_payload.encode()).hexdigest()
            code = "_".join(_english_value_code(item["code"]) for item in combination)
            key = (phase_code, signature)
            record = existing.get(key)
            if record is None:
                record = DatasetSituation(
                    function_id=function.id,
                    phase_code=phase_code,
                    signature=signature,
                    code=code,
                    values=values,
                    sort_order=index,
                    is_active=True,
                )
                db.add(record)
                created += 1
            else:
                record.code = code
                record.values = values
                record.sort_order = index
                record.is_active = True
                record.updated_at = utcnow()
                updated += 1
            total += 1
        db.flush()
    active = sum(1 for record in existing_records if record.is_active) + created
    included = sum(
        1 for record in db.query(DatasetSituation).filter(
            DatasetSituation.function_id == function.id,
            DatasetSituation.is_active.is_(True),
            DatasetSituation.is_excluded.is_(False),
        )
    )
    return {
        "created": created,
        "updated": updated,
        "total": total,
        "active": active,
        "excluded": max(0, active - included),
    }


def list_situations(
    db: Session, function: Function, phase_code: str | None = None
) -> list[dict[str, Any]]:
    query = db.query(DatasetSituation).filter(DatasetSituation.function_id == function.id)
    if phase_code:
        query = query.filter(DatasetSituation.phase_code == phase_code)
    records = query.order_by(
        DatasetSituation.phase_code, DatasetSituation.sort_order, DatasetSituation.id
    ).all()
    return [situation_to_dict(record) for record in records]


def update_situation(
    db: Session, record: DatasetSituation, is_excluded: bool, reason: str
) -> DatasetSituation:
    reason = _clean(reason)
    if is_excluded and not reason:
        raise DatasetError(["Укажите обоснование исключения ситуации"])
    record.is_excluded = is_excluded
    record.exclusion_reason = reason if is_excluded else ""
    record.updated_at = utcnow()
    if is_excluded:
        db.query(DatasetRequirement).filter(DatasetRequirement.situation_id == record.id).delete(
            synchronize_session=False
        )
    db.flush()
    return record


def calculate_dataset_requirements(db: Session, function: Function) -> dict[str, int]:
    spec = get_spec(db, function)
    settings = merged_settings(spec.settings)
    situations = db.query(DatasetSituation).filter(
        DatasetSituation.function_id == function.id,
        DatasetSituation.is_active.is_(True),
        DatasetSituation.is_excluded.is_(False),
    ).order_by(DatasetSituation.phase_code, DatasetSituation.sort_order, DatasetSituation.id).all()
    classes = db.query(DatasetObjectClass).filter(
        DatasetObjectClass.function_id == function.id
    ).order_by(DatasetObjectClass.sort_order, DatasetObjectClass.code, DatasetObjectClass.id).all()
    if not situations:
        raise DatasetError(["Сформируйте хотя бы одну активную ситуацию"])
    if not classes:
        raise DatasetError(["Добавьте хотя бы один класс объектов"])
    situation_ids = [record.id for record in db.query(DatasetSituation).filter(
        DatasetSituation.function_id == function.id
    )]
    if situation_ids:
        db.query(DatasetRequirement).filter(DatasetRequirement.situation_id.in_(situation_ids)).delete(
            synchronize_session=False
        )
    for situation in situations:
        for object_class in classes:
            values = calculate_requirement(
                object_class.sotif_class,
                situation.values or {},
                settings,
                p_star_override=object_class.p_star,
                alpha_override=object_class.alpha,
            )
            db.add(
                DatasetRequirement(
                    situation_id=situation.id,
                    object_class_id=object_class.id,
                    **values,
                )
            )
    db.flush()
    return {
        "requirements": len(situations) * len(classes),
        "situations": len(situations),
        "object_classes": len(classes),
    }


def requirements_view(db: Session, function: Function, phase_code: str | None = None) -> list[dict[str, Any]]:
    query = (
        db.query(DatasetRequirement, DatasetSituation, DatasetObjectClass)
        .join(DatasetSituation, DatasetRequirement.situation_id == DatasetSituation.id)
        .join(DatasetObjectClass, DatasetRequirement.object_class_id == DatasetObjectClass.id)
        .filter(DatasetSituation.function_id == function.id)
    )
    if phase_code:
        query = query.filter(DatasetSituation.phase_code == phase_code)
    records = query.order_by(
        DatasetSituation.phase_code,
        DatasetSituation.sort_order,
        DatasetObjectClass.sort_order,
        DatasetRequirement.id,
    ).all()
    return [
        {
            "id": requirement.id,
            "situation_id": situation.id,
            "situation_code": situation.code,
            "phase_code": situation.phase_code,
            "object_class_id": object_class.id,
            "object_class_code": object_class.code,
            "object_class_name": object_class.name,
            "base_sotif_class": requirement.base_sotif_class,
            "final_sotif_class": requirement.final_sotif_class,
            "applied_rules": requirement.applied_rules or [],
            "p_star": requirement.p_star,
            "alpha": requirement.alpha,
            "n_min": requirement.n_min,
            "n_train": requirement.n_train,
            "g_min": requirement.g_min,
            "g_train": requirement.g_train,
        }
        for requirement, situation, object_class in records
    ]


def export_dataset_json(db: Session, function: Function) -> dict[str, Any]:
    return {
        "format": "oep.dataset-requirements",
        "format_version": 1,
        "specification": spec_view(db, function),
        "situations": list_situations(db, function),
        "requirements": requirements_view(db, function),
    }


def _matrix_data(
    db: Session, function: Function, field: str, phase_code: str | None = None
) -> tuple[list[str], list[list[Any]]]:
    rows = requirements_view(db, function, phase_code)
    classes = list(dict.fromkeys(row["object_class_code"] for row in rows))
    grouped: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        key = (row["phase_code"], row["situation_code"])
        grouped.setdefault(key, {})[row["object_class_code"]] = row[field]
    matrix = [
        [phase, situation, *[values.get(object_class) for object_class in classes]]
        for (phase, situation), values in grouped.items()
    ]
    return classes, matrix


def dataset_csv(
    db: Session, function: Function, field: str, phase_code: str | None = None
) -> str:
    classes, matrix = _matrix_data(db, function, field, phase_code)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Фаза", "Код ячейки", *classes])
    writer.writerows(matrix)
    return "\ufeff" + output.getvalue()


def dataset_xlsx(db: Session, function: Function) -> bytes:
    workbook = Workbook()
    workbook.remove(workbook.active)
    for sheet_name, field in (
        ("11_nval_validation", "n_min"),
        ("13_ntrain_training", "n_train"),
        ("15_gval_validation", "g_min"),
        ("16_gtrain_training", "g_train"),
    ):
        sheet = workbook.create_sheet(sheet_name)
        classes, matrix = _matrix_data(db, function, field)
        sheet.append(["Фаза", "Код ячейки", *classes])
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="44546A")
        for row in matrix:
            sheet.append(row)
        sheet.freeze_panes = "C2"
        sheet.auto_filter.ref = sheet.dimensions
        sheet.column_dimensions["A"].width = 16
        sheet.column_dimensions["B"].width = 40
        for column in sheet.iter_cols(min_col=3, max_col=sheet.max_column):
            sheet.column_dimensions[column[0].column_letter].width = 18
    stream = io.BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def dataset_workflow_metrics(db: Session, functions: list[Function]) -> dict[str, Any]:
    completed = 0
    started = False
    requirements_total = 0
    for function in functions:
        spec = db.query(DatasetSpec).filter(DatasetSpec.function_id == function.id).first()
        if spec is None:
            continue
        started = True
        classes_count = db.query(DatasetObjectClass).filter(
            DatasetObjectClass.function_id == function.id
        ).count()
        included_situations = db.query(DatasetSituation).filter(
            DatasetSituation.function_id == function.id,
            DatasetSituation.is_active.is_(True),
            DatasetSituation.is_excluded.is_(False),
        ).all()
        requirements_count = db.query(DatasetRequirement).join(
            DatasetSituation, DatasetRequirement.situation_id == DatasetSituation.id
        ).filter(DatasetSituation.function_id == function.id).count()
        requirements_total += requirements_count
        covered_phases = {situation.phase_code for situation in included_situations}
        if (
            classes_count > 0
            and included_situations
            and covered_phases == set(function.phase_codes or [])
            and requirements_count == len(included_situations) * classes_count
        ):
            completed += 1
    return {
        "completed": completed,
        "total": len(functions),
        "started": started,
        "requirements": requirements_total,
    }
