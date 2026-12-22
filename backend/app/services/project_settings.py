import math
from dataclasses import dataclass
from typing import Any, Literal

SettingType = Literal["number", "integer", "boolean", "string"]


@dataclass(frozen=True)
class SettingSpec:
    """Описание типа и допустимых границ параметра процедур."""

    kind: SettingType
    minimum: float | None = None
    maximum: float | None = None


SETTINGS_SPEC: dict[str, SettingSpec] = {
    "expert_significance_threshold": SettingSpec("number", 0, 10),
    "kendall_w_min": SettingSpec("number", 0, 1),
    "p_value_max": SettingSpec("number", 0, 1),
    "cohen_kappa_min": SettingSpec("number", 0, 1),
    "exposure_coverage_target": SettingSpec("number", 0, 1),
    "confidence_level": SettingSpec("number", 0, 1),
    "argument_confidence_target": SettingSpec("number", 0, 1),
    "hysteresis_sigma_multiplier": SettingSpec("number", 0, 10),
    "monitor_tick_seconds": SettingSpec("number", 0.001, 3600),
    "boundary_buffer_hysteresis_sigma": SettingSpec("number", 0, 10),
    "preliminary_tmr_remote_seconds": SettingSpec("number", 0.001, 86400),
    "preliminary_tmr_onboard_seconds": SettingSpec("number", 0.001, 86400),
    "time_margin_delta_seconds": SettingSpec("number", 0.001, 86400),
    "transfer_time_seconds": SettingSpec("number", 0.001, 86400),
    "exposure_years_min": SettingSpec("number", 0.001, 1000),
    "experts_min": SettingSpec("integer", 1, 1000),
    "checklists_min": SettingSpec("integer", 1, 1000),
    "kappa_min": SettingSpec("number", 0, 1),
    "completeness_target": SettingSpec("number", 0, 1),
    "coverage_pairs_target": SettingSpec("number", 0, 1),
    "unseen_probability_max": SettingSpec("number", 0, 1),
    "sufficiency_episodes_min": SettingSpec("integer", 1, 100000),
    "safety_confidence_target": SettingSpec("number", 0, 1),
    "l_min": SettingSpec("number", 0.001, 1000000),
    "delta_s": SettingSpec("number", 0.001, 1000000),
    "k_max": SettingSpec("integer", 1, 1000),
    "tolerance_ratio": SettingSpec("number", 0, 1),
    "grouping_omega": SettingSpec("number", 1, 100),
    "l_max_nu_sec": SettingSpec("number", 0.001, 86400),
    "l_max_ku_sec": SettingSpec("number", 0.001, 86400),
    "b_min_mbps": SettingSpec("number", 0.001, 1000000),
    "eta_min": SettingSpec("number", 0, 1),
    "workload_limit_w_star": SettingSpec("number", 0, 1),
    "simultaneous_probability_max": SettingSpec("number", 0, 1),
}

DYNAMIC_MODEL_CODES = (
    "quadratic_water",
    "deceleration_rail",
    "deceleration_road",
    "deceleration_generic",
    "quadratic_generic",
)

STAGE5_KEYS = (
    "t_r",
    "delta_s",
    "z",
    "z_safety",
    "epsilon_r",
    "delta_v",
    "delta_kr",
    "d_dispersal",
    "rounding_step",
    "dynamic_model",
)

STAGE5_NON_NEGATIVE_KEYS = (
    "t_r",
    "delta_s",
    "z",
    "z_safety",
    "epsilon_r",
    "delta_v",
    "delta_kr",
    "d_dispersal",
    "rounding_step",
)


def validate_stage5_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки критериев этапа 5 в project.settings.stage5."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 5 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE5_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 5: {key}")
        if key == "dynamic_model":
            if raw in (None, ""):
                normalized[key] = ""
                continue
            if not isinstance(raw, str) or raw not in DYNAMIC_MODEL_CODES:
                raise SettingsValidationError(
                    "Модель динамического критерия должна быть одной из: "
                    + ", ".join(DYNAMIC_MODEL_CODES)
                )
            normalized[key] = raw
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if key in STAGE5_NON_NEGATIVE_KEYS and number < 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть неотрицательным числом")
        if key == "rounding_step" and number <= 0:
            raise SettingsValidationError("Шаг округления порогов должен быть положительным числом")
        normalized[key] = number
    return normalized


