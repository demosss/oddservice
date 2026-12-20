from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.llm import LlmStatusOut
from app.services.llm import llm_status

router = APIRouter(tags=["llm"])


@router.get("/llm/status", response_model=LlmStatusOut)
def get_llm_status(db: DbSession, user: CurrentUser) -> LlmStatusOut:
    data = llm_status()
    return LlmStatusOut(
        configured=bool(data.get("configured")),
        model=str(data.get("model") or ""),
        endpoint=str(data.get("endpoint") or ""),
    )


__all__ = ["router"]
