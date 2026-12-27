from typing import Any, Literal

from pydantic import BaseModel, Field

SotifClass = Literal["known_non_hazardous", "unknown", "known_hazardous"]


class DatasetParameterOut(BaseModel):
    code: str
    name: str
    layer_code: str
    layer_name: str = ""
    data_type: str
    unit: str | None = None
    value_domain: dict[str, Any]
    use_in_situations: bool
    dataset_granularity: str
    measurement: dict[str, Any]


class DatasetObjectClassIn(BaseModel):
    code: str = Field(max_length=100)
    name: str = Field(max_length=255)
    geometry: Literal["bbox", "polygon"] = "bbox"
    sotif_class: SotifClass = "unknown"
    p_star: float | None = Field(default=None, gt=0, lt=1)
    alpha: float | None = Field(default=None, gt=0, lt=1)
    sort_order: int = Field(default=0, ge=0)


class DatasetObjectClassPatch(BaseModel):
    code: str | None = Field(default=None, max_length=100)
    name: str | None = Field(default=None, max_length=255)
    geometry: Literal["bbox", "polygon"] | None = None
    sotif_class: SotifClass | None = None
    p_star: float | None = Field(default=None, gt=0, lt=1)
    alpha: float | None = Field(default=None, gt=0, lt=1)
    sort_order: int | None = Field(default=None, ge=0)


class DatasetObjectClassOut(BaseModel):
    id: int
    function_id: int
    code: str
    name: str
    geometry: str
    sotif_class: str
    p_star: float | None = None
    alpha: float | None = None
    sort_order: int


class DatasetSpecOut(BaseModel):
    id: int
    function_id: int
    function_code: str
    function_name: str
    taxonomy_name: str
    temporal_extent: str
    spatial_extent: str
    measurement_values: dict[str, Any]
    settings: dict[str, Any]
    phases: list[dict[str, str]]
    parameters: list[DatasetParameterOut]
    object_classes: list[DatasetObjectClassOut]
    metrics: dict[str, int]


class DatasetSpecPatch(BaseModel):
    taxonomy_name: str | None = Field(default=None, max_length=255)
    temporal_extent: str | None = Field(default=None, max_length=100)
    spatial_extent: str | None = Field(default=None, max_length=255)
    measurement_values: dict[str, Any] | None = None
    settings: dict[str, Any] | None = None


class DatasetSituationOut(BaseModel):
    id: int
    function_id: int
    phase_code: str
    code: str
    values: dict[str, Any]
    sort_order: int
    is_active: bool
    is_excluded: bool
    exclusion_reason: str


class DatasetSituationPatch(BaseModel):
    is_excluded: bool
    exclusion_reason: str = ""


class DatasetGenerateOut(BaseModel):
    created: int
    updated: int
    total: int
    active: int
    excluded: int


class DatasetRequirementOut(BaseModel):
    id: int
    situation_id: int
    situation_code: str
    phase_code: str
    object_class_id: int
    object_class_code: str
    object_class_name: str
    base_sotif_class: str
    final_sotif_class: str
    applied_rules: list[str]
    p_star: float
    alpha: float
    n_min: int
    n_train: int
    g_min: int
    g_train: int


class DatasetCalculateOut(BaseModel):
    requirements: int
    situations: int
    object_classes: int


class DatasetYamlOut(BaseModel):
    yaml: str
