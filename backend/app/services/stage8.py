"""Этап 8 (часть 1): жизненный цикл спецификации, утверждения, публикация, экспорт и сводка."""

from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    AutoCheckReport,
    BoundaryPair,
    FallbackState,
    Project,
    Specification,
    SpecStatement,
    User,
)
from app.services.spec_checks import (
    ASSIGNMENT_METHOD_LABELS,
    ASSIGNMENT_METHODS,
    CHANGE_KIND_LABELS,
    CHANGE_KINDS,
    MODE_RULE_MODES,
    SOURCE_TYPES,
    SPEC_FORMAT,
    SPEC_FORMAT_VERSION,
    SPEC_STATUS_LABELS,
    STATEMENT_KINDS,
    STRATEGY_TOKENS,
    Stage8Error,
    active_ontology_version,
    build_spec_from_stages,
    expression_issues,
    latest_released_version,
    load_ontology,
    next_spec_version,
    next_statement_code,
    spec_fingerprint,
    statement_to_dict,
)
from app.services.stage2_statements import BOUNDARY_CLASSES, clean_text

EXPORT_STATEMENT_FIELDS = (
    "code",
    "function_code",
    "phase_code",
    "kind",
    "mode",
    "expression",
    "boundary_class",
    "strategy",
    "control_method",
    "source_ref",
    "justification",
)
STATEMENT_KINDS_IN_BODY = ("accepting", "rejecting", "mode_rule", "fallback_rule")
VERSION_RULE_TEXT = (
    "Версия «старший.средний.младший». Старший номер: расширение ОЭП, смена класса или стратегии границы, "
    "смена онтологии. Вводится после повторного одобрения этапом 10. Средний номер: сужение ОЭП или "
    "добавление СОЭП. Младший номер: редакционные изменения."
)


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


# ---------------------------------------------------------------------------
# Выборки
# ---------------------------------------------------------------------------


def list_specifications(db: Session, project_id: int) -> list[Specification]:
    return (
        db.query(Specification)
        .filter(Specification.project_id == project_id)
        .order_by(Specification.id.desc())
        .all()
    )


def current_draft(db: Session, project_id: int) -> Specification | None:
    return (
        db.query(Specification)
        .filter(Specification.project_id == project_id, Specification.status == "draft")
        .order_by(Specification.id.desc())
        .first()
    )


def _version_key(spec: Specification) -> tuple[int, int, int]:
    parts = (spec.version or "0.0.0").split(".")
    try:
        return int(parts[0]), int(parts[1]), int(parts[2])
    except (IndexError, ValueError):
        return 0, 0, 0


def latest_specification(db: Session, project_id: int) -> Specification | None:
    """Черновик, а при его отсутствии наибольшая выпущенная версия."""
    draft = current_draft(db, project_id)
    if draft is not None:
        return draft
    released = [item for item in list_specifications(db, project_id) if item.status != "archived"]
    if not released:
        released = list_specifications(db, project_id)
    if not released:
        return None
    return max(released, key=_version_key)


def latest_report(db: Session, spec: Specification) -> AutoCheckReport | None:
    return (
        db.query(AutoCheckReport)
        .filter(AutoCheckReport.specification_id == spec.id)
        .order_by(AutoCheckReport.id.desc())
        .first()
    )


def report_is_current(spec: Specification, report: AutoCheckReport | None) -> bool:
    if report is None:
        return False
    return (report.summary or {}).get("fingerprint") == spec_fingerprint(spec)


# ---------------------------------------------------------------------------
# Утверждения
# ---------------------------------------------------------------------------


def next_code_for(db: Session, spec: Specification) -> str:
    codes = [code for (code,) in db.query(SpecStatement.code).filter(SpecStatement.specification_id == spec.id)]
    return next_statement_code(codes)


def normalize_strategy(value: Any) -> tuple[str, list[str]]:
    text = clean_text(value)
    if not text:
        return "", []
    tokens: list[str] = []
    invalid: list[str] = []
    for token in text.replace(";", ",").replace("/", ",").replace(" ", ",").split(","):
        token = token.strip()
        if not token:
            continue
        if token not in STRATEGY_TOKENS:
            invalid.append(token)
        elif token not in tokens:
            tokens.append(token)
    ordered = [token for token in STRATEGY_TOKENS if token in tokens]
    return ", ".join(ordered), invalid


