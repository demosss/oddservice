from pydantic import BaseModel


class LlmStatusOut(BaseModel):
    configured: bool
    model: str = ""
    endpoint: str = ""
