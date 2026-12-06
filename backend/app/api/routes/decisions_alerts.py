"""Endpoints de decisiones humanas y resolución de alertas."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.api.deps import IdempotencyKeyDep, SessionDep
from app.api.routes import json_response
from app.schemas.api import (
    AlertResolveRequest,
    DecisionCreateRequest,
)
from app.schemas.entities import Alert, Decision
from app.services import decisions_service

router = APIRouter(tags=["decisions"])


@router.post(
    "/slots/{slot_id}/decisions",
    response_model=Decision,
    status_code=201,
)
async def create_decision(
    session: SessionDep,
    slot_id: UUID,
    request: DecisionCreateRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await decisions_service.create_decision(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/alerts/{alert_id}/resolve",
    response_model=Alert,
)
async def resolve_alert(
    session: SessionDep,
    alert_id: UUID,
    request: AlertResolveRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await decisions_service.resolve_alert(
            session,
            alert_id=alert_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
