import json
import math
import re
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    HazardousCondition,
    NormativeGap,
    OperationExposure,
    OperationStage,
    PhaseHierarchyNode,
    Project,
    RouteGraphEdge,
    RouteGraphNode,
    RouteProfileCell,
    RouteSection,
    SectionGrouping,
    StageExpertReview,
    StageProgress,
    TodDescription,
    TransportProfile,
    TripPhase,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stage2_statements import active_classification, active_parameters

HIERARCHY_LEVELS = ("stage", "trip_stage", "phase")
HIERARCHY_LEVEL_LABELS = {
    "stage": "Стадия эксплуатации",
    "trip_stage": "Этап рейса",
    "phase": "Фаза рейса",
}
PHASE_KINDS = ("regular", "auxiliary", "emergency")
PHASE_KIND_LABELS = {
    "regular": "Штатная",
    "auxiliary": "Вспомогательная",
    "emergency": "Нештатная",
}
PLANNING_LEVELS = ("strategic", "tactical", "operational")
PLANNING_LEVEL_LABELS = {
    "strategic": "Стратегическое",
    "tactical": "Тактическое",
    "operational": "Оперативное",
}
INTERVAL_UNITS = ("time", "distance")
NODE_KINDS = ("place", "obstacle", "waypoint")
NODE_KIND_LABELS = {
    "place": "Узел-место",
    "obstacle": "Узел-препятствие",
    "waypoint": "Путевая точка",
}
SECTION_KIND_LABELS = {"node": "Узел", "edge": "Участок"}
COVERAGE_STATUSES = ("covered", "not_covered", "ambiguous")
COVERAGE_STATUS_LABELS = {
    "covered": "Покрыт",
    "not_covered": "Не покрыт",
    "ambiguous": "Неоднозначен",
}
COVERAGE_DECISIONS = ("new_phase", "extend", "priority", "split", "none")
COVERAGE_DECISION_LABELS = {
    "new_phase": "Новая фаза",
    "extend": "Расширение",
    "priority": "Приоритет",
    "split": "Разделение",
    "none": "Не требуется",
}
REVIEW_STATUSES = ("open", "closed")
REVIEW_STATUS_LABELS = {"open": "Открыто", "closed": "Закрыто"}
REVIEW_TYPES = (
    "missed_condition",
    "missed_situation",
    "mixed_tasks",
    "minor_difference",
    "other",
)
REVIEW_TYPE_LABELS = {
    "missed_condition": "Пропущено условие среды",
    "missed_situation": "Пропущена ситуация с особыми задачами",
    "mixed_tasks": "В фазе смешаны разные задачи",
    "minor_difference": "Фазы различаются несущественно",
    "other": "Иное замечание",
}
REVIEW_RETURN_STEPS = ("3.6", "3.7", "3.8", "3.9", "other")
MIN_EXPERTS = 2
DEFAULT_K_MAX = 20
DEFAULT_OMEGA = 2.0
DEFAULT_FACTOR = "основной"
EXPOSURE_TOLERANCE = 0.01
STABILITY_THRESHOLD = 0.9

SECTION_CODE_PREFIX = "УЧ-"
NODE_CODE_PREFIX = "УЗ-"
EDGE_CODE_PREFIX = "РБ-"
PHASE_CODE_PREFIX = "Ф-"
EXPOSURE_CODE_PREFIX = "Э-"
HIERARCHY_CODE_PREFIX = "И-"
STAGE_CODE_PREFIX = "СТ-"


class Stage3Error(ValueError):
    """Ошибка проверки данных или критериев этапа 3."""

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


