"""Endpoints de tablas quirúrgicas, revisión y cierre de jornada."""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from app.api.deps import IdempotencyKeyDep, SessionDep
from app.api.routes import json_response
from app.schemas.api import (
    CreateTableRequest,
    TableCloseRequest,
    TableListResponse,
    TableReviewRequest,
    UpdateTableRequest,
)
from app.schemas.common import CreateTableMode, TableStatus
from app.schemas.entities import SurgicalTable
from app.services import tables_service

router = APIRouter(tags=["tables"])


@router.get("/tables", response_model=TableListResponse)
async def list_tables(
    session: SessionDep,
    mode: CreateTableMode | None = None,
    service_date: Annotated[date | None, Query(alias="date")] = None,
    start_date: date | None = None,
    status: TableStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> TableListResponse:
    return await tables_service.list_tables(
        session,
        mode=mode,
        service_date=service_date,
        start_date=start_date,
        status=status,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/tables",
    response_model=SurgicalTable,
    status_code=201,
)
async def create_table(
    session: SessionDep,
    request: CreateTableRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.create_table(
            session, request=request, idempotency_key=idempotency_key
        )
    )


@router.get("/tables/{table_id}", response_model=SurgicalTable)
async def get_table(session: SessionDep, table_id: UUID) -> SurgicalTable:
    return await tables_service.get_table(session, table_id)


@router.patch("/tables/{table_id}", response_model=SurgicalTable)
async def update_table(
    session: SessionDep,
    table_id: UUID,
    request: UpdateTableRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.update_table(
            session,
            table_id=table_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post("/tables/{table_id}/review", response_model=SurgicalTable)
async def review_table(
    session: SessionDep,
    table_id: UUID,
    request: TableReviewRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.review_table(
            session,
            table_id=table_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post("/tables/{table_id}/close", response_model=SurgicalTable)
async def close_table(
    session: SessionDep,
    table_id: UUID,
    request: TableCloseRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.close_table(
            session,
            table_id=table_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
