"""Этап 10: аргумент безопасности, уверенность, трассировка, комплект документов, надзор и изменения."""

import copy
import json
import math
from datetime import date
from typing import Any

from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    ArgumentNode,
    BoundaryPair,
    BoundaryRegisterEntry,
    ChangeRecord,
    Classification,
    EvidenceItem,
    GapJustification,
    NestingCheck,
    NormativeGap,
    NormativeRequirement,
    NormativeStatement,
    Parameter,
    Project,
    SafetyCaseDocument,
    ScenarioFamily,
    Specification,
    SpecStatement,
    StageExpertReview,
    StageProgress,
    StatControlPeriod,
    SupervisionAction,
    TestProtocol,
    User,
)
from app.services.stage2_statements import GAP_DECISIONS, clean_text

EPS = 1e-9
DEFAULT_C_TARGET = 0.8

NODE_TYPES = ("goal", "strategy", "context", "assumption", "evidence")
NODE_TYPE_LABELS = {
    "goal": "Цель",
    "strategy": "Стратегия",
    "context": "Контекст",
    "assumption": "Допущение",
    "evidence": "Свидетельство",
}

EVIDENCE_CLASSES = ("E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9")
EVIDENCE_CLASS_LABELS = {
    "E1": "Процесс управления ОЭП",
    "E2": "Нормы и стандарты",
    "E3": "Данные",
    "E4": "Межотраслевое признание",
    "E5": "Экспертная оценка",
    "E6": "Анализ слабостей",
    "E7": "Сценарии",
    "E8": "Полевые данные",
    "E9": "Мониторинг",
}

AGGREGATIONS = ("independent", "necessary", "none")
AGGREGATION_LABELS = {
    "independent": "Независимые",
    "necessary": "Необходимые",
    "none": "Не задано",
}

GAP_DECISION_LABELS = {
    "replacement": "Эквивалентная замена",
    "mode_restriction": "Ограничение режима",
    "exclusion_from_tod": "Исключение из ЦОЭ",
    "assumption": "Допущение до изменения нормы",
}

CHANGE_CLASSES = ("major", "medium", "minor")
CHANGE_CLASS_LABELS = {
    "major": "Старший",
    "medium": "Средний",
    "minor": "Младший",
}
CHANGE_CLASS_STAGES = {
    "major": ["5", "6", "7", "8", "9"],
    "medium": ["9"],
    "minor": [],
}

ELEMENT_TYPES = ("section", "node", "config", "control")
ELEMENT_TYPE_LABELS = {
    "section": "Участок маршрута",
    "node": "Узел маршрута",
    "config": "Конфигурация системы",
    "control": "Организация контроля",
}

RACI_VALUES = ("R", "A", "C", "I")
RACI_ROLE_KEYS = ("regulator", "infrastructure", "owner", "integrator", "control_center")
RACI_ROLE_LABELS = {
    "regulator": "Регулятор",
    "infrastructure": "Инфраструктура",
    "owner": "Владелец",
    "integrator": "Интегратор",
    "control_center": "Оператор центра управления",
}

TRACE_LINK_KEYS = (
    "norm",
    "phase",
    "function",
    "parameter",
    "boundary",
    "justification",
    "scenario",
    "evidence",
    "argument_goal",
)
TRACE_LINK_LABELS = {
    "norm": "Норма",
    "phase": "Фаза",
    "function": "Функция",
    "parameter": "Параметр",
    "boundary": "Граница",
    "justification": "Обоснование",
    "scenario": "Сценарий",
    "evidence": "Свидетельство",
    "argument_goal": "Цель аргумента",
}

SAFETY_CASE_SECTIONS: list[dict[str, str]] = [
    {"number": "1", "title": "Концепция эксплуатации и ЦОЭ", "source_stage": "3"},
    {"number": "2", "title": "Система, архитектура, управление и ФО", "source_stage": "4"},
    {"number": "3", "title": "Спецификация, карточки и карта ОЭП", "source_stage": "7–8"},
    {"number": "4", "title": "Отказы, СОЭП и резервирование", "source_stage": "6"},
    {"number": "5", "title": "Документация изготовителей", "source_stage": "2"},
    {
        "number": "6",
        "title": "Программа и результаты V&V, покрытие и сходимость",
        "source_stage": "9",
    },
    {
        "number": "7",
        "title": "Центр управления, ЧМИ, связь и эксперимент МВР",
        "source_stage": "7–9",
    },
    {
        "number": "8",
        "title": "Аргумент, трассировка, чувствительность, эквивалентность",
        "source_stage": "10",
    },
    {
        "number": "9",
        "title": "Процедуры надзора, статистического контроля, изменений и повторного одобрения",
        "source_stage": "10",
    },
]


class Stage10Error(Exception):
    def __init__(self, errors: list[str] | str):
        self.errors = [errors] if isinstance(errors, str) else list(errors)
        super().__init__("; ".join(self.errors))


# ---------------------------------------------------------------------------
# Вспомогательные функции
# ---------------------------------------------------------------------------


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def _round(value: float, digits: int = 6) -> float:
    return round(float(value), digits)


def _num(value: Any, default: float = 0.0) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(result):
        return default
    return result


