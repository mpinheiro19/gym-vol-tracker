from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from gymvol.api import health
from gymvol.config import Settings, check_runtime_settings, get_settings


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        check_runtime_settings(settings)
        yield

    docs = settings.api_docs_enabled
    app = FastAPI(
        title="Gym Vol Tracker API",
        version="0.0.0",
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.include_router(health.router)
    return app


app = create_app(get_settings())
