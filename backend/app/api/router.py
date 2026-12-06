"""Composición del router versionado de la API."""

from fastapi import APIRouter

from app.api.routes import (
    candidates,
    contacts,
    dashboards,
    decisions_alerts,
    health,
    imports,
    offers,
    queries,
    slots,
    tables,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(dashboards.router)
api_router.include_router(tables.router)
api_router.include_router(slots.router)
api_router.include_router(imports.router)
api_router.include_router(candidates.router)
api_router.include_router(contacts.router)
api_router.include_router(decisions_alerts.router)
api_router.include_router(offers.router)
api_router.include_router(queries.router)