def _get(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        items = [part.strip() for part in value.replace(";", ",").replace("\n", ",").split(",")]
        return [item for item in items if item]
    if isinstance(value, list | tuple):
        return [str(item).strip() for item in value if str(item).strip()]
    return []


def _as_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().casefold() in ("1", "true", "да", "yes")
    return bool(value)


def _json_key(value: Any) -> str | None:
    if value is None or value == {} or value == [] or value == "":
        return None
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    except (TypeError, ValueError):
        return str(value)


def _ref_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    except (TypeError, ValueError):
        return str(value)


def _node_dict(node: Any) -> dict[str, Any]:
    return {
        "code": clean_text(_get(node, "code", "")),
        "node_type": clean_text(_get(node, "node_type", "goal")) or "goal",
        "statement": clean_text(_get(node, "statement", "")),
        "level": int(_get(node, "level", 0) or 0),
        "supported_by": _as_list(_get(node, "supported_by", [])),
        "in_context_of": _as_list(_get(node, "in_context_of", [])),
        "aggregation": clean_text(_get(node, "aggregation", "none")) or "none",
        "confidence": _get(node, "confidence", None),
        "confidence_justification": clean_text(_get(node, "confidence_justification", "")),
        "evidence_class": clean_text(_get(node, "evidence_class", "")) or None,
        "evidence_ref": _get(node, "evidence_ref", None),
        "notes": clean_text(_get(node, "notes", "")),
    }


def _item_dict(item: Any) -> dict[str, Any]:
    return {
        "code": clean_text(_get(item, "code", "")),
        "title": clean_text(_get(item, "title", "")),
        "evidence_class": clean_text(_get(item, "evidence_class", "")) or None,
        "source_stage": clean_text(_get(item, "source_stage", "")),
        "source_form": clean_text(_get(item, "source_form", "")),
        "source_ref": _get(item, "source_ref", None),
        "confidence": _num(_get(item, "confidence", 0.0)),
        "confidence_justification": clean_text(_get(item, "confidence_justification", "")),
        "depends_on": _as_list(_get(item, "depends_on", [])),
        "notes": clean_text(_get(item, "notes", "")),
    }


# ---------------------------------------------------------------------------
# Правила Г1–Г5
# ---------------------------------------------------------------------------


def _supported_edges(items: dict[str, dict[str, Any]]) -> dict[str, list[str]]:
    return {
        code: [child for child in node["supported_by"] if child in items]
        for code, node in items.items()
    }


def _cycle_nodes(edges: dict[str, list[str]]) -> set[str]:
    color: dict[str, int] = {}
    stack: list[str] = []
    cycle: set[str] = set()

    def visit(code: str) -> None:
        color[code] = 1
        stack.append(code)
        for child in edges.get(code, []):
            child_color = color.get(child, 0)
            if child_color == 1:
                start = stack.index(child)
                cycle.update(stack[start:])
            elif child_color == 0:
                visit(child)
        stack.pop()
        color[code] = 2

    for code in edges:
        if color.get(code, 0) == 0:
            visit(code)
    return cycle


def check_gsn_rules(nodes: list[Any]) -> list[dict[str, Any]]:
    """Проверяет правила Г1–Г5 структуры аргумента безопасности."""
    items: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for raw in nodes:
        node = _node_dict(raw)
        code = node["code"]
        if not code or code in items:
            continue
        items[code] = node
        order.append(code)

    violations: list[dict[str, Any]] = []

    def add(code: str, rule: str, message: str) -> None:
        violations.append({"code": code, "rule": rule, "message": message})

    edges = _supported_edges(items)
    cycle = _cycle_nodes(edges)

    for code in order:
        node = items[code]
        node_type = node["node_type"]

        # Г1: ацикличность и уровни связей подкрепления.
        if code in cycle:
            add(code, "Г1", f"Вершина {code}: обнаружен цикл в связях подкрепления")
        for child in node["supported_by"]:
            if child not in items:
                add(code, "Г1", f"Вершина {code}: ссылка подкрепления ведёт на несуществующую вершину {child}")
                continue
            target = items[child]
            if target["level"] <= node["level"]:
                add(
                    code,
                    "Г1",
                    f"Вершина {code}: связь подкрепления ведёт на вершину {child} "
                    f"с уровнем {target['level']} не выше уровня {node['level']}",
                )

        # Г2: каждая цель подкреплена подцелью, стратегией или свидетельством.
        if node_type == "goal":
            if not node["supported_by"]:
                add(code, "Г2", f"Цель {code} не подкреплена")
            else:
                wrong = [
                    child
                    for child in node["supported_by"]
                    if child in items
                    and items[child]["node_type"] not in ("goal", "strategy", "evidence")
                ]
                for child in wrong:
                    add(
                        code,
                        "Г2",
                        f"Цель {code} подкреплена вершиной {child} неподходящего типа "
                        f"«{items[child]['node_type']}»",
                    )

        # Г3: у каждой стратегии есть хотя бы одна подцель.
        if node_type == "strategy":
            goals = [
                child
                for child in node["supported_by"]
                if child in items and items[child]["node_type"] == "goal"
            ]
            if not goals:
                add(code, "Г3", f"Стратегия {code} не имеет ни одной подцели")

        # Г4: лист без подкрепления является свидетельством (контексты и допущения не листья цели).
        if node_type not in ("evidence", "context", "assumption") and not node["supported_by"]:
            add(code, "Г4", f"Лист {code} без подкрепления не является свидетельством")

        # Г5: связи «в контексте» ведут только к контекстам и допущениям.
        for target_code in node["in_context_of"]:
            if target_code not in items:
                add(
                    code,
                    "Г5",
                    f"Вершина {code}: связь «в контексте» ведёт на несуществующую вершину {target_code}",
                )
                continue
            target_type = items[target_code]["node_type"]
            if target_type not in ("context", "assumption"):
                add(
                    code,
                    "Г5",
                    f"Вершина {code}: связь «в контексте» ведёт на вершину {target_code} типа "
                    f"«{target_type}», допустимы только контекст и допущение",
                )

    rule_order = {"Г1": 1, "Г2": 2, "Г3": 3, "Г4": 4, "Г5": 5}
    violations.sort(key=lambda item: (order.index(item["code"]) if item["code"] in order else 0, rule_order.get(item["rule"], 9)))
    return violations


# ---------------------------------------------------------------------------
# Уверенность и чувствительность
# ---------------------------------------------------------------------------


def _find_item(node: dict[str, Any], items_by_code: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    code = node["code"]
    if code in items_by_code:
        return items_by_code[code]
    ref = node.get("evidence_ref")
    if isinstance(ref, dict):
        for key in ("code", "item_code", "evidence_code", "id"):
            value = ref.get(key)
            if isinstance(value, str) and value in items_by_code:
                return items_by_code[value]
    elif isinstance(ref, str) and ref in items_by_code:
        return items_by_code[ref]
    return None


def _evidence_confidence(node: dict[str, Any], items_by_code: dict[str, dict[str, Any]]) -> float:
    value = node.get("confidence")
    if value is not None:
        return _clamp01(_num(value))
    item = _find_item(node, items_by_code)
    if item is not None:
        return _clamp01(_num(item.get("confidence"), 0.0))
    return 0.0


def _leaf_dependency_keys(node: dict[str, Any], items_by_code: dict[str, dict[str, Any]]) -> set[str]:
    keys: set[str] = set()
    own_ref = _json_key(node.get("evidence_ref"))
    if own_ref:
        keys.add("ref:" + own_ref)
    item = _find_item(node, items_by_code)
    if item is not None:
        source = _json_key(item.get("source_ref"))
        if source:
            keys.add("source:" + source)
        keys.add("item:" + item["code"])
        keys.add("code-ref:" + item["code"])
        for dep in item.get("depends_on", []):
            if dep:
                keys.add("dep:" + str(dep))
                keys.add("code-ref:" + str(dep))
    if not keys:
        keys.add("node:" + node["code"])
    return keys


def aggregate_confidence(
    nodes: list[Any], evidence_items: list[Any] | None = None, c_target: float = DEFAULT_C_TARGET
) -> dict[str, Any]:
    """Агрегирует уверенность снизу вверх и возвращает уверенность каждой вершины и c(G0)."""
    items_by_code: dict[str, dict[str, Any]] = {}
    for raw in evidence_items or []:
        item = _item_dict(raw)
        if item["code"] and item["code"] not in items_by_code:
            items_by_code[item["code"]] = item

    nodes_by_code: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for raw in nodes:
        node = _node_dict(raw)
        if not node["code"] or node["code"] in nodes_by_code:
            continue
        nodes_by_code[node["code"]] = node
        order.append(node["code"])

    edges = _supported_edges(nodes_by_code)
    if _cycle_nodes(edges):
        raise Stage10Error(["Граф аргумента содержит цикл в связях подкрепления"])

    def dependency_signature(code: str) -> set[str]:
        node = nodes_by_code[code]
        children = [child for child in node["supported_by"] if child in nodes_by_code]
        if children:
            signature: set[str] = set()
            for child in children:
                signature |= dependency_signature(child)
            own_ref = _json_key(node.get("evidence_ref"))
            if own_ref:
                signature.add("ref:" + own_ref)
            if not signature:
                signature.add("node:" + code)
            return signature
        return _leaf_dependency_keys(node, items_by_code)

    memo: dict[str, float] = {}

    def confidence_of(code: str) -> float:
        if code in memo:
            return memo[code]
        node = nodes_by_code[code]
        children = [child for child in node["supported_by"] if child in nodes_by_code]
        node_type = node["node_type"]

        if node_type == "evidence":
            value = _evidence_confidence(node, items_by_code)
            memo[code] = value
            return value

        if node_type in ("context", "assumption"):
            value = _clamp01(_num(node["confidence"], 0.0)) if node["confidence"] is not None else 0.0
            memo[code] = value
            return value

        if not children:
            value = _clamp01(_num(node["confidence"], 0.0)) if node["confidence"] is not None else 0.0
            memo[code] = value
            return value

        child_values = [confidence_of(child) for child in children]
        aggregation = node["aggregation"] or "independent"
        if aggregation == "necessary":
            value = 1.0
            for item_value in child_values:
                value *= item_value
        else:
            # Независимые свидетельства: зависимые группы считаются одним свидетельством.
            parent = {child: child for child in children}

            def find(item: str) -> str:
                while parent[item] != item:
                    parent[item] = parent[parent[item]]
                    item = parent[item]
                return item

            def union(first: str, second: str) -> None:
                root_a, root_b = find(first), find(second)
                if root_a != root_b:
                    parent[root_b] = root_a

            signatures = {child: dependency_signature(child) for child in children}
            for index, first in enumerate(children):
                for second in children[index + 1 :]:
                    if signatures[first] & signatures[second]:
                        union(first, second)

            groups: dict[str, list[int]] = {}
            for child, item_value in zip(children, child_values, strict=True):
                groups.setdefault(find(child), []).append(item_value)
            value = 1.0
            for values in groups.values():
                group_confidence = max(values)
                value *= 1.0 - group_confidence
            value = 1.0 - value
        memo[code] = _clamp01(value)
        return memo[code]

    for code in order:
        confidence_of(code)

    c_g0 = 0.0
    if "G0" in memo:
        c_g0 = memo["G0"]
    else:
        goals = [code for code in order if nodes_by_code[code]["node_type"] == "goal"]
        if goals:
            root = min(goals, key=lambda code: (nodes_by_code[code]["level"], code))
            c_g0 = memo.get(root, 0.0)

    return {
        "confidences": {code: _round(memo[code]) for code in order},
        "c_G0": _round(c_g0),
        "c_target": _round(c_target),
        "meets_target": c_g0 + EPS >= c_target,
    }


def _is_confidence_leaf(node: dict[str, Any]) -> bool:
    if node["node_type"] == "evidence":
        return True
    if node["node_type"] in ("context", "assumption"):
        return False
    return not [child for child in node["supported_by"]] and node["aggregation"] in ("none", "")


def sensitivity_analysis(
    nodes: list[Any], evidence_items: list[Any] | None = None, c_target: float = DEFAULT_C_TARGET
) -> dict[str, Any]:
    """Анализ чувствительности c(G0) к снижению уверенностей и классов свидетельств."""
    base_nodes: list[dict[str, Any]] = []
    for raw in nodes:
        node = _node_dict(raw)
        if node["code"]:
            base_nodes.append(node)
    base_items = [_item_dict(raw) for raw in (evidence_items or [])]
    items_by_code = {item["code"]: item for item in base_items if item["code"]}

    # Зафиксируем базовые уверенности листьев, чтобы снижение было применимо ко всем.
    prepared: list[dict[str, Any]] = []
    for node in base_nodes:
        copy_node = copy.deepcopy(node)
        if _is_confidence_leaf(copy_node):
            copy_node["confidence"] = _evidence_confidence(copy_node, items_by_code)
        prepared.append(copy_node)

    def class_of(node: dict[str, Any]) -> str | None:
        if node.get("evidence_class"):
            return node["evidence_class"]
        item = _find_item(node, items_by_code)
        return item.get("evidence_class") if item is not None else None

    def reduce_nodes(delta: float, evidence_class: str | None = None) -> list[dict[str, Any]]:
        reduced: list[dict[str, Any]] = []
        for node in prepared:
            copy_node = copy.deepcopy(node)
            if _is_confidence_leaf(copy_node):
                if evidence_class is None or class_of(copy_node) == evidence_class:
                    copy_node["confidence"] = _clamp01(
                        _num(copy_node.get("confidence"), 0.0) - delta
                    )
            reduced.append(copy_node)
        return reduced

    def compute(delta: float, evidence_class: str | None = None) -> float:
        result = aggregate_confidence(reduce_nodes(delta, evidence_class), base_items, c_target)
        return result["c_G0"]

    base = aggregate_confidence(prepared, base_items, c_target)
    base_c = base["c_G0"]

    uniform_decreases = []
    for delta in (0.05, 0.1):
        uniform_decreases.append({"decrease": delta, "c_g0": _round(compute(delta))})

    classes: list[dict[str, Any]] = []
    for evidence_class in EVIDENCE_CLASSES:
        c_value = compute(0.2, evidence_class)
        classes.append(
            {
                "evidence_class": evidence_class,
                "label": EVIDENCE_CLASS_LABELS[evidence_class],
                "delta": _round(base_c - c_value),
                "c_g0": _round(c_value),
            }
        )
    most_influential = [
        item["evidence_class"]
        for item in sorted(classes, key=lambda item: (-item["delta"], item["evidence_class"]))
        if item["delta"] > EPS
    ]

    max_uniform = 0.0
    if base_c + EPS >= c_target:
        low, high = 0.0, 1.0
        for _ in range(50):
            middle = (low + high) / 2
            if compute(middle) + EPS >= c_target:
                low = middle
            else:
                high = middle
        max_uniform = low

    return {
        "base_c_G0": _round(base_c),
        "c_target": _round(c_target),
        "base_meets_target": base_c + EPS >= c_target,
        "uniform_decreases": uniform_decreases,
        "classes": classes,
        "most_influential": most_influential,
        "max_uniform_decrease": _round(max_uniform),
        "confidences": base["confidences"],
    }


# ---------------------------------------------------------------------------
# Трассировка
# ---------------------------------------------------------------------------


def _expression_parameter_codes(expression: Any) -> list[str]:
    codes: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return
        node_type = clean_text(node.get("type"))
        if node_type in ("comparison", "truthy"):
            code = clean_text(node.get("parameter_code"))
            if code and code not in codes:
                codes.append(code)
        elif node_type == "logical":
            for arg in node.get("args") or []:
                walk(arg)
        elif node_type == "not":
            walk(node.get("arg"))

    walk(expression)
    return codes


def _norm_reference_ok(db: Session, project_id: int, source_ref: Any) -> bool:
    if not isinstance(source_ref, dict) or not source_ref:
        return False
    source_type = clean_text(source_ref.get("type"))
    if source_type not in ("requirement", "statement"):
        return False
    model = NormativeRequirement if source_type == "requirement" else NormativeStatement
    raw_id = source_ref.get("id")
    if raw_id is not None and not isinstance(raw_id, bool):
        try:
            identity = int(raw_id)
        except (TypeError, ValueError):
            identity = None
        if identity is not None:
            record = db.get(model, identity)
            return record is not None and record.project_id == project_id
        return False
    code = clean_text(source_ref.get("code"))
    if not code:
        return False
    return (
        db.query(model.id)
        .filter(model.project_id == project_id, model.code == code)
        .first()
        is not None
    )


def _latest_specification(db: Session, project_id: int) -> Specification | None:
    return (
        db.query(Specification)
        .filter(Specification.project_id == project_id)
        .order_by(Specification.id.desc())
        .first()
    )


def _pair_for_statement(db: Session, project_id: int, statement: SpecStatement) -> BoundaryPair | None:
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


def _plan_project_parameter_codes(db: Session, project_id: int) -> set[str]:
    rows = (
        db.query(Parameter.code)
        .join(Classification, Parameter.classification_id == Classification.id)
        .filter(Classification.project_id == project_id)
        .all()
    )
    return {row[0] for row in rows}


def _reachable_evidence_codes(nodes_by_code: dict[str, dict[str, Any]]) -> dict[str, set[str]]:
    """Для каждой цели возвращает множество кодов свидетельств, доступных по связям подкрепления."""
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
        if node["node_type"] == "evidence":
            result.add(code)
        for child in node["supported_by"]:
            result |= collect(child, visiting)
        visiting.remove(code)
        cache[code] = result
        return result

    for code, node in nodes_by_code.items():
        if node["node_type"] == "goal":
            collect(code, set())
    return cache


def compute_traceability(db: Session, project: Project) -> dict[str, Any]:
    """Доля утверждений спецификации с полной цепочкой прослеживаемости τtr."""
    spec = _latest_specification(db, project.id)
    if spec is None:
        return {
            "tau_tr": 0.0,
            "total": 0,
            "complete": 0,
            "specification_id": None,
            "specification_version": None,
            "statements": [],
        }

    statements = (
        db.query(SpecStatement)
        .filter(
            SpecStatement.specification_id == spec.id,
            SpecStatement.kind.in_(("accepting", "rejecting")),
        )
        .order_by(SpecStatement.position, SpecStatement.id)
        .all()
    )
    parameter_codes = _plan_project_parameter_codes(db, project.id)
    protocols = db.query(TestProtocol).filter(TestProtocol.project_id == project.id).all()
    families = db.query(ScenarioFamily).filter(ScenarioFamily.project_id == project.id).all()
    evidence_items = list_evidence_items(db, project.id)
    argument_nodes = list_argument_nodes(db, project.id)
    nodes_by_code = {node.code: _node_dict(node) for node in argument_nodes}

    item_titles = [
        (_item_dict(item)["code"], _ref_text(_get(item, "source_ref")))
        for item in evidence_items
    ]
    all_evidence_node_codes = [
        code for code, node in nodes_by_code.items() if node["node_type"] == "evidence"
    ]

    rows: list[dict[str, Any]] = []
    complete_count = 0
    for statement in statements:
        pair = _pair_for_statement(db, project.id, statement)
        needles = [needle for needle in (statement.code, pair.code if pair else "") if needle]
        register_entries = (
            db.query(BoundaryRegisterEntry)
            .filter(BoundaryRegisterEntry.pair_id == pair.id)
            .all()
            if pair is not None
            else []
        )
        attribute_codes = [entry.attribute_code for entry in register_entries if entry.attribute_code]
        needles.extend(attribute_codes)

        norm_ok = _norm_reference_ok(db, project.id, statement.source_ref)
        phase_ok = bool(statement.phase_code)
        function_ok = bool(statement.function_code)
        expression_codes = _expression_parameter_codes(statement.expression)
        parameter_ok = bool(expression_codes) and all(
            code in parameter_codes for code in expression_codes
        )
        boundary_ok = pair is not None and bool(register_entries)
        justification_ok = bool(clean_text(statement.justification))

        boundary_refs = set()
        if pair is not None:
            boundary_refs.add(pair.code)
        boundary_refs.update(attribute_codes)
        scenario_ok = any(
            (protocol.statement_code or "").strip() == statement.code
            or (
                (protocol.boundary_ref or "").strip()
                and (protocol.boundary_ref or "").strip() in boundary_refs
            )
            for protocol in protocols
        )
        if not scenario_ok:
            scenario_ok = any(
                (family.phase_code or "").strip() == statement.phase_code
                and bool(statement.phase_code)
                for family in families
            )

        matched_item_codes = [
            code
            for code, ref_text in item_titles
            if code and any(needle and needle in ref_text for needle in needles)
        ]
        matched_evidence_nodes: set[str] = set()
        for code in all_evidence_node_codes:
            node = nodes_by_code[code]
            ref_text = _ref_text(node.get("evidence_ref"))
            if any(needle and needle in ref_text for needle in needles):
                matched_evidence_nodes.add(code)
            elif code in matched_item_codes:
                matched_evidence_nodes.add(code)
            elif any(item_code and item_code in ref_text for item_code in matched_item_codes):
                matched_evidence_nodes.add(code)
        evidence_ok = bool(matched_item_codes) or bool(matched_evidence_nodes)

        argument_goal_ok = False
        if matched_evidence_nodes:
            for code, node in nodes_by_code.items():
                if node["node_type"] != "goal":
                    continue
                reachable = _reachable_evidence_codes(nodes_by_code).get(code, set())
                if reachable & matched_evidence_nodes:
                    argument_goal_ok = True
                    break

        links = {
            "norm": norm_ok,
            "phase": phase_ok,
            "function": function_ok,
            "parameter": parameter_ok,
            "boundary": boundary_ok,
            "justification": justification_ok,
            "scenario": scenario_ok,
            "evidence": evidence_ok,
            "argument_goal": argument_goal_ok,
        }
        complete = all(links.values())
        if complete:
            complete_count += 1
        rows.append(
            {
                "statement_id": statement.id,
                "code": statement.code,
                "function_code": statement.function_code,
                "phase_code": statement.phase_code,
                "kind": statement.kind,
                "mode": statement.mode,
                "parameter_codes": expression_codes,
                "complete": complete,
                "links": links,
            }
        )

    total = len(statements)
    tau_tr = (complete_count / total) if total else 0.0
    return {
        "tau_tr": _round(tau_tr),
        "total": total,
        "complete": complete_count,
        "specification_id": spec.id,
        "specification_version": spec.version,
        "statements": rows,
    }


# ---------------------------------------------------------------------------
# Статистический контроль и вложенность
# ---------------------------------------------------------------------------


def compute_stat_control(
    lambda0: float,
    t_period: float,
    x_actual: float,
    k_value: float | None,
    h_value: float | None,
    previous_c: float = 0.0,
) -> dict[str, Any]:
    """Расчёт E[x], UCL и CUSUM для периода статистического контроля."""
    expected = float(lambda0) * float(t_period)
    root = math.sqrt(max(expected, 0.0))
    ucl = expected + 3.0 * root
    k_used = root / 2.0 if k_value is None else float(k_value)
    h_used = 3.0 * root if h_value is None else float(h_value)
    previous = max(float(previous_c or 0.0), 0.0)
    cusum_c = max(0.0, previous + float(x_actual) - expected - k_used)
    signal = cusum_c > h_used
    return {
        "expected": _round(expected),
        "ucl": _round(ucl),
        "cusum_c": _round(cusum_c),
        "k_value": _round(k_used),
        "h_value": _round(h_used),
        "signal": signal,
    }


def _interval_bounds(value: Any) -> tuple[float | None, float | None] | None:
    if isinstance(value, dict):
        if "min" in value or "max" in value:
            low = value.get("min")
            high = value.get("max")
            return (
                float(low) if low is not None else None,
                float(high) if high is not None else None,
            )
        if "value" in value:
            return _interval_bounds(value.get("value"))
        return None
    if isinstance(value, list | tuple) and len(value) == 2:
        try:
            return float(value[0]), float(value[1])
        except (TypeError, ValueError):
            return None
    if isinstance(value, int | float) and not isinstance(value, bool):
        number = float(value)
        return number, number
    return None


def evaluate_nesting(key_attributes: Any, approved_parameters: Any) -> dict[str, Any]:
    """Простая проверка вложенности по ключевым атрибутам и одобренным параметрам."""
    attributes = key_attributes if isinstance(key_attributes, dict) else {}
    approved = approved_parameters if isinstance(approved_parameters, dict) else {}
    if not attributes:
        return {
            "nested": False,
            "manual": True,
            "reason": "Не переданы ключевые атрибуты элемента. Требуется ручная проверка.",
            "repeated_stages": [],
        }

    outside: list[str] = []
    missing: list[str] = []
    for key, raw_value in attributes.items():
        if key not in approved or approved.get(key) is None:
            missing.append(str(key))
            continue
        approved_value = approved.get(key)
        element_bounds = _interval_bounds(raw_value)
        approved_bounds = _interval_bounds(approved_value)
        if element_bounds is not None and approved_bounds is not None:
            e_low, e_high = element_bounds
            a_low, a_high = approved_bounds
            e_low = e_low if e_low is not None else a_low
            e_high = e_high if e_high is not None else a_high
            if a_low is not None and e_low is not None and e_low < a_low - EPS:
                outside.append(f"{key}: {e_low} ниже одобренной границы {a_low}")
                continue
            if a_high is not None and e_high is not None and e_high > a_high + EPS:
                outside.append(f"{key}: {e_high} выше одобренной границы {a_high}")
                continue
            continue
        if isinstance(raw_value, int | float) and not isinstance(raw_value, bool) and isinstance(
            approved_value, int | float
        ) and not isinstance(approved_value, bool):
            if float(raw_value) > float(approved_value) + EPS:
                outside.append(f"{key}: {raw_value} больше одобренного значения {approved_value}")
            continue
        if str(raw_value).strip().casefold() != str(approved_value).strip().casefold():
            outside.append(f"{key}: значение «{raw_value}» не совпадает с одобренным «{approved_value}»")

    if outside:
        return {
            "nested": False,
            "manual": False,
            "reason": "Элемент вне вложенности: " + "; ".join(outside) + ".",
            "repeated_stages": list(CHANGE_CLASS_STAGES["major"]),
        }
    if missing:
        return {
            "nested": False,
            "manual": True,
            "reason": "Недостаточно данных для автоматической проверки атрибутов: "
            + ", ".join(missing)
            + ". Требуется ручная проверка.",
            "repeated_stages": [],
        }
    return {
        "nested": True,
        "manual": False,
        "reason": "Все ключевые атрибуты лежат внутри одобренных параметров.",
        "repeated_stages": [],
    }


# ---------------------------------------------------------------------------
# Сводные проверки и критерии
# ---------------------------------------------------------------------------


def registered_ml_functions(db: Session, project_id: int) -> list[Parameter]:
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


def _criterion(
    code: str, title: str, passed: bool, message: str, success: str = ""
) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": passed,
        "message": message,
        "requirement": success,
    }


def _c_target_for_project(db: Session, project: Project) -> float:
    settings = project.settings if isinstance(project.settings, dict) else {}
    stage10 = settings.get("stage10") if isinstance(settings.get("stage10"), dict) else {}
    if "c_target" in stage10:
        value = _num(stage10.get("c_target"), DEFAULT_C_TARGET)
        if 0.0 < value <= 1.0:
            return value
    return DEFAULT_C_TARGET


def evaluate_stage10(db: Session, project: Project) -> list[dict[str, Any]]:
    """Критерии завершения этапа 10 К1–К8."""
    nodes = list_argument_nodes(db, project.id)
    evidence_items = list_evidence_items(db, project.id)
    c_target = _c_target_for_project(db, project)

    violations = check_gsn_rules(nodes)
    aggregation: dict[str, Any] | None = None
    aggregation_error: str | None = None
    try:
        aggregation = aggregate_confidence(nodes, evidence_items, c_target)
    except Stage10Error as exc:
        aggregation_error = exc.errors[0]
    sensitivity: dict[str, Any] | None = None
    if aggregation is not None:
        try:
            sensitivity = sensitivity_analysis(nodes, evidence_items, c_target)
        except Stage10Error as exc:
            aggregation_error = aggregation_error or exc.errors[0]

    traceability = compute_traceability(db, project)

    gaps = db.query(NormativeGap).filter(NormativeGap.project_id == project.id).all()
    justifications = list_gap_justifications(db, project.id)
    ml_functions = registered_ml_functions(db, project.id)

    documents = list_safety_case_documents(db, project.id)
    nestings = list_nesting_checks(db, project.id)
    actions = list_supervision_actions(db, project.id)
    periods = list_stat_control(db, project.id)
    changes = list_change_records(db, project.id)
    reviews = (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project.id, StageExpertReview.stage == "10")
        .order_by(StageExpertReview.id)
        .all()
    )
    spec = _latest_specification(db, project.id)

    criteria: list[dict[str, Any]] = []

    # К1: правила Г1–Г5.
    if not nodes:
        criteria.append(
            _criterion("К1", "Правила Г1–Г5 выполнены", False, "Структура аргумента безопасности не задана")
        )
    elif violations:
        criteria.append(
            _criterion(
                "К1",
                "Правила Г1–Г5 выполнены",
                False,
                f"Нарушений правил Г1–Г5: {len(violations)}. Первое: {violations[0]['message']}",
            )
        )
    else:
        criteria.append(
            _criterion("К1", "Правила Г1–Г5 выполнены", True, "Нарушений правил Г1–Г5 нет")
        )

    # К2: каждая цель подкреплена, c(G0) ≥ c*, чувствительность включена.
    if aggregation is None:
        criteria.append(
            _criterion(
                "К2",
                "Цели подкреплены, c(G0) ≥ c* и выполнена проверка чувствительности",
                False,
                aggregation_error or "Не удалось рассчитать уверенность аргумента",
            )
        )
    else:
        unsupported_goals = [
            node for node in nodes if node.node_type == "goal" and not _as_list(node.supported_by)
        ]
        problems: list[str] = []
        if unsupported_goals:
            problems.append(
                "цели без подкрепления: "
                + ", ".join(node.code for node in unsupported_goals)
            )
        if aggregation["c_G0"] + EPS < c_target:
            problems.append(
                f"c(G0) = {aggregation['c_G0']} ниже целевого значения c* = {c_target}"
            )
        if sensitivity is None:
            problems.append("анализ чувствительности не рассчитан")
        if problems:
            criteria.append(
                _criterion(
                    "К2",
                    "Цели подкреплены, c(G0) ≥ c* и выполнена проверка чувствительности",
                    False,
                    "Не выполнено: " + "; ".join(problems),
                )
            )
        else:
            criteria.append(
                _criterion(
                    "К2",
                    "Цели подкреплены, c(G0) ≥ c* и выполнена проверка чувствительности",
                    True,
                    f"c(G0) = {aggregation['c_G0']} ≥ c* = {c_target}. Чувствительность рассчитана",
                )
            )

    # К3: τtr = 1.
    if not traceability["total"]:
        criteria.append(
            _criterion(
                "К3",
                "Полная прослеживаемость утверждений (τtr = 1)",
                False,
                "Нет утверждений спецификации вида accepting или rejecting для проверки цепочки",
            )
        )
    elif traceability["tau_tr"] < 1.0 - EPS:
        criteria.append(
            _criterion(
                "К3",
                "Полная прослеживаемость утверждений (τtr = 1)",
                False,
                f"Полная цепочка у {traceability['complete']} из {traceability['total']} "
                f"утверждений: τtr = {traceability['tau_tr']}",
            )
        )
    else:
        criteria.append(
            _criterion(
                "К3",
                "Полная прослеживаемость утверждений (τtr = 1)",
                True,
                f"Полная цепочка у всех {traceability['total']} утверждений: τtr = 1",
            )
        )

    # К4: каждый нормативный пробел обоснован или согласован, данные МО подкреплены.
    gap_problems: list[str] = []
    for gap in gaps:
        related = [item for item in justifications if item.gap_id == gap.id]
        justified = any(
            (item.decision or "").strip() and (item.criterion or "").strip() for item in related
        )
        if not justified and not gap.assumption_agreed:
            gap_problems.append(f"пробел {gap.code}")
    ml_problems: list[str] = []
    for parameter in ml_functions:
        related_ml = [item for item in justifications if item.ml_function_code == parameter.code]
        if not any(
            (item.decision or "").strip() and (item.criterion or "").strip() for item in related_ml
        ):
            ml_problems.append(f"функция МО {parameter.code}")
    if gap_problems or ml_problems:
        parts: list[str] = []
        if gap_problems:
            parts.append("не обоснованы нормативные пробелы: " + ", ".join(gap_problems))
        if ml_problems:
            parts.append("не подкреплены функции МО: " + ", ".join(ml_problems))
        criteria.append(
            _criterion(
                "К4",
                "Нормативные пробелы обоснованы или согласованы, данные МО подкреплены",
                False,
                "; ".join(parts),
            )
        )
    else:
        detail = (
            f"Пробелов: {len(gaps)}, функций МО: {len(ml_functions)}. Все записи обоснованы"
            if gaps or ml_functions
            else "Нормативные пробелы отсутствуют, функции МО не зарегистрированы"
        )
        criteria.append(
            _criterion(
                "К4",
                "Нормативные пробелы обоснованы или согласованы, данные МО подкреплены",
                True,
                detail,
            )
        )

    # К5: комплект документов из текущих версий, ответственность распределена.
    expected_version = spec.version if spec is not None else "1.0.0"
    doc_problems: list[str] = []
    by_number = {doc.number: doc for doc in documents}
    for section in SAFETY_CASE_SECTIONS:
        number = int(section["number"])
        doc = by_number.get(number)
        if doc is None:
            doc_problems.append(f"отсутствует раздел {number}")
            continue
        if not (doc.responsible_role or "").strip():
            doc_problems.append(f"не назначен ответственный за раздел {number}")
        if not (doc.version or "").strip():
            doc_problems.append(f"не указана версия раздела {number}")
        elif spec is not None and (doc.version or "").strip() != expected_version:
            doc_problems.append(
                f"версия раздела {number} ({doc.version}) не соответствует текущей версии спецификации {expected_version}"
            )
    if doc_problems:
        criteria.append(
            _criterion(
                "К5",
                "Комплект документов получен из текущих версий, ответственность распределена",
                False,
                "; ".join(doc_problems),
            )
        )
    else:
        criteria.append(
            _criterion(
                "К5",
                "Комплект документов получен из текущих версий, ответственность распределена",
                True,
                f"Разделов комплекта: {len(SAFETY_CASE_SECTIONS)}, ответственность распределена",
            )
        )

    # К6: повторное одобрение утверждено и проверено примером.
    if not nestings:
        criteria.append(
            _criterion(
                "К6",
                "Повторное одобрение по вложенности утверждено и проверено примером",
                False,
                "Проверки вложенности не выполнены",
            )
        )
    elif not any(item.nested for item in nestings):
        criteria.append(
            _criterion(
                "К6",
                "Повторное одобрение по вложенности утверждено и проверено примером",
                False,
                "Нет ни одного примера, подтверждающего вложенность новой эксплуатации",
            )
        )
    else:
        nested_count = len([item for item in nestings if item.nested])
        criteria.append(
            _criterion(
                "К6",
                "Повторное одобрение по вложенности утверждено и проверено примером",
                True,
                f"Проверок вложенности: {len(nestings)}, внутри одобренных параметров: {nested_count}",
            )
        )

    # К7: RACI, статистический контроль и классы изменений.
    raci_problems: list[str] = []
    if not actions:
        raci_problems.append("модель надзора RACI не задана")
    for action in actions:
        roles = action.roles if isinstance(action.roles, dict) else {}
        values = [str(value).strip().upper() for value in roles.values() if str(value).strip()]
        invalid = [value for value in values if value not in RACI_VALUES]
        if not values:
            raci_problems.append(f"действие «{action.action}»: роли не назначены")
            continue
        if invalid:
            raci_problems.append(f"действие «{action.action}»: недопустимые значения ролей {', '.join(invalid)}")
        if values.count("A") != 1:
            raci_problems.append(f"действие «{action.action}»: должен быть ровно один A")
        if "R" not in values:
            raci_problems.append(f"действие «{action.action}»: должен быть хотя бы один R")
    if not periods:
        raci_problems.append("периоды статистического контроля не заданы")
    if not changes:
        raci_problems.append("классы изменений не заданы")
    if changes and any(item.change_class not in CHANGE_CLASSES for item in changes):
        raci_problems.append("у записи изменения недопустимый класс")
    if raci_problems:
        criteria.append(
            _criterion(
                "К7",
                "Для действий один A и хотя бы один R, заданы статистический контроль и классы изменений",
                False,
                "; ".join(raci_problems),
            )
        )
    else:
        criteria.append(
            _criterion(
                "К7",
                "Для действий один A и хотя бы один R, заданы статистический контроль и классы изменений",
                True,
                f"Действий RACI: {len(actions)}, периодов контроля: {len(periods)}, изменений: {len(changes)}",
            )
        )

    # К8: замечания закрыты, ПУЭ одобрены (представлены к одобрению).
    open_reviews = [review for review in reviews if (review.status or "open") != "closed"]
    k8_problems: list[str] = []
    if open_reviews:
        k8_problems.append(f"открытых замечаний: {len(open_reviews)}")
    if spec is None:
        k8_problems.append("спецификация ОЭП отсутствует")
    elif spec.status not in ("pending_approval", "published", "approved"):
        k8_problems.append(
            f"спецификация {spec.version} в статусе «{spec.status}» не представлена на одобрение"
        )
    if k8_problems:
        criteria.append(
            _criterion(
                "К8",
                "Замечания закрыты, ПУЭ одобрены",
                False,
                "; ".join(k8_problems),
            )
        )
    else:
        criteria.append(
            _criterion(
                "К8",
                "Замечания закрыты, ПУЭ одобрены",
                True,
                f"Замечаний: {len(reviews)}, все закрыты. Спецификация {spec.version} представлена к одобрению",
            )
        )

    return criteria


