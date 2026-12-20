from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

MemberRole = Literal["manager", "analyst", "expert", "reviewer", "viewer"]


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=5000)
    transport_profile_id: int


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=5000)
    terminology_overrides: object | None = None
    settings: object | None = None


class TransportProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str
    is_builtin: bool
    config: dict


class TransportProfileTemplateOut(BaseModel):
    code: str
    name: str
    description: str


class TransportProfileCreate(BaseModel):
    name: str = Field(max_length=255)
    code: str = Field(max_length=50)
    description: str = Field(default="", max_length=5000)
    base_code: str = Field(default="custom", max_length=50)
    terms: object | None = None


class TransportProfileUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=5000)
    config: object | None = None


class ProjectTermsOut(BaseModel):
    terms: dict[str, str]


class ProjectSettingsOut(BaseModel):
    defaults: dict
    effective: dict


class MemberOut(BaseModel):
    id: int
    user_id: int
    email: str
    full_name: str
    role: str


class MemberAdd(BaseModel):
    email: EmailStr
    role: MemberRole = "analyst"


class MemberUpdate(BaseModel):
    role: MemberRole


class ProjectOut(BaseModel):
    id: int
    name: str
    description: str
    transport_profile_id: int
    transport_profile_code: str
    transport_profile_name: str
    owner_id: int
    role: str
    status: str
    created_at: datetime
    updated_at: datetime


class ProjectDetailOut(ProjectOut):
    terminology_overrides: dict
    settings: dict
    members: list[MemberOut]
