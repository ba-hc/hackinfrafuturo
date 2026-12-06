"""Entidades de dominio del contrato de API."""

from datetime import date
from typing import Annotated, Self
from uuid import UUID

from pydantic import Field, model_validator

from .common import (
    ActorType,
    AlertAllowedAction,
    AlertCategory,
    AlertResolutionAction,
    AlertSeverity,
    AlertStatus,
    AnsweredByType,
    AssignmentOrigin,
    AttemptAllowedAction,
    AttemptTechnicalStatus,
    AwareDatetime,
    CandidateAllowedAction,
    CandidateStatus,
    CaseAllowedAction,
    CaseRole,
    CaseStatus,
    ContactChannel,
    ContactPurpose,
    ConversationalOutcome,
    DecisionType,
    ErrorCode,
    EventTypeCode,
    ExtractionStatus,
    HealthStatus,
    IdentityCode,
    JsonObject,
    OfferAllowedAction,
    OfferStage,
    OfferStatus,
    PhoneE164,
    SlotAllowedAction,
    SlotStatus,
    SpecialtyCode,
    StartTime,
    StrictModel,
    TableAllowedAction,
    TableStatus,
    UniqueList,
)


class ErrorResponse(StrictModel):
    code: ErrorCode
    message: str
    details: dict[str, object] | list[object] | None


class HealthResponse(StrictModel):
    status: HealthStatus
    service: str
    version: str
    checked_at: AwareDatetime


class AuthorizedRepresentative(StrictModel):
    full_name: str
    phone_e164: PhoneE164
    relationship: str


class Patient(StrictModel):
    id: UUID
    full_name: str
    phone_e164: PhoneE164
    birth_date: date
    identity_code: IdentityCode
    authorized_representative: AuthorizedRepresentative | None
    created_at: AwareDatetime
    updated_at: AwareDatetime


class PatientSummary(StrictModel):
    id: UUID
    full_name: str
    phone_e164: PhoneE164
    birth_date: date
    identity_code: IdentityCode


class PatientInput(StrictModel):
    full_name: str
    phone_e164: PhoneE164
    birth_date: date
    identity_code: IdentityCode
    authorized_representative: AuthorizedRepresentative | None = None


class ReportedPreparation(StrictModel):
    attendance_confirmed: bool | None
    fasting_understood: bool | None
    medications_reported: str | None
    labs_ready: bool | None
    key_instruction_repeated: bool | None
    notes: str | None


class RetryPolicy(StrictModel):
    window_start_at: AwareDatetime
    cutoff_at: AwareDatetime
    interval_minutes: int = Field(ge=1)
    max_attempts: int = Field(ge=1)
    citation_timeout_minutes: int = Field(ge=1)
    auto_probe_on_at_risk: bool


