import math
from copy import deepcopy
from typing import Any

SOTIF_ORDER = ("known_non_hazardous", "unknown", "known_hazardous")
DEFAULT_DATASET_SETTINGS: dict[str, Any] = {
    "alpha": 0.05,
    "train_floor": 385,
    "train_multiplier": 2.0,
    "scene_limit": 10,
    "scene_floor": 5,
    "sotif_p": {
        "known_non_hazardous": 0.05,
        "unknown": 0.02,
        "known_hazardous": 0.01,
    },
    "escalation_rules": [
        {
            "code": "E1",
            "parameter_code": "illumination_cat",
            "values": ["night_artificial", "night_none", "flare"],
        },
        {
            "code": "E2",
            "parameter_code": "visibility_degradation_cat",
            "values": ["fog", "haze", "snow", "smoke_or_mist", "evaporation"],
        },
    ],
}


class DatasetStatsError(ValueError):
    pass


def merged_settings(value: Any) -> dict[str, Any]:
    result = deepcopy(DEFAULT_DATASET_SETTINGS)
    if isinstance(value, dict):
        for key, item in value.items():
            if key in ("sotif_p", "escalation_rules") and key in result:
                result[key] = item
            elif key in result:
                result[key] = item
    validate_settings(result)
    return result


def validate_settings(settings: dict[str, Any]) -> None:
    alpha = settings.get("alpha")
    if not isinstance(alpha, int | float) or isinstance(alpha, bool) or not 0 < alpha < 1:
        raise DatasetStatsError("α должно быть числом от 0 до 1")
    floor = settings.get("train_floor")
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 0:
        raise DatasetStatsError("Нижний порог обучающей выборки должен быть неотрицательным целым")
    multiplier = settings.get("train_multiplier")
    if (
        not isinstance(multiplier, int | float)
        or isinstance(multiplier, bool)
        or not math.isfinite(multiplier)
        or multiplier <= 0
    ):
        raise DatasetStatsError("Коэффициент k_t должен быть положительным числом")
    scene_limit = settings.get("scene_limit")
    if not isinstance(scene_limit, int) or isinstance(scene_limit, bool) or scene_limit <= 0:
        raise DatasetStatsError("Параметр r должен быть положительным целым")
    scene_floor = settings.get("scene_floor")
    if not isinstance(scene_floor, int) or isinstance(scene_floor, bool) or scene_floor < 0:
        raise DatasetStatsError("Параметр g0 должен быть неотрицательным целым")
    sotif_p = settings.get("sotif_p")
    if not isinstance(sotif_p, dict):
        raise DatasetStatsError("Таблица p* должна быть объектом")
    for sotif_class in SOTIF_ORDER:
        value = sotif_p.get(sotif_class)
        if (
            not isinstance(value, int | float)
            or isinstance(value, bool)
            or not math.isfinite(value)
            or not 0 < value < 1
        ):
            raise DatasetStatsError(f"p* для {sotif_class} должно быть числом от 0 до 1")
    rules = settings.get("escalation_rules")
    if not isinstance(rules, list):
        raise DatasetStatsError("Правила эскалации должны быть массивом")
    for rule in rules:
        if (
            not isinstance(rule, dict)
            or not isinstance(rule.get("code"), str)
            or not isinstance(rule.get("parameter_code"), str)
            or not isinstance(rule.get("values"), list)
        ):
            raise DatasetStatsError("Каждое правило эскалации должно содержать code, parameter_code и values")


def minimum_validation_instances(p_star: float, alpha: float = 0.05) -> int:
    if not 0 < p_star < 1 or not 0 < alpha < 1:
        raise DatasetStatsError("p* и α должны находиться в интервале от 0 до 1")
    return math.ceil(math.log(alpha / 2) / math.log1p(-p_star))


def minimum_training_instances(n_min: int, settings: dict[str, Any]) -> int:
    return max(settings["train_floor"], math.ceil(settings["train_multiplier"] * n_min))


def minimum_scenes(instances: int, settings: dict[str, Any]) -> int:
    return max(settings["scene_floor"], math.ceil(instances / settings["scene_limit"]))


def escalate_sotif(
    base_class: str,
    situation_values: dict[str, Any],
    settings: dict[str, Any],
) -> tuple[str, list[str]]:
    if base_class not in SOTIF_ORDER:
        raise DatasetStatsError("Неизвестный базовый SOTIF-класс")
    level = SOTIF_ORDER.index(base_class)
    applied: list[str] = []
    for rule in settings["escalation_rules"]:
        parameter_code = rule["parameter_code"]
        matched_value = None
        for code, value in situation_values.items():
            if code == parameter_code or code.split(".")[-1] == parameter_code:
                matched_value = value
                break
        if matched_value in rule["values"]:
            level = min(level + 1, len(SOTIF_ORDER) - 1)
            applied.append(rule["code"])
    return SOTIF_ORDER[level], applied


def calculate_requirement(
    base_sotif_class: str,
    situation_values: dict[str, Any],
    settings: dict[str, Any],
    *,
    p_star_override: float | None = None,
    alpha_override: float | None = None,
) -> dict[str, Any]:
    final_class, applied = escalate_sotif(base_sotif_class, situation_values, settings)
    p_star = p_star_override if p_star_override is not None else settings["sotif_p"][final_class]
    alpha = alpha_override if alpha_override is not None else settings["alpha"]
    n_min = minimum_validation_instances(p_star, alpha)
    n_train = minimum_training_instances(n_min, settings)
    return {
        "base_sotif_class": base_sotif_class,
        "final_sotif_class": final_class,
        "applied_rules": applied,
        "p_star": p_star,
        "alpha": alpha,
        "n_min": n_min,
        "n_train": n_train,
        "g_min": minimum_scenes(n_min, settings),
        "g_train": minimum_scenes(n_train, settings),
    }
