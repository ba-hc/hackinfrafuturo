"""Decisiones humanas, alertas, sondeos, ofertas y reemplazos.

Todas las operaciones de este módulo se ejecutan dentro de una única
transacción de escritura. No realizan I/O externo: los despachos telefónicos
quedan encolados como intentos ``scheduled`` para que el scheduler los tome.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import (
    CandidateCommitmentConflictError,
    CandidateNotEligibleError,
    InvalidStateTransitionError,
    NotFoundError,
    SlotAlreadyAssignedError,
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
    PatientORM,
    ReplacementOfferORM,
    SurgicalCaseORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)
from app.domain.eligibility import (
    CandidateEligibilityInput,
    EligibilityEvaluation,
    SlotEligibilityInput,
    SlotRequirementsInput,
    evaluate_candidates_for_slot,
)
from app.schemas.api import (
    AlertResolveRequest,
    ApproveReplacementRequest,
    ApproveReplacementResponse,
    DecisionCreateRequest,
    OfferManualOutcomeRequest,
    OfferManualOutcomeResponse,
    ProbeRequest,
    ProbeResponse,
)
from app.schemas.common import (
    ActorType,
    AlertCategory,
    AlertResolutionAction,
    AlertSeverity,
    AlertStatus,
    AssignmentOrigin,
    AttemptTechnicalStatus,
    CandidateStatus,
    CaseRole,
    CaseStatus,
    ContactChannel,
    ContactPurpose,
    ConversationalOutcome,
    DecisionType,
    OfferManualOutcomeValue,
    OfferStage,
    OfferStatus,
    SlotDecisionType,
    SlotStatus,
    TableStatus,
)
from app.services.events_helper import record_event
from app.services.idempotency import run_idempotent
from app.services.mappers import (
    to_alert_schema,
    to_case_schema,
    to_decision_schema,
    to_offer_schema,
    to_slot_schema,
)

ACTOR = "Coordinación de pabellones"

logger = logging.getLogger(__name__)

ACTIVE_APPROVAL_STATUSES = {
    OfferStatus.APPROVED_QUEUED_BACKUP.value,
    OfferStatus.CITATION_IN_PROGRESS.value,
    OfferStatus.CITATION_CONFIRMED.value,
}
OPEN_PROBE_STATUSES = {
    OfferStatus.PROBE_PENDING.value,
    OfferStatus.PROBE_IN_PROGRESS.value,
    OfferStatus.PROBE_AVAILABLE.value,
}
CLOSED_OFFER_STATUSES = {
    OfferStatus.PROBE_DECLINED.value,
    OfferStatus.PROBE_NO_CONTACT.value,
    OfferStatus.CITATION_DECLINED.value,
    OfferStatus.CITATION_EXPIRED.value,
    OfferStatus.CLOSED_OBSOLETE.value,
}
CITATION_ACTIVE_STATUSES = {OfferStatus.CITATION_IN_PROGRESS.value}

_TERMINAL_SLOT_STATUSES = {SlotStatus.COMPLETED.value, SlotStatus.SUSPENDED.value}
_REASSIGNED_SLOT_STATUSES = {
    SlotStatus.REASSIGNMENT_PENDING.value,
    SlotStatus.REASSIGNED.value,
}
_TERMINAL_CASE_STATUSES = {
    CaseStatus.COMPLETED.value,
    CaseStatus.SUSPENDED.value,
    CaseStatus.CANCELLED.value,
}
_CLOSED_TABLE_STATUSES = {TableStatus.CLOSED.value}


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
    if table.status in _CLOSED_TABLE_STATUSES:
        raise InvalidStateTransitionError(
            "La acción no está permitida para una tabla cerrada.",
            details={"current_status": table.status, "attempted_action": action},
        )


def _touch(entity: Any, now: datetime) -> None:
    entity.version += 1
    entity.updated_at = now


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


async def _load_candidate_patient(
    session: AsyncSession, candidate_id: str
) -> tuple[CandidateORM, PatientORM]:
    candidate = await session.get(CandidateORM, candidate_id)
    if candidate is None:
        raise _not_found("candidate", candidate_id)
    patient = await session.get(PatientORM, candidate.patient_id)
    if patient is None:
        raise _not_found("patient", candidate.patient_id)
    return candidate, patient


def _slot_input(slot: SurgicalSlotORM) -> SlotEligibilityInput:
    return SlotEligibilityInput(
        id=UUID(slot.id),
        specialty=slot.specialty,
        block_code=slot.block_code,
        duration_minutes=slot.duration_minutes,
        scheduled_start_at=ensure_santiago(slot.scheduled_start_at),
        requirements=SlotRequirementsInput(
            requires_bed=slot.requires_bed,
            bed_type=slot.bed_type,
            bed_available=slot.bed_available,
            required_supplies=list(slot.required_supplies),
            supplies_available=slot.supplies_available,
        ),
    )


def _candidate_input(candidate: CandidateORM) -> CandidateEligibilityInput:
    return CandidateEligibilityInput(
        id=UUID(candidate.id),
        specialty=candidate.specialty,
        compatible_blocks=list(candidate.compatible_blocks),
        estimated_duration_minutes=candidate.estimated_duration_minutes,
        preparation_valid_until=ensure_santiago(candidate.preparation_valid_until),
        required_notice_margin_minutes=candidate.required_notice_margin_minutes,
        requires_bed=candidate.requires_bed,
        bed_type=candidate.bed_type,
        required_supplies=list(candidate.required_supplies),
        priority=candidate.priority,
        list_order=candidate.list_order,
        is_reserve=candidate.is_reserve,
        status=CandidateStatus(candidate.status),
        active_commitment_slot_id=(
            UUID(candidate.active_commitment_slot_id)
            if candidate.active_commitment_slot_id is not None
            else None
        ),
    )


async def _evaluate_slot(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    now: datetime,
    *,
    candidates: list[CandidateORM] | None = None,
) -> tuple[EligibilityEvaluation, dict[str, CandidateORM]]:
    if candidates is None:
        candidates = list(
            (
                await session.scalars(
                    select(CandidateORM).order_by(
                        CandidateORM.priority, CandidateORM.list_order
                    )
                )
            ).all()
        )
    evaluation = evaluate_candidates_for_slot(
        _slot_input(slot),
        [_candidate_input(candidate) for candidate in candidates],
        now,
    )
    return evaluation, {candidate.id: candidate for candidate in candidates}


async def has_active_approval(session: AsyncSession, slot_id: str) -> bool:
    offer = await session.scalar(
        select(ReplacementOfferORM)
        .where(
            ReplacementOfferORM.slot_id == slot_id,
            ReplacementOfferORM.approval_batch_id.is_not(None),
            ReplacementOfferORM.status.in_(ACTIVE_APPROVAL_STATUSES),
        )
        .limit(1)
    )
    return offer is not None


async def create_alert(
    session: AsyncSession,
    *,
    slot_id: str,
    severity: str,
    category: str,
    reason: str,
    case_id: str | None = None,
    offer_id: str | None = None,
    attempt_id: str | None = None,
    verbatim_quote: str | None = None,
) -> AlertORM:
    """Crea una alerta abierta evitando duplicados sobre la misma evidencia."""
    existing = await session.scalar(
        select(AlertORM)
        .where(
            AlertORM.slot_id == slot_id,
            AlertORM.category == category,
            AlertORM.status.in_({AlertStatus.OPEN.value, AlertStatus.IN_REVIEW.value}),
            AlertORM.attempt_id == attempt_id if attempt_id is not None else AlertORM.id.is_(None),
            AlertORM.offer_id == offer_id if offer_id is not None else AlertORM.id.is_(None),
        )
        .order_by(AlertORM.created_at.desc())
        .limit(1)
    )
    if existing is not None:
        return existing

    alert = AlertORM(
        slot_id=slot_id,
        case_id=case_id,
        offer_id=offer_id,
        attempt_id=attempt_id,
        severity=severity,
        category=category,
        status=AlertStatus.OPEN.value,
        reason=reason,
        verbatim_quote=verbatim_quote,
    )
    session.add(alert)
    await session.flush()
    return alert


async def release_candidate(
    session: AsyncSession,
    candidate: CandidateORM,
    *,
    slot_id: str,
    now: datetime,
    status: str = CandidateStatus.AVAILABLE.value,
) -> None:
    changed = False
    if candidate.active_commitment_slot_id == slot_id:
        candidate.active_commitment_slot_id = None
        changed = True
    if candidate.status not in {
        CandidateStatus.ASSIGNED.value,
        CandidateStatus.UNAVAILABLE.value,
        CandidateStatus.EXPIRED.value,
    }:
        candidate.status = status
        changed = True
    if changed:
        _touch(candidate, now)


async def release_offer_candidate(
    session: AsyncSession,
    offer: ReplacementOfferORM,
    *,
    now: datetime,
) -> None:
    candidate = await session.get(CandidateORM, offer.candidate_id)
    if candidate is None:
        return
    await release_candidate(session, candidate, slot_id=offer.slot_id, now=now)


async def close_open_probes(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    *,
    now: datetime,
    reason: str,
) -> None:
    offers = list(
        (
            await session.scalars(
                select(ReplacementOfferORM).where(
                    ReplacementOfferORM.slot_id == slot.id,
                    ReplacementOfferORM.status.in_(OPEN_PROBE_STATUSES),
                )
            )
        ).all()
    )
    for offer in offers:
        offer.status = OfferStatus.CLOSED_OBSOLETE.value
        offer.closed_at = now
        offer.closed_reason = reason
        _touch(offer, now)
        await release_offer_candidate(session, offer, now=now)

    attempts = list(
        (
            await session.scalars(
                select(ContactAttemptORM).where(
                    ContactAttemptORM.slot_id == slot.id,
                    ContactAttemptORM.purpose == ContactPurpose.AVAILABILITY_PROBE.value,
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.SCHEDULED.value,
                            AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                        }
                    ),
                )
            )
        ).all()
    )
    for attempt in attempts:
        attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
        attempt.next_retry_at = None
        attempt.ended_at = now
        attempt.updated_at = now


async def mark_slot_at_risk(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    *,
    now: datetime,
    reason: str,
    auto_probe: bool = True,
) -> bool:
    if slot.status in _TERMINAL_SLOT_STATUSES | _REASSIGNED_SLOT_STATUSES:
        return False
    if await has_active_approval(session, slot.id):
        return False

    changed = slot.status != SlotStatus.AT_RISK.value
    if changed:
        previous = slot.status
        slot.status = SlotStatus.AT_RISK.value
        _touch(slot, now)
        await record_event(
            session,
            event_type="slot_marked_at_risk",
            summary=f"El cupo quedó en riesgo: {reason}.",
            actor_type=ActorType.SYSTEM,
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            metadata={"reason": reason, "previous_status": previous},
            occurred_at=now,
        )
    if auto_probe:
        await auto_probe_on_at_risk(session, slot, table, now=now)
    return changed


async def _create_probe_offer(
    session: AsyncSession,
    *,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    candidate: CandidateORM,
    now: datetime,
) -> ReplacementOfferORM:
    offer = ReplacementOfferORM(
        slot_id=slot.id,
        candidate_id=candidate.id,
        stage=OfferStage.PROBE.value,
        status=OfferStatus.PROBE_PENDING.value,
    )
    session.add(offer)
    await session.flush()
    patient = await session.get(PatientORM, candidate.patient_id)
    if patient is None:
        raise _not_found("patient", candidate.patient_id)

    attempt = ContactAttemptORM(
        slot_id=slot.id,
        patient_id=candidate.patient_id,
        offer_id=offer.id,
        candidate_id=candidate.id,
        purpose=ContactPurpose.AVAILABILITY_PROBE.value,
        channel=ContactChannel.VOICE_OUTBOUND.value,
        technical_status=AttemptTechnicalStatus.SCHEDULED.value,
        extraction_status="not_applicable",
        attempt_number=1,
        scheduled_for=now,
        cutoff_at=ensure_santiago(table.cutoff_at),
        destination_phone_e164=patient.phone_e164,
    )
    session.add(attempt)
    await session.flush()
    return offer


async def auto_probe_on_at_risk(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    *,
    now: datetime,
) -> list[ReplacementOfferORM]:
    if not table.auto_probe_on_at_risk:
        return []
    if slot.status != SlotStatus.AT_RISK.value:
        return []
    if await has_active_approval(session, slot.id):
        return []
    existing_open = await session.scalar(
        select(func.count())
        .select_from(ReplacementOfferORM)
        .where(
            ReplacementOfferORM.slot_id == slot.id,
            ReplacementOfferORM.status.in_(OPEN_PROBE_STATUSES),
        )
    )
    if existing_open:
        return []

    evaluation, _ = await _evaluate_slot(session, slot, now)
    created: list[ReplacementOfferORM] = []
    for result in evaluation.eligible:
        candidate = await session.get(CandidateORM, str(result.candidate.id))
        if candidate is None:
            continue
        if candidate.status != CandidateStatus.AVAILABLE.value:
            continue
        if candidate.active_commitment_slot_id is not None:
            continue
        other_offer = await session.scalar(
            select(ReplacementOfferORM)
            .where(
                ReplacementOfferORM.candidate_id == candidate.id,
                ReplacementOfferORM.status.in_(set(ACTIVE_APPROVAL_STATUSES) | OPEN_PROBE_STATUSES),
            )
            .limit(1)
        )
        if other_offer is not None:
            continue
        offer = await _create_probe_offer(
            session, slot=slot, table=table, candidate=candidate, now=now
        )
        candidate.status = CandidateStatus.PROBING.value
        candidate.active_commitment_slot_id = slot.id
        _touch(candidate, now)
        created.append(offer)

    if created:
        await record_event(
            session,
            event_type="auto_probe_started",
            summary="El backend inició sondeos automáticos para el cupo en riesgo.",
            actor_type=ActorType.SYSTEM,
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            metadata={"offer_ids": [offer.id for offer in created]},
            occurred_at=now,
        )
    return created


async def restore_original(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    *,
    now: datetime,
    reason: str,
) -> SurgicalCaseORM:
    if slot.status in _TERMINAL_SLOT_STATUSES or slot.status in _REASSIGNED_SLOT_STATUSES:
        raise InvalidStateTransitionError(
            "La acción no está permitida para el estado actual del cupo.",
            details={"current_status": slot.status, "attempted_action": "restore_original"},
        )
    if await has_active_approval(session, slot.id):
        raise SlotAlreadyAssignedError(
            "El cupo ya tiene una aprobación de reemplazo vigente.",
            details={"slot_id": slot.id},
        )
    if slot.original_case_id is None:
        raise InvalidStateTransitionError(
            "El cupo no tiene un caso original asociado.",
            details={"slot_id": slot.id},
        )
    original = await session.get(SurgicalCaseORM, slot.original_case_id)
    if original is None:
        raise _not_found("case", slot.original_case_id)

    active_cases = list(
        (
            await session.scalars(
                select(SurgicalCaseORM).where(
                    SurgicalCaseORM.slot_id == slot.id,
                    SurgicalCaseORM.is_active_assignment.is_(True),
                )
            )
        ).all()
    )
    for case in active_cases:
        if case.id != original.id:
            case.is_active_assignment = False
            _touch(case, now)
    await session.flush()

    original.is_active_assignment = True
    original.status = CaseStatus.CONFIRMED.value
    _touch(original, now)
    slot.active_case_id = original.id
    slot.assignment_origin = AssignmentOrigin.ORIGINAL.value
    slot.status = SlotStatus.CONFIRMED.value
    slot.backups_exhausted = False
    _touch(slot, now)
    await close_open_probes(session, slot, now=now, reason="original_reconfirmed")
    await session.flush()
    await record_event(
        session,
        event_type="original_restored",
        summary=f"Se restauró al paciente original: {reason}.",
        actor_type=ActorType.HUMAN,
        table_id=table.id,
        slot_id=slot.id,
        case_id=original.id,
        patient_id=original.patient_id,
        metadata={"reason": reason},
        occurred_at=now,
    )
    return original


async def _existing_probe_offer(
    session: AsyncSession,
    *,
    slot_id: str,
    candidate_id: str,
) -> ReplacementOfferORM | None:
    return await session.scalar(
        select(ReplacementOfferORM)
        .where(
            ReplacementOfferORM.slot_id == slot_id,
            ReplacementOfferORM.candidate_id == candidate_id,
            ReplacementOfferORM.status.in_(OPEN_PROBE_STATUSES),
        )
        .order_by(ReplacementOfferORM.created_at.desc())
        .limit(1)
    )


async def _other_active_offer(
    session: AsyncSession,
    *,
    candidate_id: str,
    slot_id: str,
) -> ReplacementOfferORM | None:
    return await session.scalar(
        select(ReplacementOfferORM)
        .where(
            ReplacementOfferORM.candidate_id == candidate_id,
            ReplacementOfferORM.slot_id != slot_id,
            ReplacementOfferORM.status.in_(set(ACTIVE_APPROVAL_STATUSES) | OPEN_PROBE_STATUSES),
        )
        .limit(1)
    )


async def _queue_citation_attempt(
    session: AsyncSession,
    *,
    slot: SurgicalSlotORM,
    offer: ReplacementOfferORM,
    candidate: CandidateORM,
    now: datetime,
    deadline: datetime,
) -> ContactAttemptORM:
    patient = await session.get(PatientORM, candidate.patient_id)
    if patient is None:
        raise _not_found("patient", candidate.patient_id)
    count = await session.scalar(
        select(func.count())
        .select_from(ContactAttemptORM)
        .where(
            ContactAttemptORM.offer_id == offer.id,
            ContactAttemptORM.purpose == ContactPurpose.CITATION.value,
        )
    )
    attempt = ContactAttemptORM(
        slot_id=slot.id,
        patient_id=candidate.patient_id,
        offer_id=offer.id,
        candidate_id=candidate.id,
        purpose=ContactPurpose.CITATION.value,
        channel=ContactChannel.VOICE_OUTBOUND.value,
        technical_status=AttemptTechnicalStatus.SCHEDULED.value,
        extraction_status="not_applicable",
        attempt_number=(count or 0) + 1,
        scheduled_for=now,
        cutoff_at=deadline,
        destination_phone_e164=patient.phone_e164,
    )
    session.add(attempt)
    await session.flush()
    return attempt


async def approve_replacement(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: ApproveReplacementRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot, table = await _load_slot_table(transaction, str(slot_id))
        _check_version(slot, request.expected_version)
        _ensure_table_not_closed(table, "approve_replacement")

        if slot.status in _REASSIGNED_SLOT_STATUSES:
            raise SlotAlreadyAssignedError(
                "El cupo ya tiene una asignación activa.",
                details={"slot_id": slot.id, "active_case_id": slot.active_case_id},
            )
        if await has_active_approval(transaction, slot.id):
            raise SlotAlreadyAssignedError(
                "El cupo ya tiene una aprobación de reemplazo vigente.",
                details={"slot_id": slot.id},
            )
        if slot.status != SlotStatus.AT_RISK.value:
            raise InvalidStateTransitionError(
                "La acción no está permitida para el estado actual del cupo.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "approve_replacement",
                },
            )

        ordered_ids = [str(request.primary_candidate_id)] + [
            str(value) for value in request.backup_candidate_ids
        ]
        if len(ordered_ids) != len(set(ordered_ids)):
            raise ValidationError(
                "La lista de candidatos aprobados no puede contener duplicados.",
                details={"candidate_ids": ordered_ids},
            )

        candidates: list[CandidateORM] = []
        for candidate_id in ordered_ids:
            candidate = await transaction.get(CandidateORM, candidate_id)
            if candidate is None:
                raise _not_found("candidate", candidate_id)
            candidates.append(candidate)

        for candidate in candidates:
            if (
                candidate.active_commitment_slot_id is not None
                and candidate.active_commitment_slot_id != slot.id
            ):
                raise CandidateCommitmentConflictError(
                    "El candidato ya mantiene un compromiso activo en otro cupo.",
                    details={
                        "candidate_id": candidate.id,
                        "active_commitment_slot_id": candidate.active_commitment_slot_id,
                        "requested_slot_id": slot.id,
                    },
                )
            other_offer = await _other_active_offer(
                transaction, candidate_id=candidate.id, slot_id=slot.id
            )
            if other_offer is not None:
                raise CandidateCommitmentConflictError(
                    "El candidato ya mantiene una oferta activa en otro cupo.",
                    details={
                        "candidate_id": candidate.id,
                        "active_commitment_slot_id": other_offer.slot_id,
                        "requested_slot_id": slot.id,
                    },
                )

        now = now_santiago()
        evaluation, _ = await _evaluate_slot(
            transaction, slot, now, candidates=candidates
        )
        results = {
            str(result.candidate.id): result
            for result in (
                evaluation.eligible + evaluation.reserves + evaluation.discarded
            )
        }

        for candidate in candidates:
            result = results.get(candidate.id)
            if result is None or result.discard_reasons:
                reasons = (
                    [reason.value for reason in result.discard_reasons]
                    if result is not None
                    else []
                )
                if "active_commitment_conflict" in reasons:
                    raise CandidateCommitmentConflictError(
                        "El candidato ya mantiene un compromiso activo.",
                        details={
                            "candidate_id": candidate.id,
                            "active_commitment_slot_id": candidate.active_commitment_slot_id,
                            "requested_slot_id": slot.id,
                        },
                    )
                raise CandidateNotEligibleError(
                    "El candidato ya no es elegible para el cupo.",
                    details={
                        "slot_id": slot.id,
                        "candidate_id": candidate.id,
                        "discard_reasons": reasons,
                    },
                )
            if candidate.is_reserve and not request.allow_reserve:
                raise CandidateNotEligibleError(
                    "El candidato es reserva y requiere autorización explícita.",
                    details={
                        "slot_id": slot.id,
                        "candidate_id": candidate.id,
                        "is_reserve": True,
                        "allow_reserve": False,
                    },
                )
            if (
                candidate.active_commitment_slot_id is not None
                and candidate.active_commitment_slot_id != slot.id
            ):
                raise CandidateCommitmentConflictError(
                    "El candidato ya mantiene un compromiso activo en otro cupo.",
                    details={
                        "candidate_id": candidate.id,
                        "active_commitment_slot_id": candidate.active_commitment_slot_id,
                        "requested_slot_id": slot.id,
                    },
                )
            other_offer = await _other_active_offer(
                transaction, candidate_id=candidate.id, slot_id=slot.id
            )
            if other_offer is not None:
                raise CandidateCommitmentConflictError(
                    "El candidato ya mantiene una oferta activa en otro cupo.",
                    details={
                        "candidate_id": candidate.id,
                        "active_commitment_slot_id": other_offer.slot_id,
                        "requested_slot_id": slot.id,
                    },
                )

        approval_batch_id = str(uuid4())
        deadline = now + timedelta(minutes=table.citation_timeout_minutes)
        offers: list[ReplacementOfferORM] = []
        for rank_order, candidate in enumerate(candidates):
            offer = await _existing_probe_offer(
                transaction, slot_id=slot.id, candidate_id=candidate.id
            )
            if offer is None:
                offer = ReplacementOfferORM(
                    slot_id=slot.id,
                    candidate_id=candidate.id,
                    stage=OfferStage.CITATION.value,
                    status=OfferStatus.CITATION_IN_PROGRESS.value,
                )
                transaction.add(offer)
                await transaction.flush()
            else:
                offer.stage = OfferStage.CITATION.value
            offer.approval_batch_id = approval_batch_id
            offer.rank_order = rank_order
            offer.is_reserve_authorized = bool(request.allow_reserve)
            offer.approved_by = ACTOR
            offer.approved_at = now
            offer.closed_at = None
            offer.closed_reason = None
            offer.citation_deadline_at = deadline if rank_order == 0 else None
            offer.status = (
                OfferStatus.CITATION_IN_PROGRESS.value
                if rank_order == 0
                else OfferStatus.APPROVED_QUEUED_BACKUP.value
            )
            _touch(offer, now)

            candidate.status = (
                CandidateStatus.CITED.value
                if rank_order == 0
                else CandidateStatus.COMMITTED.value
            )
            candidate.active_commitment_slot_id = slot.id
            _touch(candidate, now)
            offers.append(offer)

        approved_candidate_ids = {candidate.id for candidate in candidates}
        other_probes = list(
            (
                await transaction.scalars(
                    select(ReplacementOfferORM).where(
                        ReplacementOfferORM.slot_id == slot.id,
                        ReplacementOfferORM.status.in_(OPEN_PROBE_STATUSES),
                        ReplacementOfferORM.candidate_id.notin_(approved_candidate_ids),
                    )
                )
            ).all()
        )
        for probe in other_probes:
            probe.status = OfferStatus.CLOSED_OBSOLETE.value
            probe.closed_at = now
            probe.closed_reason = "approval_selected_other_candidate"
            _touch(probe, now)
            await release_offer_candidate(transaction, probe, now=now)
        if other_probes:
            stale_attempts = list(
                (
                    await transaction.scalars(
                        select(ContactAttemptORM).where(
                            ContactAttemptORM.offer_id.in_(
                                {probe.id for probe in other_probes}
                            ),
                            ContactAttemptORM.technical_status.in_(
                                {
                                    AttemptTechnicalStatus.SCHEDULED.value,
                                    AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                                }
                            ),
                        )
                    )
                ).all()
            )
            for stale_attempt in stale_attempts:
                stale_attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
                stale_attempt.next_retry_at = None
                stale_attempt.ended_at = now
                stale_attempt.updated_at = now

        slot.status = SlotStatus.REASSIGNMENT_PENDING.value
        slot.backups_exhausted = False
        _touch(slot, now)
        await transaction.flush()

        await _queue_citation_attempt(
            transaction,
            slot=slot,
            offer=offers[0],
            candidate=candidates[0],
            now=now,
            deadline=deadline,
        )

        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            offer_id=offers[0].id,
            decision_type=DecisionType.APPROVE_REPLACEMENT.value,
            actor=ACTOR,
            reason=request.reason,
            payload={
                "approval_batch_id": approval_batch_id,
                "primary_candidate_id": candidates[0].id,
                "backup_candidate_ids": [candidate.id for candidate in candidates[1:]],
                "allow_reserve": request.allow_reserve,
            },
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="replacement_approved",
            summary="Coordinación aprobó el reemplazo y sus suplentes.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            candidate_id=candidates[0].id,
            offer_id=offers[0].id,
            decision_id=decision.id,
            metadata={
                "approval_batch_id": approval_batch_id,
                "primary_candidate_id": candidates[0].id,
                "backup_candidate_ids": [c.id for c in candidates[1:]],
                "allow_reserve": request.allow_reserve,
            },
            occurred_at=now,
        )

        offer_schemas = [
            to_offer_schema(offer, candidate, await transaction.get(PatientORM, candidate.patient_id))
            for offer, candidate in zip(offers, candidates)
        ]
        return 202, ApproveReplacementResponse(
            approval_batch_id=approval_batch_id,
            slot=to_slot_schema(
                slot, has_active_approval=True, has_open_offers=True
            ),
            offers=offer_schemas,
            citation_deadline_at=deadline,
            accepted_at=now,
            poll_after_seconds=1,
        )

    return await run_idempotent(
        session,
        operation=f"approve_replacement:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def confirm_citation(
    session: AsyncSession,
    *,
    offer: ReplacementOfferORM,
    candidate: CandidateORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    now: datetime,
    identity_verified: bool | None,
    reported_preparation: dict[str, Any] | None,
    alternative_availability: str | None,
) -> SurgicalCaseORM:
    if offer.status == OfferStatus.CITATION_CONFIRMED.value and offer.case_id:
        existing = await session.get(SurgicalCaseORM, offer.case_id)
        if existing is not None:
            return existing
    if offer.status != OfferStatus.CITATION_IN_PROGRESS.value:
        raise InvalidStateTransitionError(
            "La oferta no está en citación activa.",
            details={"current_status": offer.status, "offer_id": offer.id},
        )
    if slot.status in _TERMINAL_SLOT_STATUSES:
        raise InvalidStateTransitionError(
            "El cupo ya está cerrado.",
            details={"current_status": slot.status, "slot_id": slot.id},
        )
    if slot.assignment_origin == AssignmentOrigin.REPLACEMENT.value:
        raise SlotAlreadyAssignedError(
            "El cupo ya tiene una asignación de reemplazo confirmada.",
            details={"slot_id": slot.id, "active_case_id": slot.active_case_id},
        )
    if (
        candidate.active_commitment_slot_id is not None
        and candidate.active_commitment_slot_id != slot.id
    ):
        raise CandidateCommitmentConflictError(
            "El candidato mantiene un compromiso activo en otro cupo.",
            details={
                "candidate_id": candidate.id,
                "active_commitment_slot_id": candidate.active_commitment_slot_id,
                "requested_slot_id": slot.id,
            },
        )

    active_cases = list(
        (
            await session.scalars(
                select(SurgicalCaseORM).where(
                    SurgicalCaseORM.slot_id == slot.id,
                    SurgicalCaseORM.is_active_assignment.is_(True),
                )
            )
        ).all()
    )
    for case in active_cases:
        case.is_active_assignment = False
        if case.role == CaseRole.ORIGINAL.value and case.status in {
            CaseStatus.POSTPONED.value,
            CaseStatus.UNCONFIRMED.value,
        }:
            case.status = CaseStatus.PENDING_RESCHEDULE.value
        _touch(case, now)
    await session.flush()

    replacement = SurgicalCaseORM(
        slot_id=slot.id,
        patient_id=candidate.patient_id,
        candidate_id=candidate.id,
        role=CaseRole.REPLACEMENT.value,
        is_active_assignment=True,
        status=CaseStatus.CONFIRMED.value,
        identity_verified=identity_verified,
        reported_preparation=reported_preparation,
        alternative_availability=alternative_availability,
    )
    session.add(replacement)
    await session.flush()

    slot.active_case_id = replacement.id
    slot.assignment_origin = AssignmentOrigin.REPLACEMENT.value
    slot.status = SlotStatus.REASSIGNED.value
    slot.backups_exhausted = False
    _touch(slot, now)

    offer.status = OfferStatus.CITATION_CONFIRMED.value
    offer.case_id = replacement.id
    _touch(offer, now)

    candidate.status = CandidateStatus.ASSIGNED.value
    candidate.active_commitment_slot_id = slot.id
    _touch(candidate, now)

    own_pending = list(
        (
            await session.scalars(
                select(ContactAttemptORM).where(
                    ContactAttemptORM.offer_id == offer.id,
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.SCHEDULED.value,
                            AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                        }
                    ),
                )
            )
        ).all()
    )
    for attempt in own_pending:
        attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
        attempt.next_retry_at = None
        attempt.ended_at = now
        attempt.updated_at = now

    backups = list(
        (
            await session.scalars(
                select(ReplacementOfferORM).where(
                    ReplacementOfferORM.approval_batch_id == offer.approval_batch_id,
                    ReplacementOfferORM.id != offer.id,
                    ReplacementOfferORM.status == OfferStatus.APPROVED_QUEUED_BACKUP.value,
                )
            )
        ).all()
    )
    for backup in backups:
        backup.status = OfferStatus.CLOSED_OBSOLETE.value
        backup.closed_at = now
        backup.closed_reason = "replacement_confirmed"
        _touch(backup, now)
        await release_offer_candidate(session, backup, now=now)
        pending = list(
            (
                await session.scalars(
                    select(ContactAttemptORM).where(
                        ContactAttemptORM.offer_id == backup.id,
                        ContactAttemptORM.technical_status == AttemptTechnicalStatus.SCHEDULED.value,
                    )
                )
            ).all()
        )
        for attempt in pending:
            attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
            attempt.ended_at = now
            attempt.updated_at = now
    await session.flush()
    await record_event(
        session,
        event_type="replacement_citation_confirmed",
        summary="El candidato reemplazante confirmó la citación telefónica.",
        actor_type=ActorType.VOICE_AGENT,
        table_id=table.id,
        slot_id=slot.id,
        case_id=replacement.id,
        patient_id=replacement.patient_id,
        candidate_id=candidate.id,
        offer_id=offer.id,
        metadata={"approval_batch_id": offer.approval_batch_id},
        occurred_at=now,
    )
    return replacement


async def decline_or_expire_citation(
    session: AsyncSession,
    *,
    offer: ReplacementOfferORM,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    now: datetime,
    closed_status: str,
    closed_reason: str,
) -> ReplacementOfferORM | None:
    if offer.status == closed_status:
        return None
    if offer.status != OfferStatus.CITATION_IN_PROGRESS.value:
        raise InvalidStateTransitionError(
            "La oferta no está en citación activa.",
            details={"current_status": offer.status, "offer_id": offer.id},
        )

    offer.status = closed_status
    offer.closed_at = now
    offer.closed_reason = closed_reason
    _touch(offer, now)
    await release_offer_candidate(session, offer, now=now)

    pending = list(
        (
            await session.scalars(
                select(ContactAttemptORM).where(
                    ContactAttemptORM.offer_id == offer.id,
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.SCHEDULED.value,
                            AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                        }
                    ),
                )
            )
        ).all()
    )
    for attempt in pending:
        attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
        attempt.next_retry_at = None
        attempt.ended_at = now
        attempt.updated_at = now
    await session.flush()

    next_offer = await session.scalar(
        select(ReplacementOfferORM)
        .where(
            ReplacementOfferORM.approval_batch_id == offer.approval_batch_id,
            ReplacementOfferORM.rank_order > (offer.rank_order or 0),
            ReplacementOfferORM.status == OfferStatus.APPROVED_QUEUED_BACKUP.value,
        )
        .order_by(ReplacementOfferORM.rank_order)
        .limit(1)
    )
    if next_offer is None:
        slot.backups_exhausted = True
        if (
            slot.status not in _TERMINAL_SLOT_STATUSES
            and slot.status != SlotStatus.REASSIGNED.value
        ):
            slot.status = SlotStatus.AT_RISK.value
        _touch(slot, now)
        await create_alert(
            session,
            slot_id=slot.id,
            severity=AlertSeverity.HIGH.value,
            category=AlertCategory.CUTOFF_UNCONFIRMED.value,
            reason="Se agotaron los suplentes aprobados para el cupo.",
            case_id=slot.original_case_id,
            offer_id=offer.id,
        )
        await record_event(
            session,
            event_type="backups_exhausted",
            summary="Se agotaron los suplentes aprobados; el cupo vuelve a riesgo.",
            actor_type=ActorType.SYSTEM,
            table_id=table.id,
            slot_id=slot.id,
            offer_id=offer.id,
            metadata={"closed_reason": closed_reason},
            occurred_at=now,
        )
        return None

    next_candidate = await session.get(CandidateORM, next_offer.candidate_id)
    if next_candidate is None:
        raise _not_found("candidate", next_offer.candidate_id)
    deadline = now + timedelta(minutes=table.citation_timeout_minutes)
    next_offer.status = OfferStatus.CITATION_IN_PROGRESS.value
    next_offer.citation_deadline_at = deadline
    _touch(next_offer, now)
    next_candidate.status = CandidateStatus.CITED.value
    next_candidate.active_commitment_slot_id = slot.id
    _touch(next_candidate, now)
    if slot.status not in _TERMINAL_SLOT_STATUSES:
        slot.status = SlotStatus.REASSIGNMENT_PENDING.value
        _touch(slot, now)
    await _queue_citation_attempt(
        session,
        slot=slot,
        offer=next_offer,
        candidate=next_candidate,
        now=now,
        deadline=deadline,
    )
    await record_event(
        session,
        event_type="citation_backup_promoted",
        summary="Se promovió al siguiente suplente aprobado para citación.",
        actor_type=ActorType.SYSTEM,
        table_id=table.id,
        slot_id=slot.id,
        candidate_id=next_candidate.id,
        offer_id=next_offer.id,
        metadata={"rank_order": next_offer.rank_order, "prior_offer_id": offer.id},
        occurred_at=now,
    )
    return next_offer


async def expire_due_citations(session: AsyncSession, now: datetime) -> int:
    due_ids = list(
        (
            await session.scalars(
                select(ReplacementOfferORM.id).where(
                    ReplacementOfferORM.status == OfferStatus.CITATION_IN_PROGRESS.value,
                    ReplacementOfferORM.citation_deadline_at.is_not(None),
                    ReplacementOfferORM.citation_deadline_at <= now,
                )
            )
        ).all()
    )
    if session.in_transaction():
        await session.commit()
    expired = 0
    for offer_id in due_ids:
        try:
            async with write_transaction(session) as transaction:
                current = await transaction.get(ReplacementOfferORM, offer_id)
                if (
                    current is None
                    or current.status != OfferStatus.CITATION_IN_PROGRESS.value
                    or current.citation_deadline_at is None
                    or ensure_santiago(current.citation_deadline_at) > now
                ):
                    continue
                slot, table = await _load_slot_table(transaction, current.slot_id)
                await decline_or_expire_citation(
                    transaction,
                    offer=current,
                    slot=slot,
                    table=table,
                    now=now,
                    closed_status=OfferStatus.CITATION_EXPIRED.value,
                    closed_reason="citation_timeout",
                )
                expired += 1
        except Exception:
            logger.exception(
                "No se pudo vencer la citación de la oferta %s", offer_id
            )
    return expired


async def probes(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: ProbeRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot, table = await _load_slot_table(transaction, str(slot_id))
        _check_version(slot, request.expected_version)
        _ensure_table_not_closed(table, "start_slot_probes")
        if slot.status != SlotStatus.AT_RISK.value:
            raise InvalidStateTransitionError(
                "Solo se sondean cupos en riesgo.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "start_slot_probes",
                },
            )
        if await has_active_approval(transaction, slot.id):
            raise SlotAlreadyAssignedError(
                "El cupo ya tiene una aprobación de reemplazo vigente.",
                details={"slot_id": slot.id},
            )

        now = now_santiago()
        evaluation, candidates_by_id = await _evaluate_slot(transaction, slot, now)
        all_results = {
            str(result.candidate.id): result
            for result in evaluation.eligible + evaluation.reserves + evaluation.discarded
        }

        selected: list[tuple[CandidateORM, Any]] = []
        if request.candidate_ids is None:
            selected = [
                (candidates_by_id[str(result.candidate.id)], result)
                for result in evaluation.eligible
            ]
        else:
            explicit_ids = [str(candidate_id) for candidate_id in request.candidate_ids]
            if len(explicit_ids) != len(set(explicit_ids)):
                raise ValidationError(
                    "La lista de candidatos a sondear no puede contener duplicados.",
                    details={"candidate_ids": explicit_ids},
                )
            for candidate_id in explicit_ids:
                candidate = candidates_by_id.get(candidate_id)
                result = all_results.get(candidate_id)
                if candidate is None or result is None:
                    raise _not_found("candidate", candidate_id)
                if result.discard_reasons:
                    raise CandidateNotEligibleError(
                        "El candidato no es elegible para el cupo.",
                        details={
                            "slot_id": slot.id,
                            "candidate_id": candidate.id,
                            "discard_reasons": [
                                reason.value for reason in result.discard_reasons
                            ],
                        },
                    )
                selected.append((candidate, result))

        if not selected:
            raise InvalidStateTransitionError(
                "No hay candidatos elegibles para sondear.",
                details={"slot_id": slot.id},
            )

        created: list[ReplacementOfferORM] = []
        for candidate, _ in selected:
            existing = await transaction.scalar(
                select(ReplacementOfferORM)
                .where(
                    ReplacementOfferORM.candidate_id == candidate.id,
                    ReplacementOfferORM.status.in_(
                        set(ACTIVE_APPROVAL_STATUSES) | OPEN_PROBE_STATUSES
                    ),
                )
                .limit(1)
            )
            if existing is not None:
                if existing.slot_id == slot.id:
                    continue
                raise CandidateCommitmentConflictError(
                    "El candidato ya mantiene una oferta activa en otro cupo.",
                    details={
                        "candidate_id": candidate.id,
                        "active_commitment_slot_id": existing.slot_id,
                        "requested_slot_id": slot.id,
                    },
                )
            offer = await _create_probe_offer(
                transaction, slot=slot, table=table, candidate=candidate, now=now
            )
            candidate.status = CandidateStatus.PROBING.value
            candidate.active_commitment_slot_id = slot.id
            _touch(candidate, now)
            created.append(offer)

        if not created:
            raise InvalidStateTransitionError(
                "Los candidatos seleccionados ya tienen un sondeo activo.",
                details={"slot_id": slot.id},
            )

        await record_event(
            transaction,
            event_type="probe_batch_started",
            summary="Coordinación encoló sondeos de disponibilidad.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            metadata={
                "offer_ids": [offer.id for offer in created],
                "notes": request.notes,
            },
            occurred_at=now,
        )

        offer_schemas = []
        for offer in created:
            candidate, patient = await _load_candidate_patient(
                transaction, offer.candidate_id
            )
            offer_schemas.append(to_offer_schema(offer, candidate, patient))
        return 202, ProbeResponse(
            batch_id=str(uuid4()),
            offers=offer_schemas,
            accepted_at=now,
            poll_after_seconds=1,
        )

    return await run_idempotent(
        session,
        operation=f"start_slot_probes:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def create_decision(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: DecisionCreateRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot, table = await _load_slot_table(transaction, str(slot_id))
        _check_version(slot, request.expected_version)
        _ensure_table_not_closed(table, "create_decision")
        now = now_santiago()

        if request.decision_type is SlotDecisionType.REVERT_POSTPONEMENT:
            if slot.status != SlotStatus.AT_RISK.value or await has_active_approval(
                transaction, slot.id
            ):
                raise InvalidStateTransitionError(
                    "Solo se puede revertir una postergación con el cupo en riesgo "
                    "y sin una aprobación de reemplazo vigente.",
                    details={
                        "current_status": slot.status,
                        "attempted_action": "revert_postponement",
                    },
                )
            await restore_original(
                transaction, slot, table, now=now, reason=request.reason
            )
        elif request.decision_type is SlotDecisionType.KEEP_ORIGINAL:
            if slot.status in _TERMINAL_SLOT_STATUSES | _REASSIGNED_SLOT_STATUSES:
                raise InvalidStateTransitionError(
                    "No se puede desplazar un reemplazo ya aprobado ni reabrir "
                    "un cupo cerrado.",
                    details={
                        "current_status": slot.status,
                        "attempted_action": "keep_original",
                    },
                )
            if slot.status == SlotStatus.AT_RISK.value:
                await restore_original(
                    transaction, slot, table, now=now, reason=request.reason
                )
        elif request.decision_type is SlotDecisionType.MARK_SLOT_AT_RISK:
            if slot.status in _TERMINAL_SLOT_STATUSES | _REASSIGNED_SLOT_STATUSES or (
                await has_active_approval(transaction, slot.id)
            ):
                raise InvalidStateTransitionError(
                    "La acción no está permitida para el estado actual del cupo.",
                    details={
                        "current_status": slot.status,
                        "attempted_action": "mark_slot_at_risk",
                    },
                )
            await mark_slot_at_risk(
                transaction,
                slot,
                table,
                now=now,
                reason=request.reason,
                auto_probe=True,
            )
        elif request.decision_type is SlotDecisionType.SUSPEND_SLOT:
            await _suspend_slot(
                transaction, slot, table, now=now, reason=request.reason
            )
        else:
            raise ValidationError(
                "El tipo de decisión no está permitido.",
                details={"decision_type": request.decision_type.value},
            )

        payload = (
            request.payload.model_dump(mode="json")
            if request.payload is not None
            else {}
        )
        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            decision_type=request.decision_type.value,
            actor=ACTOR,
            reason=request.reason,
            payload=payload,
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="slot_decision_recorded",
            summary=f"Coordinación registró la decisión {request.decision_type.value}.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=slot.original_case_id,
            decision_id=decision.id,
            metadata={"decision_type": request.decision_type.value},
            occurred_at=now,
        )
        return 201, to_decision_schema(decision)

    return await run_idempotent(
        session,
        operation=f"create_decision:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def _suspend_slot(
    session: AsyncSession,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    *,
    now: datetime,
    reason: str,
) -> None:
    if slot.status in _TERMINAL_SLOT_STATUSES:
        raise InvalidStateTransitionError(
            "La acción no está permitida para el estado actual del cupo.",
            details={"current_status": slot.status, "attempted_action": "suspend_slot"},
        )
    active_cases = list(
        (
            await session.scalars(
                select(SurgicalCaseORM).where(
                    SurgicalCaseORM.slot_id == slot.id,
                    SurgicalCaseORM.is_active_assignment.is_(True),
                )
            )
        ).all()
    )
    for case in active_cases:
        case.status = CaseStatus.SUSPENDED.value
        _touch(case, now)
    slot.status = SlotStatus.SUSPENDED.value
    _touch(slot, now)

    offers = list(
        (
            await session.scalars(
                select(ReplacementOfferORM).where(
                    ReplacementOfferORM.slot_id == slot.id,
                    ReplacementOfferORM.status.in_(
                        set(ACTIVE_APPROVAL_STATUSES) | OPEN_PROBE_STATUSES
                    ),
                )
            )
        ).all()
    )
    for offer in offers:
        offer.status = OfferStatus.CLOSED_OBSOLETE.value
        offer.closed_at = now
        offer.closed_reason = "slot_suspended"
        _touch(offer, now)
        await release_offer_candidate(session, offer, now=now)

    attempts = list(
        (
            await session.scalars(
                select(ContactAttemptORM).where(
                    ContactAttemptORM.slot_id == slot.id,
                    ContactAttemptORM.technical_status.in_(
                        {
                            AttemptTechnicalStatus.SCHEDULED.value,
                            AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                        }
                    ),
                )
            )
        ).all()
    )
    for attempt in attempts:
        attempt.technical_status = AttemptTechnicalStatus.CANCELLED.value
        attempt.next_retry_at = None
        attempt.ended_at = now
        attempt.updated_at = now
    await record_event(
        session,
        event_type="slot_suspended",
        summary=f"Coordinación suspendió el cupo: {reason}.",
        actor_type=ActorType.HUMAN,
        table_id=table.id,
        slot_id=slot.id,
        case_id=slot.original_case_id,
        metadata={"reason": reason},
        occurred_at=now,
    )


async def resolve_alert(
    session: AsyncSession,
    *,
    alert_id: UUID,
    request: AlertResolveRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        alert = await transaction.get(AlertORM, str(alert_id))
        if alert is None:
            raise _not_found("alert", str(alert_id))
        _check_version(alert, request.expected_version)
        if alert.status not in {AlertStatus.OPEN.value, AlertStatus.IN_REVIEW.value}:
            raise InvalidStateTransitionError(
                "La alerta ya fue resuelta o descartada.",
                details={"current_status": alert.status, "alert_id": alert.id},
            )
        slot, table = await _load_slot_table(transaction, alert.slot_id)
        now = now_santiago()

        action_value = request.resolution_action
        if action_value is AlertResolutionAction.KEEP_ORIGINAL:
            await restore_original(
                transaction,
                slot,
                table,
                now=now,
                reason=request.resolution_notes,
            )
        elif action_value is AlertResolutionAction.MANUAL_CONFIRM:
            if slot.status in _TERMINAL_SLOT_STATUSES:
                raise InvalidStateTransitionError(
                    "El cupo ya está cerrado.",
                    details={"current_status": slot.status, "slot_id": slot.id},
                )
            if await has_active_approval(transaction, slot.id) or (
                slot.status in _REASSIGNED_SLOT_STATUSES
            ):
                raise SlotAlreadyAssignedError(
                    "El cupo ya tiene una asignación activa.",
                    details={"slot_id": slot.id, "active_case_id": slot.active_case_id},
                )
            if slot.original_case_id is not None:
                original = await transaction.get(
                    SurgicalCaseORM, slot.original_case_id
                )
                if original is not None and original.status not in _TERMINAL_CASE_STATUSES:
                    original.status = CaseStatus.CONFIRMED.value
                    original.is_active_assignment = True
                    original.identity_verified = True
                    _touch(original, now)
            slot.status = SlotStatus.CONFIRMED.value
            slot.assignment_origin = AssignmentOrigin.ORIGINAL.value
            _touch(slot, now)
            await close_open_probes(
                transaction, slot, now=now, reason="manual_confirm"
            )
        elif action_value is AlertResolutionAction.MARK_AT_RISK:
            if slot.status in _TERMINAL_SLOT_STATUSES:
                raise InvalidStateTransitionError(
                    "El cupo ya está cerrado.",
                    details={"current_status": slot.status, "slot_id": slot.id},
                )
            await mark_slot_at_risk(
                transaction,
                slot,
                table,
                now=now,
                reason=request.resolution_notes,
                auto_probe=True,
            )
        elif action_value is AlertResolutionAction.SUSPEND_SLOT:
            if slot.status not in _TERMINAL_SLOT_STATUSES:
                await _suspend_slot(
                    transaction, slot, table, now=now, reason=request.resolution_notes
                )
        elif action_value is AlertResolutionAction.RESUME_CONTACT:
            if slot.status in _TERMINAL_SLOT_STATUSES:
                raise InvalidStateTransitionError(
                    "El cupo ya está cerrado.",
                    details={"current_status": slot.status, "slot_id": slot.id},
                )
            if alert.case_id is not None:
                case = await transaction.get(SurgicalCaseORM, alert.case_id)
                if case is not None and case.status not in _TERMINAL_CASE_STATUSES:
                    case.status = CaseStatus.PENDING_CONTACT.value
                    _touch(case, now)
                    await _queue_manual_confirmation_attempt(
                        transaction, slot=slot, table=table, case=case, now=now
                    )
        elif action_value is AlertResolutionAction.RESCHEDULE_ORIGINAL:
            if slot.status in _TERMINAL_SLOT_STATUSES:
                raise InvalidStateTransitionError(
                    "El cupo ya está cerrado.",
                    details={"current_status": slot.status, "slot_id": slot.id},
                )
            if slot.original_case_id is not None:
                original = await transaction.get(
                    SurgicalCaseORM, slot.original_case_id
                )
                if original is not None and original.status not in _TERMINAL_CASE_STATUSES:
                    original.status = CaseStatus.PENDING_RESCHEDULE.value
                    _touch(original, now)
        elif action_value is AlertResolutionAction.ACKNOWLEDGE_ONLY:
            pass
        else:
            raise ValidationError(
                "La acción de resolución no está permitida.",
                details={"resolution_action": action_value.value},
            )

        alert.status = (
            AlertStatus.DISMISSED.value
            if action_value is AlertResolutionAction.ACKNOWLEDGE_ONLY
            else AlertStatus.RESOLVED.value
        )
        alert.resolution_action = action_value.value
        alert.resolution_notes = request.resolution_notes
        alert.resolved_at = now
        _touch(alert, now)
        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=alert.case_id,
            offer_id=alert.offer_id,
            alert_id=alert.id,
            decision_type=DecisionType.RESOLVE_ALERT.value,
            actor=ACTOR,
            reason=request.resolution_notes,
            payload={"resolution_action": action_value.value},
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type=(
                "alert_dismissed"
                if alert.status == AlertStatus.DISMISSED.value
                else "alert_resolved"
            ),
            summary=f"Coordinación resolvió la alerta {alert.category}.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=alert.case_id,
            offer_id=alert.offer_id,
            alert_id=alert.id,
            decision_id=decision.id,
            metadata={"resolution_action": action_value.value},
            occurred_at=now,
        )
        return 200, to_alert_schema(alert)

    return await run_idempotent(
        session,
        operation=f"resolve_alert:{alert_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def _queue_manual_confirmation_attempt(
    session: AsyncSession,
    *,
    slot: SurgicalSlotORM,
    table: SurgicalTableORM,
    case: SurgicalCaseORM,
    now: datetime,
) -> None:
    if slot.status in _TERMINAL_SLOT_STATUSES:
        return
    existing = await session.scalar(
        select(ContactAttemptORM)
        .where(
            ContactAttemptORM.slot_id == slot.id,
            ContactAttemptORM.case_id == case.id,
            ContactAttemptORM.technical_status.in_(
                {
                    AttemptTechnicalStatus.SCHEDULED.value,
                    AttemptTechnicalStatus.DISPATCHING.value,
                    AttemptTechnicalStatus.IN_PROGRESS.value,
                }
            ),
        )
        .limit(1)
    )
    if existing is not None:
        return
    patient = await session.get(PatientORM, case.patient_id)
    if patient is None:
        raise _not_found("patient", case.patient_id)
    count = await session.scalar(
        select(func.count())
        .select_from(ContactAttemptORM)
        .where(
            ContactAttemptORM.slot_id == slot.id,
            ContactAttemptORM.case_id == case.id,
            ContactAttemptORM.purpose == ContactPurpose.CONFIRMATION.value,
        )
    )
    session.add(
        ContactAttemptORM(
            slot_id=slot.id,
            case_id=case.id,
            patient_id=case.patient_id,
            purpose=ContactPurpose.CONFIRMATION.value,
            channel=ContactChannel.VOICE_OUTBOUND.value,
            technical_status=AttemptTechnicalStatus.SCHEDULED.value,
            extraction_status="not_applicable",
            attempt_number=(count or 0) + 1,
            scheduled_for=now,
            cutoff_at=ensure_santiago(table.cutoff_at),
            destination_phone_e164=patient.phone_e164,
        )
    )
    await session.flush()


async def record_offer_manual_outcome(
    session: AsyncSession,
    *,
    offer_id: UUID,
    request: OfferManualOutcomeRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        offer = await transaction.get(ReplacementOfferORM, str(offer_id))
        if offer is None:
            raise _not_found("offer", str(offer_id))
        _check_version(offer, request.expected_version)
        slot, table = await _load_slot_table(transaction, offer.slot_id)
        _ensure_table_not_closed(table, "record_offer_manual_outcome")
        if slot.status in _TERMINAL_SLOT_STATUSES:
            raise InvalidStateTransitionError(
                "El cupo ya está cerrado.",
                details={"current_status": slot.status, "slot_id": slot.id},
            )
        if offer.status in CLOSED_OFFER_STATUSES:
            raise InvalidStateTransitionError(
                "La oferta ya fue cerrada.",
                details={"current_status": offer.status, "offer_id": offer.id},
            )
        candidate, patient = await _load_candidate_patient(
            transaction, offer.candidate_id
        )
        now = now_santiago()
        outcome = request.outcome

        attempt = ContactAttemptORM(
            slot_id=slot.id,
            case_id=offer.case_id,
            patient_id=candidate.patient_id,
            offer_id=offer.id,
            candidate_id=candidate.id,
            purpose=(
                ContactPurpose.AVAILABILITY_PROBE.value
                if offer.stage == OfferStage.PROBE.value
                else ContactPurpose.CITATION.value
            ),
            channel=ContactChannel.HUMAN_RECORD.value,
            technical_status=AttemptTechnicalStatus.RECORDED_MANUALLY.value,
            extraction_status="valid",
            attempt_number=(
                await transaction.scalar(
                    select(func.count())
                    .select_from(ContactAttemptORM)
                    .where(ContactAttemptORM.offer_id == offer.id)
                )
                or 0
            )
            + 1,
            scheduled_for=now,
            cutoff_at=(
                ensure_santiago(offer.citation_deadline_at)
                if offer.citation_deadline_at is not None
                else ensure_santiago(table.cutoff_at)
            ),
            started_at=now,
            ended_at=now,
            destination_phone_e164=patient.phone_e164,
            transcript_summary=request.notes,
            extracted_payload={
                "identity_verified": True,
                "answered_by_type": "patient",
                "reported_preparation": None,
                "alternative_availability": None,
                "conditional_availability_notes": request.conditional_availability_notes,
                "alert_reason": request.notes,
                "verbatim_quote": None,
                "is_ambiguous": False,
            },
        )
        transaction.add(attempt)
        await transaction.flush()

        result_case: SurgicalCaseORM | None = None
        if outcome in {
            OfferManualOutcomeValue.PROBE_AVAILABLE,
            OfferManualOutcomeValue.PROBE_DECLINED,
            OfferManualOutcomeValue.PROBE_NO_CONTACT,
        }:
            if offer.stage != OfferStage.PROBE.value:
                raise InvalidStateTransitionError(
                    "El resultado corresponde a un sondeo, no a una citación.",
                    details={"offer_id": offer.id, "stage": offer.stage},
                )
            if outcome is OfferManualOutcomeValue.PROBE_AVAILABLE:
                offer.status = OfferStatus.PROBE_AVAILABLE.value
                offer.conditional_availability_notes = (
                    request.conditional_availability_notes
                )
                attempt.conversational_outcome = ConversationalOutcome.CONFIRMED.value
                await release_candidate(
                    transaction,
                    candidate,
                    slot_id=slot.id,
                    now=now,
                    status=CandidateStatus.AVAILABLE.value,
                )
            elif outcome is OfferManualOutcomeValue.PROBE_DECLINED:
                offer.status = OfferStatus.PROBE_DECLINED.value
                offer.closed_at = now
                offer.closed_reason = request.notes or "probe_declined"
                attempt.conversational_outcome = ConversationalOutcome.REJECTED.value
                await release_candidate(
                    transaction, candidate, slot_id=slot.id, now=now
                )
            else:
                offer.status = OfferStatus.PROBE_NO_CONTACT.value
                offer.closed_at = now
                offer.closed_reason = request.notes or "probe_no_contact"
                attempt.conversational_outcome = ConversationalOutcome.NO_CONTACT.value
                await release_candidate(
                    transaction, candidate, slot_id=slot.id, now=now
                )
            _touch(offer, now)
            pending = list(
                (
                    await transaction.scalars(
                        select(ContactAttemptORM).where(
                            ContactAttemptORM.offer_id == offer.id,
                            ContactAttemptORM.technical_status.in_(
                                {
                                    AttemptTechnicalStatus.SCHEDULED.value,
                                    AttemptTechnicalStatus.DISPATCH_UNCERTAIN.value,
                                }
                            ),
                        )
                    )
                ).all()
            )
            for pending_attempt in pending:
                pending_attempt.technical_status = (
                    AttemptTechnicalStatus.CANCELLED.value
                )
                pending_attempt.next_retry_at = None
                pending_attempt.ended_at = now
                pending_attempt.updated_at = now
        else:
            if offer.stage != OfferStage.CITATION.value:
                raise InvalidStateTransitionError(
                    "El resultado corresponde a una citación, no a un sondeo.",
                    details={"offer_id": offer.id, "stage": offer.stage},
                )
            if offer.status != OfferStatus.CITATION_IN_PROGRESS.value:
                raise InvalidStateTransitionError(
                    "La oferta no está en citación activa.",
                    details={"current_status": offer.status, "offer_id": offer.id},
                )
            if (
                offer.citation_deadline_at is not None
                and ensure_santiago(offer.citation_deadline_at) <= now
            ):
                raise InvalidStateTransitionError(
                    "El plazo de citación ya venció.",
                    details={"offer_id": offer.id, "closed_reason": "citation_timeout"},
                )
            if outcome is OfferManualOutcomeValue.CITATION_CONFIRMED:
                attempt.conversational_outcome = ConversationalOutcome.CONFIRMED.value
                result_case = await confirm_citation(
                    transaction,
                    offer=offer,
                    candidate=candidate,
                    slot=slot,
                    table=table,
                    now=now,
                    identity_verified=True,
                    reported_preparation=None,
                    alternative_availability=None,
                )
                attempt.case_id = result_case.id
                attempt.updated_at = now
            else:
                attempt.conversational_outcome = ConversationalOutcome.REJECTED.value
                await decline_or_expire_citation(
                    transaction,
                    offer=offer,
                    slot=slot,
                    table=table,
                    now=now,
                    closed_status=OfferStatus.CITATION_DECLINED.value,
                    closed_reason=request.notes or "citation_declined",
                )

        decision = DecisionORM(
            table_id=table.id,
            slot_id=slot.id,
            case_id=result_case.id if result_case is not None else offer.case_id,
            offer_id=offer.id,
            decision_type=DecisionType.RECORD_MANUAL_OUTCOME.value,
            actor=ACTOR,
            reason=request.notes or "Resultado manual de la oferta.",
            payload={
                "outcome": outcome.value,
                "conditional_availability_notes": request.conditional_availability_notes,
            },
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="offer_manual_outcome_recorded",
            summary=f"Coordinación registró el resultado {outcome.value} de la oferta.",
            actor_type=ActorType.HUMAN,
            table_id=table.id,
            slot_id=slot.id,
            case_id=result_case.id if result_case is not None else offer.case_id,
            candidate_id=candidate.id,
            offer_id=offer.id,
            decision_id=decision.id,
            metadata={"outcome": outcome.value},
            occurred_at=now,
        )

        case_schema = None
        if result_case is not None:
            case_schema = to_case_schema(
                result_case,
                await transaction.get(PatientORM, result_case.patient_id),
                slot,
                has_active_approval=True,
            )
        return 200, OfferManualOutcomeResponse(
            offer=to_offer_schema(offer, candidate, patient),
            slot=to_slot_schema(
                slot,
                has_active_approval=await has_active_approval(transaction, slot.id),
                has_open_offers=True,
            ),
            case=case_schema,
        )

    return await run_idempotent(
        session,
        operation=f"record_offer_manual_outcome:{offer_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )
