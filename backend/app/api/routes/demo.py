"""Endpoints locales de demostración (reinicio de datos y ajuste de voz)."""

from __future__ import annotations

from datetime import datetime
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.api.deps import OptionalIdempotencyKeyDep, SessionDep, SettingsDep
from app.core.config import Settings
from app.core.time import now_santiago
from app.db import models as _models  # noqa: F401
from app.db.engine import Base, write_transaction

router = APIRouter(prefix="/demo", tags=["demo"])

_VOICE_SPEED_MIN = 0.7
_VOICE_SPEED_MAX = 1.2
_AGENT_PATH = "/v1/convai/agents/{agent_id}"


class DemoResetResponse(BaseModel):
    """Respuesta tras vaciar los registros locales de demostración."""

    status: str
    tables_cleared: int
    reset_at: datetime


class DemoVoiceSpeedResponse(BaseModel):
    """Estado actual de la velocidad hablada de Eloísa en ElevenLabs."""

    speed: float
    min: float = _VOICE_SPEED_MIN
    max: float = _VOICE_SPEED_MAX
    available: bool
    detail: str | None = None


class DemoVoiceSpeedUpdate(BaseModel):
    """Nueva velocidad de habla solicitada desde la configuración local."""

    speed: float = Field(..., ge=_VOICE_SPEED_MIN, le=_VOICE_SPEED_MAX)


def _elevenlabs_credentials(settings: Settings) -> tuple[str, str, str] | None:
    if settings.elevenlabs_api_key is None or not settings.elevenlabs_agent_id:
        return None
    api_key = settings.elevenlabs_api_key.get_secret_value().strip()
    agent_id = settings.elevenlabs_agent_id.strip()
    if not api_key or not agent_id:
        return None
    return settings.elevenlabs_base_url.rstrip("/"), api_key, agent_id


def _extract_tts_speed(payload: object, fallback: float = 1.0) -> float:
    if not isinstance(payload, dict):
        return fallback
    cc = payload.get("conversation_config")
    if not isinstance(cc, dict):
        return fallback
    tts = cc.get("tts")
    if not isinstance(tts, dict):
        return fallback
    raw = tts.get("speed")
    if isinstance(raw, int | float):
        clamped = max(_VOICE_SPEED_MIN, min(_VOICE_SPEED_MAX, float(raw)))
        return round(clamped, 2)
    return fallback


@router.post("/reset", response_model=DemoResetResponse)
async def reset_demo_database(
    session: SessionDep,
    _idempotency_key: OptionalIdempotencyKeyDep = None,
) -> DemoResetResponse:
    """Elimina tablas, cupos, intentos, alertas, candidatos y eventos locales."""
    cleared = 0
    async with write_transaction(session) as transaction:
        await transaction.execute(text("PRAGMA foreign_keys = OFF"))
        try:
            for table in reversed(Base.metadata.sorted_tables):
                await transaction.execute(table.delete())
                cleared += 1
        finally:
            await transaction.execute(text("PRAGMA foreign_keys = ON"))
    return DemoResetResponse(
        status="ok",
        tables_cleared=cleared,
        reset_at=now_santiago(),
    )


@router.get("/voice-speed", response_model=DemoVoiceSpeedResponse)
async def get_demo_voice_speed(settings: SettingsDep) -> DemoVoiceSpeedResponse:
    """Consulta la velocidad actual de habla de Eloísa en ElevenLabs."""
    creds = _elevenlabs_credentials(settings)
    if creds is None:
        return DemoVoiceSpeedResponse(
            speed=1.0,
            available=False,
            detail="ElevenLabs no está configurado en el backend local.",
        )

    base_url, api_key, agent_id = creds
    path = _AGENT_PATH.format(agent_id=quote(agent_id, safe=""))
    try:
        async with httpx.AsyncClient(base_url=base_url, timeout=10.0) as client:
            response = await client.get(path, headers={"xi-api-key": api_key})
    except (httpx.TimeoutException, httpx.TransportError) as exc:
        raise HTTPException(
            status_code=502,
            detail="No se pudo consultar la velocidad de voz en ElevenLabs.",
        ) from exc

    if not 200 <= response.status_code < 300:
        raise HTTPException(
            status_code=502,
            detail="No se pudo consultar la velocidad de voz en ElevenLabs.",
        )

    return DemoVoiceSpeedResponse(
        speed=_extract_tts_speed(response.json()),
        available=True,
    )


@router.patch("/voice-speed", response_model=DemoVoiceSpeedResponse)
async def update_demo_voice_speed(
    body: DemoVoiceSpeedUpdate,
    settings: SettingsDep,
) -> DemoVoiceSpeedResponse:
    """Actualiza la velocidad de habla (tts.speed) de Eloísa en ElevenLabs."""
    creds = _elevenlabs_credentials(settings)
    if creds is None:
        raise HTTPException(
            status_code=503,
            detail="ElevenLabs no está configurado en el backend local.",
        )

    base_url, api_key, agent_id = creds
    path = _AGENT_PATH.format(agent_id=quote(agent_id, safe=""))
    target = round(body.speed, 2)
    payload = {"conversation_config": {"tts": {"speed": target}}}

    try:
        async with httpx.AsyncClient(base_url=base_url, timeout=10.0) as client:
            response = await client.patch(
                path,
                headers={"xi-api-key": api_key},
                json=payload,
            )
    except (httpx.TimeoutException, httpx.TransportError) as exc:
        raise HTTPException(
            status_code=502,
            detail="No se pudo actualizar la velocidad de voz en ElevenLabs.",
        ) from exc

    if not 200 <= response.status_code < 300:
        raise HTTPException(
            status_code=502,
            detail="No se pudo actualizar la velocidad de voz en ElevenLabs.",
        )

    confirmed = _extract_tts_speed(response.json(), fallback=target)
    return DemoVoiceSpeedResponse(speed=confirmed, available=True)