def stage10_progress(db: Session, project_id: int) -> StageProgress | None:
    return (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "10")
        .first()
    )


def stage10_approved(db: Session, project_id: int) -> bool:
    progress = stage10_progress(db, project_id)
    return progress is not None and progress.status == "approved"


def stage10_snapshot(db: Session, project: Project) -> dict[str, Any]:
    return {
        "argument_nodes": [argument_node_to_dict(item) for item in list_argument_nodes(db, project.id)],
        "evidence_items": [evidence_item_to_dict(item) for item in list_evidence_items(db, project.id)],
        "gap_justifications": [
            gap_justification_to_dict(item) for item in list_gap_justifications(db, project.id)
        ],
        "safety_case_documents": [
            safety_case_document_to_dict(item) for item in list_safety_case_documents(db, project.id)
        ],
        "nesting_checks": [nesting_check_to_dict(item) for item in list_nesting_checks(db, project.id)],
        "supervision_actions": [
            supervision_action_to_dict(item) for item in list_supervision_actions(db, project.id)
        ],
        "stat_control": [stat_control_to_dict(item) for item in list_stat_control(db, project.id)],
        "change_records": [change_record_to_dict(item) for item in list_change_records(db, project.id)],
    }


def approve_stage10(
    db: Session,
    project: Project,
    user: User,
    approved_spec_version: str | None = None,
) -> StageProgress:
    """Утверждает этап 10 и одобряет спецификацию ПУЭ, переводя pending_approval в published."""
    criteria = evaluate_stage10(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage10Error([f"Не выполнены критерии этапа 10. {details}"])

    spec: Specification | None = None
    if approved_spec_version:
        spec = (
            db.query(Specification)
            .filter(
                Specification.project_id == project.id,
                Specification.version == approved_spec_version.strip(),
            )
            .first()
        )
        if spec is None:
            raise Stage10Error(
                [f"Спецификация версии {approved_spec_version} не найдена в проекте"]
            )
    else:
        spec = _latest_specification(db, project.id)
        if spec is None:
            raise Stage10Error(["В проекте нет спецификации ОЭП для одобрения"])

    now = utcnow()
    if spec.status == "pending_approval":
        for item in (
            db.query(Specification)
            .filter(Specification.project_id == project.id, Specification.status == "published")
            .all()
        ):
            if item.id != spec.id:
                item.status = "archived"
        spec.status = "published"
        spec.approved_by_id = user.id
        spec.published_at = spec.published_at or now
        spec.updated_at = now

    snapshot = stage10_snapshot(db, project)
    progress = stage10_progress(db, project.id)
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="10")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = {
        "criteria": criteria,
        "snapshot": snapshot,
        "version": "1.0.0",
        "approved_spec_version": spec.version,
        "approved_spec_status": spec.status,
    }
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage10_approve_result(progress: StageProgress) -> dict[str, Any]:
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return {
        "stage": "10",
        "status": progress.status,
        "version": stored.get("version") or "1.0.0",
        "approved_spec_version": stored.get("approved_spec_version"),
        "approved_spec_status": stored.get("approved_spec_status"),
        "criteria": stored.get("criteria") or [],
        "snapshot": stored.get("snapshot"),
        "approved_by_id": progress.approved_by_id,
        "approved_at": _iso(progress.approved_at),
        "updated_at": _iso(progress.updated_at),
    }


