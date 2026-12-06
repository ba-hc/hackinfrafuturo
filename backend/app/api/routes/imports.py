"""Endpoints de plantillas CSV e importación en dos fases."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile
from fastapi.responses import JSONResponse

from app.api.deps import (
    IdempotencyKeyDep,
    OptionalIdempotencyKeyDep,
    SessionDep,
    SettingsDep,
)
from app.api.routes import json_response
from app.schemas.api import (
    ImportCandidatesCommitRequest,
    ImportCandidatesCommitResponse,
    ImportCandidatesPreviewResponse,
    ImportTableCommitRequest,
    ImportTableCommitResponse,
    ImportTablePreviewResponse,
)
from app.services import tables_service

router = APIRouter(tags=["imports"])


@router.get("/imports/templates/surgical-table.csv")
async def download_surgical_table_template() -> Response:
    return Response(
        content=tables_service.download_surgical_table_template(),
        media_type="text/csv",
    )


@router.get("/imports/templates/prepared-candidates.csv")
async def download_prepared_candidates_template() -> Response:
    return Response(
        content=tables_service.download_prepared_candidates_template(),
        media_type="text/csv",
    )


@router.post(
    "/imports/tables/preview",
    response_model=ImportTablePreviewResponse,
)
async def preview_table_import(
    session: SessionDep,
    settings: SettingsDep,
    idempotency_key: OptionalIdempotencyKeyDep,
    file: Annotated[UploadFile, File()],
) -> ImportTablePreviewResponse:
    return await tables_service.preview_table_import(
        session,
        file=file,
        settings=settings,
    )


@router.post(
    "/imports/candidates/preview",
    response_model=ImportCandidatesPreviewResponse,
)
async def preview_candidates_import(
    session: SessionDep,
    settings: SettingsDep,
    idempotency_key: OptionalIdempotencyKeyDep,
    file: Annotated[UploadFile, File()],
) -> ImportCandidatesPreviewResponse:
    return await tables_service.preview_candidates_import(
        session,
        file=file,
        settings=settings,
    )


@router.post(
    "/imports/tables/commit",
    response_model=ImportTableCommitResponse,
)
async def commit_table_import(
    session: SessionDep,
    request: ImportTableCommitRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.commit_table_import(
            session,
            request=request,
            idempotency_key=idempotency_key,
        )
    )


@router.post(
    "/imports/candidates/commit",
    response_model=ImportCandidatesCommitResponse,
)
async def commit_candidates_import(
    session: SessionDep,
    request: ImportCandidatesCommitRequest,
    idempotency_key: IdempotencyKeyDep,
) -> JSONResponse:
    return json_response(
        await tables_service.commit_candidates_import(
            session,
            request=request,
            idempotency_key=idempotency_key,
        )
    )
