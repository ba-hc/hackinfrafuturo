"""Endpoints de pacientes preparados (candidatos)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from app.api.deps import IdempotencyKeyDep, SessionDep
from app.api.routes import json_response
from app.schemas.api import (
    CandidateListResponse,
    CreateCandidateRequest,
    UpdateCandidateRequest,
)
from app.schemas.common import CandidateStatus
from app.schemas.entities import Candidate
from app.services import tables_service

router = APIRouter(tags=["candidates"])


@router.get("/candidates", response_model=CandidateListResponse)
async def list_candidates(
    session: SessionDep,
    specialty: Annotated[str | None, Query(pattern=r"^[a-z][a-z0-9_]*$")] = None,
    status: CandidateStatus | None = None,
    is_reserve: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> CandidateListResponse:
    return await tables_service.list_candidates(
        session,
        specialty=specialty,
        status=status,
        is_reserve=is_reserve,
        limit=limit,
        offset=offset,
    )


@router.post("/candidates", response_model=Candidate, status_code=201)
async def create_candidate(
    session: SessionDep,
    request: CreateCandidateRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.create_candidate(
            session,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.get("/candidates/{candidate_id}", response_model=Candidate)
async def get_candidate(session: SessionDep, candidate_id: UUID) -> Candidate:
    return await tables_service.get_candidate(session, candidate_id)


@router.patch("/candidates/{candidate_id}", response_model=Candidate)
async def update_candidate(
    session: SessionDep,
    candidate_id: UUID,
    request: UpdateCandidateRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.update_candidate(
            session,
            candidate_id=candidate_id,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
