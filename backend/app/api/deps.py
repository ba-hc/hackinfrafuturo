"""Dependencias de la API: sesión, configuración e idempotencia."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.adapters.protocols import (
    TelephonyLookupPort,
    TranscriptExtractorPort,
    VoiceCallPort,
)
from app.core.config import Settings
from app.core.errors import ValidationError


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_voice_call(request: Request) -> VoiceCallPort:
    return request.app.state.voice_call


def get_telephony_lookup(request: Request) -> TelephonyLookupPort:
    return request.app.state.telephony_lookup


def get_transcript_extractor(request: Request) -> TranscriptExtractorPort:
    return request.app.state.transcript_extractor


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    session_factory = request.app.state.session_factory
    async with session_factory() as session:
        yield session


def _normalize_uuid_header(value: str, header_name: str) -> str:
    try:
        return str(UUID(value))
    except (TypeError, ValueError) as error:
        raise ValidationError(
            f"El header {header_name} debe contener un UUID válido.",
            details={"field": header_name, "value": value},
        ) from error


async def require_idempotency_key(
    idempotency_key: Annotated[
        str | None, Header(alias="Idempotency-Key")
    ] = None,
) -> str:
    if idempotency_key is None:
        raise ValidationError(
            "El header Idempotency-Key es obligatorio para esta operación.",
            details={"field": "Idempotency-Key"},
        )
    return _normalize_uuid_header(idempotency_key, "Idempotency-Key")


async def optional_idempotency_key(
    idempotency_key: Annotated[
        str | None, Header(alias="Idempotency-Key")
    ] = None,
) -> str | None:
    if idempotency_key is None:
        return None
    return _normalize_uuid_header(idempotency_key, "Idempotency-Key")


SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
IdempotencyKeyDep = Annotated[str, Depends(require_idempotency_key)]
OptionalIdempotencyKeyDep = Annotated[
    str | None, Depends(optional_idempotency_key)
]
VoiceCallDep = Annotated[VoiceCallPort, Depends(get_voice_call)]
TelephonyLookupDep = Annotated[
    TelephonyLookupPort, Depends(get_telephony_lookup)
]
TranscriptExtractorDep = Annotated[
    TranscriptExtractorPort, Depends(get_transcript_extractor)
]