def normalize_source_ref(value: Any) -> tuple[dict[str, Any] | None, list[str]]:
    if value is None or value == {}:
        return None, []
    if not isinstance(value, dict):
        return None, ["Источник обоснования должен быть объектом с полями type, id и code"]
    source_type = clean_text(value.get("type"))
    errors: list[str] = []
    if source_type not in SOURCE_TYPES:
        errors.append("Тип источника должен быть одним из: " + ", ".join(SOURCE_TYPES))
    raw_id = value.get("id")
    code = clean_text(value.get("code"))
    if raw_id is not None and (isinstance(raw_id, bool) or not isinstance(raw_id, int)):
        errors.append("Идентификатор источника должен быть целым числом")
    if raw_id is None and not code:
        errors.append("Укажите идентификатор или код источника")
    if errors:
        return None, errors
    result: dict[str, Any] = {"type": source_type}
    if raw_id is not None:
        result["id"] = raw_id
    if code:
        result["code"] = code
    return result, []


def validate_statement_payload(
    db: Session, spec: Specification, data: dict[str, Any]
) -> dict[str, Any]:
    """Проверяет и нормализует поля утверждения. Поднимает Stage8Error со списком ошибок."""
    errors: list[str] = []
    function_code = clean_text(data.get("function_code"))
    phase_code = clean_text(data.get("phase_code"))
    if not function_code:
        errors.append("Укажите функцию пары")
    if not phase_code:
        errors.append("Укажите фазу пары")
    kind = clean_text(data.get("kind"))
    if kind not in STATEMENT_KINDS:
        errors.append("Вид утверждения должен быть одним из: " + ", ".join(STATEMENT_KINDS))
    mode = clean_text(data.get("mode")) or None
    if kind == "mode_rule":
        if mode not in MODE_RULE_MODES:
            errors.append("Для правила режима укажите режим ОА или КУ")
    else:
        mode = None
    boundary_class = clean_text(data.get("boundary_class"))
    if boundary_class and boundary_class not in BOUNDARY_CLASSES:
        errors.append("Класс границы должен быть одним из: " + ", ".join(BOUNDARY_CLASSES))
    strategy, invalid_tokens = normalize_strategy(data.get("strategy"))
    if invalid_tokens:
        errors.append("Стратегия должна состоять из значений I, II, III, IV: " + ", ".join(invalid_tokens))
    source_ref, source_errors = normalize_source_ref(data.get("source_ref"))
    errors.extend(source_errors)
    expression = data.get("expression")
    if expression is None:
        errors.append("Задайте выражение утверждения")
    else:
        try:
            _, parameters = load_ontology(db, spec.project_id, spec.ontology_version)
        except Stage8Error as exc:
            errors.extend(exc.errors)
        else:
            errors.extend(issue.message for issue in expression_issues(expression, parameters, "Выражение"))
    if errors:
        raise Stage8Error(errors)
    pair = (
        db.query(BoundaryPair)
        .filter(
            BoundaryPair.project_id == spec.project_id,
            BoundaryPair.function_code == function_code,
            BoundaryPair.phase_code == phase_code,
        )
        .first()
    )
    return {
        "pair_id": pair.id if pair is not None else None,
        "function_code": function_code,
        "phase_code": phase_code,
        "kind": kind,
        "mode": mode,
        "expression": expression,
        "boundary_class": boundary_class,
        "strategy": strategy,
        "control_method": clean_text(data.get("control_method")),
        "source_ref": source_ref,
        "justification": clean_text(data.get("justification")),
    }


def add_statement(db: Session, spec: Specification, fields: dict[str, Any], code: str | None = None) -> SpecStatement:
    position = max((item.position for item in spec.statements), default=0) + 1
    statement = SpecStatement(
        specification_id=spec.id,
        code=code or next_code_for(db, spec),
        position=position,
        **fields,
    )
    db.add(statement)
    db.flush()
    db.expire(spec, ["statements"])
    return statement


def touch(spec: Specification) -> None:
    spec.updated_at = utcnow()


# ---------------------------------------------------------------------------
# Черновик
# ---------------------------------------------------------------------------