# ---------------------------------------------------------------------------
# Сериализация
# ---------------------------------------------------------------------------


def argument_node_to_dict(node: ArgumentNode) -> dict[str, Any]:
    return {
        "id": node.id,
        "project_id": node.project_id,
        "code": node.code,
        "node_type": node.node_type,
        "node_type_label": NODE_TYPE_LABELS.get(node.node_type, node.node_type),
        "statement": node.statement,
        "level": node.level,
        "supported_by": node.supported_by or [],
        "in_context_of": node.in_context_of or [],
        "aggregation": node.aggregation,
        "aggregation_label": AGGREGATION_LABELS.get(node.aggregation, node.aggregation),
        "confidence": node.confidence,
        "confidence_justification": node.confidence_justification,
        "evidence_class": node.evidence_class,
        "evidence_class_label": EVIDENCE_CLASS_LABELS.get(node.evidence_class or "", ""),
        "evidence_ref": node.evidence_ref,
        "notes": node.notes,
        "updated_at": _iso(node.updated_at),
    }


def evidence_item_to_dict(item: EvidenceItem) -> dict[str, Any]:
    return {
        "id": item.id,
        "project_id": item.project_id,
        "code": item.code,
        "title": item.title,
        "evidence_class": item.evidence_class,
        "evidence_class_label": EVIDENCE_CLASS_LABELS.get(item.evidence_class, item.evidence_class),
        "source_stage": item.source_stage,
        "source_form": item.source_form,
        "source_ref": item.source_ref,
        "confidence": item.confidence,
        "confidence_justification": item.confidence_justification,
        "depends_on": item.depends_on or [],
        "notes": item.notes,
    }


