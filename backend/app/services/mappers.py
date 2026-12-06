"""Mappers puros ORM -> Pydantic con acciones permitidas calculadas."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from app.core.time import ensure_santiago
from app.db.models import (
    AlertORM,
    CandidateORM,
    ContactAttemptORM,
    DecisionORM,
    EventORM,
    PatientORM,
    ReplacementOfferORM,
    SurgicalCaseORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)
from app.domain.state_machines import (
    alert_allowed_actions,
    attempt_allowed_actions,
    candidate_allowed_actions,
    case_allowed_actions,
    offer_allowed_actions,
    slot_allowed_actions,
    table_allowed_actions,
)
from app.schemas.api import (
    DashboardAlertItem,
    DashboardSlotItem,
)
from app.schemas.common import (
    ActorType,
    AlertStatus,
    AssignmentOrigin,
    AttemptTechnicalStatus,
    CandidateStatus,
    CaseRole,
    CaseStatus,
    OfferStatus,
    SlotStatus,
    TableStatus,
)
from app.schemas.entities import (
    Alert,
    Candidate,
    CandidateSummary,
    ContactAttempt,
    Decision,
    Event,
    ExtractedPayload,
    PatientSummary,
    ProviderRefs,
    ReplacementOffer,
    ReportedPreparation,
    RetryPolicy,
    SlotRequirements,
    SurgicalCase,
    SurgicalSlot,
    SurgicalSlotDetail,
    SurgicalTable,
)

_REPORTED_PREPARATION_FIELDS = (
    "attendance_confirmed",
    "fasting_understood",
    "medications_reported",
    "labs_ready",
    "key_instruction_repeated",
    "notes",
)

_EXTRACTED_PAYLOAD_FIELDS = (
    "identity_verified",
    "answered_by_type",
    "reported_preparation",
    "alternative_availability",
    "conditional_availability_notes",
    "alert_reason",
    "verbatim_quote",
)


def _dt(value: datetime | None) -> datetime | None:
    return ensure_santiago(value) if value is not None else None


def _reported_preparation(value: dict | None) -> ReportedPreparation:
    data = value or {}
    return ReportedPreparation.model_validate(
        {field: data.get(field) for field in _REPORTED_PREPARATION_FIELDS}
    )


def _extracted_payload(value: dict | None) -> ExtractedPayload | None:
    if value is None:
        return None
    data = dict(value)
    preparation = data.get("reported_preparation")
    payload = {field: data.get(field) for field in _EXTRACTED_PAYLOAD_FIELDS}
    payload["reported_preparation"] = (
        _reported_preparation(preparation) if preparation is not None else None
    )
    payload["is_ambiguous"] = bool(data.get("is_ambiguous", False))
    return ExtractedPayload.model_validate(payload)


def to_patient_summary(patient: PatientORM) -> PatientSummary:
    return PatientSummary(
        id=patient.id,
        full_name=patient.full_name,
        phone_e164=patient.phone_e164,
        birth_date=patient.birth_date,
        identity_code=patient.identity_code,
    )


def to_table_schema(table: SurgicalTableORM) -> SurgicalTable:
    status = TableStatus(table.status)
    return SurgicalTable(
        id=table.id,
        service_date=table.service_date,
        title=table.title,
        status=status,
        reviewed_revision=table.reviewed_revision,
        reviewed_at=_dt(table.reviewed_at),
        closed_at=_dt(table.closed_at),
        script_guidance=table.script_guidance,
        retry_policy=RetryPolicy(
            window_start_at=ensure_santiago(table.window_start_at),
            cutoff_at=ensure_santiago(table.cutoff_at),
            interval_minutes=table.interval_minutes,
            max_attempts=table.max_attempts,
            citation_timeout_minutes=table.citation_timeout_minutes,
            auto_probe_on_at_risk=table.auto_probe_on_at_risk,
        ),
        version=table.version,
        allowed_actions=table_allowed_actions(status),
        created_at=ensure_santiago(table.created_at),
        updated_at=ensure_santiago(table.updated_at),
    )


def to_slot_schema(
    slot: SurgicalSlotORM,
    *,
    has_active_approval: bool = False,
    has_open_offers: bool = False,
    is_reassigned_or_pending: bool | None = None,
) -> SurgicalSlot:
    status = SlotStatus(slot.status)
    if is_reassigned_or_pending is None:
        is_reassigned_or_pending = (
            has_active_approval
            or status
            in {
                SlotStatus.REASSIGNMENT_PENDING,
                SlotStatus.REASSIGNED,
            }
        )
    return SurgicalSlot(
        id=slot.id,
        table_id=slot.table_id,
        external_row_id=slot.external_row_id,
        service_date=slot.service_date,
        operating_room=slot.operating_room,
        block_code=slot.block_code,
        start_time=slot.start_time,
        scheduled_start_at=ensure_santiago(slot.scheduled_start_at),
        scheduled_end_at=ensure_santiago(slot.scheduled_end_at),
        duration_minutes=slot.duration_minutes,
        specialty=slot.specialty,
        procedure_name=slot.procedure_name,
        preop_instructions=slot.preop_instructions,
        requirements=SlotRequirements(
            requires_bed=slot.requires_bed,
            bed_type=slot.bed_type,
            bed_available=slot.bed_available,
            required_supplies=list(slot.required_supplies),
            supplies_available=slot.supplies_available,
        ),
        status=status,
        assignment_origin=AssignmentOrigin(slot.assignment_origin),
        active_case_id=slot.active_case_id,
        original_case_id=slot.original_case_id,
        backups_exhausted=slot.backups_exhausted,
        version=slot.version,
        allowed_actions=slot_allowed_actions(
            status,
            has_active_approval=has_active_approval,
            has_open_offers=has_open_offers,
            is_reassigned_or_pending=is_reassigned_or_pending,
        ),
        created_at=ensure_santiago(slot.created_at),
        updated_at=ensure_santiago(slot.updated_at),
    )


def to_case_schema(
    case: SurgicalCaseORM,
    patient: PatientORM,
    slot: SurgicalSlotORM,
    *,
    has_active_approval: bool = False,
) -> SurgicalCase:
    status = CaseStatus(case.status)
    return SurgicalCase(
        id=case.id,
        slot_id=case.slot_id,
        patient_id=case.patient_id,
        patient=to_patient_summary(patient),
        candidate_id=case.candidate_id,
        role=CaseRole(case.role),
        is_active_assignment=case.is_active_assignment,
        status=status,
        identity_verified=case.identity_verified,
        reported_preparation=_reported_preparation(case.reported_preparation),
        alternative_availability=case.alternative_availability,
        late_reappearance=case.late_reappearance,
        version=case.version,
        allowed_actions=case_allowed_actions(
            status,
            CaseRole(case.role),
            SlotStatus(slot.status),
            has_active_approval=has_active_approval,
        ),
        created_at=ensure_santiago(case.created_at),
        updated_at=ensure_santiago(case.updated_at),
    )


def to_candidate_schema(candidate: CandidateORM, patient: PatientORM) -> Candidate:
    status = CandidateStatus(candidate.status)
    return Candidate(
        id=candidate.id,
        external_candidate_id=candidate.external_candidate_id,
        patient_id=candidate.patient_id,
        patient=to_patient_summary(patient),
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
        active_commitment_slot_id=candidate.active_commitment_slot_id,
        status=status,
        version=candidate.version,
        allowed_actions=candidate_allowed_actions(
            status,
            has_active_commitment=candidate.active_commitment_slot_id is not None,
        ),
        created_at=ensure_santiago(candidate.created_at),
        updated_at=ensure_santiago(candidate.updated_at),
    )


def to_candidate_summary(
    candidate: CandidateORM,
    patient: PatientORM,
) -> CandidateSummary:
    return CandidateSummary(
        id=candidate.id,
        patient=to_patient_summary(patient),
        specialty=candidate.specialty,
        priority=candidate.priority,
        list_order=candidate.list_order,
        is_reserve=candidate.is_reserve,
        status=CandidateStatus(candidate.status),
        version=candidate.version,
    )


def to_attempt_schema(attempt: ContactAttemptORM) -> ContactAttempt:
    status = AttemptTechnicalStatus(attempt.technical_status)
    return ContactAttempt(
        id=attempt.id,
        case_id=attempt.case_id,
        slot_id=attempt.slot_id,
        patient_id=attempt.patient_id,
        offer_id=attempt.offer_id,
        candidate_id=attempt.candidate_id,
        purpose=attempt.purpose,
        channel=attempt.channel,
        technical_status=status,
        conversational_outcome=attempt.conversational_outcome,
        extraction_status=attempt.extraction_status,
        attempt_number=attempt.attempt_number,
        scheduled_for=ensure_santiago(attempt.scheduled_for),
        cutoff_at=ensure_santiago(attempt.cutoff_at),
        next_retry_at=_dt(attempt.next_retry_at),
        started_at=_dt(attempt.started_at),
        ended_at=_dt(attempt.ended_at),
        destination_phone_e164=attempt.destination_phone_e164,
        provider_refs=ProviderRefs(
            elevenlabs_conversation_id=attempt.elevenlabs_conversation_id,
            twilio_call_sid=attempt.twilio_call_sid,
        ),
        transcript_summary=attempt.transcript_summary,
        transcript=attempt.transcript,
        extracted_payload=_extracted_payload(attempt.extracted_payload),
        error_detail=attempt.error_detail,
        allowed_actions=attempt_allowed_actions(
            status,
            has_transcript=bool(attempt.transcript),
        ),
        created_at=ensure_santiago(attempt.created_at),
        updated_at=ensure_santiago(attempt.updated_at),
    )


def to_offer_schema(
    offer: ReplacementOfferORM,
    candidate: CandidateORM,
    patient: PatientORM,
) -> ReplacementOffer:
    return ReplacementOffer(
        id=offer.id,
        slot_id=offer.slot_id,
        candidate_id=offer.candidate_id,
        candidate=to_candidate_summary(candidate, patient),
        case_id=offer.case_id,
        stage=offer.stage,
        status=OfferStatus(offer.status),
        approval_batch_id=offer.approval_batch_id,
        rank_order=offer.rank_order,
        is_reserve_authorized=offer.is_reserve_authorized,
        conditional_availability_notes=offer.conditional_availability_notes,
        citation_deadline_at=_dt(offer.citation_deadline_at),
        approved_by=offer.approved_by,
        approved_at=_dt(offer.approved_at),
        closed_at=_dt(offer.closed_at),
        closed_reason=offer.closed_reason,
        version=offer.version,
        allowed_actions=offer_allowed_actions(OfferStatus(offer.status)),
        created_at=ensure_santiago(offer.created_at),
        updated_at=ensure_santiago(offer.updated_at),
    )


def to_alert_schema(alert: AlertORM) -> Alert:
    status = AlertStatus(alert.status)
    case_id = UUID(str(alert.case_id)) if alert.case_id is not None else None
    return Alert(
        id=alert.id,
        slot_id=alert.slot_id,
        case_id=alert.case_id,
        offer_id=alert.offer_id,
        attempt_id=alert.attempt_id,
        severity=alert.severity,
        category=alert.category,
        status=status,
        reason=alert.reason,
        verbatim_quote=alert.verbatim_quote,
        resolution_action=alert.resolution_action,
        resolution_notes=alert.resolution_notes,
        resolved_at=_dt(alert.resolved_at),
        version=alert.version,
        allowed_actions=alert_allowed_actions(status, case_id),
        created_at=ensure_santiago(alert.created_at),
        updated_at=ensure_santiago(alert.updated_at),
    )


def to_decision_schema(decision: DecisionORM) -> Decision:
    return Decision(
        id=decision.id,
        table_id=decision.table_id,
        slot_id=decision.slot_id,
        case_id=decision.case_id,
        offer_id=decision.offer_id,
        alert_id=decision.alert_id,
        decision_type=decision.decision_type,
        actor=decision.actor,
        reason=decision.reason,
        payload=dict(decision.payload),
        idempotency_key=decision.idempotency_key,
        created_at=ensure_santiago(decision.created_at),
    )


def to_event_schema(event: EventORM) -> Event:
    return Event(
        id=event.id,
        table_id=event.table_id,
        slot_id=event.slot_id,
        case_id=event.case_id,
        patient_id=event.patient_id,
        candidate_id=event.candidate_id,
        attempt_id=event.attempt_id,
        offer_id=event.offer_id,
        alert_id=event.alert_id,
        decision_id=event.decision_id,
        event_type=event.event_type,
        actor_type=ActorType(event.actor_type),
        summary=event.summary,
        metadata=dict(event.metadata_),
        occurred_at=ensure_santiago(event.occurred_at),
    )


def to_dashboard_slot_item(
    *,
    slot: SurgicalSlotORM,
    patient: PatientORM,
    case: SurgicalCaseORM | None,
    alert_count: int,
    next_attempt_at: datetime | None,
    has_active_approval: bool = False,
    has_open_offers: bool = False,
    is_reassigned_or_pending: bool | None = None,
) -> DashboardSlotItem:
    status = SlotStatus(slot.status)
    if is_reassigned_or_pending is None:
        is_reassigned_or_pending = (
            has_active_approval
            or status
            in {
                SlotStatus.REASSIGNMENT_PENDING,
                SlotStatus.REASSIGNED,
            }
        )
    return DashboardSlotItem(
        id=slot.id,
        table_id=slot.table_id,
        service_date=slot.service_date,
        start_time=slot.start_time,
        scheduled_start_at=ensure_santiago(slot.scheduled_start_at),
        scheduled_end_at=ensure_santiago(slot.scheduled_end_at),
        operating_room=slot.operating_room,
        block_code=slot.block_code,
        specialty=slot.specialty,
        procedure_name=slot.procedure_name,
        status=status,
        assignment_origin=AssignmentOrigin(slot.assignment_origin),
        patient_full_name=patient.full_name,
        patient_phone_e164=patient.phone_e164,
        case_id=case.id if case is not None else None,
        case_status=CaseStatus(case.status) if case is not None else None,
        alert_count=alert_count,
        next_attempt_at=_dt(next_attempt_at),
        version=slot.version,
        updated_at=ensure_santiago(slot.updated_at),
        allowed_actions=slot_allowed_actions(
            status,
            has_active_approval=has_active_approval,
            has_open_offers=has_open_offers,
            is_reassigned_or_pending=is_reassigned_or_pending,
        ),
    )


def to_dashboard_alert_item(alert: AlertORM) -> DashboardAlertItem:
    return DashboardAlertItem(
        id=alert.id,
        severity=alert.severity,
        category=alert.category,
        status=alert.status,
        slot_id=alert.slot_id,
        case_id=alert.case_id,
        offer_id=alert.offer_id,
        attempt_id=alert.attempt_id,
        reason=alert.reason,
        created_at=ensure_santiago(alert.created_at),
    )


def to_slot_detail_schema(
    slot: SurgicalSlotORM,
    *,
    cases: list[SurgicalCaseORM],
    patients: dict[str, PatientORM],
    polled_at: datetime,
    has_active_approval: bool = False,
    has_open_offers: bool = False,
    is_reassigned_or_pending: bool | None = None,
) -> SurgicalSlotDetail:
    case_schemas = [
        to_case_schema(
            case,
            patients[case.patient_id],
            slot,
            has_active_approval=has_active_approval,
        )
        for case in cases
    ]
    original_case = next(
        (case for case in case_schemas if str(case.id) == slot.original_case_id),
        None,
    )
    active_case = next(
        (case for case in case_schemas if str(case.id) == slot.active_case_id),
        None,
    )
    base = to_slot_schema(
        slot,
        has_active_approval=has_active_approval,
        has_open_offers=has_open_offers,
        is_reassigned_or_pending=is_reassigned_or_pending,
    )
    return SurgicalSlotDetail(
        **base.model_dump(exclude={"allowed_actions"}),
        allowed_actions=base.allowed_actions,
        original_case=original_case,
        active_case=active_case,
        cases=case_schemas,
        polled_at=polled_at,
    )