def _field(obj: Any, name: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def project_settings(db: Session, project: Project) -> dict[str, Any]:
    """Параметры процедур проекта: значения профиля, переопределённые проектом."""
    profile = db.get(TransportProfile, project.transport_profile_id)
    profile_config = profile.config if profile is not None and profile.config else {}
    return merge_settings(profile_config, project.settings)


def next_code(db: Session, model: type, project_id: int, prefix: str) -> str:
    """Возвращает следующий свободный код вида УЧ-01, УЗ-01, Ф-01, Э-01."""
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    max_number = 0
    for (code,) in db.query(model.code).filter(model.project_id == project_id).all():
        match = pattern.match(code or "")
        if match:
            max_number = max(max_number, int(match.group(1)))
    return f"{prefix}{max_number + 1:02d}"


def phase_margin(min_value: float, max_value: float) -> float:
    """Запас диапазона параметров фазы: 10 % размаха, но не менее 1 % наибольшего модуля."""
    low = float(min_value)
    high = float(max_value)
    if high < low:
        low, high = high, low
    span = high - low
    peak = max(abs(low), abs(high))
    return max(0.10 * span, 0.01 * peak)


def phase_parameter_ranges(phase: Any) -> list[dict[str, Any]]:
    """Диапазоны параметров фазы с запасом."""
    ranges = _field(phase, "parameter_ranges", []) or []
    result: list[dict[str, Any]] = []
    for item in ranges:
        if not isinstance(item, dict):
            continue
        code = clean_text(item.get("parameter_code") or item.get("code"))
        if not code:
            continue
        low = _as_float(item.get("min"))
        high = _as_float(item.get("max"))
        margin: float | None = None
        calculated_min: float | None = None
        calculated_max: float | None = None
        if low is not None and high is not None:
            if high < low:
                low, high = high, low
            margin = phase_margin(low, high)
            calculated_min = low - margin
            calculated_max = high + margin
        result.append(
            {
                "parameter_code": code,
                "min": low,
                "max": high,
                "margin": margin,
                "unit": clean_text(item.get("unit")) or None,
                "calculated_min": calculated_min,
                "calculated_max": calculated_max,
            }
        )
    return result


def _cell_number(cell: Any) -> int | None:
    value = _field(cell, "cell_number")
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value


def cell_value_at_factor(cell: Any, factor: str) -> Any:
    """Значение ячейки профиля при заданном расчётном факторе."""
    design = _field(cell, "design_value")
    if isinstance(design, dict):
        if factor in design:
            return design[factor]
        if "value" in design:
            return design["value"]
    elif design is not None:
        return design
    return _field(cell, "reference_value")


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(float(value))


def _hash_value(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, default=str)


def _default_tolerance(value: Any, code: str, section_attrs: dict, settings: dict) -> float:
    conf = section_attrs.get(code) if isinstance(section_attrs, dict) else None
    if isinstance(conf, dict):
        explicit = _as_float(conf.get("tolerance"))
        if explicit is not None and explicit > 0:
            return explicit
        absolute = _as_float(conf.get("tolerance_abs"))
        if absolute is not None and absolute > 0:
            return absolute
    tolerances = settings.get("parameter_tolerances")
    if isinstance(tolerances, dict):
        from_classification = _as_float(tolerances.get(code))
        if from_classification is not None and from_classification > 0:
            return from_classification
    ratio = _as_float(settings.get("tolerance_ratio"), 0.25) or 0.0
    values: list[float] = []
    if isinstance(value, list):
        values = [float(item) for item in value if _is_number(item)]
    if values:
        peak = max(abs(item) for item in values)
        if peak > 0:
            return ratio * peak
    return ratio if ratio > 0 else 0.0


def check_homogeneity(section: Any, cells: list[Any], settings: dict[str, Any]) -> dict[str, Any]:
    """Проверяет однородность участка по размаху, категориальным признакам, длине и точкам."""
    first_cell = _field(section, "first_cell")
    last_cell = _field(section, "last_cell")
    design_factor = clean_text(_field(section, "design_factor")) or DEFAULT_FACTOR
    length = _as_float(_field(section, "length"), 0.0) or 0.0
    section_attrs = _field(section, "attributes", {}) or {}
    if not isinstance(section_attrs, dict):
        section_attrs = {}
    l_min = _as_float(settings.get("l_min"), 1000.0) or 0.0
    reasons: list[str] = []
    attributes_result: dict[str, dict[str, Any]] = {}

    if not isinstance(first_cell, int) or not isinstance(last_cell, int):
        return {
            "homogeneous": False,
            "attributes": {},
            "reasons": ["Не заданы первая и последняя ячейки участка"],
        }
    if first_cell > last_cell:
        return {
            "homogeneous": False,
            "attributes": {},
            "reasons": ["Номер первой ячейки больше номера последней"],
        }

    in_range: list[Any] = []
    for cell in cells:
        number = _cell_number(cell)
        if number is None or number < first_cell or number > last_cell:
            continue
        factor = clean_text(_field(cell, "factor")) or DEFAULT_FACTOR
        if factor != design_factor:
            continue
        in_range.append(cell)

    if not in_range:
        return {
            "homogeneous": False,
            "attributes": {},
            "reasons": ["Для участка нет ячеек профиля при расчётном факторе"],
        }

    mandatory_inside = sorted(
        {
            number
            for cell in in_range
            if _field(cell, "mandatory_point") is True
            and (number := _cell_number(cell)) is not None
            and first_cell < number < last_cell
        }
    )
    for number in mandatory_inside:
        reasons.append(f"Обязательная точка в ячейке {number} находится внутри участка")

    if length < l_min:
        reasons.append(f"Длина участка {length:g} меньше минимальной длины l_min = {l_min:g}")

    by_code: dict[str, list[Any]] = {}
    for cell in in_range:
        code = clean_text(_field(cell, "attribute_code"))
        if not code:
            continue
        by_code.setdefault(code, []).append(cell_value_at_factor(cell, design_factor))

    for code, values in by_code.items():
        numeric_values = [float(item) for item in values if _is_number(item)]
        all_numeric = len(numeric_values) == len(values) and len(numeric_values) > 0
        if all_numeric:
            low = min(numeric_values)
            high = max(numeric_values)
            span = high - low
            tolerance = _default_tolerance(numeric_values, code, section_attrs, settings)
            if tolerance > 0:
                ratio = span / tolerance
            else:
                ratio = 0.0 if span == 0 else float("inf")
            ok = ratio <= 1.0 + 1e-9
            attributes_result[code] = {
                "categorical": False,
                "min": low,
                "max": high,
                "range": span,
                "tolerance": tolerance,
                "ratio": ratio,
                "ok": ok,
            }
            if not ok:
                reasons.append(
                    f"Атрибут «{code}»: размах {span:g} превышает допуск {tolerance:g} "
                    f"(отношение {ratio:.3f})"
                )
        else:
            distinct = list(dict.fromkeys(_hash_value(item) for item in values))
            constant = len(distinct) <= 1
            attributes_result[code] = {
                "categorical": True,
                "categorical_constant": constant,
                "value": values[0] if values else None,
                "distinct_count": len(distinct),
                "ok": constant,
            }
            if not constant:
                reasons.append(f"Категориальный атрибут «{code}» изменяется внутри участка")

    return {
        "homogeneous": len(reasons) == 0,
        "attributes": attributes_result,
        "reasons": reasons,
    }


def _feature_value(section: Any, code: str) -> float:
    attributes = _field(section, "attributes", {}) or {}
    if not isinstance(attributes, dict):
        return 0.0
    value = attributes.get(code)
    if _is_number(value):
        return float(value)
    if isinstance(value, dict):
        for key in ("value", "mean", "categorical_constant"):
            candidate = value.get(key)
            if _is_number(candidate):
                return float(candidate)
        low = _as_float(value.get("min"))
        high = _as_float(value.get("max"))
        if low is not None and high is not None:
            return (low + high) / 2.0
    return 0.0


def _section_type(section: Any) -> str:
    attributes = _field(section, "attributes", {}) or {}
    if not isinstance(attributes, dict):
        return ""
    for key in ("type", "section_type", "вид", "тип"):
        if key not in attributes:
            continue
        value = attributes.get(key)
        if isinstance(value, str):
            return value.strip()
        if isinstance(value, dict):
            for inner in ("value", "categorical_constant", "constant", "name"):
                candidate = value.get(inner)
                if isinstance(candidate, str) and candidate.strip():
                    return candidate.strip()
        return str(value)
    return ""


def _normalize_weights(
    features: list[str], weights: Any
) -> tuple[dict[str, float], list[str]]:
    errors: list[str] = []
    if not features:
        return {}, ["Укажите хотя бы один признак для обобщения участков"]
    normalized_features: list[str] = []
    for item in features:
        code = clean_text(item)
        if not code:
            errors.append("Признак не может быть пустым")
        elif code not in normalized_features:
            normalized_features.append(code)
    if not normalized_features:
        return {}, errors
    result: dict[str, float] = {}
    if isinstance(weights, dict):
        for code in normalized_features:
            value = _as_float(weights.get(code))
            if value is None:
                errors.append(f"Не задан вес признака «{code}»")
                value = 0.0
            if value < 0:
                errors.append(f"Вес признака «{code}» не может быть отрицательным")
            result[code] = value
    elif isinstance(weights, list):
        for index, code in enumerate(normalized_features):
            raw = weights[index] if index < len(weights) else None
            value = _as_float(raw)
            if value is None:
                errors.append(f"Не задан вес признака «{code}»")
                value = 0.0
            if value < 0:
                errors.append(f"Вес признака «{code}» не может быть отрицательным")
            result[code] = value
    elif weights is None:
        errors.append("Задайте веса признаков")
    else:
        errors.append("Веса признаков должны быть объектом или массивом")
    total = sum(result.values())
    if not errors and abs(total - 1.0) > 1e-6:
        errors.append(f"Сумма весов признаков должна быть равна 1, сейчас {total:g}")
    return result, errors


def _distance_matrix(
    normalized: dict[str, list[float]],
    features: list[str],
    weights: dict[str, float],
    types: list[str],
    omega: float,
) -> list[list[float]]:
    count = len(types)
    matrix = [[0.0] * count for _ in range(count)]
    for i in range(count):
        for j in range(i + 1, count):
            distance = 0.0
            for code in features:
                distance += weights.get(code, 0.0) * abs(
                    normalized[code][i] - normalized[code][j]
                )
            if types[i] != types[j]:
                distance += omega
            matrix[i][j] = distance
            matrix[j][i] = distance
    return matrix


def _cluster_full_linkage(distance: list[list[float]], k: int) -> list[list[int]]:
    clusters: list[list[int]] = [[index] for index in range(len(distance))]
    while len(clusters) > k:
        best_pair: tuple[int, int] | None = None
        best_distance = math.inf
        for a in range(len(clusters)):
            for b in range(a + 1, len(clusters)):
                worst = max(
                    distance[i][j] for i in clusters[a] for j in clusters[b]
                )
                if worst < best_distance - 1e-12:
                    best_distance = worst
                    best_pair = (a, b)
        if best_pair is None:
            break
        a, b = best_pair
        clusters[a] = clusters[a] + clusters[b]
        del clusters[b]
    clusters.sort(key=min)
    return clusters


def _silhouettes(
    labels: list[int], distance: list[list[float]], k: int
) -> list[float]:
    count = len(labels)
    if k <= 1 or count <= 1:
        return [0.0] * count
    result: list[float] = []
    for i in range(count):
        own = [j for j in range(count) if j != i and labels[j] == labels[i]]
        if not own:
            result.append(0.0)
            continue
        a = sum(distance[i][j] for j in own) / len(own)
        other_means: list[float] = []
        for cluster in range(k):
            if cluster == labels[i]:
                continue
            members = [j for j in range(count) if labels[j] == cluster]
            if members:
                other_means.append(sum(distance[i][j] for j in members) / len(members))
        if not other_means:
            result.append(0.0)
            continue
        b = min(other_means)
        denominator = max(a, b)
        result.append((b - a) / denominator if denominator > 0 else 0.0)
    return result


def _cluster_labels(clusters: list[list[int]], count: int) -> list[int]:
    labels = [0] * count
    for cluster_index, members in enumerate(clusters):
        for member in members:
            labels[member] = cluster_index
    return labels


def _type_mixing(labels: list[int], types: list[str]) -> bool:
    by_cluster: dict[int, set[str]] = {}
    for index, label in enumerate(labels):
        by_cluster.setdefault(label, set()).add(types[index])
    return any(len(values) > 1 for values in by_cluster.values())


def _evaluate_k(
    distance: list[list[float]],
    types: list[str],
    k: int,
) -> dict[str, Any]:
    clusters = _cluster_full_linkage(distance, k)
    labels = _cluster_labels(clusters, len(types))
    silhouettes = _silhouettes(labels, distance, len(clusters))
    mean_silhouette = sum(silhouettes) / len(silhouettes) if silhouettes else 0.0
    return {
        "k": len(clusters),
        "labels": labels,
        "silhouettes": silhouettes,
        "mean_silhouette": mean_silhouette,
        "type_mixing": _type_mixing(labels, types),
    }


def silhouette_grouping(
    sections: list[Any],
    features: list[str],
    weights: Any,
    k: int,
    omega: float = DEFAULT_OMEGA,
) -> dict[str, Any]:
    """Обобщает участки методом полной связи и оценивает разбиение по силуэту."""
    count = len(sections)
    if count == 0:
        raise Stage3Error(["Нет участков для обобщения"])
    normalized_weights, errors = _normalize_weights(list(features or []), weights)
    if errors:
        raise Stage3Error(errors)
    feature_codes = list(normalized_weights)
    if isinstance(k, bool) or not isinstance(k, int) or k < 1 or k > count:
        raise Stage3Error([f"Число групп k должно быть целым числом от 1 до {count}"])

    raw: dict[str, list[float]] = {}
    for code in feature_codes:
        raw[code] = [_feature_value(section, code) for section in sections]
    normalized: dict[str, list[float]] = {}
    for code in feature_codes:
        values = raw[code]
        low = min(values)
        high = max(values)
        if high > low:
            normalized[code] = [(value - low) / (high - low) for value in values]
        else:
            normalized[code] = [0.0 for _ in values]
    types = [_section_type(section) for section in sections]
    distance = _distance_matrix(normalized, feature_codes, normalized_weights, types, omega)

    candidates: list[dict[str, Any]] = []
    for candidate_k in range(2, count + 1):
        candidates.append(_evaluate_k(distance, types, candidate_k))
    if count == 1:
        candidates = []
    by_k = {item["k"]: item for item in candidates}
    silhouette_by_k = {str(item["k"]): round(item["mean_silhouette"], 6) for item in candidates}
    max_silhouette = max((item["mean_silhouette"] for item in candidates), default=0.0)
    stable_ks = [
        item["k"]
        for item in candidates
        if max_silhouette > 0
        and item["mean_silhouette"] >= STABILITY_THRESHOLD * max_silhouette - 1e-12
    ]
    if stable_ks:
        stability_range = [min(stable_ks), max(stable_ks)]
        stability_interval = (
            f"{stability_range[0]}–{stability_range[1]}"
            if stability_range[0] != stability_range[1]
            else str(stability_range[0])
        )
    else:
        stability_range = []
        stability_interval = ""

    chosen = by_k.get(k)
    if chosen is None:
        clusters = _cluster_full_linkage(distance, k)
        labels = _cluster_labels(clusters, count)
        silhouettes = _silhouettes(labels, distance, k)
        chosen = {
            "k": k,
            "labels": labels,
            "silhouettes": silhouettes,
            "mean_silhouette": sum(silhouettes) / len(silhouettes) if silhouettes else 0.0,
            "type_mixing": _type_mixing(labels, types),
        }

    variants = [
        {
            "k": item["k"],
            "mean_silhouette": round(item["mean_silhouette"], 6),
            "type_mixing": item["type_mixing"],
            "stability_interval": stability_interval,
        }
        for item in candidates
    ]
    details = {
        "objects": [
            {
                "index": index,
                "code": clean_text(_field(section, "code")),
                "type": types[index],
                "cluster": chosen["labels"][index],
                "silhouette": round(chosen["silhouettes"][index], 6),
            }
            for index, section in enumerate(sections)
        ],
        "section_codes": [clean_text(_field(section, "code")) for section in sections],
        "features": feature_codes,
        "weights": normalized_weights,
        "omega": omega,
        "silhouette_by_k": silhouette_by_k,
        "stability_range": stability_range,
        "max_mean_silhouette": round(max_silhouette, 6),
    }
    return {
        "k": chosen["k"],
        "labels": chosen["labels"],
        "mean_silhouette": round(chosen["mean_silhouette"], 6),
        "type_mixing": chosen["type_mixing"],
        "stability_interval": stability_interval,
        "stability_range": stability_range,
        "variants": variants,
        "details": details,
    }


def _matches_type(value: str, allowed: list[Any]) -> bool:
    normalized = clean_text(value).casefold()
    options = [clean_text(item).casefold() for item in allowed or [] if clean_text(item)]
    if not normalized:
        return not options
    return normalized in options


def _attribute_fits_phase(value: Any, low: float | None, high: float | None) -> bool:
    if low is None or high is None:
        return True
    if _is_number(value):
        return low - 1e-9 <= float(value) <= high + 1e-9
    if isinstance(value, dict):
        scalar = None
        for key in ("value", "mean"):
            scalar = _as_float(value.get(key))
            if scalar is not None:
                break
        if scalar is not None:
            return low - 1e-9 <= scalar <= high + 1e-9
        elem_low = _as_float(value.get("min"))
        elem_high = _as_float(value.get("max"))
        if elem_low is not None and elem_high is not None:
            return elem_low <= high + 1e-9 and elem_high >= low - 1e-9
    return True


def _element_matches_phase(
    element_attributes: dict[str, Any],
    phase_ranges: dict[str, tuple[float, float]],
) -> bool:
    for code, value in element_attributes.items():
        if code in ("type", "section_type"):
            continue
        if code not in phase_ranges:
            continue
        low, high = phase_ranges[code]
        if not _attribute_fits_phase(value, low, high):
            return False
    return True


def _resolve_decision(status: str) -> tuple[str, str]:
    if status == "covered":
        return "none", COVERAGE_DECISION_LABELS["none"]
    if status == "not_covered":
        return "new_phase", COVERAGE_DECISION_LABELS["new_phase"]
    return "priority", COVERAGE_DECISION_LABELS["priority"]


def coverage_check(db: Session, project: Project) -> dict[str, Any]:
    """Проверяет, что каждый элемент графа попадает ровно в одну фазу своего типа."""
    phases = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == project.id)
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
    )
    phase_data: list[dict[str, Any]] = []
    for phase in phases:
        ranges: dict[str, tuple[float, float]] = {}
        for item in phase_parameter_ranges(phase):
            low = item.get("calculated_min")
            high = item.get("calculated_max")
            if low is not None and high is not None:
                ranges[item["parameter_code"]] = (float(low), float(high))
        phase_data.append(
            {
                "phase": phase,
                "ranges": ranges,
                "section_types": list(phase.allowed_section_types or []),
                "node_types": list(phase.allowed_node_types or []),
            }
        )

    elements: list[dict[str, Any]] = []
    nodes = (
        db.query(RouteGraphNode)
        .filter(RouteGraphNode.project_id == project.id)
        .order_by(RouteGraphNode.code, RouteGraphNode.id)
        .all()
    )
    for node in nodes:
        matched: list[str] = []
        attributes = node.attributes if isinstance(node.attributes, dict) else {}
        for data in phase_data:
            phase = data["phase"]
            if not _matches_type(node.node_type, data["node_types"]):
                continue
            if _element_matches_phase(attributes, data["ranges"]):
                matched.append(phase.code)
        status = _classify_coverage(len(matched))
        decision, decision_label = _resolve_decision(status)
        elements.append(
            {
                "element_id": node.id,
                "element_code": node.code,
                "element_kind": "node",
                "kind": node.kind,
                "type_value": node.node_type,
                "name": node.name,
                "phases": matched,
                "phases_count": len(matched),
                "status": status,
                "status_label": COVERAGE_STATUS_LABELS[status],
                "decision": decision,
                "decision_label": decision_label,
            }
        )

    edges = (
        db.query(RouteGraphEdge)
        .filter(RouteGraphEdge.project_id == project.id)
        .order_by(RouteGraphEdge.code, RouteGraphEdge.id)
        .all()
    )
    for edge in edges:
        matched = []
        attributes = edge.attributes if isinstance(edge.attributes, dict) else {}
        for data in phase_data:
            phase = data["phase"]
            if not _matches_type(edge.edge_type, data["section_types"]):
                continue
            if _element_matches_phase(attributes, data["ranges"]):
                matched.append(phase.code)
        status = _classify_coverage(len(matched))
        decision, decision_label = _resolve_decision(status)
        elements.append(
            {
                "element_id": edge.id,
                "element_code": edge.code,
                "element_kind": "edge",
                "kind": "section",
                "type_value": edge.edge_type,
                "name": edge.code,
                "phases": matched,
                "phases_count": len(matched),
                "status": status,
                "status_label": COVERAGE_STATUS_LABELS[status],
                "decision": decision,
                "decision_label": decision_label,
            }
        )

    covered = sum(1 for item in elements if item["status"] == "covered")
    not_covered = sum(1 for item in elements if item["status"] == "not_covered")
    ambiguous = sum(1 for item in elements if item["status"] == "ambiguous")
    return {
        "elements": elements,
        "total": len(elements),
        "covered": covered,
        "not_covered": not_covered,
        "ambiguous": ambiguous,
    }


