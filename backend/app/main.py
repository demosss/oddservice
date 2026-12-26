from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.services.profiles import seed_transport_profiles
from app.services.users import ensure_initial_admin


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as db:
            ensure_initial_admin(db)
            if settings.seed_on_startup:
                seed_transport_profiles(db)
        yield

    app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def origin_check(request: Request, call_next):
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            origin = request.headers.get("origin")
            if origin:
                origin_netloc = urlparse(origin).netloc
                host = request.headers.get("host", "")
                if origin != settings.frontend_origin and origin_netloc != host:
                    return JSONResponse(
                        status_code=403, content={"detail": "Источник запроса не разрешён"}
                    )
        return await call_next(request)

    @app.get(f"{settings.api_prefix}/health", tags=["health"])
    def health() -> dict:
        return {"status": "ok", "app": settings.app_name}

    app.include_router(api_router, prefix=settings.api_prefix)
    return app


app = create_app()
