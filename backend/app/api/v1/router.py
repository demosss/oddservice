from fastapi import APIRouter

from app.api.v1 import (
    auth,
    classifications,
    feedback,
    llm,
    projects,
    stage1,
    stage2,
    stage3,
    stage4,
    stage5,
    transport_profiles,
    users,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(projects.router)
api_router.include_router(classifications.router)
api_router.include_router(feedback.router)
api_router.include_router(llm.router)
api_router.include_router(stage1.router)
api_router.include_router(stage2.router)
api_router.include_router(stage3.router)
api_router.include_router(stage4.router)
api_router.include_router(stage5.router)
api_router.include_router(transport_profiles.router)