def _classify_coverage(number: int) -> str:
    if number == 1:
        return "covered"
    if number == 0:
        return "not_covered"
    return "ambiguous"


def exposure_to_dict(record: OperationExposure) -> dict[str, Any]:
    exposure = record.exposure
    if exposure is None:
        exposure = round(float(record.time_share or 0.0) * float(record.repeatability or 0.0), 6)
    return {
        "id": record.id,
        "project_id": record.project_id,
        "phase_code": record.phase_code,
        "path_share": record.path_share,
        "time_share": record.time_share,
        "condition_text": record.condition_text,
        "repeatability": record.repeatability,
        "exposure": exposure,
        "joint_series": record.joint_series,
        "source_period": record.source_period,
        "uncertainty": record.uncertainty,
        "notes": record.notes,
    }


def exposure_check(db: Session, project: Project) -> dict[str, Any]:
    """Проверяет суммы долей экспозиции по пути и времени и считает экспозиции."""
    records = (
        db.query(OperationExposure)
        .filter(OperationExposure.project_id == project.id)
        .order_by(OperationExposure.id)
        .all()
    )
    items = [exposure_to_dict(record) for record in records]
    path_sum = round(sum(float(item["path_share"] or 0.0) for item in items), 6)
    time_sum = round(sum(float(item["time_share"] or 0.0) for item in items), 6)
    path_ok = abs(path_sum - 1.0) <= EXPOSURE_TOLERANCE + 1e-9
    time_ok = abs(time_sum - 1.0) <= EXPOSURE_TOLERANCE + 1e-9
    warnings: list[str] = []
    if not items:
        warnings.append("Записи экспозиции условий отсутствуют")
    if not path_ok:
        warnings.append(
            f"Сумма долей пути равна {path_sum:.3f} и отличается от 1 более чем на {EXPOSURE_TOLERANCE:g}"
        )
    if not time_ok:
        warnings.append(
            f"Сумма долей времени равна {time_sum:.3f} и отличается от 1 более чем на {EXPOSURE_TOLERANCE:g}"
        )
    return {
        "records": items,
        "count": len(items),
        "path_share_sum": path_sum,
        "time_share_sum": time_sum,
        "path_ok": path_ok,
        "time_ok": time_ok,
        "ok": path_ok and time_ok,
        "tolerance": EXPOSURE_TOLERANCE,
        "warnings": warnings,
    }


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict[str, Any]:
    return {
        "code": code,
        "title": title,
        "passed": len(problems) == 0,
        "message": success if not problems else ". ".join(problems),
    }


def _normalized(value: str) -> str:
    return " ".join(value.casefold().split())


def _exclusion_texts(db: Session, project_id: int) -> list[str]:
    gaps = (
        db.query(NormativeGap).filter(NormativeGap.project_id == project_id).all()
    )
    texts: list[str] = []
    for gap in gaps:
        for item in gap.tod_exclusions or []:
            if isinstance(item, str):
                text = clean_text(item)
            elif isinstance(item, dict):
                text = clean_text(
                    item.get("text")
                    or item.get("condition")
                    or item.get("description")
                    or item.get("name")
                )
            else:
                text = ""
            if text:
                texts.append(text)
    return texts


def _tod_range_texts(condition_ranges: list[Any]) -> list[str]:
    texts: list[str] = []
    for item in condition_ranges or []:
        if isinstance(item, str):
            texts.append(clean_text(item))
        elif isinstance(item, dict):
            texts.append(
                clean_text(
                    item.get("text")
                    or item.get("condition")
                    or item.get("name")
                    or item.get("parameter_code")
                )
            )
            if item.get("excluded") is True:
                texts.append("__excluded__")
    return [text for text in texts if text]


def _hierarchy_problems(nodes: list[PhaseHierarchyNode]) -> list[str]:
    problems: list[str] = []
    codes: dict[str, int] = {}
    for node in nodes:
        code = clean_text(node.code)
        if code:
            codes[code] = codes.get(code, 0) + 1
    duplicates = sorted(code for code, count in codes.items() if count > 1)
    if duplicates:
        problems.append("Повторяющиеся коды элементов иерархии: " + ", ".join(duplicates))
    for node in nodes:
        if (
            node.interval_start is not None
            and node.interval_end is not None
            and node.interval_start >= node.interval_end
        ):
            problems.append(
                f"{node.code or node.name}: начало интервала должно быть меньше конца"
            )
    by_parent: dict[int | None, list[PhaseHierarchyNode]] = {}
    for node in nodes:
        by_parent.setdefault(node.parent_id, []).append(node)
    eps = 1e-9
    for parent in nodes:
        children = by_parent.get(parent.id, [])
        if not children:
            continue
        if parent.interval_start is None or parent.interval_end is None:
            continue
        if any(
            child.interval_start is None or child.interval_end is None
            for child in children
        ):
            problems.append(
                f"Потомки элемента {parent.code or parent.name} не имеют интервалов"
            )
            continue
        ordered = sorted(children, key=lambda child: (child.interval_start, child.interval_end))
        if ordered[0].interval_start > parent.interval_start + eps:
            problems.append(
                f"Пропуск в начале интервала элемента {parent.code or parent.name}"
            )
        for previous, current in zip(ordered, ordered[1:], strict=False):
            if current.interval_start < previous.interval_end - eps:
                problems.append(
                    f"Наложение интервалов потомков элемента {parent.code or parent.name}: "
                    f"{previous.code or previous.name} и {current.code or current.name}"
                )
            elif current.interval_start > previous.interval_end + eps:
                problems.append(
                    f"Пропуск между потомками элемента {parent.code or parent.name}: "
                    f"{previous.code or previous.name} и {current.code or current.name}"
                )
        if ordered[-1].interval_end < parent.interval_end - eps:
            problems.append(
                f"Пропуск в конце интервала элемента {parent.code or parent.name}"
            )
    return problems


