import copy
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    Classification,
    ClassificationVersion,
    Parameter,
    Project,
    StageFeedback,
    TransportProfile,
    User,
)
from app.services.audit import write_audit
from app.services.parameter_validation import validate_parameter

EXPORT_FORMAT = "oep.classification"
EXPORT_FORMAT_VERSION = 1

ORIGIN_STAGES = (
    "1",
    "2",
    "3",
    "4",
    "5.normative",
    "5.dynamic",
    "5.technical",
    "5.risk",
    "9",
    "10",
    "manual",
)

DIFF_FIELDS = (
    "name",
    "data_type",
    "unit",
    "value_domain",
    "use_in_situations",
    "dataset_granularity",
    "assignment_method",
    "level",
    "parent_code",
    "definition",
    "is_calculated",
    "calc_formula",
    "calc_inputs",
    "transport_scope",
    "is_significant",
)

PARAMETER_FIELDS = (
    "code",
    "layer_code",
    "level",
    "parent_id",
    "name",
    "transport_scope",
    "data_type",
    "unit",
    "value_domain",
    "use_in_situations",
    "dataset_granularity",
    "assignment_method",
    "typical_functions",
    "definition",
    "is_calculated",
    "calc_formula",
    "calc_inputs",
    "empirical_source",
    "relative_error",
    "influence_functions",
    "measurement",
    "origin_stage",
    "origin_ref",
    "is_significant",
    "significance_score",
)


class ClassificationError(ValueError):
    """Ошибка проверки данных классификации или импорта."""

    def __init__(self, errors: list[str]):
        self.errors = [error for error in errors if error]
        super().__init__("; ".join(self.errors))

    def error_text(self) -> str:
        text = ". ".join(error.rstrip(".") for error in self.errors)
        if text and not text.endswith("."):
            text += "."
        return text


class VersionNotFoundError(LookupError):
    """Запрошенная версия классификации не найдена."""


def _parameter_to_dict(parameter: Parameter, code_by_id: dict[int, str]) -> dict:
    return {
        "code": parameter.code,
        "layer_code": parameter.layer_code,
        "level": parameter.level,
        "parent_code": code_by_id.get(parameter.parent_id) if parameter.parent_id else None,
        "name": parameter.name,
        "transport_scope": parameter.transport_scope or [],
        "data_type": parameter.data_type,
        "unit": parameter.unit,
        "value_domain": parameter.value_domain or {},
        "assignment_method": parameter.assignment_method,
        "typical_functions": parameter.typical_functions,
        "definition": parameter.definition,
        "is_calculated": parameter.is_calculated,
        "calc_formula": parameter.calc_formula,
        "calc_inputs": parameter.calc_inputs or [],
        "empirical_source": parameter.empirical_source,
        "relative_error": parameter.relative_error,
        "influence_functions": parameter.influence_functions,
        "measurement": parameter.measurement or {},
        "origin_stage": parameter.origin_stage,
        "origin_ref": parameter.origin_ref,
        "is_significant": parameter.is_significant,
        "significance_score": parameter.significance_score,
    }


def snapshot_parameters(db: Session, classification_id: int) -> list[dict]:
    """Сериализует параметры классификации без внутренних идентификаторов."""
    parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification_id)
        .order_by(Parameter.layer_code, Parameter.level, Parameter.code)
        .all()
    )
    code_by_id = {parameter.id: parameter.code for parameter in parameters}
    return [_parameter_to_dict(parameter, code_by_id) for parameter in parameters]


def build_snapshot(
    db: Session,
    classification: Classification,
    *,
    version: str | None = None,
    published_at: Any | None = None,
) -> dict:
    """Строит снимок классификации для журнала версий."""
    effective_published_at = (
        published_at if published_at is not None else classification.published_at
    )
    return {
        "version": version or classification.version,
        "published_at": (
            effective_published_at.isoformat() if effective_published_at else None
        ),
        "parameters": snapshot_parameters(db, classification.id),
    }


def classify_changes(old_snapshot: dict | None, new_snapshot: dict | None) -> str:
    """Определяет тип изменения классификации: major, minor или patch."""
    old_parameters = {
        item["code"]: item for item in (old_snapshot or {}).get("parameters", []) or []
    }
    new_parameters = {
        item["code"]: item for item in (new_snapshot or {}).get("parameters", []) or []
    }
    for code in old_parameters.keys() & new_parameters.keys():
        old_item = old_parameters[code]
        new_item = new_parameters[code]
        for field in ("data_type", "value_domain", "assignment_method"):
            if old_item.get(field) != new_item.get(field):
                return "major"
    if set(old_parameters) != set(new_parameters):
        return "minor"
    return "patch"


