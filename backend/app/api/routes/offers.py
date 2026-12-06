"""Endpoints de sondeos, aprobación de reemplazos y resultados de ofertas."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.api.deps import IdempotencyKeyDep, SessionDep
from app.api.routes import json_response
from app.schemas.api import (
    ApproveReplacementRequest,
    ApproveReplacementResponse,
    OfferManualOutcomeRequest,
    OfferManualOutcomeResponse,
    ProbeRequest,
    ProbeResponse,
)
from app.services import decisions_service

router = APIRouter(tags=["eligibility"])


@router.post(
    "/slots/{slot_id}/probes",
    response_model=ProbeResponse,
    status_code=202,
)
async def start_slot_probes(
    session: SessionDep,
    slot_id: UUID,
    request: ProbeRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await decisions_service.probes(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/slots/{slot_id}/approve-replacement",
    response_model=ApproveReplacementResponse,
    status_code=202,
)
async def approve_replacement(
    session: SessionDep,
    slot_id: UUID,
    request: ApproveReplacementRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await decisions_service.approve_replacement(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/offers/{offer_id}/manual-outcome",
    response_model=OfferManualOutcomeResponse,
)
async def record_offer_manual_outcome(
    session: SessionDep,
    offer_id: UUID,
    request: OfferManualOutcomeRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await decisions_service.record_offer_manual_outcome(
            session,
            offer_id=offer_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