def _coverage_section_problems(
    sections: list[RouteSection], cells: list[RouteProfileCell], factors: list[str]
) -> list[str]:
    problems: list[str] = []
    for factor in factors:
        cell_numbers = sorted(
            {
                cell.cell_number
                for cell in cells
                if (clean_text(cell.factor) or DEFAULT_FACTOR) == factor
            }
        )
        factor_sections = [
            section
            for section in sections
            if (clean_text(section.design_factor) or DEFAULT_FACTOR) == factor
        ]
        if not factor_sections:
            problems.append(f"Для фактора «{factor}» нет участков")
            continue
        covered: list[int] = []
        for section in factor_sections:
            if section.first_cell > section.last_cell:
                problems.append(
                    f"{section.code}: первая ячейка больше последней"
                )
                continue
            covered.extend(range(section.first_cell, section.last_cell + 1))
        duplicates = sorted({number for number in covered if covered.count(number) > 1})
        if duplicates:
            problems.append(
                f"Фактор «{factor}»: перекрытие участков в ячейках "
                + ", ".join(str(number) for number in duplicates)
            )
        uncovered = sorted(set(cell_numbers) - set(covered))
        if uncovered:
            problems.append(
                f"Фактор «{factor}»: не покрыты ячейки "
                + ", ".join(str(number) for number in uncovered)
            )
        extra = sorted(set(covered) - set(cell_numbers))
        if extra:
            problems.append(
                f"Фактор «{factor}»: участки ссылаются на отсутствующие ячейки "
                + ", ".join(str(number) for number in extra)
            )
    return problems


def evaluate_stage3(db: Session, project: Project) -> list[dict[str, Any]]:
    """Проверяет критерии завершения К1–К9 этапа 3."""
    project_id = project.id
    settings = project_settings(db, project)
    k_max = int(_as_float(settings.get("k_max"), DEFAULT_K_MAX) or DEFAULT_K_MAX)

    tod = (
        db.query(TodDescription).filter(TodDescription.project_id == project_id).first()
    )
    stages = (
        db.query(OperationStage)
        .filter(OperationStage.project_id == project_id)
        .order_by(OperationStage.stage_order, OperationStage.id)
        .all()
    )
    hierarchy = (
        db.query(PhaseHierarchyNode)
        .filter(PhaseHierarchyNode.project_id == project_id)
        .order_by(PhaseHierarchyNode.sort_order, PhaseHierarchyNode.id)
        .all()
    )
    cells = (
        db.query(RouteProfileCell)
        .filter(RouteProfileCell.project_id == project_id)
        .order_by(RouteProfileCell.cell_number, RouteProfileCell.id)
        .all()
    )
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project_id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    nodes = (
        db.query(RouteGraphNode)
        .filter(RouteGraphNode.project_id == project_id)
        .order_by(RouteGraphNode.code, RouteGraphNode.id)
        .all()
    )
    edges = (
        db.query(RouteGraphEdge)
        .filter(RouteGraphEdge.project_id == project_id)
        .order_by(RouteGraphEdge.code, RouteGraphEdge.id)
        .all()
    )
    groupings = (
        db.query(SectionGrouping)
        .filter(SectionGrouping.project_id == project_id)
        .order_by(SectionGrouping.id)
        .all()
    )
    phases = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == project_id)
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
    )
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "3",
        )
        .order_by(StageExpertReview.id)
        .all()
    )

    # К1. Формализованная ЦОЭ и согласование с ЦОЭ′ этапа 2.
    problems_k1: list[str] = []
    if tod is None:
        problems_k1.append("Описание ЦОЭ не заполнено (форма 3.1)")
    else:
        if not clean_text(tod.purpose):
            problems_k1.append("В описании ЦОЭ не заполнено назначение")
        if not clean_text(tod.area):
            problems_k1.append("В описании ЦОЭ не заполнен район эксплуатации")
        if not (tod.condition_ranges or []):
            problems_k1.append("В описании ЦОЭ не заданы диапазоны условий")
        exclusions = _exclusion_texts(db, project_id)
        tod_texts = _tod_range_texts(tod.condition_ranges or [])
        if "__excluded__" in tod_texts:
            problems_k1.append("В ЦОЭ включено условие, помеченное как исключённое")
        if exclusions:
            if not clean_text(tod.tod_prime_notes):
                problems_k1.append("Не зафиксировано согласование ЦОЭ с ЦОЭ′ этапа 2")
            normalized_tod = [_normalized(text) for text in tod_texts if text != "__excluded__"]
            for exclusion in exclusions:
                needle = _normalized(exclusion)
                if not needle:
                    continue
                for text in normalized_tod:
                    if text and (needle in text or text in needle):
                        problems_k1.append(
                            f"ЦОЭ содержит условие, исключённое на этапе 2: «{exclusion}»"
                        )
                        break
        if not stages:
            problems_k1.append("Не определены стадии эксплуатации (форма 3.2)")

    # К2. Иерархия без пропусков и наложений, вспомогательные и нештатные фазы.
    problems_k2: list[str] = []
    if not hierarchy:
        problems_k2.append("Иерархия стадий, этапов и фаз не заполнена (форма 3.3)")
    else:
        problems_k2.extend(_hierarchy_problems(hierarchy))
        phase_nodes = [node for node in hierarchy if node.level == "phase"]
        if not phase_nodes:
            problems_k2.append("В иерархии нет элементов уровня фазы")
        if not any(node.phase_kind == "auxiliary" for node in hierarchy):
            problems_k2.append("В иерархию не включены вспомогательные фазы")
        if not any(node.phase_kind == "emergency" for node in hierarchy):
            problems_k2.append("В иерархию не включены нештатные фазы")

    # К3. Профиль, участки и граф для всех расчётных факторов.
    problems_k3: list[str] = []
    factors = sorted({(clean_text(cell.factor) or DEFAULT_FACTOR) for cell in cells})
    if not cells:
        problems_k3.append("Профиль параметров вдоль маршрута не заполнен (форма 3.4)")
    if not sections:
        problems_k3.append("Однородные участки не заданы (форма 3.5)")
    elif factors:
        section_factors = {
            (clean_text(section.design_factor) or DEFAULT_FACTOR) for section in sections
        }
        missing = [factor for factor in factors if factor not in section_factors]
        if missing:
            problems_k3.append(
                "Участки не построены для расчётных факторов: " + ", ".join(missing)
            )
    if not nodes:
        problems_k3.append("Узлы графа не заданы (форма 3.6)")
    if not edges:
        problems_k3.append("Рёбра графа не заданы (форма 3.6)")
    elif factors:
        edge_factors = {
            (clean_text(edge.design_factor) or DEFAULT_FACTOR) for edge in edges
        }
        missing = [factor for factor in factors if factor not in edge_factors]
        if missing:
            problems_k3.append(
                "Граф не построен для расчётных факторов: " + ", ".join(missing)
            )

    # К4. Маршрут покрыт однородными участками, K ≤ K_max.
    problems_k4: list[str] = []
    if not sections:
        problems_k4.append("Однородные участки не заданы (форма 3.5)")
    else:
        not_homogeneous = [section.code for section in sections if not section.homogeneous]
        if not_homogeneous:
            problems_k4.append(
                "Участки не прошли проверку однородности: " + ", ".join(not_homogeneous)
            )
        problems_k4.extend(_coverage_section_problems(sections, cells, factors))
        if len(sections) > k_max:
            problems_k4.append(
                f"Число участков K = {len(sections)} превышает K_max = {k_max}"
            )

    # К5. Максимальный средний силуэт, интервал устойчивости, отсутствие смешения типов.
    problems_k5: list[str] = []
    if not groupings:
        problems_k5.append("Обобщение участков не выполнено (форма 3.7)")
    else:
        selected = [grouping for grouping in groupings if grouping.selected]
        if len(selected) == 0:
            problems_k5.append("Не выбран вариант обобщения участков")
        elif len(selected) > 1:
            problems_k5.append("Выбрано более одного варианта обобщения участков")
        else:
            chosen = selected[0]
            max_mean = max(float(grouping.mean_silhouette or 0.0) for grouping in groupings)
            if float(chosen.mean_silhouette or 0.0) < max_mean - 1e-6:
                problems_k5.append(
                    f"Выбранный вариант имеет средний силуэт {chosen.mean_silhouette:.3f}, "
                    f"что меньше максимального {max_mean:.3f}"
                )
            if chosen.type_mixing:
                problems_k5.append("В выбранном варианте смешаны типы участков")
            if not clean_text(chosen.stability_interval):
                problems_k5.append("Не определён интервал устойчивости разбиения")

    # К6. Покрытие и однозначность, у каждой фазы есть параметры.
    problems_k6: list[str] = []
    coverage = coverage_check(db, project)
    if not phases:
        problems_k6.append("Фазы с параметрами не заданы (форма 3.8)")
    for phase in phases:
        if not (phase.parameter_ranges or []):
            problems_k6.append(f"У фазы {phase.code} не заданы параметры")
    if coverage["total"] == 0:
        problems_k6.append("Граф маршрута не содержит элементов для проверки покрытия")
    for element in coverage["elements"]:
        if element["status"] == "not_covered":
            problems_k6.append(
                f"Элемент графа {element['element_code']} не покрыт ни одной фазой"
            )
        elif element["status"] == "ambiguous":
            problems_k6.append(
                f"Элемент графа {element['element_code']} попадает в несколько фаз: "
                + ", ".join(element["phases"])
            )

    # К7. Экспертная проверка полноты, все замечания закрыты.
    problems_k7: list[str] = []
    if not reviews:
        problems_k7.append("Экспертная проверка полноты не проведена (форма 3.10)")
    else:
        experts = {clean_text(review.expert) for review in reviews if clean_text(review.expert)}
        if len(experts) < MIN_EXPERTS:
            problems_k7.append(
                f"Недостаточно независимых экспертов: {len(experts)} из {MIN_EXPERTS}"
            )
        open_reviews = [review for review in reviews if review.status != "closed"]
        if open_reviews:
            problems_k7.append(
                "Открытые замечания экспертов: "
                + "; ".join(
                    f"{review.expert or 'эксперт'}: {review.remark[:80]}"
                    for review in open_reviews
                )
            )

    # К8. Экспозиция условий.
    problems_k8: list[str] = []
    exposure = exposure_check(db, project)
    if exposure["count"] == 0:
        problems_k8.append("Записи экспозиции условий не заполнены (форма 3.11)")
    else:
        if not exposure["path_ok"]:
            problems_k8.append(
                f"Сумма долей пути равна {exposure['path_share_sum']:.3f} и должна быть равна 1"
            )
        if not exposure["time_ok"]:
            problems_k8.append(
                f"Сумма долей времени равна {exposure['time_share_sum']:.3f} и должна быть равна 1"
            )
        for record in exposure["records"]:
            if not clean_text(record["source_period"]):
                problems_k8.append(
                    f"Не указан источник и период наблюдений для фазы {record['phase_code']}"
                )
        classification = active_classification(db, project_id)
        if classification is not None:
            hazardous = (
                db.query(HazardousCondition)
                .filter(HazardousCondition.classification_id == classification.id)
                .all()
            )
            condition_texts = [
                _normalized(
                    " ".join(
                        [
                            clean_text(record["condition_text"]),
                            clean_text(record["notes"]),
                        ]
                    )
                )
                for record in exposure["records"]
            ]
            for condition in hazardous:
                needle = _normalized(clean_text(condition.constraint_text))
                if needle and not any(needle in text for text in condition_texts):
                    problems_k8.append(
                        f"Не оценена экспозиция опасного сочетания: «{condition.constraint_text}»"
                    )

    # К9. Концепция эксплуатации и версия 1.0.0.
    problems_k9: list[str] = []
    if tod is None:
        problems_k9.append("Концепция эксплуатации не заполнена")
    else:
        if not clean_text(tod.concept_general):
            problems_k9.append("Не заполнена общая часть концепции эксплуатации")
        if not clean_text(tod.concept_customer):
            problems_k9.append("Не заполнена заказная часть концепции эксплуатации")
        if not tod.concept_agreed:
            problems_k9.append("Концепция эксплуатации не согласована с заказчиком")

    return [
        _criterion(
            "К1",
            "ЦОЭ формализована и не содержит условий, исключённых на этапе 2",
            problems_k1,
            "ЦОЭ формализована, условий, исключённых на этапе 2, не содержит",
        ),
        _criterion(
            "К2",
            "Иерархия без пропусков и наложений, вспомогательные и нештатные фазы включены",
            problems_k2,
            "Иерархия без пропусков и наложений, вспомогательные и нештатные фазы включены",
        ),
        _criterion(
            "К3",
            "Профиль, однородные участки и граф построены для всех расчётных факторов",
            problems_k3,
            "Профиль, однородные участки и граф построены для факторов: "
            + (", ".join(factors) if factors else "основной"),
        ),
        _criterion(
            "К4",
            "Маршрут покрыт однородными участками, K ≤ K_max",
            problems_k4,
            f"Маршрут покрыт однородными участками: K = {len(sections)} ≤ K_max = {k_max}",
        ),
        _criterion(
            "К5",
            "Выбран максимальный средний силуэт, интервал устойчивости ненулевой, типы не смешаны",
            problems_k5,
            "Выбран максимальный средний силуэт, интервал устойчивости определён, типы участков не смешаны",
        ),
        _criterion(
            "К6",
            "Каждый элемент графа попадает ровно в одну фазу своего типа, у каждой фазы есть параметры",
            problems_k6,
            "Каждый элемент графа попадает ровно в одну фазу своего типа, у каждой фазы заданы параметры",
        ),
        _criterion(
            "К7",
            "Экспертных замечаний о пропущенных ситуациях нет",
            problems_k7,
            "Экспертных замечаний о пропущенных ситуациях нет, все замечания закрыты",
        ),
        _criterion(
            "К8",
            "Суммы долей экспозиции по пути и времени равны 1, опасные сочетания оценены, источники указаны",
            problems_k8,
            "Суммы долей экспозиции по пути и времени равны 1, опасные сочетания оценены, источники указаны",
        ),
        _criterion(
            "К9",
            "Концепция эксплуатации полна, разделена на общую и заказную части, согласована",
            problems_k9,
            "Концепция эксплуатации полна, разделена на общую и заказную части и согласована. Версия 1.0.0",
        ),
    ]