def gap_justification_to_dict(record: GapJustification) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "gap_id": record.gap_id,
        "ml_function_code": record.ml_function_code,
        "decision": record.decision,
        "decision_label": GAP_DECISION_LABELS.get(record.decision, record.decision),
        "criterion": record.criterion,
        "evidence_ref": record.evidence_ref,
        "argument_node_code": record.argument_node_code,
        "regulator_agreed": record.regulator_agreed,
        "notes": record.notes,
        "updated_at": _iso(record.updated_at),
    }


def safety_case_document_to_dict(record: SafetyCaseDocument) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "number": record.number,
        "title": record.title,
        "responsible_role": record.responsible_role,
        "source_stage": record.source_stage,
        "version": record.version,
        "doc_date": _iso(record.doc_date),
        "notes": record.notes,
    }


def nesting_check_to_dict(record: NestingCheck) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "element_type": record.element_type,
        "element_type_label": ELEMENT_TYPE_LABELS.get(record.element_type, record.element_type),
        "element_code": record.element_code,
        "key_attributes": record.key_attributes or {},
        "approved_parameters": record.approved_parameters or {},
        "nested": record.nested,
        "reason": record.reason,
        "repeated_stages": record.repeated_stages or [],
        "notes": record.notes,
    }


def supervision_action_to_dict(record: SupervisionAction) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "action": record.action,
        "roles": record.roles or {},
        "notes": record.notes,
        "valid": _raci_valid(record.roles or {}),
    }


def stat_control_to_dict(record: StatControlPeriod) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "specification_version": record.specification_version,
        "period_label": record.period_label,
        "lambda0": record.lambda0,
        "t_period": record.t_period,
        "x_actual": record.x_actual,
        "expected": record.expected,
        "ucl": record.ucl,
        "cusum_c": record.cusum_c,
        "k_value": record.k_value,
        "h_value": record.h_value,
        "signal": record.signal,
        "notes": record.notes,
    }


def change_record_to_dict(record: ChangeRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "project_id": record.project_id,
        "number": record.number,
        "initiator": record.initiator,
        "changed_elements": record.changed_elements,
        "impact_down": record.impact_down,
        "impact_up": record.impact_up,
        "change_class": record.change_class,
        "change_class_label": CHANGE_CLASS_LABELS.get(record.change_class, record.change_class),
        "repeated_stages": record.repeated_stages or [],
        "repeated_scenarios": record.repeated_scenarios or [],
        "version": record.version,
        "regulator_decision": record.regulator_decision,
        "notes": record.notes,
        "created_at": _iso(record.created_at),
    }


def review_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "action": review.action,
        "return_step": review.return_step,
        "context": review.context,
        "status": review.status,
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


def _raci_valid(roles: dict[str, Any]) -> bool:
    values = [str(value).strip().upper() for value in roles.values() if str(value).strip()]
    if not values:
        return False
    if any(value not in RACI_VALUES for value in values):
        return False
    return values.count("A") == 1 and values.count("R") >= 1


# ---------------------------------------------------------------------------
# Выборки
# ---------------------------------------------------------------------------


def list_argument_nodes(db: Session, project_id: int) -> list[ArgumentNode]:
    return (
        db.query(ArgumentNode)
        .filter(ArgumentNode.project_id == project_id)
        .order_by(ArgumentNode.level, ArgumentNode.code)
        .all()
    )


