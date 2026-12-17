from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routers import api_router
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.exceptions import ApiError, api_error_handler
from app.core.security_middleware import SecurityHeadersMiddleware
from app.services.seed_service import seed_initial_catalogs


def create_app(*, run_startup_seed: bool = True) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        settings.require_jwt_secret()
        if run_startup_seed:
            try:
                with SessionLocal() as db:
                    seed_initial_catalogs(db)
            except Exception:
                # Avoid crashing startup before Alembic migrations are applied
                pass
        yield

    app = FastAPI(
        title=settings.app_name,
        version="0.2.0",
        lifespan=lifespan,
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_exception_handler(ApiError, api_error_handler)
    app.include_router(api_router)
    return app


app = create_app()