def tod_to_dict(tod: TodDescription | None, project_id: int) -> dict[str, Any]:
    if tod is None:
        return {
            "id": None,
            "project_id": project_id,
            "purpose": "",
            "transportations": "",
            "points": "",
            "schedule": "",
            "area": "",
            "season_period": "",
            "time_of_day": [],
            "condition_ranges": [],
            "tod_prime_notes": "",
            "concept_general": "",
            "concept_customer": "",
            "concept_agreed": False,
            "notes": "",
            "updated_at": None,
        }
    return {
        "id": tod.id,
        "project_id": tod.project_id,
        "purpose": tod.purpose,
        "transportations": tod.transportations,
        "points": tod.points,
        "schedule": tod.schedule,
        "area": tod.area,
        "season_period": tod.season_period,
        "time_of_day": list(tod.time_of_day or []),
        "condition_ranges": list(tod.condition_ranges or []),
        "tod_prime_notes": tod.tod_prime_notes,
        "concept_general": tod.concept_general,
        "concept_customer": tod.concept_customer,
        "concept_agreed": tod.concept_agreed,
        "notes": tod.notes,
        "updated_at": _iso(tod.updated_at),
    }


def operation_stage_to_dict(stage: OperationStage) -> dict[str, Any]:
    return {
        "id": stage.id,
        "project_id": stage.project_id,
        "code": stage.code,
        "name": stage.name,
        "stage_order": stage.stage_order,
        "functions": list(stage.functions or []),
        "notes": stage.notes,
    }


def hierarchy_to_dict(node: PhaseHierarchyNode) -> dict[str, Any]:
    return {
        "id": node.id,
        "project_id": node.project_id,
        "code": node.code,
        "level": node.level,
        "level_label": HIERARCHY_LEVEL_LABELS.get(node.level, node.level),
        "parent_id": node.parent_id,
        "name": node.name,
        "interval_start": node.interval_start,
        "interval_end": node.interval_end,
        "interval_unit": node.interval_unit,
        "tasks": node.tasks,
        "phase_kind": node.phase_kind,
        "phase_kind_label": PHASE_KIND_LABELS.get(node.phase_kind, node.phase_kind),
        "planning_level": node.planning_level,
        "planning_level_label": PLANNING_LEVEL_LABELS.get(
            node.planning_level, node.planning_level
        ),
        "managed_constraints": node.managed_constraints,
        "unmanaged_constraints": node.unmanaged_constraints,
        "sort_order": node.sort_order,
    }


def cell_to_dict(cell: RouteProfileCell) -> dict[str, Any]:
    return {
        "id": cell.id,
        "project_id": cell.project_id,
        "cell_number": cell.cell_number,
        "start_pos": cell.start_pos,
        "end_pos": cell.end_pos,
        "factor": cell.factor,
        "attribute_code": cell.attribute_code,
        "reference_value": cell.reference_value,
        "transfer_coefficient": cell.transfer_coefficient,
        "design_value": cell.design_value,
        "mandatory_point": cell.mandatory_point,
        "source": cell.source,
        "source_date": _iso(cell.source_date),
        "interpolation": cell.interpolation,
    }


def section_to_dict(section: RouteSection) -> dict[str, Any]:
    return {
        "id": section.id,
        "project_id": section.project_id,
        "code": section.code,
        "section_order": section.section_order,
        "first_cell": section.first_cell,
        "last_cell": section.last_cell,
        "length": section.length,
        "attributes": section.attributes or {},
        "mandatory_boundary_points": section.mandatory_boundary_points,
        "design_factor": section.design_factor,
        "homogeneous": section.homogeneous,
        "notes": section.notes,
        "updated_at": _iso(section.updated_at),
    }


def node_to_dict(node: RouteGraphNode) -> dict[str, Any]:
    return {
        "id": node.id,
        "project_id": node.project_id,
        "code": node.code,
        "kind": node.kind,
        "kind_label": NODE_KIND_LABELS.get(node.kind, node.kind),
        "node_type": node.node_type,
        "name": node.name,
        "attributes": node.attributes or {},
        "obstacle_basis": node.obstacle_basis,
        "source": node.source,
        "source_date": _iso(node.source_date),
    }


def edge_to_dict(edge: RouteGraphEdge) -> dict[str, Any]:
    return {
        "id": edge.id,
        "project_id": edge.project_id,
        "code": edge.code,
        "from_node_id": edge.from_node_id,
        "to_node_id": edge.to_node_id,
        "section_id": edge.section_id,
        "edge_type": edge.edge_type,
        "attributes": edge.attributes or {},
        "design_factor": edge.design_factor,
        "length": edge.length,
    }


def grouping_to_dict(grouping: SectionGrouping) -> dict[str, Any]:
    return {
        "id": grouping.id,
        "project_id": grouping.project_id,
        "k": grouping.k,
        "labels": list(grouping.labels or []),
        "mean_silhouette": grouping.mean_silhouette,
        "type_mixing": grouping.type_mixing,
        "stability_interval": grouping.stability_interval,
        "selected": grouping.selected,
        "details": grouping.details or {},
        "created_at": _iso(grouping.created_at),
    }


def phase_to_dict(phase: TripPhase) -> dict[str, Any]:
    return {
        "id": phase.id,
        "project_id": phase.project_id,
        "code": phase.code,
        "name": phase.name,
        "phase_order": phase.phase_order,
        "is_new_attribute": phase.is_new_attribute,
        "tasks": phase.tasks,
        "allowed_section_types": list(phase.allowed_section_types or []),
        "allowed_node_types": list(phase.allowed_node_types or []),
        "parameter_ranges": list(phase.parameter_ranges or []),
        "parameter_ranges_calculated": phase_parameter_ranges(phase),
        "modifiers": list(phase.modifiers or []),
        "normative_conditions": list(phase.normative_conditions or []),
        "source_group": phase.source_group,
        "notes": phase.notes,
        "updated_at": _iso(phase.updated_at),
    }


