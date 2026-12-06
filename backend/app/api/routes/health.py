"""Endpoint de salud del backend local."""

from fastapi import APIRouter

from app.core.time import now_santiago
from app.schemas.entities import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def get_health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="hackinfrafuturo-backend",
        version="1.1.0",
        checked_at=now_santiago(),
    )
