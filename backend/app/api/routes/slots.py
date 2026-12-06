"""Endpoints de cupos quirúrgicos: alta, edición, borrado y cierre."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse

from app.api.deps import IdempotencyKeyDep, SessionDep
from app.api.routes import json_response
from app.schemas.api import (
    CreateSlotRequest,
    SlotCloseRequest,
    UpdateSlotRequest,
)
from app.schemas.entities import SurgicalSlot
from app.services import tables_service

router = APIRouter(tags=["slots"])


@router.post(
    "/tables/{table_id}/slots",
    response_model=SurgicalSlot,
    status_code=201,
)
async def create_slot(
    session: SessionDep,
    table_id: UUID,
    request: CreateSlotRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.create_slot(
            session,
            table_id=table_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.patch("/slots/{slot_id}", response_model=SurgicalSlot)
async def update_slot(
    session: SessionDep,
    slot_id: UUID,
    request: UpdateSlotRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.update_slot(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.delete("/slots/{slot_id}", status_code=204)
async def delete_slot(
    session: SessionDep,
    slot_id: UUID,
    expected_version: Annotated[int, Query(ge=1)],
    idempotency_key: IdempotencyKeyDep,
) -> Response:
    await tables_service.delete_slot(
        session,
        slot_id=slot_id,
        expected_version=expected_version,
        idempotency_key=idempotency_key,
    )
    return Response(status_code=204)


@router.post("/slots/{slot_id}/close", response_model=SurgicalSlot)
async def close_slot(
    session: SessionDep,
    slot_id: UUID,
    request: SlotCloseRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.close_slot(
            session,
            slot_id=slot_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