def review_to_dict(review: StageExpertReview) -> dict[str, Any]:
    return {
        "id": review.id,
        "project_id": review.project_id,
        "stage": review.stage,
        "expert": review.expert,
        "remark": review.remark,
        "remark_type": review.remark_type,
        "remark_type_label": REVIEW_TYPE_LABELS.get(review.remark_type, review.remark_type),
        "action": review.action,
        "return_step": review.return_step,
        "status": review.status,
        "status_label": REVIEW_STATUS_LABELS.get(review.status, review.status),
        "created_at": _iso(review.created_at),
        "closed_at": _iso(review.closed_at),
    }


def stage3_snapshot(db: Session, project: Project) -> dict[str, Any]:
    project_id = project.id
    tod = db.query(TodDescription).filter(TodDescription.project_id == project_id).first()
    stages = (
        db.query(OperationStage)
        .filter(OperationStage.project_id == project_id)
        .order_by(OperationStage.stage_order, OperationStage.id)
        .all()
    )
    hierarchy = (
        db.query(PhaseHierarchyNode)
        .filter(PhaseHierarchyNode.project_id == project_id)
        .order_by(PhaseHierarchyNode.sort_order, PhaseHierarchyNode.id)
        .all()
    )
    cells = (
        db.query(RouteProfileCell)
        .filter(RouteProfileCell.project_id == project_id)
        .order_by(RouteProfileCell.factor, RouteProfileCell.cell_number, RouteProfileCell.id)
        .all()
    )
    sections = (
        db.query(RouteSection)
        .filter(RouteSection.project_id == project_id)
        .order_by(RouteSection.section_order, RouteSection.first_cell, RouteSection.id)
        .all()
    )
    nodes = (
        db.query(RouteGraphNode)
        .filter(RouteGraphNode.project_id == project_id)
        .order_by(RouteGraphNode.code, RouteGraphNode.id)
        .all()
    )
    edges = (
        db.query(RouteGraphEdge)
        .filter(RouteGraphEdge.project_id == project_id)
        .order_by(RouteGraphEdge.code, RouteGraphEdge.id)
        .all()
    )
    groupings = (
        db.query(SectionGrouping)
        .filter(SectionGrouping.project_id == project_id)
        .order_by(SectionGrouping.id)
        .all()
    )
    phases = (
        db.query(TripPhase)
        .filter(TripPhase.project_id == project_id)
        .order_by(TripPhase.phase_order, TripPhase.code, TripPhase.id)
        .all()
    )
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "3",
        )
        .order_by(StageExpertReview.id)
        .all()
    )
    return {
        "tod": tod_to_dict(tod, project_id),
        "operation_stages": [operation_stage_to_dict(item) for item in stages],
        "hierarchy": [hierarchy_to_dict(item) for item in hierarchy],
        "route_profile": [cell_to_dict(item) for item in cells],
        "sections": [section_to_dict(item) for item in sections],
        "route_nodes": [node_to_dict(item) for item in nodes],
        "route_edges": [edge_to_dict(item) for item in edges],
        "section_groupings": [grouping_to_dict(item) for item in groupings],
        "phases": [phase_to_dict(item) for item in phases],
        "expert_reviews": [review_to_dict(item) for item in reviews],
        "exposure": exposure_check(db, project),
        "coverage": coverage_check(db, project),
    }


def _progress_payload(progress: StageProgress | None, status: str) -> dict[str, Any]:
    version = None
    if progress is not None and progress.status == "approved":
        if isinstance(progress.criteria, dict) and progress.criteria.get("version"):
            version = progress.criteria["version"]
        else:
            version = "1.0.0"
    return {
        "stage": "3",
        "status": status,
        "version": version,
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "approved_at": _iso(progress.approved_at) if progress is not None else None,
        "updated_at": _iso(progress.updated_at) if progress is not None else None,
    }


def _stored_criteria(progress: StageProgress | None) -> list[dict] | None:
    if progress is None:
        return None
    criteria = progress.criteria
    if isinstance(criteria, dict) and isinstance(criteria.get("criteria"), list):
        return criteria["criteria"]
    if isinstance(criteria, list):
        return criteria
    return None


def approve_stage3(db: Session, project: Project, user: User) -> StageProgress:
    """Утверждает результаты этапа 3 версии 1.0.0 при выполнении критериев К1–К9."""
    criteria = evaluate_stage3(db, project)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage3Error([f"Не выполнены критерии этапа 3. {details}"])
    snapshot = stage3_snapshot(db, project)
    stored_criteria = []
    for item in criteria:
        if item["code"] == "К9":
            stored_criteria.append(
                {
                    **item,
                    "message": "Концепция эксплуатации полна и согласована. Версия 1.0.0 утверждена",
                }
            )
        else:
            stored_criteria.append(item)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "3")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="3")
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


def stage3_summary(db: Session, project: Project) -> dict[str, Any]:
    """Сводка готовности этапа 3: метрики, покрытие, экспозиция и критерии."""
    project_id = project.id
    settings = project_settings(db, project)
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project_id, StageProgress.stage == "3")
        .first()
    )
    approved = progress is not None and progress.status == "approved"
    criteria = _stored_criteria(progress) if approved else None
    if criteria is None:
        criteria = evaluate_stage3(db, project)

    tod = db.query(TodDescription).filter(TodDescription.project_id == project_id).first()
    stages_count = (
        db.query(func.count(OperationStage.id))
        .filter(OperationStage.project_id == project_id)
        .scalar()
        or 0
    )
    hierarchy_count = (
        db.query(func.count(PhaseHierarchyNode.id))
        .filter(PhaseHierarchyNode.project_id == project_id)
        .scalar()
        or 0
    )
    cells = db.query(RouteProfileCell).filter(RouteProfileCell.project_id == project_id).all()
    sections = db.query(RouteSection).filter(RouteSection.project_id == project_id).all()
    nodes_count = (
        db.query(func.count(RouteGraphNode.id))
        .filter(RouteGraphNode.project_id == project_id)
        .scalar()
        or 0
    )
    edges_count = (
        db.query(func.count(RouteGraphEdge.id))
        .filter(RouteGraphEdge.project_id == project_id)
        .scalar()
        or 0
    )
    groupings = (
        db.query(SectionGrouping)
        .filter(SectionGrouping.project_id == project_id)
        .order_by(SectionGrouping.id)
        .all()
    )
    phases_count = (
        db.query(func.count(TripPhase.id))
        .filter(TripPhase.project_id == project_id)
        .scalar()
        or 0
    )
    exposure = exposure_check(db, project)
    coverage = coverage_check(db, project)
    reviews = (
        db.query(StageExpertReview)
        .filter(
            StageExpertReview.project_id == project_id,
            StageExpertReview.stage == "3",
        )
        .all()
    )
    open_reviews = sum(1 for review in reviews if review.status != "closed")
    experts = {clean_text(review.expert) for review in reviews if clean_text(review.expert)}
    selected = next((item for item in groupings if item.selected), None)
    factors = sorted({(clean_text(cell.factor) or DEFAULT_FACTOR) for cell in cells})
    has_data = bool(
        tod is not None
        or stages_count
        or hierarchy_count
        or cells
        or sections
        or nodes_count
        or edges_count
        or groupings
        or phases_count
        or exposure["count"]
        or reviews
    )
    if approved:
        status = "approved"
    elif has_data:
        status = "in_progress"
    else:
        status = "draft"
    return {
        "progress": _progress_payload(progress, status),
        "criteria": criteria,
        "approved": approved,
        "metrics": {
            "factors": factors,
            "profile_cells_count": len(cells),
            "sections_count": len(sections),
            "homogeneous_sections_count": sum(1 for section in sections if section.homogeneous),
            "k_max": int(_as_float(settings.get("k_max"), DEFAULT_K_MAX) or DEFAULT_K_MAX),
            "l_min": _as_float(settings.get("l_min"), 1000.0),
            "delta_s": _as_float(settings.get("delta_s"), 250.0),
            "grouping_omega": _as_float(settings.get("grouping_omega"), DEFAULT_OMEGA),
            "stages_count": stages_count,
            "hierarchy_count": hierarchy_count,
            "nodes_count": nodes_count,
            "edges_count": edges_count,
            "phases_count": phases_count,
            "reviews_count": len(reviews),
            "open_reviews_count": open_reviews,
            "experts_count": len(experts),
            "experts_min": MIN_EXPERTS,
            "exposure_count": exposure["count"],
            "selected_grouping": grouping_to_dict(selected) if selected is not None else None,
        },
        "priorities": {
            "stage2_tod_exclusions": _exclusion_texts(db, project_id),
        },
        "coverage": coverage,
        "exposure": exposure,
    }


