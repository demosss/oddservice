from fastapi import APIRouter, HTTPException, Query, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response

from app.api.deps import CurrentUser, DbSession, get_project_access
from app.db.models import AuditLog, GeneratedView, User
from app.services.changelog import build_changelog
from app.services.export import (
    REGISTRIES,
    ExportError,
    build_csv,
    build_project_archive,
    build_xlsx,
    list_registries,
    view_html,
    view_markdown,
)
from app.services.project_dashboard import build_dashboard, build_stages_progress
from app.services.search import search_project
from app.services.traceability import build_traceability

router = APIRouter(tags=["project-extras"])


@router.get("/projects/{project_id}/dashboard")
def get_dashboard(project_id: int, db: DbSession, user: CurrentUser) -> dict:
    project, role = get_project_access(db, project_id, user)
    return build_dashboard(db, project, role)


@router.get("/projects/{project_id}/stages/progress")
def get_stages_progress(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    get_project_access(db, project_id, user)
    return build_stages_progress(db, project_id)


@router.get("/projects/{project_id}/search")
def search_project_route(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    q: str = Query(default=""),
    limit: int = Query(default=10, ge=1, le=50),
) -> list[dict]:
    get_project_access(db, project_id, user)
    return search_project(db, project_id, q, limit)


@router.get("/projects/{project_id}/traceability")
def get_traceability(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    project, _ = get_project_access(db, project_id, user)
    return build_traceability(db, project)


@router.get("/projects/{project_id}/audit")
def get_audit(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    entity_type: str | None = Query(default=None),
) -> list[dict]:
    get_project_access(db, project_id, user)
    query = db.query(AuditLog).filter(AuditLog.project_id == project_id)
    if entity_type:
        query = query.filter(AuditLog.entity_type == entity_type)
    records = (
        query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    user_ids = {row.user_id for row in records if row.user_id is not None}
    users = (
        {item.id: item for item in db.query(User).filter(User.id.in_(user_ids)).all()}
        if user_ids
        else {}
    )
    result: list[dict] = []
    for row in records:
        owner = users.get(row.user_id) if row.user_id is not None else None
        result.append(
            {
                "id": row.id,
                "project_id": row.project_id,
                "user_id": row.user_id,
                "user_full_name": owner.full_name if owner is not None else None,
                "user_email": owner.email if owner is not None else None,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "action": row.action,
                "payload": row.payload or {},
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
        )
    return result


@router.get("/projects/{project_id}/changelog")
def get_changelog(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    get_project_access(db, project_id, user)
    return build_changelog(db, project_id)


@router.get("/projects/{project_id}/export/registries")
def get_export_registries(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    get_project_access(db, project_id, user)
    return list_registries(db, project_id)


@router.get("/projects/{project_id}/export/json")
def export_json(project_id: int, db: DbSession, user: CurrentUser) -> JSONResponse:
    project, _ = get_project_access(db, project_id, user)
    archive = build_project_archive(db, project)
    filename = f"project_{project.id}.json"
    return JSONResponse(
        content=jsonable_encoder(archive),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/projects/{project_id}/export/xlsx")
def export_xlsx(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    registry: str = Query(default="all"),
) -> Response:
    project, _ = get_project_access(db, project_id, user)
    try:
        content = build_xlsx(db, project, registry)
    except ExportError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    filename = f"project_{project.id}_{registry}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/projects/{project_id}/export/csv")
def export_csv(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    registry: str = Query(...),
) -> Response:
    project, _ = get_project_access(db, project_id, user)
    try:
        content = build_csv(db, project, registry)
    except ExportError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    filename = f"project_{project.id}_{registry}.csv"
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/projects/{project_id}/views/{view_id}/file")
def download_view_file(
    project_id: int,
    view_id: int,
    db: DbSession,
    user: CurrentUser,
    format: str = Query(default="md"),
) -> Response:
    project, _ = get_project_access(db, project_id, user)
    view = db.get(GeneratedView, view_id)
    if view is None or view.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Представление не найдено"
        )
    if format not in ("md", "html"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Формат файла должен быть md или html",
        )
    filename = f"view_{view.id}_{view.view_type}.{format}"
    if format == "md":
        content = view_markdown(view)
        media_type = "text/markdown; charset=utf-8"
    else:
        content = view_html(view)
        media_type = "text/html; charset=utf-8"
    return Response(
        content=content.encode("utf-8"),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


__all__ = ["REGISTRIES", "router"]