def bump_version(version: str, kind: str) -> str:
    """Увеличивает старший, средний или младший номер версии."""
    parts = version.split(".")
    if len(parts) != 3:
        raise ValueError(f"Некорректная версия: {version}")
    major, minor, patch = (int(part) for part in parts)
    if kind == "major":
        return f"{major + 1}.0.0"
    if kind == "minor":
        return f"{major}.{minor + 1}.0"
    if kind == "patch":
        return f"{major}.{minor}.{patch + 1}"
    raise ValueError(f"Неизвестный тип изменения: {kind}")


def _version_records(db: Session, classification_id: int) -> list[ClassificationVersion]:
    return (
        db.query(ClassificationVersion)
        .filter(ClassificationVersion.classification_id == classification_id)
        .order_by(ClassificationVersion.id)
        .all()
    )


def _latest_published(
    versions: list[ClassificationVersion],
) -> ClassificationVersion | None:
    for version in reversed(versions):
        if (version.snapshot or {}).get("published_at"):
            return version
    return None


def publish_classification(
    db: Session,
    classification: Classification,
    user: User,
    note: str = "",
    basis: str = "",
) -> dict:
    """Публикует классификацию и создаёт запись версии по правилам версионирования."""
    versions = _version_records(db, classification.id)
    last_published = _latest_published(versions)
    current_snapshot = build_snapshot(db, classification)
    now = utcnow()

    if last_published is None:
        new_version = "1.0.0"
        snapshot = build_snapshot(
            db, classification, version=new_version, published_at=now
        )
        initial = next(
            (
                item
                for item in versions
                if item.version == new_version
                and not (item.snapshot or {}).get("published_at")
            ),
            None,
        )
        if initial is not None:
            initial.snapshot = snapshot
            initial.change_note = note or initial.change_note
            initial.basis = basis or initial.basis or "Создание классификации"
            initial.change_reason = "initial"
            initial.approved_by_id = user.id
            initial.created_at = now
        else:
            db.add(
                ClassificationVersion(
                    classification_id=classification.id,
                    version=new_version,
                    snapshot=snapshot,
                    change_note=note,
                    change_reason="initial",
                    basis=basis or "Создание классификации",
                    approved_by_id=user.id,
                    created_at=now,
                )
            )
        classification.version = new_version
        classification.status = "published"
        classification.published_at = now
        db.flush()
        return {"version": new_version, "change_kind": "initial"}

    if (
        classification.status == "published"
        and (last_published.snapshot or {}).get("parameters")
        == current_snapshot.get("parameters")
    ):
        return {"version": classification.version, "change_kind": "none"}

    change_kind = classify_changes(last_published.snapshot, current_snapshot)
    new_version = bump_version(classification.version, change_kind)
    snapshot = build_snapshot(db, classification, version=new_version, published_at=now)
    db.add(
        ClassificationVersion(
            classification_id=classification.id,
            version=new_version,
            snapshot=snapshot,
            change_note=note,
            change_reason=change_kind,
            basis=basis,
            approved_by_id=user.id,
            created_at=now,
        )
    )
    classification.version = new_version
    classification.status = "published"
    classification.published_at = now
    db.flush()
    return {"version": new_version, "change_kind": change_kind}


def _new_parameter(classification_id: int, **fields: Any) -> Parameter:
    defaults: dict[str, Any] = {
        "layer_code": "",
        "level": 1,
        "parent_id": None,
        "name": "",
        "transport_scope": [],
        "data_type": "num",
        "unit": None,
        "value_domain": {},
        "assignment_method": "restrictive",
        "typical_functions": None,
        "definition": None,
        "is_calculated": False,
        "calc_formula": None,
        "calc_inputs": [],
        "empirical_source": None,
        "relative_error": None,
        "influence_functions": None,
        "measurement": {},
        "origin_stage": "1",
        "origin_ref": None,
        "is_significant": False,
        "significance_score": None,
    }
    defaults.update(fields)
    return Parameter(classification_id=classification_id, **defaults)