def validate_metadata(assignment_method: str | None, change_kind: str | None) -> None:
    errors: list[str] = []
    if assignment_method is not None and assignment_method not in ASSIGNMENT_METHODS:
        errors.append("Способ задания должен быть одним из: " + ", ".join(ASSIGNMENT_METHODS))
    if change_kind is not None and change_kind not in CHANGE_KINDS:
        errors.append("Тип изменения должен быть одним из: " + ", ".join(CHANGE_KINDS))
    if errors:
        raise Stage8Error(errors)


def _previous_release(db: Session, project_id: int, exclude_id: int | None = None) -> Specification | None:
    candidates = [
        item
        for item in list_specifications(db, project_id)
        if item.status != "draft" and item.id != exclude_id
    ]
    if not candidates:
        return None
    return max(candidates, key=_version_key)


def check_change_kind(db: Session, spec: Specification) -> None:
    """Смена онтологии относительно прошлой версии допустима только как изменение старшего номера."""
    previous = _previous_release(db, spec.project_id, spec.id)
    if previous is None:
        return
    if previous.ontology_version != spec.ontology_version and spec.change_kind != "major":
        raise Stage8Error(
            f"Онтология изменилась ({previous.ontology_version} → {spec.ontology_version}). "
            "Смена онтологии вводится только старшим номером версии (тип изменения «major»)"
        )


def create_draft(
    db: Session,
    project: Project,
    user: User,
    *,
    ontology_version: str | None,
    assignment_method: str | None,
    change_kind: str,
    change_note: str,
    generate_from_stages: bool,
) -> tuple[Specification, list[str]]:
    """Создаёт черновик: версия назначается по правилу, утверждения копируются из прошлой версии или собираются."""
    validate_metadata(assignment_method, change_kind)
    if current_draft(db, project.id) is not None:
        raise Stage8Error("Черновик спецификации уже существует. Опубликуйте его или удалите")
    version = next_spec_version(db, project.id, change_kind)
    ontology, _ = load_ontology(db, project.id, ontology_version)
    previous = _previous_release(db, project.id)
    method = assignment_method or (previous.assignment_method if previous is not None else "restrictive")
    spec = Specification(
        project_id=project.id,
        version=version,
        ontology_version=ontology,
        status="draft",
        assignment_method=method,
        change_kind=change_kind,
        change_note=clean_text(change_note),
        content={},
        created_by_id=user.id,
    )
    db.add(spec)
    db.flush()
    check_change_kind(db, spec)
    warnings: list[str] = []
    if generate_from_stages:
        built = build_spec_from_stages(db, project, method)
        warnings = list(built["warnings"])
        for item in built["statements"]:
            add_statement(db, spec, dict(item))
    elif previous is not None:
        for source in previous.statements:
            add_statement(
                db,
                spec,
                {
                    "pair_id": source.pair_id,
                    "function_code": source.function_code,
                    "phase_code": source.phase_code,
                    "kind": source.kind,
                    "mode": source.mode,
                    "expression": source.expression,
                    "boundary_class": source.boundary_class,
                    "strategy": source.strategy,
                    "control_method": source.control_method,
                    "source_ref": source.source_ref,
                    "justification": source.justification,
                },
                code=source.code,
            )
    return spec, warnings


# ---------------------------------------------------------------------------
# Экспорт и публикация
# ---------------------------------------------------------------------------


def _pair_mode(items: list[SpecStatement], fo_mode: str) -> str:
    modes = {item.mode for item in items if item.kind == "mode_rule"}
    if "ОА" in modes:
        return "ОА"
    if "КУ" in modes:
        return "КУ"
    return fo_mode or ""


