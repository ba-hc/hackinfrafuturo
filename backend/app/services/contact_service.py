"""Despacho, consulta y aplicación de resultados de contacto.

El módulo mantiene una regla estricta: el intento se registra y confirma en
SQLite antes de llamar al proveedor, y la llamada externa nunca ocurre dentro
de ``write_transaction`` ni de ``run_idempotent``.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.adapters.mistral import ExtractionValidationError
from app.adapters.protocols import (
    ConversationDetail,
    OutboundCallRequest,
    OutboundCallResult,
    TelephonyLookupPort,
    TranscriptExtractionResult,
    TranscriptExtractorPort,
    TwilioCallStatus,
    VoiceCallPort,
)
from app.core.config import Settings
from app.core.errors import (
    InvalidStateTransitionError,
    NotFoundError,
    ProviderUnavailableError,
    SyntheticPhoneNotCallableError,
    ValidationError,
    VersionConflictError,
)
from app.core.time import ensure_santiago, now_santiago
from app.db.engine import write_transaction
from app.db.models import (
    AlertORM,
    CandidateORM,
    ContactAttemptORM,
    DecisionORM,
    IdempotencyRecordORM,
    PatientORM,
    ReplacementOfferORM,
    SurgicalCaseORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)
from app.domain.phone_policy import ensure_callable_in_live_mode
from app.domain.state_machines import validate_conversational_invariants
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
from app.schemas.common import (
    ActorType,
    AlertCategory,
    AlertResolutionAction,
    AlertSeverity,
    AlertStatus,
    AnsweredByType,
    AttemptTechnicalStatus,
    CaseRole,
    CaseStatus,
    ContactChannel,
    ContactPurpose,
    ContactRequestPurpose,
    ConversationalOutcome,
    DecisionType,
    OfferStage,
    OfferStatus,
    SlotStatus,
    TableStatus,
    UncertainResolution,
)
from app.schemas.entities import ContactAttempt, ExtractedPayload
from app.services import decisions_service
from app.services.events_helper import record_event
from app.services.idempotency import run_idempotent, serialize_body
from app.services.mappers import (
    to_alert_schema,
    to_attempt_schema,
    to_case_schema,
)

ACTOR = "Coordinación de pabellones"

logger = logging.getLogger(__name__)

ACTIVE_ATTEMPT_STATUSES = {
    AttemptTechnicalStatus.DISPATCHING.value,
    AttemptTechnicalStatus.INITIATED.value,
    AttemptTechnicalStatus.IN_PROGRESS.value,
}
RETRYABLE_ATTEMPT_STATUSES = {
    AttemptTechnicalStatus.SCHEDULED.value,
    AttemptTechnicalStatus.BUSY.value,
    AttemptTechnicalStatus.NO_ANSWER.value,
    AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION.value,
    AttemptTechnicalStatus.CALL_DROPPED.value,
    AttemptTechnicalStatus.PROVIDER_FAILED.value,
}
CANCELLABLE_ATTEMPT_STATUSES = {
    AttemptTechnicalStatus.SCHEDULED.value,
    AttemptTechnicalStatus.DISPATCHING.value,
    AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
    AttemptTechnicalStatus.BUSY.value,
    AttemptTechnicalStatus.NO_ANSWER.value,
    AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION.value,
    AttemptTechnicalStatus.CALL_DROPPED.value,
    AttemptTechnicalStatus.PROVIDER_FAILED.value,
}
CONTACTABLE_SLOT_STATUSES = {
    SlotStatus.SCHEDULED.value,
    SlotStatus.CONFIRMED.value,
    SlotStatus.AT_RISK.value,
    SlotStatus.REASSIGNMENT_PENDING.value,
    SlotStatus.REASSIGNED.value,
}
TERMINAL_SLOT_STATUSES = {SlotStatus.COMPLETED.value, SlotStatus.SUSPENDED.value}
REASSIGNED_SLOT_STATUSES = {
    SlotStatus.REASSIGNMENT_PENDING.value,
    SlotStatus.REASSIGNED.value,
}
PENDING_CONVERSATION_STATUSES = {
    "processing",
    "in_progress",
    "ongoing",
    "queued",
    "ringing",
    "initiated",
    "connected",
}
PENDING_TELEPHONY_STATUSES = {
    "queued",
    "ringing",
    "in-progress",
    "in_progress",
    "initiated",
    "connected",
}
_CONFIRMING_PURPOSES = {
    ContactPurpose.NOTICE.value,
    ContactPurpose.CONFIRMATION.value,
    ContactPurpose.NOTICE_AND_CONFIRMATION.value,
}

_IN_FLIGHT: set[str] = set()


def _not_found(resource: str, identifier: str) -> NotFoundError:
    return NotFoundError(
        "No existe el recurso solicitado.",
        details={"resource": resource, f"{resource}_id": identifier},
    )


def _check_version(entity: Any, expected_version: int, *, resource: str | None = None) -> None:
    if entity.version != expected_version:
        details: dict[str, Any] = {
            "expected_version": expected_version,
            "current_version": entity.version,
        }
        if resource is not None:
            details["resource"] = resource
        raise VersionConflictError(
            "La versión enviada no coincide con la versión actual.",
            details=details,
        )


def _ensure_table_not_closed(table: SurgicalTableORM, action: str) -> None:
    if table.status == TableStatus.CLOSED.value:
        raise InvalidStateTransitionError(
            "La acción no está permitida para una tabla cerrada.",
            details={"current_status": table.status, "attempted_action": action},
        )


def _ensure_phone_callable(phone: str, settings: Settings) -> None:
    ensure_callable_in_live_mode(
        phone,
        settings.voice_provider_mode,
        settings.synthetic_phone_prefix,
    )


def _purpose_from_request(purpose: ContactRequestPurpose) -> ContactPurpose:
    return ContactPurpose(purpose.value)


def _touch(entity: Any, now: datetime) -> None:
    entity.version += 1
    entity.updated_at = now


async def _close_read_transaction(session: AsyncSession) -> None:
    """Cierra una lectura implícita antes de abrir ``BEGIN IMMEDIATE``."""
    if session.in_transaction():
        await session.commit()


async def _load_slot_table(
    session: AsyncSession, slot_id: str
) -> tuple[SurgicalSlotORM, SurgicalTableORM]:
    slot = await session.get(SurgicalSlotORM, slot_id)
    if slot is None:
        raise _not_found("slot", slot_id)
    table = await session.get(SurgicalTableORM, slot.table_id)
    if table is None:
        raise _not_found("table", slot.table_id)
    return slot, table


async def _load_attempt_context(
    session: AsyncSession, attempt_id: str
) -> tuple[
    ContactAttemptORM,
    SurgicalSlotORM,
    SurgicalTableORM,
    PatientORM,
    SurgicalCaseORM | None,
    ReplacementOfferORM | None,
]:
    attempt = await session.get(ContactAttemptORM, attempt_id)
    if attempt is None:
        raise _not_found("attempt", attempt_id)
    slot, table = await _load_slot_table(session, attempt.slot_id)
    patient = await session.get(PatientORM, attempt.patient_id)
    if patient is None:
        raise _not_found("patient", attempt.patient_id)
    case = (
        await session.get(SurgicalCaseORM, attempt.case_id)
        if attempt.case_id is not None
        else None
    )
    offer = (
        await session.get(ReplacementOfferORM, attempt.offer_id)
        if attempt.offer_id is not None
        else None
    )
    return attempt, slot, table, patient, case, offer


async def _next_attempt_number(
    session: AsyncSession,
    *,
    slot_id: str,
    case_id: str | None,
    offer_id: str | None,
    purpose: str,
) -> int:
    conditions = [
        ContactAttemptORM.slot_id == slot_id,
        ContactAttemptORM.purpose == purpose,
    ]
    if offer_id is not None:
        conditions.append(ContactAttemptORM.offer_id == offer_id)
    elif case_id is not None:
        conditions.append(ContactAttemptORM.case_id == case_id)
    current = await session.scalar(
        select(func.max(ContactAttemptORM.attempt_number)).where(*conditions)
    )
    return (current or 0) + 1


async def _find_active_attempt(
    session: AsyncSession,
    *,
    slot_id: str,
    case_id: str | None,
    offer_id: str | None,
    purpose: str | None = None,
) -> ContactAttemptORM | None:
    conditions = [
        ContactAttemptORM.slot_id == slot_id,
        ContactAttemptORM.technical_status.in_(ACTIVE_ATTEMPT_STATUSES),
    ]
    if offer_id is not None:
        conditions.append(ContactAttemptORM.offer_id == offer_id)
    elif case_id is not None:
        conditions.append(ContactAttemptORM.case_id == case_id)
    if purpose is not None:
        conditions.append(ContactAttemptORM.purpose == purpose)
    return await session.scalar(
        select(ContactAttemptORM)
        .where(*conditions)
        .order_by(ContactAttemptORM.created_at.desc())
        .limit(1)
    )


async def _find_uncertain_attempt(
    session: AsyncSession,
    *,
    slot_id: str,
    case_id: str | None,
    offer_id: str | None,
) -> ContactAttemptORM | None:
    conditions = [
        ContactAttemptORM.slot_id == slot_id,
        ContactAttemptORM.technical_status == AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
    ]
    if offer_id is not None:
        conditions.append(ContactAttemptORM.offer_id == offer_id)
    elif case_id is not None:
        conditions.append(ContactAttemptORM.case_id == case_id)
    return await session.scalar(
        select(ContactAttemptORM)
        .where(*conditions)
        .order_by(ContactAttemptORM.created_at.desc())
        .limit(1)
    )


def _dispatch_response(
    attempt: ContactAttemptORM,
    *,
    accepted_at: datetime,
    settings: Settings,
) -> ContactDispatchResponse:
    return ContactDispatchResponse(
        attempt=to_attempt_schema(attempt),
        accepted_at=accepted_at,
        poll_after_seconds=max(1, settings.poll_after_seconds),
    )


async def _store_idempotent_response(
    session: AsyncSession,
    *,
    operation: str,
    idempotency_key: str,
    status_code: int,
    body: Any,
) -> None:
    async with write_transaction(session) as transaction:
        record = await transaction.scalar(
            select(IdempotencyRecordORM).where(
                IdempotencyRecordORM.operation == operation,
                IdempotencyRecordORM.idempotency_key == idempotency_key,
            )
        )
        if record is not None:
            record.status_code = status_code
            record.response_json = serialize_body(body)


async def _create_attempt(
    session: AsyncSession,
    *,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    patient: PatientORM,
    case: SurgicalCaseORM | None,
    offer: ReplacementOfferORM | None,
    candidate: CandidateORM | None,
    purpose: ContactPurpose,
    now: datetime,
    technical_status: str = AttemptTechnicalStatus.DISPATCHING.value,
) -> ContactAttemptORM:
    attempt = ContactAttemptORM(
        slot_id=slot.id,
        case_id=case.id if case is not None else None,
        patient_id=patient.id,
        offer_id=offer.id if offer is not None else None,
        candidate_id=candidate.id if candidate is not None else None,
        purpose=purpose.value,
        channel=ContactChannel.VOICE_OUTBOUND.value,
        technical_status=technical_status,
        extraction_status="not_applicable",
        attempt_number=await _next_attempt_number(
            session,
            slot_id=slot.id,
            case_id=case.id if case is not None else None,
            offer_id=offer.id if offer is not None else None,
            purpose=purpose.value,
        ),
        scheduled_for=now,
        cutoff_at=(
            ensure_santiago(offer.citation_deadline_at)
            if offer is not None and offer.citation_deadline_at is not None
            else ensure_santiago(table.cutoff_at)
        ),
        started_at=now if technical_status == AttemptTechnicalStatus.DISPATCHING.value else None,
        destination_phone_e164=patient.phone_e164,
    )
    session.add(attempt)
    await session.flush()
    if (
        case is not None
        and case.status
        in {CaseStatus.PENDING_CONTACT.value, CaseStatus.CONTACT_IN_PROGRESS.value}
        and purpose.value in _CONFIRMING_PURPOSES
    ):
        case.status = CaseStatus.CONTACT_IN_PROGRESS.value
        _touch(case, now)
    await record_event(
        session,
        event_type="contact_attempt_registered",
        summary="El backend registró el intento de contacto antes de llamar.",
        actor_type=ActorType.SYSTEM,
        table_id=table.id,
        slot_id=slot.id,
        case_id=case.id if case is not None else None,
        patient_id=patient.id,
        candidate_id=candidate.id if candidate is not None else None,
        offer_id=offer.id if offer is not None else None,
        attempt_id=attempt.id,
        metadata={"purpose": purpose.value, "attempt_number": attempt.attempt_number},
        occurred_at=now,
    )
    return attempt


def _outbound_request(
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    patient: PatientORM,
    purpose: ContactPurpose,
) -> OutboundCallRequest:
    variables = {
        "patient_name": patient.full_name,
        "service_date": slot.service_date.isoformat(),
        "start_time": slot.start_time,
        "operating_room": slot.operating_room,
        "purpose": purpose.value,
    }
    if purpose is not ContactPurpose.CHANGE_NOTICE:
        variables["procedure_name"] = slot.procedure_name
    if purpose not in {
        ContactPurpose.CHANGE_NOTICE,
        ContactPurpose.AVAILABILITY_PROBE,
    }:
        variables["preop_instructions"] = slot.preop_instructions
    return OutboundCallRequest(
        attempt_id=UUID(attempt.id),
        to_number=attempt.destination_phone_e164,
        purpose=purpose,
        dynamic_variables=variables,
    )


async def _persist_dispatch_result(
    session: AsyncSession,
    *,
    attempt_id: str,
    result: OutboundCallResult,
    now: datetime,
    settings: Settings,
) -> ContactAttempt:
    async with write_transaction(session) as transaction:
        attempt, slot, table, _patient, case, offer = await _load_attempt_context(
            transaction, attempt_id
        )
        if attempt.technical_status != AttemptTechnicalStatus.DISPATCHING.value:
            return to_attempt_schema(attempt)

        candidate = (
            await transaction.get(CandidateORM, attempt.candidate_id)
            if attempt.candidate_id is not None
            else None
        )

        if result.accepted:
            attempt.technical_status = AttemptTechnicalStatus.IN_PROGRESS.value
            attempt.elevenlabs_conversation_id = result.conversation_id
            attempt.twilio_call_sid = result.call_sid
            attempt.error_detail = None
            attempt.started_at = attempt.started_at or now
            if (
                offer is not None
                and attempt.purpose == ContactPurpose.AVAILABILITY_PROBE.value
                and offer.status == OfferStatus.PROBE_PENDING.value
            ):
                offer.status = OfferStatus.PROBE_IN_PROGRESS.value
                _touch(offer, now)
            await record_event(
                transaction,
                event_type="contact_attempt_started",
                summary="El proveedor aceptó la llamada y el intento quedó en curso.",
                actor_type=ActorType.PROVIDER,
                table_id=table.id,
                slot_id=slot.id,
                case_id=attempt.case_id,
                patient_id=attempt.patient_id,
                candidate_id=attempt.candidate_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
                metadata={"technical_status": attempt.technical_status},
                occurred_at=now,
            )
        elif result.uncertain:
            attempt.technical_status = AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value
            attempt.error_detail = (
                result.raw_message
                or "El proveedor no confirmó si la solicitud de llamada fue aceptada."
            )
            attempt.next_retry_at = None
            attempt.ended_at = None
            await decisions_service.create_alert(
                transaction,
                slot_id=slot.id,
                severity=AlertSeverity.HIGH.value,
                category=AlertCategory.UNCERTAIN_PROVIDER_DISPATCH.value,
                reason="El proveedor no confirmó si la llamada fue enviada.",
                case_id=attempt.case_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
            )
            await record_event(
                transaction,
                event_type="contact_dispatch_uncertain",
                summary="El despacho quedó incierto y requiere revisión humana.",
                actor_type=ActorType.PROVIDER,
                table_id=table.id,
                slot_id=slot.id,
                case_id=attempt.case_id,
                patient_id=attempt.patient_id,
                candidate_id=attempt.candidate_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
                metadata={"error_code": result.error_code},
                occurred_at=now,
            )
        else:
            attempt.technical_status = AttemptTechnicalStatus.PROVIDER_FAILED.value
            attempt.error_detail = (
                result.raw_message
                or "El proveedor rechazó la solicitud de llamada."
            )
            attempt.ended_at = now
            if result.error_code == "provider_unavailable":
                await decisions_service.create_alert(
                    transaction,
                    slot_id=slot.id,
                    severity=AlertSeverity.HIGH.value,
                    category=AlertCategory.PROVIDER_OR_EXTRACTION_FAILURE.value,
                    reason="El proveedor de voz no está configurado o disponible.",
                    case_id=attempt.case_id,
                    offer_id=attempt.offer_id,
                    attempt_id=attempt.id,
                )
            await record_event(
                transaction,
                event_type="contact_provider_failed",
                summary="El proveedor rechazó la solicitud de llamada.",
                actor_type=ActorType.PROVIDER,
                table_id=table.id,
                slot_id=slot.id,
                case_id=attempt.case_id,
                patient_id=attempt.patient_id,
                candidate_id=attempt.candidate_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
                metadata={"error_code": result.error_code},
                occurred_at=now,
            )
            await _handle_no_contact_or_failure(
                transaction,
                attempt=attempt,
                slot=slot,
                table=table,
                case=case,
                offer=offer,
                candidate=candidate,
                now=now,
                technical_status=AttemptTechnicalStatus.PROVIDER_FAILED.value,
                conversational_outcome=ConversationalOutcome.NO_CONTACT,
                reason="provider_failed",
            )
        await transaction.flush()
        return to_attempt_schema(attempt)


async def _dispatch_attempt(
    session: AsyncSession,
    *,
    attempt_id: str,
    now: datetime,
    settings: Settings,
    voice_call: VoiceCallPort,
    telephony_lookup: TelephonyLookupPort | None = None,
    transcript_extractor: TranscriptExtractorPort | None = None,
) -> ContactAttempt | None:
    attempt, slot, _table, patient, _case, _offer = await _load_attempt_context(
        session, attempt_id
    )
    if attempt.technical_status != AttemptTechnicalStatus.DISPATCHING.value:
        await _close_read_transaction(session)
        return to_attempt_schema(attempt)
    await _close_read_transaction(session)
    purpose = ContactPurpose(attempt.purpose)
    try:
        result = await voice_call.start_outbound_call(
            _outbound_request(attempt, slot, patient, purpose)
        )
    except ProviderUnavailableError as error:
        result = OutboundCallResult(
            accepted=False,
            uncertain=False,
            error_code="provider_unavailable",
            raw_message=str(error),
        )
    except Exception:  # noqa: BLE001 - un fallo inesperado del puerto es incierto
        result = OutboundCallResult(
            accepted=False,
            uncertain=True,
            error_code="unexpected_adapter_error",
            raw_message="El adaptador de voz falló sin confirmar el envío.",
        )
    return await _persist_dispatch_result(
        session,
        attempt_id=attempt_id,
        result=result,
        now=now,
        settings=settings,
    )


async def _handle_no_contact_or_failure(
    session: AsyncSession,
    *,
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    case: SurgicalCaseORM | None,
    offer: ReplacementOfferORM | None,
    candidate: CandidateORM | None,
    now: datetime,
    technical_status: str,
    conversational_outcome: ConversationalOutcome,
    reason: str,
) -> AlertORM | None:
    attempt.technical_status = technical_status
    attempt.conversational_outcome = conversational_outcome.value
    attempt.next_retry_at = None
    if attempt.ended_at is None:
        attempt.ended_at = now
    attempt.updated_at = now

    if offer is not None:
        if offer.stage == "probe":
            offer.status = OfferStatus.PROBE_NO_CONTACT.value
            offer.closed_at = now
            offer.closed_reason = reason
            _touch(offer, now)
            if candidate is not None:
                await decisions_service.release_candidate(
                    session, candidate, slot_id=slot.id, now=now
                )
            return None
        if attempt.purpose == ContactPurpose.CITATION.value:
            if await _schedule_retry(
                session,
                attempt=attempt,
                slot=slot,
                table=table,
                case=None,
                offer=offer,
                candidate=candidate,
                now=now,
                next_at=now + timedelta(minutes=table.interval_minutes),
            ):
                return None
            return None

    if case is None:
        return None

    if case.status in {
        CaseStatus.COMPLETED.value,
        CaseStatus.SUSPENDED.value,
        CaseStatus.CANCELLED.value,
        CaseStatus.ALERT_REVIEW.value,
        CaseStatus.POSTPONED.value,
        CaseStatus.REJECTED.value,
        CaseStatus.UNCONFIRMED.value,
        CaseStatus.CONFIRMED.value,
    }:
        return None

    if attempt.purpose == ContactPurpose.CHANGE_NOTICE.value:
        await _schedule_retry(
            session,
            attempt=attempt,
            slot=slot,
            table=table,
            case=case,
            offer=None,
            candidate=None,
            now=now,
            next_at=now + timedelta(minutes=table.interval_minutes),
        )
        return None

    next_at = now + timedelta(minutes=table.interval_minutes)
    if await _schedule_retry(
        session,
        attempt=attempt,
        slot=slot,
        table=table,
        case=case,
        offer=None,
        candidate=None,
        now=now,
        next_at=next_at,
    ):
        case.status = CaseStatus.PENDING_CONTACT.value
        _touch(case, now)
        return None

    case.status = CaseStatus.UNCONFIRMED.value
    _touch(case, now)
    await _cancel_pending_attempts(
        session,
        slot_id=slot.id,
        case_id=case.id,
        offer_id=None,
        now=now,
        keep_attempt_id=attempt.id,
    )
    alert = await decisions_service.create_alert(
        session,
        slot_id=slot.id,
        severity=AlertSeverity.HIGH.value,
        category=AlertCategory.CUTOFF_UNCONFIRMED.value,
        reason="El caso original no confirmó antes del corte o del máximo de intentos.",
        case_id=case.id,
        attempt_id=attempt.id,
    )
    await decisions_service.mark_slot_at_risk(
        session,
        slot,
        table,
        now=now,
        reason="unconfirmed",
        auto_probe=True,
    )
    await record_event(
        session,
        event_type="case_unconfirmed",
        summary="El caso original quedó no confirmado al agotarse los intentos.",
        actor_type=ActorType.SYSTEM,
        table_id=table.id,
        slot_id=slot.id,
        case_id=case.id,
        patient_id=case.patient_id,
        attempt_id=attempt.id,
        alert_id=alert.id,
        metadata={"reason": reason},
        occurred_at=now,
    )
    return alert


async def _schedule_retry(
    session: AsyncSession,
    *,
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    case: SurgicalCaseORM | None,
    offer: ReplacementOfferORM | None,
    candidate: CandidateORM | None,
    now: datetime,
    next_at: datetime,
) -> bool:
    if attempt.attempt_number >= table.max_attempts:
        return False
    if next_at >= ensure_santiago(attempt.cutoff_at):
        return False
    if next_at >= ensure_santiago(table.cutoff_at) and offer is None:
        return False

    next_at = ensure_santiago(next_at)
    attempt.next_retry_at = next_at
    attempt.updated_at = now

    existing = await session.scalar(
        select(ContactAttemptORM)
        .where(
            ContactAttemptORM.slot_id == slot.id,
            ContactAttemptORM.purpose == attempt.purpose,
            ContactAttemptORM.technical_status == AttemptTechnicalStatus.SCHEDULED.value,
            (
                ContactAttemptORM.offer_id == attempt.offer_id
                if attempt.offer_id is not None
                else ContactAttemptORM.case_id == attempt.case_id
            ),
        )
        .limit(1)
    )
    if existing is not None:
        return True

    patient = await session.get(PatientORM, attempt.patient_id)
    if patient is None:
        raise _not_found("patient", attempt.patient_id)
    scheduled = ContactAttemptORM(
        slot_id=slot.id,
        case_id=case.id if case is not None else attempt.case_id,
        patient_id=attempt.patient_id,
        offer_id=offer.id if offer is not None else attempt.offer_id,
        candidate_id=candidate.id if candidate is not None else attempt.candidate_id,
        purpose=attempt.purpose,
        channel=ContactChannel.VOICE_OUTBOUND.value,
        technical_status=AttemptTechnicalStatus.SCHEDULED.value,
        extraction_status="not_applicable",
        attempt_number=attempt.attempt_number + 1,
        scheduled_for=next_at,
        cutoff_at=ensure_santiago(attempt.cutoff_at),
        destination_phone_e164=patient.phone_e164,
    )
    session.add(scheduled)
    await session.flush()
    await record_event(
        session,
        event_type="contact_retry_scheduled",
        summary="Se programó el siguiente intento dentro de la ventana.",
        actor_type=ActorType.SYSTEM,
        table_id=table.id,
        slot_id=slot.id,
        case_id=scheduled.case_id,
        patient_id=scheduled.patient_id,
        candidate_id=scheduled.candidate_id,
        offer_id=scheduled.offer_id,
        attempt_id=scheduled.id,
        metadata={
            "scheduled_for": next_at.isoformat(),
            "attempt_number": scheduled.attempt_number,
        },
        occurred_at=now,
    )
    return True


def _alert_category(
    *,
    outcome: ConversationalOutcome,
    payload: ExtractedPayload | None,
) -> str:
    if outcome is ConversationalOutcome.CRITICAL_RISK:
        return AlertCategory.CRITICAL_RISK.value
    if payload is not None:
        if payload.identity_verified is not True:
            return AlertCategory.IDENTITY_UNVERIFIED.value
        if payload.answered_by_type is AnsweredByType.UNAUTHORIZED_THIRD_PARTY:
            return AlertCategory.UNAUTHORIZED_THIRD_PARTY.value
        if payload.is_ambiguous:
            return AlertCategory.AMBIGUOUS_OUTCOME.value
        if payload.alert_reason:
            return AlertCategory.CLINICAL_QUESTION.value
    if outcome is ConversationalOutcome.REJECTED:
        return AlertCategory.REFUSAL_TO_CONTINUE.value
    return AlertCategory.AMBIGUOUS_OUTCOME.value


async def _cancel_pending_attempts(
    session: AsyncSession,
    *,
    slot_id: str,
    case_id: str | None,
    offer_id: str | None,
    now: datetime,
    keep_attempt_id: str | None = None,
) -> None:
    conditions = [
        ContactAttemptORM.slot_id == slot_id,
        ContactAttemptORM.technical_status.in_(
            {
                AttemptTechnicalStatus.SCHEDULED.value,
                AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
            }
        ),
    ]
    if offer_id is not None:
        conditions.append(ContactAttemptORM.offer_id == offer_id)
    elif case_id is not None:
        conditions.append(ContactAttemptORM.case_id == case_id)
    if keep_attempt_id is not None:
        conditions.append(ContactAttemptORM.id != keep_attempt_id)
    attempts = list((await session.scalars(select(ContactAttemptORM).where(*conditions))).all())
    for pending in attempts:
        pending.technical_status = AttemptTechnicalStatus.CANCELLED.value
        pending.next_retry_at = None
        pending.ended_at = now
        pending.updated_at = now
    await session.flush()


async def _mark_late_reappearance(
    session: AsyncSession,
    *,
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    case: SurgicalCaseORM,
    outcome: ConversationalOutcome,
    payload: ExtractedPayload | None,
    now: datetime,
) -> AlertORM:
    case.late_reappearance = True
    _touch(case, now)
    alert = await decisions_service.create_alert(
        session,
        slot_id=slot.id,
        severity=AlertSeverity.MEDIUM.value,
        category=AlertCategory.LATE_ORIGINAL_REAPPEARANCE.value,
        reason="El paciente original reapareció después de aprobado el reemplazo.",
        case_id=case.id,
        attempt_id=attempt.id,
        verbatim_quote=payload.verbatim_quote if payload is not None else None,
    )
    await record_event(
        session,
        event_type="late_original_reappearance",
        summary="El original reapareció; el reemplazo no se desplaza.",
        actor_type=ActorType.VOICE_AGENT,
        table_id=table.id,
        slot_id=slot.id,
        case_id=case.id,
        patient_id=case.patient_id,
        attempt_id=attempt.id,
        alert_id=alert.id,
        metadata={"conversational_outcome": outcome.value},
        occurred_at=now,
    )
    return alert


async def _apply_outcome(
    session: AsyncSession,
    *,
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    case: SurgicalCaseORM | None,
    offer: ReplacementOfferORM | None,
    candidate: CandidateORM | None,
    outcome: ConversationalOutcome,
    payload: ExtractedPayload | None,
    now: datetime,
    actor_type: ActorType,
) -> AlertORM | None:
    if attempt.purpose == ContactPurpose.CHANGE_NOTICE.value:
        if case is not None and case.status not in {
            CaseStatus.COMPLETED.value,
            CaseStatus.SUSPENDED.value,
            CaseStatus.CANCELLED.value,
        }:
            case.status = CaseStatus.RESCHEDULE_NOTIFIED.value
            _touch(case, now)
        return None

    is_late_original = (
        case is not None
        and case.role == CaseRole.ORIGINAL.value
        and outcome is not ConversationalOutcome.NO_CONTACT
        and (
            slot.status in REASSIGNED_SLOT_STATUSES
            or await decisions_service.has_active_approval(session, slot.id)
        )
    )
    if is_late_original:
        await _cancel_pending_attempts(
            session,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            now=now,
            keep_attempt_id=attempt.id,
        )
        late_alert = await _mark_late_reappearance(
            session,
            attempt=attempt,
            slot=slot,
            table=table,
            case=case,
            outcome=outcome,
            payload=payload,
            now=now,
        )
        if outcome is ConversationalOutcome.CRITICAL_RISK:
            case.status = CaseStatus.ALERT_REVIEW.value
            _touch(case, now)
            return await decisions_service.create_alert(
                session,
                slot_id=slot.id,
                severity=AlertSeverity.CRITICAL.value,
                category=AlertCategory.CRITICAL_RISK.value,
                reason=(
                    payload.alert_reason
                    if payload is not None and payload.alert_reason
                    else "Riesgo grave reportado durante la llamada."
                ),
                case_id=attempt.case_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
                verbatim_quote=payload.verbatim_quote if payload is not None else None,
            )
        return late_alert

    if outcome is ConversationalOutcome.CRITICAL_RISK:
        if case is not None:
            case.status = CaseStatus.ALERT_REVIEW.value
            _touch(case, now)
        await _cancel_pending_attempts(
            session,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            now=now,
            keep_attempt_id=attempt.id,
        )
        alert = await decisions_service.create_alert(
            session,
            slot_id=slot.id,
            severity=AlertSeverity.CRITICAL.value,
            category=AlertCategory.CRITICAL_RISK.value,
            reason=(
                payload.alert_reason
                if payload is not None and payload.alert_reason
                else "Riesgo grave reportado durante la llamada."
            ),
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            verbatim_quote=payload.verbatim_quote if payload is not None else None,
        )
        await decisions_service.mark_slot_at_risk(
            session,
            slot,
            table,
            now=now,
            reason="critical_risk",
            auto_probe=True,
        )
        return alert

    if outcome is ConversationalOutcome.CONFIRMED:
        if offer is not None:
            if offer.stage == "probe":
                offer.status = OfferStatus.PROBE_AVAILABLE.value
                offer.conditional_availability_notes = (
                    payload.conditional_availability_notes
                    if payload is not None
                    else None
                )
                _touch(offer, now)
                if candidate is not None:
                    await decisions_service.release_candidate(
                        session, candidate, slot_id=slot.id, now=now
                    )
                return None
            if attempt.purpose == ContactPurpose.CITATION.value:
                replacement = await decisions_service.confirm_citation(
                    session,
                    offer=offer,
                    candidate=candidate,
                    slot=slot,
                    table=table,
                    now=now,
                    identity_verified=(
                        payload.identity_verified if payload is not None else None
                    ),
                    reported_preparation=(
                        payload.reported_preparation.model_dump(mode="json")
                        if payload is not None and payload.reported_preparation is not None
                        else None
                    ),
                    alternative_availability=(
                        payload.alternative_availability if payload is not None else None
                    ),
                )
                attempt.case_id = replacement.id
                attempt.updated_at = now
                return None
        if case is None:
            return None
        case.identity_verified = (
            payload.identity_verified if payload is not None else None
        )
        if payload is not None and payload.reported_preparation is not None:
            case.reported_preparation = payload.reported_preparation.model_dump(
                mode="json"
            )
        if payload is not None:
            case.alternative_availability = payload.alternative_availability
        case.status = CaseStatus.CONFIRMED.value
        _touch(case, now)
        if case.role == CaseRole.ORIGINAL.value:
            if slot.status == SlotStatus.AT_RISK.value:
                await decisions_service.restore_original(
                    session,
                    slot,
                    table,
                    now=now,
                    reason="contact_confirmed",
                )
            elif slot.status in {SlotStatus.SCHEDULED.value, SlotStatus.CONFIRMED.value}:
                slot.status = SlotStatus.CONFIRMED.value
                slot.active_case_id = case.id
                slot.assignment_origin = "original"
                _touch(slot, now)
                await decisions_service.close_open_probes(
                    session, slot, now=now, reason="original_reconfirmed"
                )
        elif (
            case.role == CaseRole.REPLACEMENT.value
            and case.is_active_assignment
            and slot.status
            not in {
                SlotStatus.REASSIGNMENT_PENDING.value,
                SlotStatus.REASSIGNED.value,
            }
        ):
            slot.status = SlotStatus.CONFIRMED.value
            _touch(slot, now)
        return None

    if outcome is ConversationalOutcome.POSTPONED:
        if case is not None:
            case.status = CaseStatus.POSTPONED.value
            if payload is not None:
                case.identity_verified = payload.identity_verified
                case.alternative_availability = payload.alternative_availability
                if payload.reported_preparation is not None:
                    case.reported_preparation = payload.reported_preparation.model_dump(
                        mode="json"
                    )
            _touch(case, now)
        if offer is not None:
            if offer.stage == "probe":
                offer.status = OfferStatus.PROBE_DECLINED.value
                offer.closed_at = now
                offer.closed_reason = "postponed"
                _touch(offer, now)
                if candidate is not None:
                    await decisions_service.release_candidate(
                        session, candidate, slot_id=slot.id, now=now
                    )
            elif offer.status == OfferStatus.CITATION_IN_PROGRESS.value:
                await decisions_service.decline_or_expire_citation(
                    session,
                    offer=offer,
                    slot=slot,
                    table=table,
                    now=now,
                    closed_status=OfferStatus.CITATION_DECLINED.value,
                    closed_reason="citation_postponed",
                )
            return None
        await _cancel_pending_attempts(
            session,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=None,
            now=now,
            keep_attempt_id=attempt.id,
        )
        await decisions_service.mark_slot_at_risk(
            session,
            slot,
            table,
            now=now,
            reason="postponed",
            auto_probe=True,
        )
        return None

    if outcome is ConversationalOutcome.REJECTED:
        if case is not None:
            case.status = CaseStatus.REJECTED.value
            _touch(case, now)
        await _cancel_pending_attempts(
            session,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            now=now,
            keep_attempt_id=attempt.id,
        )
        alert = await decisions_service.create_alert(
            session,
            slot_id=slot.id,
            severity=AlertSeverity.HIGH.value,
            category=AlertCategory.REFUSAL_TO_CONTINUE.value,
            reason=(
                payload.alert_reason
                if payload is not None and payload.alert_reason
                else "La persona rechazó continuar."
            ),
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            verbatim_quote=payload.verbatim_quote if payload is not None else None,
        )
        if offer is not None:
            if offer.stage == "probe":
                offer.status = OfferStatus.PROBE_DECLINED.value
                offer.closed_at = now
                offer.closed_reason = "rejected"
                _touch(offer, now)
                if candidate is not None:
                    await decisions_service.release_candidate(
                        session, candidate, slot_id=slot.id, now=now
                    )
            elif offer.status == OfferStatus.CITATION_IN_PROGRESS.value:
                await decisions_service.decline_or_expire_citation(
                    session,
                    offer=offer,
                    slot=slot,
                    table=table,
                    now=now,
                    closed_status=OfferStatus.CITATION_DECLINED.value,
                    closed_reason="citation_rejected",
                )
            return alert
        await decisions_service.mark_slot_at_risk(
            session,
            slot,
            table,
            now=now,
            reason="rejected",
            auto_probe=True,
        )
        return alert

    if outcome is ConversationalOutcome.ALERT:
        if case is not None:
            case.status = CaseStatus.ALERT_REVIEW.value
            _touch(case, now)
        await _cancel_pending_attempts(
            session,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            now=now,
            keep_attempt_id=attempt.id,
        )
        category = _alert_category(outcome=outcome, payload=payload)
        alert = await decisions_service.create_alert(
            session,
            slot_id=slot.id,
            severity=(
                AlertSeverity.CRITICAL.value
                if category == AlertCategory.CLINICAL_QUESTION.value
                else AlertSeverity.HIGH.value
            ),
            category=category,
            reason=(
                payload.alert_reason
                if payload is not None and payload.alert_reason
                else "La conversación requiere revisión humana."
            ),
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            verbatim_quote=payload.verbatim_quote if payload is not None else None,
        )
        await decisions_service.mark_slot_at_risk(
            session,
            slot,
            table,
            now=now,
            reason="alert",
            auto_probe=True,
        )
        return alert

    if (
        offer is not None
        or case is None
        or case.role == CaseRole.ORIGINAL.value
    ):
        await _handle_no_contact_or_failure(
            session,
            attempt=attempt,
            slot=slot,
            table=table,
            case=case,
            offer=offer,
            candidate=candidate,
            now=now,
            technical_status=AttemptTechnicalStatus.COMPLETED.value,
            conversational_outcome=ConversationalOutcome.NO_CONTACT,
            reason="no_contact",
        )
    return None


def _is_stale(
    *,
    attempt: ContactAttemptORM,
    slot: SurgicalSlotORM,
    offer: ReplacementOfferORM | None,
    now: datetime,
) -> bool:
    if slot.status in TERMINAL_SLOT_STATUSES:
        return True
    if offer is not None:
        if offer.status in decisions_service.CLOSED_OFFER_STATUSES:
            return True
        if (
            attempt.purpose == ContactPurpose.CITATION.value
            and (
                offer.stage != OfferStage.CITATION.value
                or offer.status != OfferStatus.CITATION_IN_PROGRESS.value
            )
        ):
            return True
        if attempt.purpose == ContactPurpose.AVAILABILITY_PROBE.value and (
            offer.stage != OfferStage.PROBE.value
            or offer.status
            not in {
                OfferStatus.PROBE_PENDING.value,
                OfferStatus.PROBE_IN_PROGRESS.value,
            }
        ):
            return True
        if (
            offer.citation_deadline_at is not None
            and ensure_santiago(offer.citation_deadline_at) <= now
        ):
            return True
    if attempt.case_id is not None and slot.active_case_id != attempt.case_id:
        is_original = attempt.case_id == slot.original_case_id
        return not (is_original and (slot.status in REASSIGNED_SLOT_STATUSES or offer is None))
    return False


async def _persist_stale(
    session: AsyncSession,
    *,
    attempt: ContactAttemptORM,
    extraction: TranscriptExtractionResult | None,
    transcript: str | None,
    now: datetime,
) -> None:
    attempt.technical_status = AttemptTechnicalStatus.COMPLETED.value
    attempt.extraction_status = "stale_ignored"
    attempt.transcript = transcript
    if extraction is not None:
        attempt.conversational_outcome = extraction.conversational_outcome.value
        attempt.transcript_summary = extraction.transcript_summary
        attempt.extracted_payload = extraction.extracted_payload.model_dump(mode="json")
    attempt.ended_at = now
    attempt.updated_at = now
    await record_event(
        session,
        event_type="stale_contact_ignored",
        summary="Se ignoró una respuesta de contacto sobre una asignación obsoleta.",
        actor_type=ActorType.SYSTEM,
        slot_id=attempt.slot_id,
        case_id=attempt.case_id,
        patient_id=attempt.patient_id,
        candidate_id=attempt.candidate_id,
        offer_id=attempt.offer_id,
        attempt_id=attempt.id,
        occurred_at=now,
    )


async def _apply_extraction_result(
    session: AsyncSession,
    *,
    attempt_id: str,
    extraction: TranscriptExtractionResult,
    conversation: ConversationDetail,
    now: datetime,
) -> None:
    async with write_transaction(session) as transaction:
        attempt, slot, table, _patient, case, offer = await _load_attempt_context(
            transaction, attempt_id
        )
        if attempt.technical_status not in {
            AttemptTechnicalStatus.IN_PROGRESS.value,
            AttemptTechnicalStatus.INITIATED.value,
        }:
            return
        candidate = (
            await transaction.get(CandidateORM, attempt.candidate_id)
            if attempt.candidate_id is not None
            else None
        )
        if _is_stale(attempt=attempt, slot=slot, offer=offer, now=now):
            await _persist_stale(
                transaction,
                attempt=attempt,
                extraction=extraction,
                transcript=conversation.transcript_text,
                now=now,
            )
            return

        payload = extraction.extracted_payload
        normalized = validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.COMPLETED,
            conversational_outcome=extraction.conversational_outcome,
            identity_verified=payload.identity_verified,
            is_ambiguous=payload.is_ambiguous,
            answered_by_type=payload.answered_by_type,
        )
        attempt.technical_status = AttemptTechnicalStatus.COMPLETED.value
        attempt.conversational_outcome = normalized.value if normalized is not None else None
        attempt.extraction_status = "valid"
        attempt.transcript = conversation.transcript_text
        attempt.transcript_summary = extraction.transcript_summary
        attempt.extracted_payload = payload.model_dump(mode="json")
        attempt.ended_at = now
        attempt.updated_at = now

        alert = await _apply_outcome(
            transaction,
            attempt=attempt,
            slot=slot,
            table=table,
            case=case,
            offer=offer,
            candidate=candidate,
            outcome=normalized,
            payload=payload,
            now=now,
            actor_type=ActorType.VOICE_AGENT,
        )
        await record_event(
            transaction,
            event_type="contact_attempt_completed",
            summary=(
                "La llamada terminó con resultado "
                f"{normalized.value if normalized is not None else 'sin_resultado'}."
            ),
            actor_type=ActorType.VOICE_AGENT,
            table_id=table.id,
            slot_id=slot.id,
            case_id=attempt.case_id,
            patient_id=attempt.patient_id,
            candidate_id=attempt.candidate_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            alert_id=alert.id if alert is not None else None,
            metadata={
                "technical_status": attempt.technical_status,
                "conversational_outcome": attempt.conversational_outcome,
                "identity_verified": payload.identity_verified,
            },
            occurred_at=now,
        )
        await transaction.flush()


async def _persist_extraction_failure(
    session: AsyncSession,
    *,
    attempt_id: str,
    error: Exception,
    now: datetime,
    schema_failure: bool,
) -> None:
    async with write_transaction(session) as transaction:
        attempt, slot, _table, _patient, _case, _offer = await _load_attempt_context(
            transaction, attempt_id
        )
        if attempt.technical_status not in {
            AttemptTechnicalStatus.IN_PROGRESS.value,
            AttemptTechnicalStatus.INITIATED.value,
        }:
            return
        attempt.error_detail = str(error)
        attempt.updated_at = now
        if schema_failure:
            attempt.technical_status = AttemptTechnicalStatus.COMPLETED.value
            attempt.extraction_status = "invalid_schema"
            attempt.conversational_outcome = ConversationalOutcome.ALERT.value
            attempt.ended_at = now
        else:
            attempt.extraction_status = "pending"
        await decisions_service.create_alert(
            transaction,
            slot_id=slot.id,
            severity=AlertSeverity.HIGH.value,
            category=AlertCategory.PROVIDER_OR_EXTRACTION_FAILURE.value,
            reason=(
                "El resultado estructurado no cumple el esquema del contrato."
                if schema_failure
                else "No se pudo consultar o extraer la transcripción por un fallo del proveedor."
            ),
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
        )
        await record_event(
            transaction,
            event_type=(
                "extraction_schema_failed"
                if schema_failure
                else "extraction_provider_failed"
            ),
            summary=(
                "La extracción no es utilizable; no se confirma el caso."
                if schema_failure
                else "El proveedor no respondió; se reintentará la consulta sin confirmar."
            ),
            actor_type=ActorType.SYSTEM,
            slot_id=slot.id,
            case_id=attempt.case_id,
            patient_id=attempt.patient_id,
            candidate_id=attempt.candidate_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            occurred_at=now,
        )
        await transaction.flush()


def _telephony_blocks_conversation(status: TwilioCallStatus | None) -> bool:
    if status is None:
        return False
    payload = status.status.strip().lower()
    if payload in {"busy", "no-answer", "no_answer", "failed", "canceled", "cancelled"}:
        return True
    answered_by = (status.answered_by or "").strip().lower()
    return answered_by.startswith("machine") or answered_by == "fax"


def _map_telephony_status(status: TwilioCallStatus | None) -> str:
    if status is None:
        return AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION.value
    payload = status.status.strip().lower()
    if payload == "busy":
        return AttemptTechnicalStatus.BUSY.value
    if payload in {"no-answer", "no_answer"}:
        return AttemptTechnicalStatus.NO_ANSWER.value
    if payload in {"failed", "canceled", "cancelled"}:
        return AttemptTechnicalStatus.PROVIDER_FAILED.value
    if payload == "completed":
        # Una llamada completada sin diálogo útil ni transcripción nunca
        # confirma automáticamente: se trata como buzón o falta de conversación.
        return AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION.value
    return AttemptTechnicalStatus.CALL_DROPPED.value


async def _apply_no_contact_result(
    session: AsyncSession,
    *,
    attempt_id: str,
    technical_status: str,
    now: datetime,
    reason: str,
) -> None:
    async with write_transaction(session) as transaction:
        attempt, slot, table, _patient, case, offer = await _load_attempt_context(
            transaction, attempt_id
        )
        if attempt.technical_status not in {
            AttemptTechnicalStatus.IN_PROGRESS.value,
            AttemptTechnicalStatus.INITIATED.value,
            AttemptTechnicalStatus.DISPATCHING.value,
        }:
            return
        candidate = (
            await transaction.get(CandidateORM, attempt.candidate_id)
            if attempt.candidate_id is not None
            else None
        )
        if _is_stale(attempt=attempt, slot=slot, offer=offer, now=now):
            await _persist_stale(
                transaction,
                attempt=attempt,
                extraction=None,
                transcript=None,
                now=now,
            )
            return
        await _handle_no_contact_or_failure(
            transaction,
            attempt=attempt,
            slot=slot,
            table=table,
            case=case,
            offer=offer,
            candidate=candidate,
            now=now,
            technical_status=technical_status,
            conversational_outcome=ConversationalOutcome.NO_CONTACT,
            reason=reason,
        )
        await record_event(
            transaction,
            event_type="contact_attempt_no_contact",
            summary="El intento terminó sin conversación utilizable.",
            actor_type=ActorType.PROVIDER,
            table_id=table.id,
            slot_id=slot.id,
            case_id=attempt.case_id,
            patient_id=attempt.patient_id,
            candidate_id=attempt.candidate_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            metadata={"technical_status": technical_status},
            occurred_at=now,
        )
        await transaction.flush()


async def _persist_live_transcript(
    session: AsyncSession,
    *,
    attempt_id: str,
    conversation: ConversationDetail | None,
    previous_transcript: str | None,
    now: datetime,
) -> None:
    if (
        conversation is None
        or not conversation.transcript_text
        or conversation.transcript_text == previous_transcript
    ):
        return
    async with write_transaction(session) as transaction:
        attempt_row = await transaction.get(ContactAttemptORM, attempt_id)
        if attempt_row is None or attempt_row.technical_status not in {
            AttemptTechnicalStatus.IN_PROGRESS.value,
            AttemptTechnicalStatus.INITIATED.value,
        }:
            return
        attempt_row.transcript = conversation.transcript_text
        attempt_row.updated_at = now
        await transaction.flush()


async def _poll_attempt(
    session: AsyncSession,
    *,
    attempt_id: str,
    now: datetime,
    settings: Settings,
    voice_call: VoiceCallPort,
    telephony_lookup: TelephonyLookupPort,
    transcript_extractor: TranscriptExtractorPort,
) -> None:
    attempt, _slot, _table, _patient, _case, _offer = await _load_attempt_context(
        session, attempt_id
    )
    if attempt.technical_status not in {
        AttemptTechnicalStatus.IN_PROGRESS.value,
        AttemptTechnicalStatus.INITIATED.value,
    }:
        return
    await _close_read_transaction(session)

    if (
        attempt.elevenlabs_conversation_id is None
        and attempt.twilio_call_sid is None
    ):
        if now >= ensure_santiago(attempt.cutoff_at):
            await _apply_no_contact_result(
                session,
                attempt_id=attempt_id,
                technical_status=AttemptTechnicalStatus.NO_ANSWER.value,
                now=now,
                reason="cutoff",
            )
        return

    conversation: ConversationDetail | None = None
    if attempt.elevenlabs_conversation_id is not None:
        try:
            conversation = await voice_call.get_conversation(
                attempt.elevenlabs_conversation_id
            )
        except ProviderUnavailableError as error:
            await _persist_extraction_failure(
                session,
                attempt_id=attempt_id,
                error=error,
                now=now,
                schema_failure=False,
            )
            return

    telephony_status: TwilioCallStatus | None = None
    if (
        conversation is not None
        and conversation.has_usable_conversation
        and conversation.transcript_text
        and attempt.twilio_call_sid is not None
    ):
        try:
            telephony_status = await telephony_lookup.get_call_status(
                attempt.twilio_call_sid
            )
        except ProviderUnavailableError:
            telephony_status = None
        if _telephony_blocks_conversation(telephony_status):
            technical_status = _map_telephony_status(telephony_status)
            await _apply_no_contact_result(
                session,
                attempt_id=attempt_id,
                technical_status=technical_status,
                now=now,
                reason=technical_status,
            )
            return

    if (
        conversation is not None
        and conversation.has_usable_conversation
        and conversation.transcript_text
    ):
        try:
            extraction = await transcript_extractor.extract(
                conversation.transcript_text,
                ContactPurpose(attempt.purpose),
            )
        except ExtractionValidationError as error:
            await _persist_extraction_failure(
                session,
                attempt_id=attempt_id,
                error=error,
                now=now,
                schema_failure=True,
            )
            return
        except ProviderUnavailableError as error:
            await _persist_extraction_failure(
                session,
                attempt_id=attempt_id,
                error=error,
                now=now,
                schema_failure=False,
            )
            return
        await _apply_extraction_result(
            session,
            attempt_id=attempt_id,
            extraction=extraction,
            conversation=conversation,
            now=now,
        )
        return

    if (
        conversation is not None
        and conversation.status.strip().lower() in PENDING_CONVERSATION_STATUSES
        and now < ensure_santiago(attempt.cutoff_at)
    ):
        await _persist_live_transcript(
            session,
            attempt_id=attempt_id,
            conversation=conversation,
            previous_transcript=attempt.transcript,
            now=now,
        )
        return

    if telephony_status is None and attempt.twilio_call_sid is not None:
        try:
            telephony_status = await telephony_lookup.get_call_status(
                attempt.twilio_call_sid
            )
        except ProviderUnavailableError as error:
            await _persist_extraction_failure(
                session,
                attempt_id=attempt_id,
                error=error,
                now=now,
                schema_failure=False,
            )
            return

    if (
        telephony_status is not None
        and telephony_status.status.strip().lower() in PENDING_TELEPHONY_STATUSES
        and now < ensure_santiago(attempt.cutoff_at)
    ):
        await _persist_live_transcript(
            session,
            attempt_id=attempt_id,
            conversation=conversation,
            previous_transcript=attempt.transcript,
            now=now,
        )
        return
    if (
        telephony_status is None
        and conversation is not None
        and conversation.status.strip().lower()
        not in {"done", "failed", "error", "completed"}
        and now < ensure_santiago(attempt.cutoff_at)
    ):
        await _persist_live_transcript(
            session,
            attempt_id=attempt_id,
            conversation=conversation,
            previous_transcript=attempt.transcript,
            now=now,
        )
        return

    technical_status = _map_telephony_status(telephony_status)
    await _apply_no_contact_result(
        session,
        attempt_id=attempt_id,
        technical_status=technical_status,
        now=now,
        reason=technical_status,
    )


async def poll_in_progress_attempts(
    session: AsyncSession,
    *,
    settings: Settings,
    voice_call: VoiceCallPort,
    telephony_lookup: TelephonyLookupPort,
    transcript_extractor: TranscriptExtractorPort,
    now: datetime,
) -> int:
    attempt_ids = list(
        (
            await session.scalars(
                select(ContactAttemptORM.id).where(
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.IN_PROGRESS.value,
                            AttemptTechnicalStatus.INITIATED.value,
                        }
                    )
                )
            )
        ).all()
    )
    await _close_read_transaction(session)
    processed = 0
    for attempt_id in attempt_ids:
        try:
            await _poll_attempt(
                session,
                attempt_id=attempt_id,
                now=now,
                settings=settings,
                voice_call=voice_call,
                telephony_lookup=telephony_lookup,
                transcript_extractor=transcript_extractor,
            )
        except Exception:
            logger.exception(
                "No se pudo consultar el intento %s; se reintentará en el próximo tick",
                attempt_id,
            )
        processed += 1
    return processed


async def finalize_expired_in_progress_attempts(
    session: AsyncSession, now: datetime
) -> int:
    attempt_ids = list(
        (
            await session.scalars(
                select(ContactAttemptORM.id).where(
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.IN_PROGRESS.value,
                            AttemptTechnicalStatus.INITIATED.value,
                        }
                    ),
                    ContactAttemptORM.cutoff_at <= now,
                )
            )
        ).all()
    )
    await _close_read_transaction(session)
    for attempt_id in attempt_ids:
        try:
            await _apply_no_contact_result(
                session,
                attempt_id=attempt_id,
                technical_status=AttemptTechnicalStatus.NO_ANSWER.value,
                now=now,
                reason="cutoff",
            )
        except Exception:
            logger.exception(
                "No se pudo cerrar el intento vencido %s", attempt_id
            )
    return len(attempt_ids)


async def contact_slot(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: ContactSlotRequest,
    idempotency_key: str,
    settings: Settings,
    voice_call: VoiceCallPort,
) -> tuple[int, dict[str, Any]]:
    operation = f"contact_slot:{slot_id}"

    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot, table = await _load_slot_table(transaction, str(slot_id))
        _check_version(slot, request.expected_version)
        _ensure_table_not_closed(table, "contact_slot")
        if slot.status not in CONTACTABLE_SLOT_STATUSES:
            raise InvalidStateTransitionError(
                "La acción no está permitida para el estado actual del cupo.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "contact_slot",
                },
            )
        case = (
            await transaction.get(SurgicalCaseORM, slot.active_case_id)
            if slot.active_case_id is not None
            else None
        )
        if case is None:
            raise InvalidStateTransitionError(
                "El cupo no tiene un caso activo para contactar.",
                details={"slot_id": slot.id},
            )
        if case.status in {
            CaseStatus.COMPLETED.value,
            CaseStatus.SUSPENDED.value,
            CaseStatus.CANCELLED.value,
        }:
            raise InvalidStateTransitionError(
                "El caso ya está cerrado.",
                details={"current_status": case.status, "case_id": case.id},
            )
        patient = await transaction.get(PatientORM, case.patient_id)
        if patient is None:
            raise _not_found("patient", case.patient_id)
        _ensure_phone_callable(patient.phone_e164, settings)

        uncertain = await _find_uncertain_attempt(
            transaction,
            slot_id=slot.id,
            case_id=case.id,
            offer_id=None,
        )
        if uncertain is not None:
            raise InvalidStateTransitionError(
                "Existe un despacho incierto pendiente de resolución.",
                details={"attempt_id": uncertain.id, "slot_id": slot.id},
            )

        active = await _find_active_attempt(
            transaction,
            slot_id=slot.id,
            case_id=case.id,
            offer_id=None,
        )
        if active is not None:
            return 202, _dispatch_response(
                active, accepted_at=now_santiago(), settings=settings
            )

        attempt = await _create_attempt(
            transaction,
            slot=slot,
            table=table,
            patient=patient,
            case=case,
            offer=None,
            candidate=None,
            purpose=_purpose_from_request(request.purpose),
            now=now_santiago(),
        )
        return 202, _dispatch_response(
            attempt, accepted_at=now_santiago(), settings=settings
        )

    status, body = await run_idempotent(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )
    body = await _dispatch_prepared(session, body, settings=settings, voice_call=voice_call)
    await _store_idempotent_response(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        status_code=status,
        body=body,
    )
    return status, body


async def _dispatch_prepared(
    session: AsyncSession,
    body: dict[str, Any],
    *,
    settings: Settings,
    voice_call: VoiceCallPort,
) -> dict[str, Any]:
    attempt_data = body.get("attempt")
    if not isinstance(attempt_data, dict):
        return body
    attempt_id = str(attempt_data.get("id"))
    if attempt_data.get("technical_status") != AttemptTechnicalStatus.DISPATCHING.value:
        return body
    if attempt_id in _IN_FLIGHT:
        return body
    _IN_FLIGHT.add(attempt_id)
    try:
        schema = await _dispatch_attempt(
            session,
            attempt_id=attempt_id,
            now=now_santiago(),
            settings=settings,
            voice_call=voice_call,
        )
    finally:
        _IN_FLIGHT.discard(attempt_id)
    if schema is None:
        return body
    return ContactDispatchResponse(
        attempt=schema,
        accepted_at=now_santiago(),
        poll_after_seconds=max(1, settings.poll_after_seconds),
    ).model_dump(mode="json")


async def contact_batch(
    session: AsyncSession,
    *,
    table_id: UUID,
    request: ContactBatchRequest,
    idempotency_key: str,
    settings: Settings,
    voice_call: VoiceCallPort,
) -> tuple[int, dict[str, Any]]:
    operation = f"contact_batch:{table_id}"

    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        table = await transaction.get(SurgicalTableORM, str(table_id))
        if table is None:
            raise _not_found("table", str(table_id))
        _check_version(table, request.expected_version)
        _ensure_table_not_closed(table, "contact_table_batch")

        if request.slot_ids is None:
            slots = list(
                (
                    await transaction.scalars(
                        select(SurgicalSlotORM)
                        .where(SurgicalSlotORM.table_id == table.id)
                        .order_by(SurgicalSlotORM.scheduled_start_at)
                    )
                ).all()
            )
        else:
            slots = []
            for slot_id in request.slot_ids:
                slot = await transaction.get(SurgicalSlotORM, str(slot_id))
                if slot is None:
                    raise _not_found("slot", str(slot_id))
                if slot.table_id != table.id:
                    raise ValidationError(
                        "El cupo no pertenece a la tabla indicada.",
                        details={
                            "slot_id": slot.id,
                            "table_id": table.id,
                            "slot_table_id": slot.table_id,
                        },
                    )
                slots.append(slot)

        contactable = [
            slot for slot in slots if slot.status in CONTACTABLE_SLOT_STATUSES
        ]
        if not contactable:
            raise ValidationError(
                "La tabla no tiene cupos contactables.",
                details={"table_id": table.id},
            )

        now = now_santiago()
        prepared: list[
            tuple[SurgicalSlotORM, SurgicalCaseORM, PatientORM]
        ] = []
        for slot in contactable:
            case = (
                await transaction.get(SurgicalCaseORM, slot.active_case_id)
                if slot.active_case_id is not None
                else None
            )
            if case is None or case.status in {
                CaseStatus.COMPLETED.value,
                CaseStatus.SUSPENDED.value,
                CaseStatus.CANCELLED.value,
            }:
                continue
            patient = await transaction.get(PatientORM, case.patient_id)
            if patient is None:
                raise _not_found("patient", case.patient_id)
            _ensure_phone_callable(patient.phone_e164, settings)
            prepared.append((slot, case, patient))
        if not prepared:
            raise ValidationError(
                "La tabla no tiene cupos contactables.",
                details={"table_id": table.id},
            )

        attempts: list[ContactAttemptORM] = []
        for slot, case, patient in prepared:
            uncertain = await _find_uncertain_attempt(
                transaction,
                slot_id=slot.id,
                case_id=case.id,
                offer_id=None,
            )
            if uncertain is not None:
                raise InvalidStateTransitionError(
                    "Existe un despacho incierto pendiente de resolución.",
                    details={"attempt_id": uncertain.id, "slot_id": slot.id},
                )
            active = await _find_active_attempt(
                transaction,
                slot_id=slot.id,
                case_id=case.id,
                offer_id=None,
            )
            if active is not None:
                attempts.append(active)
                continue
            attempts.append(
                await _create_attempt(
                    transaction,
                    slot=slot,
                    table=table,
                    patient=patient,
                    case=case,
                    offer=None,
                    candidate=None,
                    purpose=_purpose_from_request(request.purpose),
                    now=now,
                )
            )
        return 202, ContactBatchResponse(
            batch_id=str(uuid4()),
            attempts=[to_attempt_schema(attempt) for attempt in attempts],
            accepted_at=now,
            poll_after_seconds=max(1, settings.poll_after_seconds),
        )

    status, body = await run_idempotent(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )
    updated: list[ContactAttempt] = []
    for attempt_data in body.get("attempts", []):
        if (
            isinstance(attempt_data, dict)
            and attempt_data.get("technical_status")
            == AttemptTechnicalStatus.DISPATCHING.value
        ):
            attempt_id = str(attempt_data.get("id"))
            if attempt_id in _IN_FLIGHT:
                updated.append(ContactAttempt.model_validate(attempt_data))
                continue
            _IN_FLIGHT.add(attempt_id)
            try:
                schema = await _dispatch_attempt(
                    session,
                    attempt_id=attempt_id,
                    now=now_santiago(),
                    settings=settings,
                    voice_call=voice_call,
                )
            finally:
                _IN_FLIGHT.discard(attempt_id)
            updated.append(
                schema
                if schema is not None
                else ContactAttempt.model_validate(attempt_data)
            )
        else:
            updated.append(ContactAttempt.model_validate(attempt_data))
    body = ContactBatchResponse(
        batch_id=UUID(str(body["batch_id"])),
        attempts=updated,
        accepted_at=datetime.fromisoformat(body["accepted_at"]),
        poll_after_seconds=int(body["poll_after_seconds"]),
    ).model_dump(mode="json")
    await _store_idempotent_response(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        status_code=status,
        body=body,
    )
    return status, body


async def retry_attempt_now(
    session: AsyncSession,
    *,
    attempt_id: UUID,
    request: RetryNowRequest,
    idempotency_key: str,
    settings: Settings,
    voice_call: VoiceCallPort,
) -> tuple[int, dict[str, Any]]:
    operation = f"retry_attempt_now:{attempt_id}"

    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        attempt, slot, table, patient, case, offer = await _load_attempt_context(
            transaction, str(attempt_id)
        )
        _ensure_table_not_closed(table, "retry_attempt_now")
        if slot.status in TERMINAL_SLOT_STATUSES:
            raise InvalidStateTransitionError(
                "El cupo ya está cerrado.",
                details={"current_status": slot.status, "slot_id": slot.id},
            )
        if offer is not None and offer.status in decisions_service.CLOSED_OFFER_STATUSES:
            raise InvalidStateTransitionError(
                "La oferta asociada ya fue cerrada.",
                details={"current_status": offer.status, "offer_id": offer.id},
            )
        uncertain = await _find_uncertain_attempt(
            transaction,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
        )
        if uncertain is not None and uncertain.id != attempt.id:
            raise InvalidStateTransitionError(
                "Existe un despacho incierto pendiente de resolución.",
                details={"attempt_id": uncertain.id, "attempt_id_solicitado": attempt.id},
            )
        now = now_santiago()
        if attempt.technical_status == AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value:
            raise InvalidStateTransitionError(
                "Primero debe resolverse el despacho incierto.",
                details={"attempt_id": attempt.id},
            )
        if attempt.technical_status in ACTIVE_ATTEMPT_STATUSES:
            return 202, _dispatch_response(
                attempt, accepted_at=now, settings=settings
            )
        if attempt.technical_status not in RETRYABLE_ATTEMPT_STATUSES:
            raise InvalidStateTransitionError(
                "El intento no admite un nuevo despacho.",
                details={
                    "current_status": attempt.technical_status,
                    "attempt_id": attempt.id,
                },
            )
        if now >= ensure_santiago(attempt.cutoff_at):
            raise InvalidStateTransitionError(
                "La ventana de reintentos ya venció.",
                details={"attempt_id": attempt.id, "cutoff_at": attempt.cutoff_at.isoformat()},
            )
        if case is not None and case.status in {
            CaseStatus.COMPLETED.value,
            CaseStatus.SUSPENDED.value,
            CaseStatus.CANCELLED.value,
        }:
            raise InvalidStateTransitionError(
                "El caso ya está cerrado.",
                details={"case_id": case.id, "current_status": case.status},
            )
        _ensure_phone_callable(patient.phone_e164, settings)

        active = await _find_active_attempt(
            transaction,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
        )
        if active is not None:
            return 202, _dispatch_response(
                active, accepted_at=now, settings=settings
            )

        if attempt.technical_status == AttemptTechnicalStatus.SCHEDULED.value:
            attempt.technical_status = AttemptTechnicalStatus.DISPATCHING.value
            attempt.scheduled_for = now
            attempt.started_at = now
            attempt.updated_at = now
            if case is not None and case.status == CaseStatus.PENDING_CONTACT.value:
                case.status = CaseStatus.CONTACT_IN_PROGRESS.value
                _touch(case, now)
            await record_event(
                transaction,
                event_type="contact_retry_triggered",
                summary="Coordinación adelantó el intento programado.",
                actor_type=ActorType.HUMAN,
                table_id=table.id,
                slot_id=slot.id,
                case_id=attempt.case_id,
                patient_id=attempt.patient_id,
                candidate_id=attempt.candidate_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
                metadata={"reason": request.reason},
                occurred_at=now,
            )
            return 202, _dispatch_response(
                attempt, accepted_at=now, settings=settings
            )

        new_attempt = await _create_attempt(
            transaction,
            slot=slot,
            table=table,
            patient=patient,
            case=case,
            offer=offer,
            candidate=(
                await transaction.get(CandidateORM, attempt.candidate_id)
                if attempt.candidate_id is not None
                else None
            ),
            purpose=ContactPurpose(attempt.purpose),
            now=now,
        )
        await record_event(
            transaction,
            event_type="contact_retry_created",
            summary="Coordinación creó un reintento manual inmediato.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=new_attempt.case_id,
            patient_id=new_attempt.patient_id,
            candidate_id=new_attempt.candidate_id,
            offer_id=new_attempt.offer_id,
            attempt_id=new_attempt.id,
            metadata={"reason": request.reason, "previous_attempt_id": attempt.id},
            occurred_at=now,
        )
        return 202, _dispatch_response(
            new_attempt, accepted_at=now, settings=settings
        )

    status, body = await run_idempotent(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )
    body = await _dispatch_prepared(session, body, settings=settings, voice_call=voice_call)
    await _store_idempotent_response(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        status_code=status,
        body=body,
    )
    return status, body


async def cancel_attempt(
    session: AsyncSession,
    *,
    attempt_id: UUID,
    request: CancelAttemptRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        attempt = await transaction.get(ContactAttemptORM, str(attempt_id))
        if attempt is None:
            raise _not_found("attempt", str(attempt_id))
        if attempt.technical_status not in CANCELLABLE_ATTEMPT_STATUSES:
            raise InvalidStateTransitionError(
                "El intento no puede cancelarse en su estado actual.",
                details={
                    "current_status": attempt.technical_status,
                    "attempt_id": attempt.id,
                },
            )
        now = now_santiago()
        attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
        attempt.next_retry_at = None
        attempt.ended_at = now
        attempt.updated_at = now
        attempt.error_detail = request.reason
        await record_event(
            transaction,
            event_type="contact_attempt_cancelled",
            summary="Coordinación canceló el intento de contacto.",
            actor_type=ActorType.HUMAN,
            slot_id=attempt.slot_id,
            case_id=attempt.case_id,
            patient_id=attempt.patient_id,
            candidate_id=attempt.candidate_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            metadata={"reason": request.reason},
            occurred_at=now,
        )
        return 200, to_attempt_schema(attempt).model_dump(mode="json")

    return await run_idempotent(
        session,
        operation=f"cancel_attempt:{attempt_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def resolve_uncertain_attempt(
    session: AsyncSession,
    *,
    attempt_id: UUID,
    request: ResolveUncertainAttemptRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        attempt, slot, table, _patient, case, _offer = await _load_attempt_context(
            transaction, str(attempt_id)
        )
        if attempt.technical_status != AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value:
            raise InvalidStateTransitionError(
                "El intento no tiene un despacho incierto pendiente.",
                details={
                    "current_status": attempt.technical_status,
                    "attempt_id": attempt.id,
                },
            )
        now = now_santiago()
        alerts = list(
            (
                await transaction.scalars(
                    select(AlertORM).where(
                        AlertORM.attempt_id == attempt.id,
                        AlertORM.category
                        == AlertCategory.UNCERTAIN_PROVIDER_DISPATCH.value,
                        AlertORM.status.in_(
                            {AlertStatus.OPEN.value, AlertStatus.IN_REVIEW.value}
                        ),
                    )
                )
            ).all()
        )
        for alert in alerts:
            alert.status = AlertStatus.RESOLVED.value
            alert.resolution_action = AlertResolutionAction.RESUME_CONTACT.value
            alert.resolution_notes = request.notes
            alert.resolved_at = now
            _touch(alert, now)

        if request.resolution is UncertainResolution.DELIVERED:
            attempt.technical_status = AttemptTechnicalStatus.IN_PROGRESS.value
            attempt.started_at = attempt.started_at or now
            attempt.error_detail = request.notes
        else:
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.next_retry_at = None
            case_is_open = case is None or case.status not in {
                CaseStatus.COMPLETED.value,
                CaseStatus.SUSPENDED.value,
                CaseStatus.CANCELLED.value,
            }
            if (
                case_is_open
                and attempt.attempt_number < table.max_attempts
                and now < ensure_santiago(attempt.cutoff_at)
            ):
                existing_scheduled = await transaction.scalar(
                    select(ContactAttemptORM)
                    .where(
                        ContactAttemptORM.slot_id == slot.id,
                        ContactAttemptORM.purpose == attempt.purpose,
                        ContactAttemptORM.technical_status
                        == AttemptTechnicalStatus.SCHEDULED.value,
                        (
                            ContactAttemptORM.offer_id == attempt.offer_id
                            if attempt.offer_id is not None
                            else ContactAttemptORM.case_id == attempt.case_id
                        ),
                    )
                    .limit(1)
                )
                patient = await transaction.get(PatientORM, attempt.patient_id)
                if patient is not None and existing_scheduled is None:
                    scheduled = ContactAttemptORM(
                        slot_id=slot.id,
                        case_id=attempt.case_id,
                        patient_id=attempt.patient_id,
                        offer_id=attempt.offer_id,
                        candidate_id=attempt.candidate_id,
                        purpose=attempt.purpose,
                        channel=ContactChannel.VOICE_OUTBOUND.value,
                        technical_status=AttemptTechnicalStatus.SCHEDULED.value,
                        extraction_status="not_applicable",
                        attempt_number=attempt.attempt_number + 1,
                        scheduled_for=now,
                        cutoff_at=ensure_santiago(attempt.cutoff_at),
                        destination_phone_e164=patient.phone_e164,
                    )
                    transaction.add(scheduled)
                    await transaction.flush()
        attempt.updated_at = now
        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=attempt.case_id,
            offer_id=attempt.offer_id,
            decision_type=DecisionType.RESOLVE_UNCERTAIN_ATTEMPT.value,
            actor=ACTOR,
            reason=request.notes or "Resolución de despacho incierto.",
            payload={"resolution": request.resolution.value},
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="dispatch_uncertain_resolved",
            summary=f"Se resolvió el despacho incierto como {request.resolution.value}.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=attempt.case_id,
            patient_id=attempt.patient_id,
            candidate_id=attempt.candidate_id,
            offer_id=attempt.offer_id,
            attempt_id=attempt.id,
            decision_id=decision.id,
            metadata={"resolution": request.resolution.value},
            occurred_at=now,
        )
        return 200, to_attempt_schema(attempt)

    return await run_idempotent(
        session,
        operation=f"resolve_uncertain_attempt:{attempt_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


def _manual_payload(request: ManualOutcomeRequest) -> ExtractedPayload:
    return ExtractedPayload(
        identity_verified=request.identity_verified,
        answered_by_type=AnsweredByType.PATIENT,
        reported_preparation=request.reported_preparation,
        alternative_availability=request.alternative_availability,
        conditional_availability_notes=request.conditional_availability_notes,
        alert_reason=request.notes,
        verbatim_quote=request.verbatim_quote,
        is_ambiguous=False,
    )


async def record_manual_outcome(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: ManualOutcomeRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot, table = await _load_slot_table(transaction, str(slot_id))
        _ensure_table_not_closed(table, "record_manual_outcome")
        if slot.status in TERMINAL_SLOT_STATUSES:
            raise InvalidStateTransitionError(
                "El cupo ya está cerrado.",
                details={"current_status": slot.status, "slot_id": slot.id},
            )
        case = await transaction.get(SurgicalCaseORM, str(request.case_id))
        if case is None:
            raise _not_found("case", str(request.case_id))
        if case.slot_id != slot.id:
            raise ValidationError(
                "El caso no pertenece al cupo indicado.",
                details={
                    "slot_id": slot.id,
                    "case_id": case.id,
                    "case_slot_id": case.slot_id,
                },
            )
        _check_version(case, request.expected_version, resource="surgical_case")
        if case.status in {
            CaseStatus.COMPLETED.value,
            CaseStatus.SUSPENDED.value,
            CaseStatus.CANCELLED.value,
        }:
            raise InvalidStateTransitionError(
                "El caso ya está cerrado.",
                details={"current_status": case.status, "case_id": case.id},
            )
        patient = await transaction.get(PatientORM, case.patient_id)
        if patient is None:
            raise _not_found("patient", case.patient_id)
        offer = await transaction.scalar(
            select(ReplacementOfferORM)
            .where(
                ReplacementOfferORM.candidate_id == case.candidate_id,
                ReplacementOfferORM.slot_id == slot.id,
                ReplacementOfferORM.status.in_(
                    {OfferStatus.CITATION_IN_PROGRESS.value}
                ),
            )
            .limit(1)
        ) if case.candidate_id is not None else None
        candidate = (
            await transaction.get(CandidateORM, case.candidate_id)
            if case.candidate_id is not None
            else None
        )

        now = now_santiago()
        payload = _manual_payload(request)
        normalized = validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.RECORDED_MANUALLY,
            conversational_outcome=request.conversational_outcome,
            identity_verified=request.identity_verified,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.PATIENT,
        )
        attempt = ContactAttemptORM(
            slot_id=slot.id,
            case_id=case.id,
            patient_id=patient.id,
            offer_id=offer.id if offer is not None else None,
            candidate_id=candidate.id if candidate is not None else None,
            purpose=request.purpose.value,
            channel=ContactChannel.HUMAN_RECORD.value,
            technical_status=AttemptTechnicalStatus.RECORDED_MANUALLY.value,
            conversational_outcome=normalized.value if normalized is not None else None,
            extraction_status="valid",
            attempt_number=await _next_attempt_number(
                transaction,
                slot_id=slot.id,
                case_id=case.id,
                offer_id=offer.id if offer is not None else None,
                purpose=request.purpose.value,
            ),
            scheduled_for=now,
            cutoff_at=(
                ensure_santiago(offer.citation_deadline_at)
                if offer is not None and offer.citation_deadline_at is not None
                else ensure_santiago(table.cutoff_at)
            ),
            started_at=now,
            ended_at=now,
            destination_phone_e164=patient.phone_e164,
            transcript_summary=request.notes,
            extracted_payload=payload.model_dump(mode="json"),
        )
        transaction.add(attempt)
        await transaction.flush()

        alert: AlertORM | None = None
        if normalized is not None:
            alert = await _apply_outcome(
                transaction,
                attempt=attempt,
                slot=slot,
                table=table,
                case=case,
                offer=offer,
                candidate=candidate,
                outcome=normalized,
                payload=payload,
                now=now,
                actor_type=ActorType.HUMAN,
            )
        await _cancel_pending_attempts(
            transaction,
            slot_id=slot.id,
            case_id=case.id if offer is None else None,
            offer_id=offer.id if offer is not None else None,
            now=now,
            keep_attempt_id=attempt.id,
        )

        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=case.id,
            offer_id=offer.id if offer is not None else None,
            decision_type=DecisionType.RECORD_MANUAL_OUTCOME.value,
            actor=ACTOR,
            reason=request.notes or "Resultado manual de contacto.",
            payload={
                "conversational_outcome": request.conversational_outcome.value,
                "purpose": request.purpose.value,
            },
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="manual_outcome_recorded",
            summary=(
                "Coordinación registró manualmente el resultado "
                f"{request.conversational_outcome.value}."
            ),
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=case.id,
            patient_id=patient.id,
            candidate_id=candidate.id if candidate is not None else None,
            offer_id=offer.id if offer is not None else None,
            attempt_id=attempt.id,
            alert_id=alert.id if alert is not None else None,
            decision_id=decision.id,
            metadata={"conversational_outcome": request.conversational_outcome.value},
            occurred_at=now,
        )
        await transaction.flush()
        return 200, ManualOutcomeResponse(
            case=to_case_schema(
                case,
                patient,
                slot,
                has_active_approval=await decisions_service.has_active_approval(
                    transaction, slot.id
                ),
            ),
            attempt=to_attempt_schema(attempt),
            alert=to_alert_schema(alert) if alert is not None else None,
        )

    return await run_idempotent(
        session,
        operation=f"record_manual_outcome:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def notify_change(
    session: AsyncSession,
    *,
    case_id: UUID,
    request: NotifyChangeRequest,
    idempotency_key: str,
    settings: Settings,
    voice_call: VoiceCallPort,
) -> tuple[int, dict[str, Any]]:
    operation = f"notify_change:{case_id}"

    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        case = await transaction.get(SurgicalCaseORM, str(case_id))
        if case is None:
            raise _not_found("case", str(case_id))
        slot, table = await _load_slot_table(transaction, case.slot_id)
        _ensure_table_not_closed(table, "notify_change")
        _check_version(case, request.expected_version, resource="surgical_case")
        if case.role != CaseRole.ORIGINAL.value:
            raise InvalidStateTransitionError(
                "El aviso de cambio aplica al caso original.",
                details={"case_id": case.id, "role": case.role},
            )
        if (
            slot.status not in REASSIGNED_SLOT_STATUSES
            and case.status != CaseStatus.PENDING_RESCHEDULE.value
        ):
            raise InvalidStateTransitionError(
                "El cupo aún no tiene un cambio que avisar.",
                details={
                    "slot_status": slot.status,
                    "case_status": case.status,
                },
            )
        if slot.status in TERMINAL_SLOT_STATUSES:
            raise InvalidStateTransitionError(
                "El cupo ya está cerrado.",
                details={"current_status": slot.status},
            )
        patient = await transaction.get(PatientORM, case.patient_id)
        if patient is None:
            raise _not_found("patient", case.patient_id)
        _ensure_phone_callable(patient.phone_e164, settings)
        uncertain = await _find_uncertain_attempt(
            transaction,
            slot_id=slot.id,
            case_id=case.id,
            offer_id=None,
        )
        if uncertain is not None:
            raise InvalidStateTransitionError(
                "Existe un despacho incierto pendiente de resolución.",
                details={"attempt_id": uncertain.id},
            )
        active = await _find_active_attempt(
            transaction,
            slot_id=slot.id,
            case_id=case.id,
            offer_id=None,
        )
        if active is not None:
            return 202, NotifyChangeResponse(
                attempt=to_attempt_schema(active),
                accepted_at=now_santiago(),
                poll_after_seconds=max(1, settings.poll_after_seconds),
            )
        now = now_santiago()
        attempt = await _create_attempt(
            transaction,
            slot=slot,
            table=table,
            patient=patient,
            case=case,
            offer=None,
            candidate=None,
            purpose=ContactPurpose.CHANGE_NOTICE,
            now=now,
        )
        if case.status not in {
            CaseStatus.PENDING_RESCHEDULE.value,
            CaseStatus.RESCHEDULE_NOTIFIED.value,
        }:
            case.status = CaseStatus.PENDING_RESCHEDULE.value
            _touch(case, now)
        await record_event(
            transaction,
            event_type="change_notice_queued",
            summary="Coordinación encoló el aviso de cambio al paciente original.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=case.id,
            patient_id=patient.id,
            attempt_id=attempt.id,
            metadata={"reason": request.reason},
            occurred_at=now,
        )
        return 202, NotifyChangeResponse(
            attempt=to_attempt_schema(attempt),
            accepted_at=now,
            poll_after_seconds=max(1, settings.poll_after_seconds),
        )

    status, body = await run_idempotent(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )
    body = await _dispatch_prepared(session, body, settings=settings, voice_call=voice_call)
    await _store_idempotent_response(
        session,
        operation=operation,
        idempotency_key=idempotency_key,
        status_code=status,
        body=body,
    )
    return status, body


async def dispatch_scheduled_attempt(
    session: AsyncSession,
    *,
    attempt_id: str,
    settings: Settings,
    voice_call: VoiceCallPort,
    now: datetime,
) -> ContactAttempt | None:
    async with write_transaction(session) as transaction:
        attempt, slot, table, patient, case, offer = await _load_attempt_context(
            transaction, attempt_id
        )
        if attempt.technical_status != AttemptTechnicalStatus.SCHEDULED.value:
            return None
        if offer is not None and (
            offer.status in decisions_service.CLOSED_OFFER_STATUSES
            or (
                offer.stage == OfferStage.PROBE.value
                and offer.status
                not in {
                    OfferStatus.PROBE_PENDING.value,
                    OfferStatus.PROBE_IN_PROGRESS.value,
                }
            )
        ):
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
            return None
        if table.status == TableStatus.CLOSED.value or slot.status in TERMINAL_SLOT_STATUSES:
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
            return None
        if (
            case is not None
            and attempt.purpose in _CONFIRMING_PURPOSES
            and case.status
            in {
                CaseStatus.UNCONFIRMED.value,
                CaseStatus.POSTPONED.value,
                CaseStatus.REJECTED.value,
                CaseStatus.ALERT_REVIEW.value,
                CaseStatus.COMPLETED.value,
                CaseStatus.SUSPENDED.value,
                CaseStatus.CANCELLED.value,
            }
        ):
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
            return None
        if slot.id != attempt.slot_id:
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
            return None
        if (
            attempt.case_id is not None
            and slot.active_case_id is not None
            and attempt.case_id != slot.active_case_id
            and attempt.case_id == slot.original_case_id
            and slot.status in REASSIGNED_SLOT_STATUSES
        ):
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
            return None
        if ensure_santiago(attempt.cutoff_at) <= now:
            if offer is not None and offer.stage == "citation":
                await decisions_service.decline_or_expire_citation(
                    transaction,
                    offer=offer,
                    slot=slot,
                    table=table,
                    now=now,
                    closed_status=OfferStatus.CITATION_EXPIRED.value,
                    closed_reason="citation_timeout",
                )
            else:
                await _handle_no_contact_or_failure(
                    transaction,
                    attempt=attempt,
                    slot=slot,
                    table=table,
                    case=case,
                    offer=offer,
                    candidate=(
                        await transaction.get(CandidateORM, attempt.candidate_id)
                        if attempt.candidate_id is not None
                        else None
                    ),
                    now=now,
                    technical_status=AttemptTechnicalStatus.NO_ANSWER.value,
                    conversational_outcome=ConversationalOutcome.NO_CONTACT,
                    reason="cutoff",
                )
                if attempt.technical_status == AttemptTechnicalStatus.SCHEDULED.value:
                    attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = attempt.ended_at or now
            attempt.updated_at = now
            return None
        try:
            _ensure_phone_callable(patient.phone_e164, settings)
        except SyntheticPhoneNotCallableError:
            attempt.technical_status = AttemptTechnicalStatus.PROVIDER_FAILED.value
            attempt.error_detail = (
                "El número sintético no puede enviarse a un proveedor real."
            )
            attempt.ended_at = now
            attempt.updated_at = now
            await decisions_service.create_alert(
                transaction,
                slot_id=slot.id,
                severity=AlertSeverity.HIGH.value,
                category=AlertCategory.PROVIDER_OR_EXTRACTION_FAILURE.value,
                reason=(
                    "El scheduler bloqueó un destino sintético antes de llamar."
                ),
                case_id=attempt.case_id,
                offer_id=attempt.offer_id,
                attempt_id=attempt.id,
            )
            return None
        attempt.technical_status = AttemptTechnicalStatus.DISPATCHING.value
        attempt.started_at = now
        attempt.updated_at = now
        if offer is not None and offer.stage == "probe":
            offer.status = OfferStatus.PROBE_IN_PROGRESS.value
            _touch(offer, now)
        await transaction.flush()

    return await _dispatch_attempt(
        session,
        attempt_id=attempt_id,
        now=now,
        settings=settings,
        voice_call=voice_call,
    )


async def due_scheduled_attempt_ids(
    session: AsyncSession, *, now: datetime
) -> list[str]:
    attempt_ids = list(
        (
            await session.scalars(
                select(ContactAttemptORM.id)
                .where(
                    ContactAttemptORM.technical_status
                    == AttemptTechnicalStatus.SCHEDULED.value,
                    ContactAttemptORM.scheduled_for <= now,
                )
                .order_by(ContactAttemptORM.scheduled_for, ContactAttemptORM.created_at)
            )
        ).all()
    )
    await _close_read_transaction(session)
    return attempt_ids