def _create_template_parameters(
    db: Session, classification: Classification, config: dict
) -> None:
    items = config.get("classification_template") or []
    if not isinstance(items, list):
        raise ClassificationError(
            ["Шаблон классификации в профиле вида транспорта должен быть списком"]
        )
    layers = {
        parameter.code: parameter
        for parameter in db.query(Parameter)
        .filter(
            Parameter.classification_id == classification.id, Parameter.level == 0
        )
        .all()
    }
    for index, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            raise ClassificationError(
                [f"Элемент {index} шаблона классификации должен быть объектом"]
            )
        code = str(item.get("code") or "").strip()
        level = item.get("level", 1)
        if not isinstance(level, int) or isinstance(level, bool):
            level = 1
        if level == 0:
            if not code:
                continue
            layer = _new_parameter(
                classification.id,
                code=code,
                layer_code=code,
                level=0,
                name=str(item.get("name") or "").strip(),
                data_type="layer",
                value_domain={},
            )
            db.add(layer)
            db.flush()
            layers[code] = layer
            continue
        layer_code = str(item.get("layer_code") or "").strip()
        if not layer_code and "." in code:
            layer_code = code.split(".")[0]
        parent = layers.get(layer_code) if level == 1 else None
        parameter = _new_parameter(
            classification.id,
            code=code,
            layer_code=layer_code,
            level=level,
            parent_id=parent.id if parent is not None else None,
            name=str(item.get("name") or "").strip(),
            data_type=str(
                item.get("data_type") or ("layer" if level == 0 else "num")
            ),
            unit=item.get("unit"),
            value_domain=item.get("value_domain")
            if isinstance(item.get("value_domain"), dict)
            else {},
            assignment_method=str(item.get("assignment_method") or "restrictive"),
            transport_scope=item.get("transport_scope")
            if isinstance(item.get("transport_scope"), list)
            else [],
            typical_functions=item.get("typical_functions"),
            definition=item.get("definition"),
        )
        db.add(parameter)
    db.flush()


def _copy_parameters(
    db: Session,
    classification: Classification,
    source: Classification,
) -> None:
    source_parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == source.id)
        .order_by(Parameter.id)
        .all()
    )
    code_by_id = {parameter.id: parameter.code for parameter in source_parameters}
    created: list[tuple[Parameter, Parameter]] = []
    for item in source_parameters:
        clone = _new_parameter(
            classification.id,
            code=item.code,
            layer_code=item.layer_code,
            level=item.level,
            parent_id=None,
            name=item.name,
            transport_scope=copy.deepcopy(item.transport_scope or []),
            data_type=item.data_type,
            unit=item.unit,
            value_domain=copy.deepcopy(item.value_domain or {}),
            assignment_method=item.assignment_method,
            typical_functions=item.typical_functions,
            definition=item.definition,
            is_calculated=item.is_calculated,
            calc_formula=item.calc_formula,
            calc_inputs=copy.deepcopy(item.calc_inputs or []),
            empirical_source=item.empirical_source,
            relative_error=item.relative_error,
            influence_functions=item.influence_functions,
            measurement=copy.deepcopy(item.measurement or {}),
            origin_stage=item.origin_stage,
            origin_ref=item.origin_ref,
            is_significant=item.is_significant,
            significance_score=item.significance_score,
        )
        db.add(clone)
        created.append((item, clone))
    db.flush()
    by_code = {clone.code: clone for _, clone in created}
    for item, clone in created:
        if item.parent_id is not None:
            parent_code = code_by_id.get(item.parent_id)
            parent = by_code.get(parent_code) if parent_code else None
            if parent is not None:
                clone.parent_id = parent.id
    db.flush()