def build_content(db: Session, spec: Specification) -> dict[str, Any]:
    """JSON-документ спецификации по формату `oep.specification`."""
    statements = sorted(spec.statements, key=lambda item: (item.position, item.id))
    by_pair: dict[tuple[str, str], list[SpecStatement]] = {}
    for item in statements:
        by_pair.setdefault((item.function_code, item.phase_code), []).append(item)
    catalog = (
        db.query(FallbackState)
        .filter(FallbackState.project_id == spec.project_id)
        .order_by(FallbackState.code)
        .all()
    )
    pairs_out: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    stage5_pairs = (
        db.query(BoundaryPair)
        .filter(BoundaryPair.project_id == spec.project_id)
        .order_by(BoundaryPair.sort_order, BoundaryPair.id)
        .all()
    )
    for pair in stage5_pairs:
        key = (pair.function_code, pair.phase_code)
        seen.add(key)
        pairs_out.append(
            {
                "function_code": pair.function_code,
                "phase_code": pair.phase_code,
                "mode": _pair_mode(by_pair.get(key, []), pair.fo_mode),
                "fallback_codes": [item.code for item in catalog if pair.phase_code in (item.phase_codes or [])],
            }
        )
    for key, items in by_pair.items():
        if key in seen:
            continue
        pairs_out.append(
            {
                "function_code": key[0],
                "phase_code": key[1],
                "mode": _pair_mode(items, ""),
                "fallback_codes": [],
            }
        )

    def export(item: SpecStatement) -> dict[str, Any]:
        data = statement_to_dict(item)
        return {name: data[name] for name in EXPORT_STATEMENT_FIELDS}

    return {
        "format": SPEC_FORMAT,
        "format_version": SPEC_FORMAT_VERSION,
        "specification": {
            "version": spec.version,
            "ontology_version": spec.ontology_version,
            "assignment_method": spec.assignment_method,
            "status": spec.status,
            "change_kind": spec.change_kind,
            "change_note": spec.change_note,
            "published_at": _iso(spec.published_at),
        },
        "pairs": pairs_out,
        "statements": [export(item) for item in statements if item.kind in STATEMENT_KINDS_IN_BODY],
        "fallback_states": [
            {
                "code": item.code,
                "name": item.name,
                "level": item.level,
                "phase_codes": list(item.phase_codes or []),
                "required_functions": list(item.required_functions or []),
            }
            for item in catalog
        ],
        "narrowing_rules": [export(item) for item in statements if item.kind == "narrowing_rule"],
        "planned_exits": [export(item) for item in statements if item.kind == "planned_exit"],
    }


def spec_content(db: Session, spec: Specification) -> dict[str, Any]:
    """Сохранённый документ опубликованной версии или актуальный документ черновика."""
    if spec.status != "draft" and spec.content:
        return spec.content
    return build_content(db, spec)


def publish_specification(db: Session, spec: Specification, user: User) -> Specification:
    """Публикует черновик. Старшая версия ожидает повторного одобрения этапом 10."""
    if spec.status != "draft":
        raise Stage8Error("Опубликовать можно только черновик спецификации")
    report = latest_report(db, spec)
    if report is None or not report.passed:
        raise Stage8Error("Сначала пройдите автоматические проверки")
    if not report_is_current(spec, report):
        raise Stage8Error(
            "Спецификация изменена после последней проверки. Повторите автоматические проверки"
        )
    check_change_kind(db, spec)
    previous = _previous_release(db, spec.project_id, spec.id)
    needs_approval = spec.change_kind == "major" and previous is not None
    spec.status = "pending_approval" if needs_approval else "published"
    spec.published_at = utcnow()
    spec.approved_by_id = None if needs_approval else user.id
    spec.content = build_content(db, spec)
    if not needs_approval:
        for item in list_specifications(db, spec.project_id):
            if item.id != spec.id and item.status == "published":
                item.status = "archived"
    return spec


# ---------------------------------------------------------------------------
# Сравнение версий
# ---------------------------------------------------------------------------


def compare_specifications(first: Specification, second: Specification) -> dict[str, Any]:
    if first.ontology_version != second.ontology_version:
        raise Stage8Error(
            "Сравнение версий недоступно: версии построены на разных онтологиях "
            f"({first.ontology_version} и {second.ontology_version})"
        )
    old = {item.code: item for item in first.statements}
    new = {item.code: item for item in second.statements}

    def signature(item: SpecStatement) -> dict[str, Any]:
        data = statement_to_dict(item)
        return {name: data[name] for name in EXPORT_STATEMENT_FIELDS if name != "code"}

    changed = []
    for code in sorted(old.keys() & new.keys()):
        before, after = signature(old[code]), signature(new[code])
        fields = [name for name in before if before[name] != after[name]]
        if fields:
            changed.append({"code": code, "fields": fields})
    return {
        "from_version": first.version,
        "to_version": second.version,
        "ontology_version": first.ontology_version,
        "added": sorted(new.keys() - old.keys()),
        "removed": sorted(old.keys() - new.keys()),
        "changed": changed,
    }