def tod_validation(data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Нормализует форму 3.1 и концепцию эксплуатации."""
    errors: list[str] = []
    time_of_day = data.get("time_of_day")
    if time_of_day is None:
        time_of_day = []
    if not isinstance(time_of_day, list):
        errors.append("Время суток должно быть массивом")
        time_of_day = []
    condition_ranges = data.get("condition_ranges")
    if condition_ranges is None:
        condition_ranges = []
    if not isinstance(condition_ranges, list):
        errors.append("Диапазоны условий ЦОЭ должны быть массивом")
        condition_ranges = []
    cleaned_ranges: list[Any] = []
    for index, item in enumerate(condition_ranges, start=1):
        if isinstance(item, str):
            text = item.strip()
            if text:
                cleaned_ranges.append({"text": text})
            else:
                errors.append(f"Диапазон условий {index}: пустая запись")
        elif isinstance(item, dict):
            if not item:
                errors.append(f"Диапазон условий {index}: пустая запись")
            else:
                cleaned_ranges.append(item)
        else:
            errors.append(f"Диапазон условий {index}: запись должна быть строкой или объектом")
    normalized = {
        "purpose": clean_text(data.get("purpose")),
        "transportations": clean_text(data.get("transportations")),
        "points": clean_text(data.get("points")),
        "schedule": clean_text(data.get("schedule")),
        "area": clean_text(data.get("area")),
        "season_period": clean_text(data.get("season_period")),
        "time_of_day": [clean_text(item) for item in time_of_day if clean_text(item)],
        "condition_ranges": cleaned_ranges,
        "tod_prime_notes": clean_text(data.get("tod_prime_notes")),
        "concept_general": clean_text(data.get("concept_general")),
        "concept_customer": clean_text(data.get("concept_customer")),
        "concept_agreed": bool(data.get("concept_agreed", False)),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def normalize_functions(value: Any) -> tuple[list[dict[str, Any]], list[str]]:
    """Нормализует список функций стадии: {function, agent, oe_required, feature}."""
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Список функций стадии должен быть массивом"]
    functions: list[dict[str, Any]] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        if not isinstance(item, dict):
            errors.append(f"Функция {index}: запись должна быть объектом")
            continue
        function = clean_text(item.get("function"))
        agent = clean_text(item.get("agent"))
        if not function:
            errors.append(f"Функция {index}: укажите наименование")
            continue
        functions.append(
            {
                "function": function,
                "agent": agent,
                "oe_required": bool(item.get("oe_required", False)),
                "feature": clean_text(item.get("feature")),
            }
        )
    return functions, errors


def validate_operation_stage(
    db: Session, project_id: int, data: dict[str, Any], stage_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование стадии эксплуатации")
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(db, OperationStage, project_id, STAGE_CODE_PREFIX)
    functions, function_errors = normalize_functions(data.get("functions"))
    errors.extend(function_errors)
    order = data.get("stage_order", 0)
    if isinstance(order, bool) or not isinstance(order, int) or order < 0:
        errors.append("Порядок стадии должен быть неотрицательным целым числом")
        order = 0
    normalized = {
        "code": code,
        "name": name,
        "stage_order": order,
        "functions": functions,
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def validate_hierarchy(
    db: Session, project_id: int, data: dict[str, Any], node_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    level = clean_text(data.get("level"))
    if level not in HIERARCHY_LEVELS:
        errors.append("Уровень должен быть одним из: " + ", ".join(HIERARCHY_LEVELS))
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование элемента иерархии")
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(
            db, PhaseHierarchyNode, project_id, HIERARCHY_CODE_PREFIX
        )

    parent_id = data.get("parent_id")
    parent: PhaseHierarchyNode | None = None
    if parent_id is not None:
        if isinstance(parent_id, bool) or not isinstance(parent_id, int):
            errors.append("Родительский элемент должен быть целым числом")
            parent_id = None
        else:
            parent = db.get(PhaseHierarchyNode, parent_id)
            if parent is None or parent.project_id != project_id:
                errors.append("Родительский элемент не найден в проекте")
                parent = None
            elif node_id is not None and parent.id == node_id:
                errors.append("Элемент не может быть родителем самому себе")
            elif level == "phase" and parent is not None and parent.level not in (
                "trip_stage",
                "stage",
            ):
                errors.append(
                    "Фаза должна иметь родителя уровня этапа рейса или стадии"
                )
    elif level == "phase":
        errors.append("Для фазы укажите родителя уровня этапа рейса или стадии")

    interval_start = data.get("interval_start")
    interval_end = data.get("interval_end")
    numbers_ok = True
    for label, value in (("начало", interval_start), ("конец", interval_end)):
        if value is None:
            continue
        if isinstance(value, bool) or not isinstance(value, int | float):
            errors.append(f"Интервал: {label} должно быть числом")
            numbers_ok = False
    if (
        numbers_ok
        and interval_start is not None
        and interval_end is not None
        and float(interval_start) >= float(interval_end)
    ):
        errors.append("Начало интервала должно быть меньше его конца")
    if (interval_start is None) != (interval_end is None):
        errors.append("Укажите и начало, и конец интервала")
    interval_unit = data.get("interval_unit")
    if interval_unit is not None:
        if interval_unit not in INTERVAL_UNITS:
            errors.append("Единица интервала должна быть time или distance")
    phase_kind = clean_text(data.get("phase_kind")) or "regular"
    if phase_kind not in PHASE_KINDS:
        errors.append("Вид фазы должен быть одним из: " + ", ".join(PHASE_KINDS))
    planning_level = clean_text(data.get("planning_level")) or "operational"
    if planning_level not in PLANNING_LEVELS:
        errors.append(
            "Уровень планирования должен быть одним из: " + ", ".join(PLANNING_LEVELS)
        )
    sort_order = data.get("sort_order", 0)
    if isinstance(sort_order, bool) or not isinstance(sort_order, int) or sort_order < 0:
        errors.append("Порядок сортировки должен быть неотрицательным целым числом")
        sort_order = 0
    normalized = {
        "code": code,
        "level": level,
        "parent_id": parent_id,
        "name": name,
        "interval_start": float(interval_start) if interval_start is not None and numbers_ok else None,
        "interval_end": float(interval_end) if interval_end is not None and numbers_ok else None,
        "interval_unit": interval_unit,
        "tasks": clean_text(data.get("tasks")),
        "phase_kind": phase_kind,
        "planning_level": planning_level,
        "managed_constraints": clean_text(data.get("managed_constraints")),
        "unmanaged_constraints": clean_text(data.get("unmanaged_constraints")),
        "sort_order": sort_order,
    }
    return normalized, errors


def validate_cell(
    db: Session, project_id: int, data: dict[str, Any], cell_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    cell_number = data.get("cell_number")
    if isinstance(cell_number, bool) or not isinstance(cell_number, int) or cell_number < 1:
        errors.append("Номер ячейки должен быть положительным целым числом")
        cell_number = 0
    start_pos = _as_float(data.get("start_pos"))
    end_pos = _as_float(data.get("end_pos"))
    if start_pos is None or end_pos is None:
        errors.append("Укажите начало и конец ячейки")
    elif start_pos < 0 or end_pos < 0:
        errors.append("Границы ячейки не могут быть отрицательными")
    elif end_pos <= start_pos:
        errors.append("Конец ячейки должен быть больше начала")

    factor = clean_text(data.get("factor")) or DEFAULT_FACTOR
    attribute_code = clean_text(data.get("attribute_code"))
    if not attribute_code:
        errors.append("Укажите код атрибута ячейки")
    else:
        query = db.query(RouteProfileCell).filter(
            RouteProfileCell.project_id == project_id,
            RouteProfileCell.factor == factor,
            RouteProfileCell.cell_number == cell_number,
            RouteProfileCell.attribute_code == attribute_code,
        )
        if cell_id is not None:
            query = query.filter(RouteProfileCell.id != cell_id)
        if cell_number and query.first() is not None:
            errors.append(
                f"Атрибут «{attribute_code}» для ячейки {cell_number} и фактора «{factor}» уже задан"
            )
    transfer = data.get("transfer_coefficient")
    if transfer is not None:
        converted = _as_float(transfer)
        if converted is None:
            errors.append("Коэффициент передачи должен быть числом")
        else:
            transfer = converted
    normalized = {
        "cell_number": cell_number,
        "start_pos": start_pos if start_pos is not None else 0.0,
        "end_pos": end_pos if end_pos is not None else 0.0,
        "factor": factor,
        "attribute_code": attribute_code,
        "reference_value": data.get("reference_value"),
        "transfer_coefficient": transfer,
        "design_value": data.get("design_value"),
        "mandatory_point": bool(data.get("mandatory_point", False)),
        "source": clean_text(data.get("source")),
        "source_date": data.get("source_date"),
        "interpolation": bool(data.get("interpolation", False)),
    }
    return normalized, errors


def normalize_section_attributes(value: Any) -> tuple[dict[str, Any], list[str]]:
    if value is None:
        return {}, []
    if not isinstance(value, dict):
        return {}, ["Атрибуты участка должны быть объектом"]
    return value, []


def validate_section(
    db: Session, project_id: int, data: dict[str, Any], section_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(db, RouteSection, project_id, SECTION_CODE_PREFIX)
    first_cell = data.get("first_cell")
    last_cell = data.get("last_cell")
    if isinstance(first_cell, bool) or not isinstance(first_cell, int) or first_cell < 1:
        errors.append("Первая ячейка должна быть положительным целым числом")
        first_cell = 0
    if isinstance(last_cell, bool) or not isinstance(last_cell, int) or last_cell < 1:
        errors.append("Последняя ячейка должна быть положительным целым числом")
        last_cell = 0
    if first_cell and last_cell and first_cell > last_cell:
        errors.append("Первая ячейка не может быть больше последней")
    length = _as_float(data.get("length"))
    if length is None:
        errors.append("Укажите длину участка")
        length = 0.0
    elif length < 0:
        errors.append("Длина участка не может быть отрицательной")
    attributes, attr_errors = normalize_section_attributes(data.get("attributes"))
    errors.extend(attr_errors)
    section_order = data.get("section_order", 0)
    if isinstance(section_order, bool) or not isinstance(section_order, int) or section_order < 0:
        errors.append("Порядок участка должен быть неотрицательным целым числом")
        section_order = 0
    normalized = {
        "code": code,
        "section_order": section_order,
        "first_cell": first_cell,
        "last_cell": last_cell,
        "length": length,
        "attributes": attributes,
        "mandatory_boundary_points": bool(data.get("mandatory_boundary_points", False)),
        "design_factor": clean_text(data.get("design_factor")) or DEFAULT_FACTOR,
        "homogeneous": bool(data.get("homogeneous", False)),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def validate_route_node(
    db: Session, project_id: int, data: dict[str, Any], node_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(db, RouteGraphNode, project_id, NODE_CODE_PREFIX)
    kind = clean_text(data.get("kind")) or "place"
    if kind not in NODE_KINDS:
        errors.append("Вид узла должен быть одним из: " + ", ".join(NODE_KINDS))
    node_type = clean_text(data.get("node_type"))
    if not node_type:
        errors.append("Укажите тип узла")
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование узла")
    obstacle_basis = clean_text(data.get("obstacle_basis"))
    if kind == "obstacle" and not obstacle_basis:
        errors.append("Для узла-препятствия укажите основание")
    attributes = data.get("attributes")
    if attributes is None:
        attributes = {}
    if not isinstance(attributes, dict):
        errors.append("Атрибуты узла должны быть объектом")
        attributes = {}
    normalized = {
        "code": code,
        "kind": kind,
        "node_type": node_type,
        "name": name,
        "attributes": attributes,
        "obstacle_basis": obstacle_basis,
        "source": clean_text(data.get("source")),
        "source_date": data.get("source_date"),
    }
    return normalized, errors


def validate_route_edge(
    db: Session, project_id: int, data: dict[str, Any], edge_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(db, RouteGraphEdge, project_id, EDGE_CODE_PREFIX)
    from_node_id = data.get("from_node_id")
    to_node_id = data.get("to_node_id")
    for label, value in (("начальный", from_node_id), ("конечный", to_node_id)):
        if isinstance(value, bool) or not isinstance(value, int):
            errors.append(f"Укажите {label} узел ребра")
            continue
        node = db.get(RouteGraphNode, value)
        if node is None or node.project_id != project_id:
            errors.append(f"{label.capitalize()} узел ребра не найден в проекте")
    if (
        isinstance(from_node_id, int)
        and isinstance(to_node_id, int)
        and not isinstance(from_node_id, bool)
        and not isinstance(to_node_id, bool)
        and from_node_id == to_node_id
    ):
        errors.append("Начальный и конечный узлы ребра должны различаться")
    section_id = data.get("section_id")
    if section_id is not None:
        if isinstance(section_id, bool) or not isinstance(section_id, int):
            errors.append("Участок ребра должен быть целым числом")
            section_id = None
        else:
            section = db.get(RouteSection, section_id)
            if section is None or section.project_id != project_id:
                errors.append("Участок ребра не найден в проекте")
                section_id = None
    edge_type = clean_text(data.get("edge_type"))
    if not edge_type:
        errors.append("Укажите тип участка")
    attributes = data.get("attributes")
    if attributes is None:
        attributes = {}
    if not isinstance(attributes, dict):
        errors.append("Атрибуты ребра должны быть объектом")
        attributes = {}
    length = data.get("length")
    if length is not None:
        converted = _as_float(length)
        if converted is None or converted < 0:
            errors.append("Длина ребра должна быть неотрицательным числом")
            length = None
        else:
            length = converted
    normalized = {
        "code": code,
        "from_node_id": from_node_id,
        "to_node_id": to_node_id,
        "section_id": section_id,
        "edge_type": edge_type,
        "attributes": attributes,
        "design_factor": clean_text(data.get("design_factor")) or DEFAULT_FACTOR,
        "length": length,
    }
    return normalized, errors


def normalize_parameter_ranges(
    db: Session, project_id: int, value: Any
) -> tuple[list[dict[str, Any]], list[str]]:
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], ["Диапазоны параметров фазы должны быть массивом"]
    errors: list[str] = []
    parameters = active_parameters(db, project_id)
    if not parameters:
        errors.append("В проекте нет классификации параметров")
    ranges: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, item in enumerate(value, start=1):
        if not isinstance(item, dict):
            errors.append(f"Диапазон {index}: запись должна быть объектом")
            continue
        code = clean_text(item.get("parameter_code") or item.get("code"))
        if not code:
            errors.append(f"Диапазон {index}: укажите код параметра")
            continue
        if code in seen:
            errors.append(f"Параметр «{code}» указан в фазах более одного раза")
            continue
        seen.add(code)
        if parameters and code not in parameters:
            errors.append(f"Параметр «{code}» не найден в классификации проекта")
        low = _as_float(item.get("min"))
        high = _as_float(item.get("max"))
        if low is None or high is None:
            errors.append(f"Параметр «{code}»: укажите минимум и максимум")
            continue
        if low > high:
            errors.append(f"Параметр «{code}»: минимум больше максимума")
            continue
        ranges.append(
            {
                "parameter_code": code,
                "min": low,
                "max": high,
                "unit": clean_text(item.get("unit")) or None,
            }
        )
    return ranges, errors


def validate_phase(
    db: Session, project_id: int, data: dict[str, Any], phase_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    code = clean_text(data.get("code"))
    if not code:
        code = next_code(db, TripPhase, project_id, PHASE_CODE_PREFIX)
    name = clean_text(data.get("name"))
    if not name:
        errors.append("Укажите наименование фазы")
    phase_order = data.get("phase_order", 0)
    if isinstance(phase_order, bool) or not isinstance(phase_order, int) or phase_order < 0:
        errors.append("Порядок фазы должен быть неотрицательным целым числом")
        phase_order = 0
    allowed_section_types, section_errors = _normalize_string_list(
        data.get("allowed_section_types"), "Допустимые типы участков"
    )
    errors.extend(section_errors)
    allowed_node_types, node_errors = _normalize_string_list(
        data.get("allowed_node_types"), "Допустимые типы узлов"
    )
    errors.extend(node_errors)
    ranges, range_errors = normalize_parameter_ranges(
        db, project_id, data.get("parameter_ranges")
    )
    errors.extend(range_errors)
    modifiers, modifier_errors = _normalize_string_list(data.get("modifiers"), "Модификаторы")
    errors.extend(modifier_errors)
    normative_conditions, condition_errors = _normalize_string_list(
        data.get("normative_conditions"), "Нормативные граничные условия"
    )
    errors.extend(condition_errors)
    normalized = {
        "code": code,
        "name": name,
        "phase_order": phase_order,
        "is_new_attribute": bool(data.get("is_new_attribute", False)),
        "tasks": clean_text(data.get("tasks")),
        "allowed_section_types": allowed_section_types,
        "allowed_node_types": allowed_node_types,
        "parameter_ranges": ranges,
        "modifiers": modifiers,
        "normative_conditions": normative_conditions,
        "source_group": clean_text(data.get("source_group")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def _normalize_string_list(value: Any, label: str) -> tuple[list[str], list[str]]:
    if value is None:
        return [], []
    if not isinstance(value, list):
        return [], [f"Поле «{label}» должно быть массивом"]
    items: list[str] = []
    errors: list[str] = []
    for index, item in enumerate(value, start=1):
        if not isinstance(item, str) or not item.strip():
            errors.append(f"Поле «{label}»: элемент {index} должен быть непустой строкой")
            continue
        text = item.strip()
        if text not in items:
            items.append(text)
    return items, errors


def validate_exposure(
    db: Session, project_id: int, data: dict[str, Any], exposure_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    phase_code = clean_text(data.get("phase_code"))
    if not phase_code:
        errors.append("Укажите код фазы")
    path_share = _as_float(data.get("path_share"), 0.0)
    time_share = _as_float(data.get("time_share"), 0.0)
    repeatability = _as_float(data.get("repeatability"), 0.0)
    for label, value in (
        ("Доля пути", path_share),
        ("Доля времени", time_share),
        ("Повторяемость", repeatability),
    ):
        if value is None or value < 0 or value > 1:
            errors.append(f"{label} должна быть числом от 0 до 1")
    path_share = path_share if path_share is not None else 0.0
    time_share = time_share if time_share is not None else 0.0
    repeatability = repeatability if repeatability is not None else 0.0
    exposure_raw = data.get("exposure")
    exposure: float | None
    if exposure_raw is None:
        exposure = round(time_share * repeatability, 6)
    else:
        exposure = _as_float(exposure_raw)
        if exposure is None or exposure < 0:
            errors.append("Экспозиция должна быть неотрицательным числом")
            exposure = None
    normalized = {
        "phase_code": phase_code,
        "path_share": path_share,
        "time_share": time_share,
        "condition_text": clean_text(data.get("condition_text")),
        "repeatability": repeatability,
        "exposure": exposure,
        "joint_series": bool(data.get("joint_series", False)),
        "source_period": clean_text(data.get("source_period")),
        "uncertainty": clean_text(data.get("uncertainty")),
        "notes": clean_text(data.get("notes")),
    }
    return normalized, errors


def validate_review(
    db: Session, project_id: int, data: dict[str, Any], review_id: int | None = None
) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    expert = clean_text(data.get("expert"))
    if not expert:
        errors.append("Укажите эксперта")
    remark = clean_text(data.get("remark"))
    if not remark:
        errors.append("Укажите текст замечания")
    remark_type = clean_text(data.get("remark_type")) or "other"
    if remark_type not in REVIEW_TYPES:
        errors.append("Вид замечания должен быть одним из: " + ", ".join(REVIEW_TYPES))
    status = clean_text(data.get("status")) or "open"
    if status not in REVIEW_STATUSES:
        errors.append("Статус замечания должен быть open или closed")
    return_step = clean_text(data.get("return_step"))
    if return_step and return_step not in REVIEW_RETURN_STEPS:
        errors.append("Возврат к шагу должен быть одним из: " + ", ".join(REVIEW_RETURN_STEPS))
    normalized = {
        "stage": "3",
        "expert": expert,
        "remark": remark,
        "remark_type": remark_type,
        "action": clean_text(data.get("action")),
        "return_step": return_step,
        "status": status,
    }
    return normalized, errors


__all__ = [
    "COVERAGE_DECISION_LABELS",
    "COVERAGE_DECISIONS",
    "COVERAGE_STATUSES",
    "COVERAGE_STATUS_LABELS",
    "DEFAULT_FACTOR",
    "DEFAULT_K_MAX",
    "DEFAULT_OMEGA",
    "EXPOSURE_TOLERANCE",
    "HIERARCHY_LEVELS",
    "HIERARCHY_LEVEL_LABELS",
    "INTERVAL_UNITS",
    "MIN_EXPERTS",
    "NODE_KINDS",
    "NODE_KIND_LABELS",
    "PHASE_KINDS",
    "PHASE_KIND_LABELS",
    "PLANNING_LEVELS",
    "PLANNING_LEVEL_LABELS",
    "REVIEW_RETURN_STEPS",
    "REVIEW_STATUSES",
    "REVIEW_TYPES",
    "REVIEW_TYPE_LABELS",
    "Stage3Error",
    "approve_stage3",
    "cell_to_dict",
    "cell_value_at_factor",
    "check_homogeneity",
    "clean_text",
    "coverage_check",
    "edge_to_dict",
    "evaluate_stage3",
    "exposure_check",
    "exposure_to_dict",
    "grouping_to_dict",
    "hierarchy_to_dict",
    "next_code",
    "node_to_dict",
    "operation_stage_to_dict",
    "phase_margin",
    "phase_parameter_ranges",
    "phase_to_dict",
    "project_settings",
    "review_to_dict",
    "section_to_dict",
    "silhouette_grouping",
    "stage3_snapshot",
    "stage3_summary",
    "tod_to_dict",
    "tod_validation",
    "validate_cell",
    "validate_exposure",
    "validate_hierarchy",
    "validate_operation_stage",
    "validate_phase",
    "validate_review",
    "validate_route_edge",
    "validate_route_node",
    "validate_section",
]
