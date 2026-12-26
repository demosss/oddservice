import json
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import (
    ArgumentNode,
    BoundaryPair,
    BoundaryRegisterEntry,
    EvidenceItem,
    NormativeRequirement,
    NormativeStatement,
    Project,
    Specification,
    SpecStatement,
    TestProtocol,
)


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    except (TypeError, ValueError):
        return str(value)


def _as_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(item) for item in value if item is not None]


def _expression_parameter_codes(expression: Any) -> list[str]:
    codes: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return
        node_type = _text(node.get("type"))
        if node_type in ("comparison", "truthy"):
            code = _text(node.get("parameter_code"))
            if code and code not in codes:
                codes.append(code)
        elif node_type == "logical":
            for arg in node.get("args") or []:
                walk(arg)
        elif node_type == "not":
            walk(node.get("arg"))

    walk(expression)
    return codes


def _latest_specification(db: Session, project_id: int) -> Specification | None:
    return (
        db.query(Specification)
        .filter(Specification.project_id == project_id)
        .order_by(Specification.id.desc())
        .first()
    )


def _pair_for_statement(
    db: Session, project_id: int, statement: SpecStatement
) -> BoundaryPair | None:
    if statement.pair_id is not None:
        pair = db.get(BoundaryPair, statement.pair_id)
        if pair is not None and pair.project_id == project_id:
            return pair
    return (
        db.query(BoundaryPair)
        .filter(
            BoundaryPair.project_id == project_id,
            BoundaryPair.function_code == statement.function_code,
            BoundaryPair.phase_code == statement.phase_code,
        )
        .first()
    )


def _norm_ref(
    db: Session,
    project_id: int,
    statement: SpecStatement,
    pair: BoundaryPair | None,
) -> str | None:
    source_ref = statement.source_ref if isinstance(statement.source_ref, dict) else {}
    ref_type = _text(source_ref.get("type"))
    ref_code = _text(source_ref.get("code"))
    raw_id = source_ref.get("id")
    if ref_type in ("requirement", "statement") and raw_id is not None and not isinstance(raw_id, bool):
        try:
            identity = int(raw_id)
        except (TypeError, ValueError):
            identity = None
        if identity is not None:
            model = NormativeRequirement if ref_type == "requirement" else NormativeStatement
            record = db.get(model, identity)
            if record is not None and record.project_id == project_id:
                return record.code
    if ref_type in ("requirement", "statement") and ref_code:
        model = NormativeRequirement if ref_type == "requirement" else NormativeStatement
        exists = (
            db.query(model.id)
            .filter(model.project_id == project_id, model.code == ref_code)
            .first()
        )
        if exists is not None:
            return ref_code
    if ref_code:
        return ref_code
    if pair is not None:
        codes = _as_list(pair.normative_condition_codes)
        if codes:
            return ", ".join(codes)
    return None


def _boundary_ref(
    pair: BoundaryPair | None,
    register_entries: list[BoundaryRegisterEntry],
    parameter_codes: list[str],
) -> str | None:
    if pair is None or not register_entries:
        return None
    matched = [
        entry
        for entry in register_entries
        if not parameter_codes or entry.attribute_code in parameter_codes
    ]
    entries = matched or register_entries
    parts: list[str] = []
    for entry in entries:
        theta = (
            f"{entry.theta_star:g}" if isinstance(entry.theta_star, int | float) else "–"
        )
        parts.append(f"{entry.attribute_code} {entry.condition_operator} {theta}".strip())
    return "; ".join(parts) if parts else None


def _reachable_evidence(nodes_by_code: dict[str, ArgumentNode]) -> dict[str, set[str]]:
    cache: dict[str, set[str]] = {}

    def collect(code: str, visiting: set[str]) -> set[str]:
        if code in cache:
            return cache[code]
        if code in visiting:
            return set()
        node = nodes_by_code.get(code)
        if node is None:
            return set()
        visiting.add(code)
        result: set[str] = set()
        if node.node_type == "evidence":
            result.add(code)
        for child in _as_list(node.supported_by):
            result |= collect(child, visiting)
        visiting.remove(code)
        cache[code] = result
        return result

    for code, node in nodes_by_code.items():
        if node.node_type == "goal":
            collect(code, set())
    return cache


