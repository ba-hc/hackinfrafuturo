"""Endpoints de contacto, intentos y resultados manuales de la Unidad 4."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.api.deps import (
    IdempotencyKeyDep,
    SessionDep,
    SettingsDep,
    VoiceCallDep,
)
from app.api.routes import json_response
from app.schemas.api import (
    CancelAttemptRequest,
    ContactBatchRequest,
    ContactBatchResponse,
    ContactDispatchResponse,
    ContactSlotRequest,
    ManualOutcomeRequest,
    ManualOutcomeResponse,
    NotifyChangeRequest,
    NotifyChangeResponse,
    ResolveUncertainAttemptRequest,
    RetryNowRequest,
)
from app.schemas.entities import ContactAttempt
from app.services import contact_service

router = APIRouter(tags=["attempts"])


@router.post(
    "/slots/{slot_id}/contact",
    response_model=ContactDispatchResponse,
    status_code=202,
)
async def contact_slot(
    session: SessionDep,
    slot_id: UUID,
    request: ContactSlotRequest,
    idempotency_key: IdempotencyKeyDep,
    settings: SettingsDep,
    voice_call: VoiceCallDep,
) -> JSONResponse:
    return json_response(
        await contact_service.contact_slot(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
            settings=settings,
            voice_call=voice_call,
        )
    )


@router.post(
    "/tables/{table_id}/contact-batch",
    response_model=ContactBatchResponse,
    status_code=202,
)
async def contact_table_batch(
    session: SessionDep,
    table_id: UUID,
    request: ContactBatchRequest,
    idempotency_key: IdempotencyKeyDep,
    settings: SettingsDep,
    voice_call: VoiceCallDep,
) -> JSONResponse:
    return json_response(
        await contact_service.contact_batch(
            session,
            table_id=table_id,
            request=request,
            idempotency_key=idempotency_key,
            settings=settings,
            voice_call=voice_call,
        )
    )


@router.post(
    "/attempts/{attempt_id}/retry-now",
    response_model=ContactDispatchResponse,
    status_code=202,
)
async def retry_attempt_now(
    session: SessionDep,
    attempt_id: UUID,
    request: RetryNowRequest,
    idempotency_key: IdempotencyKeyDep,
    settings: SettingsDep,
    voice_call: VoiceCallDep,
) -> JSONResponse:
    return json_response(
        await contact_service.retry_attempt_now(
            session,
            attempt_id=attempt_id,
            request=request,
            idempotency_key=idempotency_key,
            settings=settings,
            voice_call=voice_call,
        )
    )


@router.post("/attempts/{attempt_id}/cancel", response_model=ContactAttempt)
async def cancel_attempt(
    session: SessionDep,
    attempt_id: UUID,
    request: CancelAttemptRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await contact_service.cancel_attempt(
            session,
            attempt_id=attempt_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/attempts/{attempt_id}/resolve-uncertain",
    response_model=ContactAttempt,
)
async def resolve_uncertain_attempt(
    session: SessionDep,
    attempt_id: UUID,
    request: ResolveUncertainAttemptRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await contact_service.resolve_uncertain_attempt(
            session,
            attempt_id=attempt_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/slots/{slot_id}/manual-outcome",
    response_model=ManualOutcomeResponse,
)
async def record_manual_outcome(
    session: SessionDep,
    slot_id: UUID,
    request: ManualOutcomeRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await contact_service.record_manual_outcome(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/cases/{case_id}/notify-change",
    response_model=NotifyChangeResponse,
    status_code=202,
)
async def notify_case_change(
    session: SessionDep,
    case_id: UUID,
    request: NotifyChangeRequest,
    idempotency_key: IdempotencyKeyDep,
    settings: SettingsDep,
    voice_call: VoiceCallDep,
) -> JSONResponse:
    return json_response(
        await contact_service.notify_change(
            session,
            case_id=case_id,
            request=request,
            idempotency_key=idempotency_key,
            settings=settings,
            voice_call=voice_call,
        )
    )