STAGE4_WORKLOAD_KEYS = (
    "p",
    "q",
    "N",
    "T",
    "w_star",
    "p_star",
    "discrete_tasks",
    "dispatch_schedule",
)


def validate_stage4_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки нагрузки оператора в project.settings.stage4."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 4 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE4_WORKLOAD_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 4: {key}")
        if key == "discrete_tasks":
            if raw is None:
                raw = []
            if not isinstance(raw, list):
                raise SettingsValidationError("Дискретные задачи должны быть массивом часов")
            tasks: list[float] = []
            for index, item in enumerate(raw, start=1):
                if isinstance(item, bool) or not isinstance(item, int | float):
                    raise SettingsValidationError(
                        f"Дискретная задача {index} должна быть числом часов"
                    )
                number = float(item)
                if not math.isfinite(number) or number < 0:
                    raise SettingsValidationError(
                        f"Дискретная задача {index} должна быть неотрицательным конечным числом"
                    )
                tasks.append(number)
            normalized[key] = tasks
        elif key == "dispatch_schedule":
            if raw is None:
                raw = ""
            if not isinstance(raw, str):
                raise SettingsValidationError("Расписание диспетчеризации должно быть строкой")
            normalized[key] = raw
        elif key == "N":
            if isinstance(raw, bool) or not isinstance(raw, int) or raw < 0:
                raise SettingsValidationError("Число транспортных средств N должно быть целым неотрицательным числом")
            normalized[key] = raw
        else:
            if isinstance(raw, bool) or not isinstance(raw, int | float):
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
            number = float(raw)
            if not math.isfinite(number):
                raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
            if key == "T":
                if number <= 0:
                    raise SettingsValidationError("Время T должно быть положительным числом")
            elif number < 0 or number > 1:
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом от 0 до 1")
            normalized[key] = number
    return normalized

DEFAULT_SETTINGS_KEYS: tuple[str, ...] = tuple(SETTINGS_SPEC)

SETTING_TYPES: dict[str, SettingType] = {key: spec.kind for key, spec in SETTINGS_SPEC.items()}


class SettingsValidationError(ValueError):
    """Ошибка проверки параметров процедур."""


def _format_bound(value: float) -> str:
    return f"{value:g}"


def validate_settings(settings: Any) -> dict[str, Any]:
    """Проверяет параметры процедур и возвращает их нормализованную копию."""
    if not isinstance(settings, dict):
        raise SettingsValidationError("Параметры процедур должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, value in settings.items():
        if key == "stage4":
            normalized[key] = validate_stage4_settings(value)
            continue
        if key == "stage5":
            normalized[key] = validate_stage5_settings(value)
            continue
        spec = SETTINGS_SPEC.get(key)
        if spec is None:
            raise SettingsValidationError(f"Неизвестный параметр процедур: {key}")
        if spec.kind == "boolean":
            if not isinstance(value, bool):
                raise SettingsValidationError(f"Параметр «{key}» должен быть логическим значением")
        elif spec.kind == "string":
            if not isinstance(value, str):
                raise SettingsValidationError(f"Параметр «{key}» должен быть строкой")
        else:
            if isinstance(value, bool) or not isinstance(value, int | float):
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
            if not math.isfinite(float(value)):
                raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
            if spec.kind == "integer" and not isinstance(value, int):
                raise SettingsValidationError(f"Параметр «{key}» должен быть целым числом")
            if spec.minimum is not None and value < spec.minimum:
                raise SettingsValidationError(
                    f"Параметр «{key}» должен быть не меньше {_format_bound(spec.minimum)}"
                )
            if spec.maximum is not None and value > spec.maximum:
                raise SettingsValidationError(
                    f"Параметр «{key}» должен быть не больше {_format_bound(spec.maximum)}"
                )
        normalized[key] = value
    return normalized


def merge_settings(
    profile_config: dict | None, project_settings: dict | None
) -> dict[str, Any]:
    """Объединяет значения по умолчанию профиля и переопределения проекта."""
    defaults = (profile_config or {}).get("defaults") or {}
    return {**defaults, **(project_settings or {})}