def list_evidence_items(db: Session, project_id: int) -> list[EvidenceItem]:
    return (
        db.query(EvidenceItem)
        .filter(EvidenceItem.project_id == project_id)
        .order_by(EvidenceItem.code, EvidenceItem.id)
        .all()
    )


def list_gap_justifications(db: Session, project_id: int) -> list[GapJustification]:
    return (
        db.query(GapJustification)
        .filter(GapJustification.project_id == project_id)
        .order_by(GapJustification.id)
        .all()
    )


def list_safety_case_documents(db: Session, project_id: int) -> list[SafetyCaseDocument]:
    return (
        db.query(SafetyCaseDocument)
        .filter(SafetyCaseDocument.project_id == project_id)
        .order_by(SafetyCaseDocument.number, SafetyCaseDocument.id)
        .all()
    )


def list_nesting_checks(db: Session, project_id: int) -> list[NestingCheck]:
    return (
        db.query(NestingCheck)
        .filter(NestingCheck.project_id == project_id)
        .order_by(NestingCheck.id)
        .all()
    )


def list_supervision_actions(db: Session, project_id: int) -> list[SupervisionAction]:
    return (
        db.query(SupervisionAction)
        .filter(SupervisionAction.project_id == project_id)
        .order_by(SupervisionAction.id)
        .all()
    )


def list_stat_control(db: Session, project_id: int) -> list[StatControlPeriod]:
    return (
        db.query(StatControlPeriod)
        .filter(StatControlPeriod.project_id == project_id)
        .order_by(StatControlPeriod.id)
        .all()
    )


def list_change_records(db: Session, project_id: int) -> list[ChangeRecord]:
    return (
        db.query(ChangeRecord)
        .filter(ChangeRecord.project_id == project_id)
        .order_by(ChangeRecord.number, ChangeRecord.id)
        .all()
    )


def list_reviews(db: Session, project_id: int) -> list[StageExpertReview]:
    return (
        db.query(StageExpertReview)
        .filter(StageExpertReview.project_id == project_id, StageExpertReview.stage == "10")
        .order_by(StageExpertReview.id)
        .all()
    )


# ---------------------------------------------------------------------------
# Валидация и запись
# ---------------------------------------------------------------------------


def _validate_confidence(value: Any, field: str, errors: list[str]) -> float | None:
    if value is None or value == "":
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        errors.append(f"Поле «{field}» должно быть числом")
        return None
    if not math.isfinite(number) or number < 0.0 or number > 1.0:
        errors.append(f"Поле «{field}» должно быть числом от 0 до 1")
        return None
    return number


def validate_argument_node_payload(
    db: Session, project: Project, data: dict[str, Any], existing_id: int | None = None
) -> dict[str, Any]:
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        errors.append("Укажите код вершины аргумента")
    elif len(code) > 50:
        errors.append("Код вершины аргумента не должен превышать 50 символов")
    if code:
        duplicate = (
            db.query(ArgumentNode)
            .filter(ArgumentNode.project_id == project.id, ArgumentNode.code == code)
            .first()
        )
        if duplicate is not None and duplicate.id != existing_id:
            errors.append(f"Вершина с кодом {code} уже существует")
    node_type = clean_text(data.get("node_type")) or "goal"
    if node_type not in NODE_TYPES:
        errors.append("Тип вершины должен быть одним из: " + ", ".join(NODE_TYPES))
    level_raw = data.get("level", 0)
    try:
        level = int(level_raw if level_raw is not None else 0)
    except (TypeError, ValueError):
        errors.append("Уровень вершины должен быть целым числом")
        level = 0
    if level < 0:
        errors.append("Уровень вершины не может быть отрицательным")
    aggregation = clean_text(data.get("aggregation")) or "none"
    if aggregation not in AGGREGATIONS:
        errors.append("Тип агрегирования должен быть одним из: " + ", ".join(AGGREGATIONS))
    confidence = _validate_confidence(data.get("confidence"), "confidence", errors)
    evidence_class = clean_text(data.get("evidence_class")) or None
    if evidence_class is not None and evidence_class not in EVIDENCE_CLASSES:
        errors.append("Класс свидетельства должен быть одним из: " + ", ".join(EVIDENCE_CLASSES))
    supported_by = _as_list(data.get("supported_by"))
    in_context_of = _as_list(data.get("in_context_of"))
    evidence_ref = data.get("evidence_ref")
    if evidence_ref is not None and not isinstance(evidence_ref, dict | list | str):
        errors.append("Ссылка на свидетельство должна быть объектом, списком или строкой")
    if errors:
        raise Stage10Error(errors)
    return {
        "code": code,
        "node_type": node_type,
        "statement": clean_text(data.get("statement")),
        "level": level,
        "supported_by": supported_by,
        "in_context_of": in_context_of,
        "aggregation": aggregation,
        "confidence": confidence,
        "confidence_justification": clean_text(data.get("confidence_justification")),
        "evidence_class": evidence_class,
        "evidence_ref": evidence_ref,
        "notes": clean_text(data.get("notes")),
    }


def create_argument_node(db: Session, project: Project, data: dict[str, Any]) -> ArgumentNode:
    fields = validate_argument_node_payload(db, project, data)
    node = ArgumentNode(project_id=project.id, **fields)
    db.add(node)
    db.flush()
    return node