def parse_import_payload(payload: Any) -> tuple[list[dict], list[str]]:
    """Проверяет структуру файла импорта и возвращает элементы параметров и ошибки."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return [], ["Файл импорта должен содержать объект JSON"]
    if payload.get("format") != EXPORT_FORMAT:
        errors.append("Неверный формат файла: ожидается oep.classification")
    if payload.get("format_version") != EXPORT_FORMAT_VERSION:
        errors.append("Неподдерживаемая версия формата: ожидается 1")
    raw_parameters = payload.get("parameters")
    if not isinstance(raw_parameters, list):
        errors.append("В файле импорта отсутствует список параметров")
        return [], errors
    if len(raw_parameters) == 0:
        errors.append("Список параметров в файле импорта пуст")
    seen_codes: set[str] = set()
    items: list[dict] = []
    for index, item in enumerate(raw_parameters, start=1):
        if not isinstance(item, dict):
            errors.append(f"Параметр {index} должен быть объектом JSON")
            continue
        code = item.get("code")
        code_text = code.strip() if isinstance(code, str) else ""
        if not code_text:
            errors.append(f"Параметр {index}: не указан идентификатор")
        elif code_text in seen_codes:
            errors.append(f"Параметр «{code_text}»: идентификатор повторяется")
        else:
            seen_codes.add(code_text)
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            errors.append(f"Параметр «{code_text or index}»: не указано название")
        items.append(item)
    return items, errors


def _import_parameters(
    db: Session,
    classification: Classification,
    payload: Any,
    errors: list[str],
) -> None:
    items, parse_errors = parse_import_payload(payload)
    errors.extend(parse_errors)
    if parse_errors:
        return
    created: dict[str, Parameter] = {}
    parent_codes: dict[str, str | None] = {}
    explicit_layer: dict[str, bool] = {}
    for item in items:
        code = str(item.get("code") or "").strip()
        level = item.get("level", 1)
        if not isinstance(level, int) or isinstance(level, bool):
            level = 1
        raw_layer_code = item.get("layer_code")
        has_layer_code = isinstance(raw_layer_code, str) and bool(raw_layer_code.strip())
        layer_code = raw_layer_code.strip() if has_layer_code else ""
        if not layer_code:
            if level == 0:
                layer_code = code
            elif "." in code:
                layer_code = code.split(".")[0]
        transport_scope = item.get("transport_scope")
        value_domain = item.get("value_domain")
        calc_inputs = item.get("calc_inputs")
        measurement = item.get("measurement")
        parameter = _new_parameter(
            classification.id,
            code=code,
            layer_code=layer_code,
            level=level,
            parent_id=None,
            name=str(item.get("name") or "").strip(),
            transport_scope=list(transport_scope)
            if isinstance(transport_scope, list)
            else [],
            data_type=str(
                item.get("data_type") or ("layer" if level == 0 else "num")
            ),
            unit=item.get("unit"),
            value_domain=dict(value_domain) if isinstance(value_domain, dict) else {},
            assignment_method=str(item.get("assignment_method") or "restrictive"),
            typical_functions=item.get("typical_functions"),
            definition=item.get("definition"),
            is_calculated=bool(item.get("is_calculated", False)),
            calc_formula=item.get("calc_formula"),
            calc_inputs=list(calc_inputs) if isinstance(calc_inputs, list) else [],
            empirical_source=item.get("empirical_source"),
            relative_error=item.get("relative_error"),
            influence_functions=item.get("influence_functions"),
            measurement=dict(measurement) if isinstance(measurement, dict) else {},
            origin_stage=item.get("origin_stage"),
            origin_ref=item.get("origin_ref"),
            is_significant=bool(item.get("is_significant", False)),
            significance_score=item.get("significance_score"),
        )
        db.add(parameter)
        created[code] = parameter
        parent_code = item.get("parent_code")
        parent_codes[code] = (
            parent_code.strip()
            if isinstance(parent_code, str) and parent_code.strip()
            else None
        )
        explicit_layer[code] = has_layer_code
    db.flush()
    for code, parent_code in parent_codes.items():
        if parent_code is None:
            continue
        parent = created.get(parent_code)
        if parent is None:
            errors.append(
                f"Параметр «{code}» ссылается на несуществующий родительский параметр "
                f"«{parent_code}»"
            )
            continue
        parameter = created[code]
        parameter.parent_id = parent.id
        if (
            parameter.level == 2
            and parent.level == 1
            and not explicit_layer.get(code)
        ):
            parameter.layer_code = parent.layer_code
    db.flush()


def _validate_all(
    db: Session, classification: Classification, errors: list[str]
) -> None:
    parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .order_by(Parameter.id)
        .all()
    )
    for parameter in parameters:
        data = {field: getattr(parameter, field) for field in PARAMETER_FIELDS}
        for error in validate_parameter(
            db, classification.id, data, parameter_id=parameter.id
        ):
            errors.append(f"Параметр «{parameter.code}»: {error}")


def create_classification(
    db: Session,
    project: Project,
    user: User,
    name: str,
    mode: str,
    template_profile: TransportProfile | None = None,
    source_classification: Classification | None = None,
    payload: Any | None = None,
) -> Classification:
    """Создаёт классификацию одним из способов: empty, template, copy, import."""
    clean_name = (name or "").strip()
    if not clean_name:
        raise ClassificationError(["Укажите название классификации"])
    if len(clean_name) > 255:
        raise ClassificationError(["Название классификации не должно превышать 255 символов"])
    if mode not in ("empty", "template", "copy", "import"):
        raise ClassificationError(["Неизвестный способ создания классификации"])

    profile = template_profile or project.transport_profile
    config = profile.config or {}

    classification = Classification(
        project_id=project.id,
        name=clean_name,
        transport_profile_id=profile.id,
        version="1.0.0",
        status="draft",
        created_by_id=user.id,
        parent_classification_id=source_classification.id
        if mode == "copy" and source_classification is not None
        else None,
    )
    db.add(classification)
    db.flush()

    errors: list[str] = []
    try:
        if mode == "template":
            _create_template_parameters(db, classification, config)
        elif mode == "copy":
            if source_classification is None:
                raise ClassificationError(["Не выбрана исходная классификация"])
            _copy_parameters(db, classification, source_classification)
        elif mode == "import":
            _import_parameters(db, classification, payload, errors)
            if errors:
                raise ClassificationError(errors)
        _validate_all(db, classification, errors)
        if errors:
            raise ClassificationError(errors)
    except ClassificationError:
        db.rollback()
        raise

    snapshot = build_snapshot(db, classification)
    db.add(
        ClassificationVersion(
            classification_id=classification.id,
            version="1.0.0",
            snapshot=snapshot,
            change_note="",
            change_reason="initial",
            basis="Создание классификации",
            approved_by_id=user.id,
        )
    )
    db.flush()
    return classification


def export_classification(db: Session, classification: Classification) -> dict:
    """Формирует JSON экспорта классификации."""
    return {
        "format": EXPORT_FORMAT,
        "format_version": EXPORT_FORMAT_VERSION,
        "exported_at": utcnow().isoformat(),
        "classification": {
            "name": classification.name,
            "version": classification.version,
        },
        "parameters": snapshot_parameters(db, classification.id),
    }


def normalize_parameter_data(
    db: Session, classification_id: int, data: dict, *, updating: bool
) -> dict:
    """Дополняет код слоя и родителя значениями по умолчанию перед проверкой."""
    level = data.get("level", 1)
    code = data.get("code") or ""
    if isinstance(code, str):
        code = code.strip()
    if not isinstance(code, str):
        code = ""
    data["code"] = code

    layer_code = data.get("layer_code")
    layer_code = layer_code.strip() if isinstance(layer_code, str) else ""

    parent_id = data.get("parent_id")
    parent: Parameter | None = None
    if parent_id is not None:
        parent = db.get(Parameter, parent_id)
        if parent is not None and parent.classification_id != classification_id:
            parent = None

    if level == 0 and not layer_code:
        layer_code = code
    if not layer_code and parent is not None:
        if parent.level == 0:
            layer_code = parent.code
        elif parent.level == 1:
            layer_code = parent.layer_code
    if not layer_code and level in (1, 2) and "." in code:
        candidate = code.split(".")[0]
        layer_exists = (
            db.query(Parameter.id)
            .filter(
                Parameter.classification_id == classification_id,
                Parameter.level == 0,
                Parameter.code == candidate,
            )
            .first()
            is not None
        )
        if layer_exists:
            layer_code = candidate
    data["layer_code"] = layer_code

    if level == 1 and parent is None and layer_code:
        layer = (
            db.query(Parameter)
            .filter(
                Parameter.classification_id == classification_id,
                Parameter.level == 0,
                Parameter.code == layer_code,
            )
            .first()
        )
        if layer is not None:
            data["parent_id"] = layer.id
    return data


def enrich_classification(
    db: Session,
    classification: Classification,
    user: User,
    *,
    parameter_data: dict,
    origin_stage: str,
    origin_ref: str | None,
    reason: str,
    feedback: dict | None = None,
) -> tuple[Parameter, StageFeedback | None]:
    """Добавляет параметр из контекста этапа с записью происхождения и обратной связи."""
    errors: list[str] = []
    stage = (origin_stage or "").strip()
    if stage not in ORIGIN_STAGES:
        errors.append("Недопустимый этап происхождения параметра")
    clean_reason = (reason or "").strip()
    if not clean_reason:
        errors.append("Укажите причину добавления параметра")
    elif len(clean_reason) > 5000:
        errors.append("Причина добавления параметра не должна превышать 5000 символов")
    clean_ref = (origin_ref or "").strip() or None
    if clean_ref is not None and len(clean_ref) > 255:
        errors.append("Ссылка на происхождение не должна превышать 255 символов")

    feedback_to_stage: str | None = None
    if feedback is not None:
        feedback_to_stage = str(feedback.get("to_stage") or "").strip()
        if not feedback_to_stage:
            errors.append("Укажите этап-цель обратной связи")
        elif len(feedback_to_stage) > 20:
            errors.append("Этап-цель обратной связи не должен превышать 20 символов")
    if errors:
        raise ClassificationError(errors)

    data = dict(parameter_data)
    data["origin_stage"] = stage
    data["origin_ref"] = clean_ref
    data = normalize_parameter_data(db, classification.id, data, updating=False)
    validation_errors = validate_parameter(db, classification.id, data)
    if validation_errors:
        raise ClassificationError(validation_errors)

    parameter = Parameter(classification_id=classification.id, **data)
    db.add(parameter)
    if classification.status == "published":
        classification.status = "draft"
    db.flush()

    feedback_record: StageFeedback | None = None
    if feedback_to_stage is not None:
        feedback_record = StageFeedback(
            project_id=classification.project_id,
            from_stage=stage,
            to_stage=feedback_to_stage,
            reason=clean_reason,
            entity_type="parameter",
            entity_id=str(parameter.id),
            status="open",
            created_by_id=user.id,
        )
        db.add(feedback_record)
        db.flush()

    write_audit(
        db,
        entity_type="parameter",
        entity_id=str(parameter.id),
        action="parameter_add",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "classification_id": classification.id,
            "code": parameter.code,
            "origin_stage": stage,
            "origin_ref": clean_ref,
            "reason": clean_reason,
        },
    )
    if feedback_record is not None:
        write_audit(
            db,
            entity_type="stage_feedback",
            entity_id=str(feedback_record.id),
            action="create",
            user_id=user.id,
            project_id=classification.project_id,
            payload={
                "from_stage": feedback_record.from_stage,
                "to_stage": feedback_record.to_stage,
                "entity_type": feedback_record.entity_type,
                "entity_id": feedback_record.entity_id,
            },
        )
    return parameter, feedback_record


def _version_snapshot(
    db: Session, classification: Classification, version: str
) -> dict:
    records = (
        db.query(ClassificationVersion)
        .filter(
            ClassificationVersion.classification_id == classification.id,
            ClassificationVersion.version == version,
        )
        .order_by(ClassificationVersion.id.desc())
        .all()
    )
    if not records:
        raise VersionNotFoundError(f"Версия {version} не найдена")
    record = next(
        (item for item in records if (item.snapshot or {}).get("published_at")),
        records[0],
    )
    return record.snapshot or {}


def _snapshot_for_compare(
    db: Session, classification: Classification, version: str
) -> dict:
    if version == "current":
        return build_snapshot(db, classification)
    return _version_snapshot(db, classification, version)


def compare_versions(
    db: Session,
    classification: Classification,
    from_version: str,
    to_version: str,
) -> dict:
    """Сравнивает два снимка классификации по кодам параметров."""
    from_snapshot = _snapshot_for_compare(db, classification, from_version)
    to_snapshot = _snapshot_for_compare(db, classification, to_version)
    old_parameters = {
        item["code"]: item for item in (from_snapshot.get("parameters") or [])
    }
    new_parameters = {
        item["code"]: item for item in (to_snapshot.get("parameters") or [])
    }

    added = [
        new_parameters[code]
        for code in sorted(new_parameters)
        if code not in old_parameters
    ]
    removed = [
        old_parameters[code]
        for code in sorted(old_parameters)
        if code not in new_parameters
    ]

    changed: list[dict] = []
    for code in sorted(old_parameters.keys() & new_parameters.keys()):
        old_item = old_parameters[code]
        new_item = new_parameters[code]
        fields: dict[str, dict[str, Any]] = {}
        for field in DIFF_FIELDS:
            old_value = old_item.get(field)
            new_value = new_item.get(field)
            if old_value != new_value:
                fields[field] = {"from": old_value, "to": new_value}
        if fields:
            changed.append(
                {
                    "code": code,
                    "name": new_item.get("name") or old_item.get("name") or "",
                    "fields": fields,
                }
            )

    return {
        "from_version": from_version,
        "to_version": to_version,
        "added": added,
        "removed": removed,
        "changed": changed,
        "change_kind": classify_changes(from_snapshot, to_snapshot),
    }


def resolve_feedback(db: Session, feedback: StageFeedback, user: User) -> StageFeedback:
    """Закрывает обратную связь между этапами."""
    if feedback.status != "closed":
        feedback.status = "closed"
        feedback.resolved_at = utcnow()
        feedback.resolved_by_id = user.id
    return feedback