def build_traceability(db: Session, project: Project) -> list[dict[str, Any]]:
    """Строки матрицы трассировки по утверждениям спецификации accepting/rejecting."""
    spec = _latest_specification(db, project.id)
    if spec is None:
        return []
    statements = (
        db.query(SpecStatement)
        .filter(
            SpecStatement.specification_id == spec.id,
            SpecStatement.kind.in_(("accepting", "rejecting")),
        )
        .order_by(SpecStatement.position, SpecStatement.id)
        .all()
    )
    protocols = (
        db.query(TestProtocol).filter(TestProtocol.project_id == project.id).all()
    )
    evidence_items = (
        db.query(EvidenceItem)
        .filter(EvidenceItem.project_id == project.id)
        .order_by(EvidenceItem.code, EvidenceItem.id)
        .all()
    )
    argument_nodes = (
        db.query(ArgumentNode)
        .filter(ArgumentNode.project_id == project.id)
        .order_by(ArgumentNode.level, ArgumentNode.code)
        .all()
    )
    nodes_by_code = {node.code: node for node in argument_nodes}
    reachable = _reachable_evidence(nodes_by_code)

    rows: list[dict[str, Any]] = []
    for statement in statements:
        pair = _pair_for_statement(db, project.id, statement)
        parameter_codes = _expression_parameter_codes(statement.expression)
        register_entries = (
            db.query(BoundaryRegisterEntry)
            .filter(BoundaryRegisterEntry.pair_id == pair.id)
            .order_by(BoundaryRegisterEntry.id)
            .all()
            if pair is not None
            else []
        )
        attribute_codes = [
            entry.attribute_code for entry in register_entries if entry.attribute_code
        ]
        needles = [needle for needle in (statement.code, pair.code if pair else "") if needle]
        needles.extend(attribute_codes)
        boundary_refs = set(attribute_codes)
        if pair is not None:
            boundary_refs.add(pair.code)

        norm_ref = _norm_ref(db, project.id, statement, pair)
        boundary_ref = _boundary_ref(pair, register_entries, parameter_codes)
        justification = _text(statement.justification) or None

        matched_protocols = [
            protocol
            for protocol in protocols
            if (protocol.statement_code or "").strip() == statement.code
            or (
                (protocol.boundary_ref or "").strip()
                and (protocol.boundary_ref or "").strip() in boundary_refs
            )
        ]
        test_refs = [
            (protocol.scenario or "").strip() or f"Протокол №{protocol.id}"
            for protocol in matched_protocols
        ]

        matched_evidence = [
            item
            for item in evidence_items
            if any(needle and needle in _text(item.source_ref) for needle in needles)
        ]
        matched_item_codes = {item.code for item in matched_evidence if item.code}
        matched_evidence_nodes = {
            code
            for code, node in nodes_by_code.items()
            if node.node_type == "evidence"
            and (
                code in matched_item_codes
                or any(needle and needle in _text(node.evidence_ref) for needle in needles)
                or any(
                    item_code and item_code in _text(node.evidence_ref)
                    for item_code in matched_item_codes
                )
            )
        }
        evidence_refs = sorted(matched_item_codes) or sorted(matched_evidence_nodes)

        argument_goals: list[str] = []
        if matched_evidence_nodes:
            for code, node in nodes_by_code.items():
                if node.node_type != "goal":
                    continue
                if reachable.get(code, set()) & matched_evidence_nodes:
                    argument_goals.append(code)

        complete = bool(
            norm_ref
            and boundary_ref
            and justification
            and test_refs
            and evidence_refs
            and argument_goals
            and statement.function_code
            and statement.phase_code
        )
        rows.append(
            {
                "statement_code": statement.code,
                "pair": pair.code if pair is not None else None,
                "function_code": statement.function_code,
                "phase_code": statement.phase_code,
                "parameter_codes": parameter_codes,
                "norm_ref": norm_ref,
                "boundary_ref": boundary_ref,
                "justification": justification,
                "test_refs": test_refs,
                "evidence_refs": evidence_refs,
                "argument_goals": argument_goals,
                "complete": complete,
            }
        )
    return rows


__all__ = ["build_traceability"]
