from fastapi import APIRouter, Depends

from app.api.v1 import (
    auth,
    classifications,
    dataset,
    feedback,
    llm,
    project_extras,
    projects,
    stage1,
    stage2,
    stage3,
    stage4,
    stage4_expert,
    stage5,
    stage6,
    stage7,
    stage8,
    stage9,
    stage10,
    transport_profiles,
    users,
    workflow,
)
from app.api.v1.stage_activity import stage_activity_dependency

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(projects.router)
api_router.include_router(classifications.router)
api_router.include_router(feedback.router)
api_router.include_router(llm.router)
api_router.include_router(project_extras.router)
api_router.include_router(
    stage1.router, dependencies=[Depends(stage_activity_dependency("1"))]
)
api_router.include_router(
    stage2.router, dependencies=[Depends(stage_activity_dependency("2"))]
)
api_router.include_router(
    stage3.router, dependencies=[Depends(stage_activity_dependency("3"))]
)
api_router.include_router(
    stage4.router, dependencies=[Depends(stage_activity_dependency("4"))]
)
api_router.include_router(
    stage4_expert.router, dependencies=[Depends(stage_activity_dependency("4"))]
)
api_router.include_router(
    stage5.router, dependencies=[Depends(stage_activity_dependency("5"))]
)
api_router.include_router(
    stage6.router, dependencies=[Depends(stage_activity_dependency("6"))]
)
api_router.include_router(
    stage7.router, dependencies=[Depends(stage_activity_dependency("7"))]
)
api_router.include_router(
    stage8.router, dependencies=[Depends(stage_activity_dependency("8"))]
)
api_router.include_router(
    stage9.router, dependencies=[Depends(stage_activity_dependency("9"))]
)
api_router.include_router(
    stage10.router, dependencies=[Depends(stage_activity_dependency("10"))]
)
api_router.include_router(transport_profiles.router)
api_router.include_router(workflow.router)
api_router.include_router(dataset.router)