# ---------------------------------------------------------------------------
# Сериализация и сводка
# ---------------------------------------------------------------------------


def _user_name(db: Session, user_id: int | None) -> str | None:
    if user_id is None:
        return None
    user = db.get(User, user_id)
    return (user.full_name or user.email) if user is not None else None


def specification_to_dict(db: Session, spec: Specification, with_statements: bool = False) -> dict[str, Any]:
    report = latest_report(db, spec)
    data: dict[str, Any] = {
        "id": spec.id,
        "project_id": spec.project_id,
        "version": spec.version,
        "ontology_version": spec.ontology_version,
        "status": spec.status,
        "status_label": SPEC_STATUS_LABELS.get(spec.status, spec.status),
        "assignment_method": spec.assignment_method,
        "assignment_method_label": ASSIGNMENT_METHOD_LABELS.get(spec.assignment_method, spec.assignment_method),
        "change_kind": spec.change_kind,
        "change_kind_label": CHANGE_KIND_LABELS.get(spec.change_kind, spec.change_kind),
        "change_note": spec.change_note,
        "version_rule": VERSION_RULE_TEXT,
        "created_by_id": spec.created_by_id,
        "created_by_name": _user_name(db, spec.created_by_id),
        "approved_by_id": spec.approved_by_id,
        "approved_by_name": _user_name(db, spec.approved_by_id),
        "created_at": _iso(spec.created_at),
        "updated_at": _iso(spec.updated_at),
        "published_at": _iso(spec.published_at),
        "statements_count": len(spec.statements),
        "checks_run": report is not None,
        "checks_passed": bool(report.passed) if report is not None else False,
        "checks_current": report_is_current(spec, report),
    }
    if with_statements:
        data["statements"] = [statement_to_dict(item) for item in spec.statements]
    return data


def report_to_dict(db: Session, spec: Specification, report: AutoCheckReport) -> dict[str, Any]:
    return {
        "id": report.id,
        "specification_id": spec.id,
        "specification_version": spec.version,
        "run_at": _iso(report.run_at),
        "passed": report.passed,
        "is_current": report_is_current(spec, report),
        "results": list(report.results or []),
        "summary": dict(report.summary or {}),
        "created_by_id": report.created_by_id,
        "created_by_name": _user_name(db, report.created_by_id),
    }


def stage8_summary(db: Session, project: Project) -> dict[str, Any]:
    specs = list_specifications(db, project.id)
    spec = latest_specification(db, project.id)
    pairs_count = db.query(BoundaryPair).filter(BoundaryPair.project_id == project.id).count()
    result: dict[str, Any] = {
        "has_specification": spec is not None,
        "versions_count": len(specs),
        "has_draft": any(item.status == "draft" for item in specs),
        "published_version": next(
            (item.version for item in sorted(specs, key=_version_key, reverse=True) if item.status == "published"),
            None,
        ),
        "pending_approval_version": next(
            (item.version for item in sorted(specs, key=_version_key, reverse=True) if item.status == "pending_approval"),
            None,
        ),
        "latest_released_version": latest_released_version(db, project.id),
        "active_ontology_version": active_ontology_version(db, project.id),
        "pairs_count": pairs_count,
        "specification": None,
        "checks_run": False,
        "checks_passed": False,
        "checks_current": False,
        "violations_count": 0,
        "kappa_spec": None,
    }
    if spec is None:
        return result
    report = latest_report(db, spec)
    summary = dict(report.summary or {}) if report is not None else {}
    result.update(
        {
            "specification": specification_to_dict(db, spec),
            "checks_run": report is not None,
            "checks_passed": bool(report.passed) if report is not None else False,
            "checks_current": report_is_current(spec, report),
            "violations_count": int(summary.get("open_count", 0)),
            "kappa_spec": summary.get("kappa_spec"),
        }
    )
    from app.services.stage8_monitor import stage8_part2_summary

    result.update(stage8_part2_summary(db, project))
    return result
