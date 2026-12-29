"""Kolhapur Setu API (independent citizen portal prototype — not an official KMC system)."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import get_settings
from app.database.session import get_engine
from app.modules.complaints.router import router as complaints_router
from app.modules.complaints.router import staff_router as complaints_staff_router
from app.modules.funds.router import admin as funds_admin_router
from app.modules.funds.router import router as funds_router
from app.modules.ideas.router import admin_router as ideas_admin_router
from app.modules.ideas.router import router as ideas_router
from app.modules.jan_awaaz.router import admin_router as jan_awaaz_admin_router
from app.modules.jan_awaaz.router import router as jan_awaaz_router
from app.modules.mayor.router import commissioner_router, deputy_router, profile_router, public_router, workspace_router
from app.modules.mayor.router import router as mayor_router
from app.modules.users.router import router as users_router
from app.modules.wards.router import router as wards_router

API_V1 = "/api/v1"
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
CSRF_HEADER = "x-ks-requested"


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Kolhapur Setu API",
        description="Independent citizen portal prototype. Not affiliated with or authorised by Kolhapur Municipal Corporation. "
        "Complaints are demonstration data and are never delivered to KMC or to any representative.",
        version="0.1.0",
        docs_url="/api/docs" if settings.environment != "production" else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if settings.environment != "production" else None,
    )

    @app.middleware("http")
    async def csrf_and_headers(request: Request, call_next):
        # The session cookie is SameSite=Strict; additionally require a custom header on every
        # state-changing request. Browsers cannot send it cross-site without a CORS preflight,
        # and no CORS is enabled, so forged cross-site form posts are rejected.
        if request.url.path.startswith("/api/") and request.method in UNSAFE_METHODS and request.headers.get(CSRF_HEADER) != "1":
            return JSONResponse({"detail": {"code": "csrf", "message": "Missing request header."}}, status_code=403)
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        response.headers.setdefault("X-Frame-Options", "DENY")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    app.include_router(users_router, prefix=API_V1)
    app.include_router(wards_router, prefix=API_V1)
    app.include_router(complaints_router, prefix=API_V1)
    app.include_router(complaints_staff_router, prefix=API_V1)
    app.include_router(funds_router, prefix=API_V1)
    app.include_router(funds_admin_router, prefix=API_V1)
    app.include_router(ideas_router, prefix=API_V1)
    app.include_router(ideas_admin_router, prefix=API_V1)
    app.include_router(jan_awaaz_router, prefix=API_V1)
    app.include_router(jan_awaaz_admin_router, prefix=API_V1)
    app.include_router(profile_router, prefix=API_V1)
    app.include_router(mayor_router, prefix=API_V1)
    app.include_router(workspace_router, prefix=API_V1)
    app.include_router(deputy_router, prefix=API_V1)
    app.include_router(commissioner_router, prefix=API_V1)
    app.include_router(public_router, prefix=API_V1)

    @app.get("/api/health", tags=["health"])
    def health():
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok", "database": "ok", "environment": settings.environment, "demo": True}

    return app


app = create_app()