def update_argument_node(
    db: Session, project: Project, node: ArgumentNode, data: dict[str, Any]
) -> ArgumentNode:
    merged = {
        "code": node.code,
        "node_type": node.node_type,
        "statement": node.statement,
        "level": node.level,
        "supported_by": node.supported_by or [],
        "in_context_of": node.in_context_of or [],
        "aggregation": node.aggregation,
        "confidence": node.confidence,
        "confidence_justification": node.confidence_justification,
        "evidence_class": node.evidence_class,
        "evidence_ref": node.evidence_ref,
        "notes": node.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_argument_node_payload(db, project, merged, existing_id=node.id)
    for key, value in fields.items():
        setattr(node, key, value)
    node.updated_at = utcnow()
    db.flush()
    return node


def next_evidence_code(db: Session, project_id: int) -> str:
    existing = [
        row[0]
        for row in db.query(EvidenceItem.code).filter(EvidenceItem.project_id == project_id).all()
    ]
    numbers: list[int] = []
    for code in existing:
        tail = str(code).rsplit("-", 1)[-1]
        if tail.isdigit():
            numbers.append(int(tail))
    return f"СВ-{(max(numbers, default=0) + 1):02d}"


def validate_evidence_payload(
    db: Session, project: Project, data: dict[str, Any]
) -> dict[str, Any]:
    errors: list[str] = []
    code = clean_text(data.get("code")) or next_evidence_code(db, project.id)
    evidence_class = clean_text(data.get("evidence_class")) or "E1"
    if evidence_class not in EVIDENCE_CLASSES:
        errors.append("Класс свидетельства должен быть одним из: " + ", ".join(EVIDENCE_CLASSES))
    confidence_raw = data.get("confidence", 0.0)
    try:
        confidence = float(confidence_raw if confidence_raw is not None else 0.0)
    except (TypeError, ValueError):
        errors.append("Уверенность должна быть числом")
        confidence = 0.0
    if not math.isfinite(confidence) or confidence < 0.0 or confidence > 1.0:
        errors.append("Уверенность должна быть числом от 0 до 1")
    source_ref = data.get("source_ref")
    if source_ref is not None and not isinstance(source_ref, dict | list | str):
        errors.append("Ссылка на источник должна быть объектом, списком или строкой")
    if errors:
        raise Stage10Error(errors)
    return {
        "code": code,
        "title": clean_text(data.get("title")),
        "evidence_class": evidence_class,
        "source_stage": clean_text(data.get("source_stage")),
        "source_form": clean_text(data.get("source_form")),
        "source_ref": source_ref,
        "confidence": confidence,
        "confidence_justification": clean_text(data.get("confidence_justification")),
        "depends_on": _as_list(data.get("depends_on")),
        "notes": clean_text(data.get("notes")),
    }


def create_evidence_item(db: Session, project: Project, data: dict[str, Any]) -> EvidenceItem:
    fields = validate_evidence_payload(db, project, data)
    item = EvidenceItem(project_id=project.id, **fields)
    db.add(item)
    db.flush()
    return item


def update_evidence_item(
    db: Session, project: Project, item: EvidenceItem, data: dict[str, Any]
) -> EvidenceItem:
    merged = {
        "code": item.code,
        "title": item.title,
        "evidence_class": item.evidence_class,
        "source_stage": item.source_stage,
        "source_form": item.source_form,
        "source_ref": item.source_ref,
        "confidence": item.confidence,
        "confidence_justification": item.confidence_justification,
        "depends_on": item.depends_on or [],
        "notes": item.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_evidence_payload(db, project, merged)
    for key, value in fields.items():
        setattr(item, key, value)
    db.flush()
    return item


def validate_gap_justification_payload(
    db: Session, project: Project, data: dict[str, Any]
) -> dict[str, Any]:
    errors: list[str] = []
    gap_id = data.get("gap_id")
    if gap_id is not None and gap_id != "":
        try:
            gap_id = int(gap_id)
        except (TypeError, ValueError):
            errors.append("Идентификатор пробела должен быть целым числом")
            gap_id = None
        if gap_id is not None:
            gap = db.get(NormativeGap, gap_id)
            if gap is None or gap.project_id != project.id:
                errors.append("Запись реестра нормативных пробелов не найдена")
    else:
        gap_id = None
    ml_function_code = clean_text(data.get("ml_function_code")) or None
    if gap_id is None and not ml_function_code:
        errors.append("Укажите нормативный пробел или функцию МО")
    decision = clean_text(data.get("decision"))
    if decision not in GAP_DECISIONS:
        errors.append("Решение должно быть одним из: " + ", ".join(GAP_DECISIONS))
    evidence_ref = data.get("evidence_ref")
    if evidence_ref is not None and not isinstance(evidence_ref, dict | list | str):
        errors.append("Ссылка на свидетельства должна быть объектом, списком или строкой")
    if errors:
        raise Stage10Error(errors)
    return {
        "gap_id": gap_id,
        "ml_function_code": ml_function_code,
        "decision": decision,
        "criterion": clean_text(data.get("criterion")),
        "evidence_ref": evidence_ref,
        "argument_node_code": clean_text(data.get("argument_node_code")),
        "regulator_agreed": _as_bool(data.get("regulator_agreed", False)),
        "notes": clean_text(data.get("notes")),
    }


def create_gap_justification(
    db: Session, project: Project, data: dict[str, Any]
) -> GapJustification:
    fields = validate_gap_justification_payload(db, project, data)
    record = GapJustification(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_gap_justification(
    db: Session, project: Project, record: GapJustification, data: dict[str, Any]
) -> GapJustification:
    merged = {
        "gap_id": record.gap_id,
        "ml_function_code": record.ml_function_code,
        "decision": record.decision,
        "criterion": record.criterion,
        "evidence_ref": record.evidence_ref,
        "argument_node_code": record.argument_node_code,
        "regulator_agreed": record.regulator_agreed,
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_gap_justification_payload(db, project, merged)
    for key, value in fields.items():
        setattr(record, key, value)
    record.updated_at = utcnow()
    db.flush()
    return record


def _parse_doc_date(value: Any, errors: list[str]) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value).strip())
    except ValueError:
        errors.append("Дата документа должна быть в формате ГГГГ-ММ-ДД")
        return None


def validate_safety_case_document_payload(
    db: Session, project: Project, data: dict[str, Any], existing_id: int | None = None
) -> dict[str, Any]:
    errors: list[str] = []
    try:
        number = int(data.get("number") if data.get("number") is not None else 0)
    except (TypeError, ValueError):
        errors.append("Номер раздела должен быть целым числом")
        number = 0
    if number < 1:
        errors.append("Номер раздела должен быть положительным")
    if number:
        duplicate = (
            db.query(SafetyCaseDocument)
            .filter(SafetyCaseDocument.project_id == project.id, SafetyCaseDocument.number == number)
            .first()
        )
        if duplicate is not None and duplicate.id != existing_id:
            errors.append(f"Раздел с номером {number} уже существует")
    doc_date = _parse_doc_date(data.get("doc_date"), errors)
    if errors:
        raise Stage10Error(errors)
    return {
        "number": number,
        "title": clean_text(data.get("title")),
        "responsible_role": clean_text(data.get("responsible_role")),
        "source_stage": clean_text(data.get("source_stage")),
        "version": clean_text(data.get("version")),
        "doc_date": doc_date,
        "notes": clean_text(data.get("notes")),
    }


def create_safety_case_document(
    db: Session, project: Project, data: dict[str, Any]
) -> SafetyCaseDocument:
    fields = validate_safety_case_document_payload(db, project, data)
    record = SafetyCaseDocument(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_safety_case_document(
    db: Session, project: Project, record: SafetyCaseDocument, data: dict[str, Any]
) -> SafetyCaseDocument:
    merged = {
        "number": record.number,
        "title": record.title,
        "responsible_role": record.responsible_role,
        "source_stage": record.source_stage,
        "version": record.version,
        "doc_date": record.doc_date,
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_safety_case_document_payload(db, project, merged, existing_id=record.id)
    for key, value in fields.items():
        setattr(record, key, value)
    db.flush()
    return record


def generate_safety_case_documents(db: Session, project: Project) -> list[SafetyCaseDocument]:
    """Формирует перечень 9 разделов комплекта с текущей версией спецификации."""
    spec = _latest_specification(db, project.id)
    version = spec.version if spec is not None else "1.0.0"
    today = date.today()
    existing = {doc.number: doc for doc in list_safety_case_documents(db, project.id)}
    result: list[SafetyCaseDocument] = []
    for section in SAFETY_CASE_SECTIONS:
        number = int(section["number"])
        record = existing.get(number)
        if record is None:
            record = SafetyCaseDocument(
                project_id=project.id,
                number=number,
                title=section["title"],
                responsible_role="",
                source_stage=section["source_stage"],
                version=version,
                doc_date=today,
                notes="",
            )
            db.add(record)
        else:
            record.title = section["title"]
            record.source_stage = section["source_stage"]
            record.version = version
            record.doc_date = today
        db.flush()
        result.append(record)
    return result


def validate_nesting_check_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    element_type = clean_text(data.get("element_type")) or "section"
    if element_type not in ELEMENT_TYPES:
        errors.append("Тип элемента должен быть одним из: " + ", ".join(ELEMENT_TYPES))
    element_code = clean_text(data.get("element_code"))
    if not element_code:
        errors.append("Укажите код элемента новой эксплуатации")
    key_attributes = data.get("key_attributes") or {}
    approved_parameters = data.get("approved_parameters") or {}
    if not isinstance(key_attributes, dict):
        errors.append("Ключевые атрибуты должны быть объектом")
        key_attributes = {}
    if not isinstance(approved_parameters, dict):
        errors.append("Одобренные параметры должны быть объектом")
        approved_parameters = {}
    if errors:
        raise Stage10Error(errors)
    return {
        "element_type": element_type,
        "element_code": element_code,
        "key_attributes": key_attributes,
        "approved_parameters": approved_parameters,
        "notes": clean_text(data.get("notes")),
    }


def create_nesting_check(db: Session, project: Project, data: dict[str, Any]) -> NestingCheck:
    fields = validate_nesting_check_payload(data)
    evaluation = evaluate_nesting(fields["key_attributes"], fields["approved_parameters"])
    record = NestingCheck(
        project_id=project.id,
        element_type=fields["element_type"],
        element_code=fields["element_code"],
        key_attributes=fields["key_attributes"],
        approved_parameters=fields["approved_parameters"],
        nested=evaluation["nested"],
        reason=evaluation["reason"],
        repeated_stages=evaluation["repeated_stages"],
        notes=fields["notes"],
    )
    db.add(record)
    db.flush()
    return record


def update_nesting_check(
    db: Session, project: Project, record: NestingCheck, data: dict[str, Any]
) -> NestingCheck:
    merged = {
        "element_type": record.element_type,
        "element_code": record.element_code,
        "key_attributes": record.key_attributes or {},
        "approved_parameters": record.approved_parameters or {},
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_nesting_check_payload(merged)
    record.element_type = fields["element_type"]
    record.element_code = fields["element_code"]
    record.key_attributes = fields["key_attributes"]
    record.approved_parameters = fields["approved_parameters"]
    record.notes = fields["notes"]
    if data.get("key_attributes") is not None or data.get("approved_parameters") is not None:
        evaluation = evaluate_nesting(record.key_attributes, record.approved_parameters)
        record.nested = evaluation["nested"]
        record.reason = evaluation["reason"]
        record.repeated_stages = evaluation["repeated_stages"]
    db.flush()
    return record


def validate_supervision_action_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    action = clean_text(data.get("action"))
    if not action:
        errors.append("Укажите действие модели надзора")
    raw_roles = data.get("roles") or {}
    if not isinstance(raw_roles, dict):
        errors.append("Роли должны быть объектом вида {роль: R|A|C|I}")
        raw_roles = {}
    roles: dict[str, str] = {}
    for key, value in raw_roles.items():
        role_key = clean_text(key)
        role_value = clean_text(value).upper()
        if role_key and role_value:
            roles[role_key] = role_value
    if any(value not in RACI_VALUES for value in roles.values()):
        errors.append("Значения ролей RACI должны быть из набора R, A, C, I")
    if errors:
        raise Stage10Error(errors)
    return {"action": action, "roles": roles, "notes": clean_text(data.get("notes"))}


def create_supervision_action(
    db: Session, project: Project, data: dict[str, Any]
) -> SupervisionAction:
    fields = validate_supervision_action_payload(data)
    record = SupervisionAction(project_id=project.id, **fields)
    db.add(record)
    db.flush()
    return record


def update_supervision_action(
    db: Session, project: Project, record: SupervisionAction, data: dict[str, Any]
) -> SupervisionAction:
    merged = {
        "action": record.action,
        "roles": record.roles or {},
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_supervision_action_payload(merged)
    for key, value in fields.items():
        setattr(record, key, value)
    db.flush()
    return record


def validate_stat_control_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    try:
        lambda0 = float(data.get("lambda0", 0.0))
        t_period = float(data.get("t_period", 1.0))
        x_actual = float(data.get("x_actual", 0.0))
    except (TypeError, ValueError):
        errors.append("Поля λ0, T и x должны быть числами")
        lambda0, t_period, x_actual = 0.0, 1.0, 0.0
    if lambda0 < 0:
        errors.append("Расчётная частота λ0 не может быть отрицательной")
    if t_period <= 0:
        errors.append("Наработка периода T должна быть положительной")
    if x_actual < 0:
        errors.append("Фактическое число событий x не может быть отрицательным")
    k_value = data.get("k_value")
    h_value = data.get("h_value")
    if k_value in (None, ""):
        k_value = None
    else:
        try:
            k_value = float(k_value)
        except (TypeError, ValueError):
            errors.append("Параметр k должен быть числом")
            k_value = None
    if h_value in (None, ""):
        h_value = None
    else:
        try:
            h_value = float(h_value)
        except (TypeError, ValueError):
            errors.append("Параметр h должен быть числом")
            h_value = None
    previous_c = data.get("previous_c", 0.0)
    try:
        previous_c = float(previous_c if previous_c is not None else 0.0)
    except (TypeError, ValueError):
        errors.append("Предыдущее значение CUSUM должно быть числом")
        previous_c = 0.0
    if errors:
        raise Stage10Error(errors)
    return {
        "specification_version": clean_text(data.get("specification_version")),
        "period_label": clean_text(data.get("period_label")),
        "lambda0": lambda0,
        "t_period": t_period,
        "x_actual": x_actual,
        "k_value": k_value,
        "h_value": h_value,
        "previous_c": previous_c,
        "notes": clean_text(data.get("notes")),
    }


def create_stat_control(db: Session, project: Project, data: dict[str, Any]) -> StatControlPeriod:
    fields = validate_stat_control_payload(data)
    computed = compute_stat_control(
        fields["lambda0"],
        fields["t_period"],
        fields["x_actual"],
        fields["k_value"],
        fields["h_value"],
        fields["previous_c"],
    )
    record = StatControlPeriod(
        project_id=project.id,
        specification_version=fields["specification_version"],
        period_label=fields["period_label"],
        lambda0=fields["lambda0"],
        t_period=fields["t_period"],
        x_actual=fields["x_actual"],
        expected=computed["expected"],
        ucl=computed["ucl"],
        cusum_c=computed["cusum_c"],
        k_value=computed["k_value"],
        h_value=computed["h_value"],
        signal=computed["signal"],
        notes=fields["notes"],
    )
    db.add(record)
    db.flush()
    return record


def update_stat_control(
    db: Session, project: Project, record: StatControlPeriod, data: dict[str, Any]
) -> StatControlPeriod:
    merged = {
        "specification_version": record.specification_version,
        "period_label": record.period_label,
        "lambda0": record.lambda0,
        "t_period": record.t_period,
        "x_actual": record.x_actual,
        "k_value": record.k_value,
        "h_value": record.h_value,
        "previous_c": 0.0,
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_stat_control_payload(merged)
    computed = compute_stat_control(
        fields["lambda0"],
        fields["t_period"],
        fields["x_actual"],
        fields["k_value"],
        fields["h_value"],
        fields["previous_c"],
    )
    record.specification_version = fields["specification_version"]
    record.period_label = fields["period_label"]
    record.lambda0 = fields["lambda0"]
    record.t_period = fields["t_period"]
    record.x_actual = fields["x_actual"]
    record.expected = computed["expected"]
    record.ucl = computed["ucl"]
    record.cusum_c = computed["cusum_c"]
    record.k_value = computed["k_value"]
    record.h_value = computed["h_value"]
    record.signal = computed["signal"]
    record.notes = fields["notes"]
    db.flush()
    return record


def next_change_number(db: Session, project_id: int) -> int:
    rows = db.query(ChangeRecord.number).filter(ChangeRecord.project_id == project_id).all()
    numbers = [int(row[0]) for row in rows if row[0] is not None]
    return max(numbers, default=0) + 1


def validate_change_record_payload(
    db: Session, project: Project, data: dict[str, Any]
) -> dict[str, Any]:
    errors: list[str] = []
    number_raw = data.get("number")
    if number_raw in (None, ""):
        number = next_change_number(db, project.id)
    else:
        try:
            number = int(number_raw)
        except (TypeError, ValueError):
            errors.append("Номер изменения должен быть целым числом")
            number = 0
    if number < 1:
        errors.append("Номер изменения должен быть положительным")
    change_class = clean_text(data.get("change_class")) or "minor"
    if change_class not in CHANGE_CLASSES:
        errors.append("Класс изменения должен быть одним из: " + ", ".join(CHANGE_CLASSES))
    repeated_stages = _as_list(data.get("repeated_stages"))
    if not repeated_stages and change_class in CHANGE_CLASS_STAGES:
        repeated_stages = list(CHANGE_CLASS_STAGES[change_class])
    if errors:
        raise Stage10Error(errors)
    return {
        "number": number,
        "initiator": clean_text(data.get("initiator")),
        "changed_elements": clean_text(data.get("changed_elements")),
        "impact_down": clean_text(data.get("impact_down")),
        "impact_up": clean_text(data.get("impact_up")),
        "change_class": change_class,
        "repeated_stages": repeated_stages,
        "repeated_scenarios": _as_list(data.get("repeated_scenarios")),
        "version": clean_text(data.get("version")),
        "regulator_decision": clean_text(data.get("regulator_decision")),
        "notes": clean_text(data.get("notes")),
    }


def create_change_record(db: Session, project: Project, data: dict[str, Any]) -> ChangeRecord:
    fields = validate_change_record_payload(db, project, data)
    record = ChangeRecord(project_id=project.id, created_at=utcnow(), **fields)
    db.add(record)
    db.flush()
    return record


def update_change_record(
    db: Session, project: Project, record: ChangeRecord, data: dict[str, Any]
) -> ChangeRecord:
    merged = {
        "number": record.number,
        "initiator": record.initiator,
        "changed_elements": record.changed_elements,
        "impact_down": record.impact_down,
        "impact_up": record.impact_up,
        "change_class": record.change_class,
        "repeated_stages": record.repeated_stages or [],
        "repeated_scenarios": record.repeated_scenarios or [],
        "version": record.version,
        "regulator_decision": record.regulator_decision,
        "notes": record.notes,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_change_record_payload(db, project, merged)
    for key, value in fields.items():
        setattr(record, key, value)
    db.flush()
    return record


def validate_review_payload(data: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    if errors:
        raise Stage10Error(errors)
    return {
        "expert": clean_text(data.get("expert")),
        "remark": remark,
        "remark_type": clean_text(data.get("remark_type")),
        "action": clean_text(data.get("action")),
        "return_step": clean_text(data.get("return_step")),
        "context": clean_text(data.get("context")) or None,
        "status": clean_text(data.get("status")) or "open",
    }


def create_review(db: Session, project: Project, data: dict[str, Any]) -> StageExpertReview:
    fields = validate_review_payload(data)
    record = StageExpertReview(
        project_id=project.id,
        stage="10",
        expert=fields["expert"],
        remark=fields["remark"],
        remark_type=fields["remark_type"],
        action=fields["action"],
        return_step=fields["return_step"],
        context=fields["context"],
        status=fields["status"],
        created_at=utcnow(),
    )
    if record.status == "closed":
        record.closed_at = utcnow()
    db.add(record)
    db.flush()
    return record


def update_review(
    db: Session, project: Project, record: StageExpertReview, data: dict[str, Any]
) -> StageExpertReview:
    merged = {
        "expert": record.expert,
        "remark": record.remark,
        "remark_type": record.remark_type,
        "action": record.action,
        "return_step": record.return_step,
        "context": record.context,
        "status": record.status,
    }
    merged.update({key: value for key, value in data.items() if key in merged})
    fields = validate_review_payload(merged)
    for key, value in fields.items():
        setattr(record, key, value)
    if record.status == "closed" and record.closed_at is None:
        record.closed_at = utcnow()
    elif record.status != "closed":
        record.closed_at = None
    db.flush()
    return record


# ---------------------------------------------------------------------------
# Сводка
# ---------------------------------------------------------------------------


def stage10_summary(db: Session, project: Project) -> dict[str, Any]:
    nodes = list_argument_nodes(db, project.id)
    evidence_items = list_evidence_items(db, project.id)
    progress = stage10_progress(db, project.id)
    approved = progress is not None and progress.status == "approved"
    stored = progress.criteria if approved and isinstance(progress.criteria, dict) else {}
    criteria = stored.get("criteria") if isinstance(stored.get("criteria"), list) else None
    c_target = _c_target_for_project(db, project)
    if criteria is None:
        criteria = evaluate_stage10(db, project)
    violations = check_gsn_rules(nodes)
    aggregation: dict[str, Any] | None = None
    aggregation_error: str | None = None
    try:
        aggregation = aggregate_confidence(nodes, evidence_items, c_target)
    except Stage10Error as exc:
        aggregation_error = exc.errors[0]
    sensitivity: dict[str, Any] | None = None
    if aggregation is not None and not violations:
        try:
            sensitivity = sensitivity_analysis(nodes, evidence_items, c_target)
        except Stage10Error:
            sensitivity = None
    traceability = compute_traceability(db, project)
    reviews = list_reviews(db, project.id)
    spec = _latest_specification(db, project.id)
    return {
        "criteria": criteria,
        "approved": approved,
        "approved_at": _iso(progress.approved_at) if progress is not None else None,
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "version": stored.get("version") or ("1.0.0" if approved else None),
        "approved_spec_version": stored.get("approved_spec_version"),
        "c_target": c_target,
        "argument": {
            "nodes_count": len(nodes),
            "evidence_count": len(evidence_items),
            "violations": violations,
            "confidence": aggregation,
            "confidence_error": aggregation_error,
            "sensitivity": sensitivity,
        },
        "traceability": traceability,
        "counts": {
            "gap_justifications": len(list_gap_justifications(db, project.id)),
            "gaps": db.query(NormativeGap).filter(NormativeGap.project_id == project.id).count(),
            "documents": len(list_safety_case_documents(db, project.id)),
            "nesting_checks": len(list_nesting_checks(db, project.id)),
            "supervision_actions": len(list_supervision_actions(db, project.id)),
            "stat_control": len(list_stat_control(db, project.id)),
            "change_records": len(list_change_records(db, project.id)),
            "reviews_total": len(reviews),
            "reviews_open": len([item for item in reviews if item.status != "closed"]),
        },
        "specification": {
            "id": spec.id if spec is not None else None,
            "version": spec.version if spec is not None else None,
            "status": spec.status if spec is not None else None,
        },
    }


__all__ = [
    "AGGREGATIONS",
    "AGGREGATION_LABELS",
    "CHANGE_CLASSES",
    "CHANGE_CLASS_LABELS",
    "CHANGE_CLASS_STAGES",
    "DEFAULT_C_TARGET",
    "ELEMENT_TYPES",
    "ELEMENT_TYPE_LABELS",
    "EVIDENCE_CLASSES",
    "EVIDENCE_CLASS_LABELS",
    "GAP_DECISION_LABELS",
    "NODE_TYPES",
    "NODE_TYPE_LABELS",
    "RACI_ROLE_KEYS",
    "RACI_ROLE_LABELS",
    "RACI_VALUES",
    "SAFETY_CASE_SECTIONS",
    "TRACE_LINK_KEYS",
    "TRACE_LINK_LABELS",
    "Stage10Error",
    "aggregate_confidence",
    "approve_stage10",
    "argument_node_to_dict",
    "change_record_to_dict",
    "check_gsn_rules",
    "compute_stat_control",
    "compute_traceability",
    "create_argument_node",
    "create_change_record",
    "create_evidence_item",
    "create_gap_justification",
    "create_nesting_check",
    "create_review",
    "create_safety_case_document",
    "create_stat_control",
    "create_supervision_action",
    "evaluate_nesting",
    "evaluate_stage10",
    "evidence_item_to_dict",
    "gap_justification_to_dict",
    "generate_safety_case_documents",
    "list_argument_nodes",
    "list_change_records",
    "list_evidence_items",
    "list_gap_justifications",
    "list_nesting_checks",
    "list_reviews",
    "list_safety_case_documents",
    "list_stat_control",
    "list_supervision_actions",
    "nesting_check_to_dict",
    "next_evidence_code",
    "registered_ml_functions",
    "review_to_dict",
    "safety_case_document_to_dict",
    "sensitivity_analysis",
    "stage10_approve_result",
    "stage10_approved",
    "stage10_progress",
    "stage10_snapshot",
    "stage10_summary",
    "stat_control_to_dict",
    "supervision_action_to_dict",
    "update_argument_node",
    "update_change_record",
    "update_evidence_item",
    "update_gap_justification",
    "update_nesting_check",
    "update_review",
    "update_safety_case_document",
    "update_stat_control",
    "update_supervision_action",
]