class SurgicalTable(StrictModel):
    id: UUID
    service_date: date
    title: str
    status: TableStatus
    reviewed_revision: int = Field(ge=0)
    reviewed_at: AwareDatetime | None
    closed_at: AwareDatetime | None
    script_guidance: str
    retry_policy: RetryPolicy
    version: int = Field(ge=1)
    allowed_actions: UniqueList[TableAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class SlotRequirements(StrictModel):
    requires_bed: bool
    bed_type: str | None
    bed_available: bool
    required_supplies: list[str]
    supplies_available: bool


class SurgicalSlot(StrictModel):
    id: UUID
    table_id: UUID
    external_row_id: str | None
    service_date: date
    operating_room: str
    block_code: str
    start_time: StartTime
    scheduled_start_at: AwareDatetime
    scheduled_end_at: AwareDatetime
    duration_minutes: int = Field(ge=1)
    specialty: SpecialtyCode
    procedure_name: str
    preop_instructions: str
    requirements: SlotRequirements
    status: SlotStatus
    assignment_origin: AssignmentOrigin
    active_case_id: UUID | None
    original_case_id: UUID | None
    backups_exhausted: bool
    version: int = Field(ge=1)
    allowed_actions: UniqueList[SlotAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class SurgicalCase(StrictModel):
    id: UUID
    slot_id: UUID
    patient_id: UUID
    patient: PatientSummary
    candidate_id: UUID | None
    role: CaseRole
    is_active_assignment: bool
    status: CaseStatus
    identity_verified: bool | None
    reported_preparation: ReportedPreparation
    alternative_availability: str | None
    late_reappearance: bool
    version: int = Field(ge=1)
    allowed_actions: UniqueList[CaseAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class SurgicalSlotDetail(SurgicalSlot):
    original_case: SurgicalCase | None
    active_case: SurgicalCase | None
    cases: list[SurgicalCase]
    polled_at: AwareDatetime


class CandidateSummary(StrictModel):
    id: UUID
    patient: PatientSummary
    specialty: str
    priority: int = Field(ge=1)
    list_order: int = Field(ge=1)
    is_reserve: bool
    status: CandidateStatus
    version: int = Field(ge=1)


class Candidate(StrictModel):
    id: UUID
    external_candidate_id: str | None
    patient_id: UUID
    patient: PatientSummary
    specialty: SpecialtyCode
    compatible_blocks: list[str] = Field(min_length=1)
    estimated_duration_minutes: int = Field(ge=1)
    preparation_valid_until: AwareDatetime
    required_notice_margin_minutes: int = Field(ge=0)
    requires_bed: bool
    bed_type: str | None
    required_supplies: list[str]
    priority: int = Field(ge=1)
    list_order: int = Field(ge=1)
    is_reserve: bool
    active_commitment_slot_id: UUID | None
    status: CandidateStatus
    version: int = Field(ge=1)
    allowed_actions: UniqueList[CandidateAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class ProviderRefs(StrictModel):
    elevenlabs_conversation_id: str | None
    twilio_call_sid: str | None


class ExtractedPayload(StrictModel):
    identity_verified: bool | None
    answered_by_type: AnsweredByType | None
    reported_preparation: ReportedPreparation | None
    alternative_availability: str | None
    conditional_availability_notes: str | None
    alert_reason: str | None
    verbatim_quote: str | None
    is_ambiguous: bool


class ContactAttempt(StrictModel):
    id: UUID
    case_id: UUID | None
    slot_id: UUID
    patient_id: UUID
    offer_id: UUID | None
    candidate_id: UUID | None
    purpose: ContactPurpose
    channel: ContactChannel
    technical_status: AttemptTechnicalStatus
    conversational_outcome: ConversationalOutcome | None
    extraction_status: ExtractionStatus
    attempt_number: int = Field(ge=1)
    scheduled_for: AwareDatetime
    cutoff_at: AwareDatetime
    next_retry_at: AwareDatetime | None
    started_at: AwareDatetime | None
    ended_at: AwareDatetime | None
    destination_phone_e164: PhoneE164
    provider_refs: ProviderRefs
    transcript_summary: str | None
    transcript: str | None
    extracted_payload: ExtractedPayload | None
    error_detail: str | None
    allowed_actions: UniqueList[AttemptAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class ReplacementOffer(StrictModel):
    id: UUID
    slot_id: UUID
    candidate_id: UUID
    candidate: CandidateSummary
    case_id: UUID | None
    stage: OfferStage
    status: OfferStatus
    approval_batch_id: UUID | None
    rank_order: Annotated[int, Field(ge=0)] | None
    is_reserve_authorized: bool
    conditional_availability_notes: str | None
    citation_deadline_at: AwareDatetime | None
    approved_by: str | None
    approved_at: AwareDatetime | None
    closed_at: AwareDatetime | None
    closed_reason: str | None
    version: int = Field(ge=1)
    allowed_actions: UniqueList[OfferAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def _stage_matches_status(self) -> Self:
        citation_statuses = {
            OfferStatus.APPROVED_QUEUED_BACKUP,
            OfferStatus.CITATION_IN_PROGRESS,
            OfferStatus.CITATION_CONFIRMED,
            OfferStatus.CITATION_DECLINED,
            OfferStatus.CITATION_EXPIRED,
        }
        probe_statuses = {
            OfferStatus.PROBE_PENDING,
            OfferStatus.PROBE_IN_PROGRESS,
            OfferStatus.PROBE_AVAILABLE,
            OfferStatus.PROBE_DECLINED,
            OfferStatus.PROBE_NO_CONTACT,
        }
        if self.status in citation_statuses and self.stage is not OfferStage.CITATION:
            raise ValueError("stage debe ser citation para el estado de la oferta")
        if self.status in probe_statuses and self.stage is not OfferStage.PROBE:
            raise ValueError("stage debe ser probe para el estado de la oferta")
        return self


class Alert(StrictModel):
    id: UUID
    slot_id: UUID
    case_id: UUID | None
    offer_id: UUID | None
    attempt_id: UUID | None
    severity: AlertSeverity
    category: AlertCategory
    status: AlertStatus
    reason: str
    verbatim_quote: str | None
    resolution_action: AlertResolutionAction | None
    resolution_notes: str | None
    resolved_at: AwareDatetime | None
    version: int = Field(ge=1)
    allowed_actions: UniqueList[AlertAllowedAction]
    created_at: AwareDatetime
    updated_at: AwareDatetime


class Decision(StrictModel):
    id: UUID
    table_id: UUID
    slot_id: UUID | None
    case_id: UUID | None
    offer_id: UUID | None
    alert_id: UUID | None
    decision_type: DecisionType
    actor: str
    reason: str
    payload: JsonObject
    idempotency_key: UUID
    created_at: AwareDatetime


class Event(StrictModel):
    id: UUID
    table_id: UUID | None
    slot_id: UUID | None
    case_id: UUID | None
    patient_id: UUID | None
    candidate_id: UUID | None
    attempt_id: UUID | None
    offer_id: UUID | None
    alert_id: UUID | None
    decision_id: UUID | None
    event_type: EventTypeCode
    actor_type: ActorType
    summary: str
    metadata: JsonObject
    occurred_at: AwareDatetime
