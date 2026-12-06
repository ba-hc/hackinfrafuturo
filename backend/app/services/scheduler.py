"""Scheduler determinista de la coordinación quirúrgica.

El scheduler no hace I/O externo dentro de transacciones: delega los despachos
a ``contact_service``, que registra el intento antes de llamar y persiste el
resultado en una transacción posterior.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.adapters.protocols import (
    TelephonyLookupPort,
    TranscriptExtractorPort,
    VoiceCallPort,
)
from app.core.config import Settings
from app.core.time import ensure_santiago, now_santiago
from app.db.engine import write_transaction
from app.db.models import ContactAttemptORM
from app.schemas.common import ActorType, AlertSeverity, AttemptTechnicalStatus
from app.services import contact_service, decisions_service
from app.services.events_helper import record_event

logger = logging.getLogger(__name__)


class CoordinatorScheduler:
    """Ejecuta un tick idempotente de recuperación, despacho, polling y plazos."""

    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        settings: Settings | None = None,
        voice_call: VoiceCallPort | None = None,
        telephony_lookup: TelephonyLookupPort | None = None,
        transcript_extractor: TranscriptExtractorPort | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings
        self.voice_call = voice_call
        self.telephony_lookup = telephony_lookup
        self.transcript_extractor = transcript_extractor
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    def configure(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        voice_call: VoiceCallPort,
        telephony_lookup: TelephonyLookupPort,
        transcript_extractor: TranscriptExtractorPort,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings
        self.voice_call = voice_call
        self.telephony_lookup = telephony_lookup
        self.transcript_extractor = transcript_extractor

    def _require_configured(self) -> tuple[
        async_sessionmaker[AsyncSession],
        Settings,
        VoiceCallPort,
        TelephonyLookupPort,
        TranscriptExtractorPort,
    ]:
        if (
            self.session_factory is None
            or self.settings is None
            or self.voice_call is None
            or self.telephony_lookup is None
            or self.transcript_extractor is None
        ):
            raise RuntimeError("El scheduler no está configurado")
        return (
            self.session_factory,
            self.settings,
            self.voice_call,
            self.telephony_lookup,
            self.transcript_extractor,
        )

    async def start(self) -> None:
        """Recupera el estado persistido y lanza el bucle periódico."""
        self._require_configured()
        await self.recover_on_startup()
        if self._task is not None and not self._task.done():
            return
        self._stop_event = asyncio.Event()
        self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _run_loop(self) -> None:
        _, settings, _, _, _ = self._require_configured()
        while not self._stop_event.is_set():
            try:
                await self.tick()
            except Exception:
                logger.exception("Fallo no controlado en el tick del scheduler")
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=settings.scheduler_poll_interval_seconds,
                )
            except TimeoutError:
                continue

    async def run_once(self, now: datetime | None = None) -> None:
        await self.tick(now)

    async def recover_on_startup(self) -> None:
        """Nunca re-marca a ciegas un intento que quedó ``dispatching``."""
        session_factory, settings, voice_call, telephony, extractor = (
            self._require_configured()
        )
        now = now_santiago()
        async with session_factory() as session:
            dispatching_ids = list(
                (
                    await session.scalars(
                        select(ContactAttemptORM.id).where(
                            ContactAttemptORM.technical_status
                            == AttemptTechnicalStatus.DISPATCHING.value
                        )
                    )
                ).all()
            )
            if session.in_transaction():
                await session.commit()
            for attempt_id in dispatching_ids:
                try:
                    async with write_transaction(session) as transaction:
                        current = await transaction.get(
                            ContactAttemptORM, attempt_id
                        )
                        if (
                            current is None
                            or current.technical_status
                            != AttemptTechnicalStatus.DISPATCHING.value
                        ):
                            continue
                        if (
                            current.elevenlabs_conversation_id is not None
                            or current.twilio_call_sid is not None
                        ):
                            current.technical_status = (
                                AttemptTechnicalStatus.IN_PROGRESS.value
                            )
                            current.updated_at = now
                            continue
                        current.technical_status = (
                            AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value
                        )
                        current.error_detail = (
                            "El backend se reinició sin confirmación del proveedor."
                        )
                        current.updated_at = now
                        await decisions_service.create_alert(
                            transaction,
                            slot_id=current.slot_id,
                            severity=AlertSeverity.HIGH.value,
                            category="uncertain_provider_dispatch",
                            reason=(
                                "El backend se reinició con un despacho sin "
                                "confirmación; no se reintenta a ciegas."
                            ),
                            case_id=current.case_id,
                            offer_id=current.offer_id,
                            attempt_id=current.id,
                        )
                        await record_event(
                            transaction,
                            event_type="dispatch_recovered_as_uncertain",
                            summary=(
                                "La recuperación marcó el despacho como incierto "
                                "para revisión humana."
                            ),
                            actor_type=ActorType.SYSTEM,
                            slot_id=current.slot_id,
                            case_id=current.case_id,
                            patient_id=current.patient_id,
                            candidate_id=current.candidate_id,
                            offer_id=current.offer_id,
                            attempt_id=current.id,
                            occurred_at=now,
                        )
                except Exception:
                    logger.exception(
                        "No se pudo recuperar el intento %s", attempt_id
                    )
            await decisions_service.expire_due_citations(session, now)
            await self._dispatch_due(session, settings, voice_call, now)
            await contact_service.poll_in_progress_attempts(
                session,
                settings=settings,
                voice_call=voice_call,
                telephony_lookup=telephony,
                transcript_extractor=extractor,
                now=now,
            )

    async def tick(self, now: datetime | None = None) -> None:
        session_factory, settings, voice_call, telephony, extractor = (
            self._require_configured()
        )
        resolved_now = ensure_santiago(now) if now is not None else now_santiago()
        async with session_factory() as session:
            await decisions_service.expire_due_citations(session, resolved_now)
            await contact_service.finalize_expired_in_progress_attempts(
                session, resolved_now
            )
            await self._dispatch_due(session, settings, voice_call, resolved_now)
            await contact_service.poll_in_progress_attempts(
                session,
                settings=settings,
                voice_call=voice_call,
                telephony_lookup=telephony,
                transcript_extractor=extractor,
                now=resolved_now,
            )

    async def _dispatch_due(
        self,
        session: AsyncSession,
        settings: Settings,
        voice_call: VoiceCallPort,
        now: datetime,
    ) -> None:
        attempt_ids = await contact_service.due_scheduled_attempt_ids(
            session, now=now
        )
        for attempt_id in attempt_ids:
            try:
                await contact_service.dispatch_scheduled_attempt(
                    session,
                    attempt_id=attempt_id,
                    settings=settings,
                    voice_call=voice_call,
                    now=now,
                )
            except Exception:
                logger.exception(
                    "No se pudo despachar el intento %s; se continúa con la cola",
                    attempt_id,
                )
