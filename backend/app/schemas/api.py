"""Requests y responses del contrato de API."""

from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import Field

from .common import (
    AlertCategory,
    AlertResolutionAction,
    AlertSeverity,
    AlertStatus,
    AssignmentOrigin,
    AwareDatetime,
    CandidateStatus,
    CaseStatus,
    ContactPurpose,
    ContactRequestPurpose,
    ConversationalOutcome,
    CreateTableMode,
    DiscardReason,
    ImportIssueCode,
    ImportRowStatus,
    ImportTemplate,
    JsonObject,
    OfferManualOutcomeValue,
    PhoneE164,
    Sha256Hex,
    SlotAllowedAction,
    SlotCloseOutcome,
    SlotDecisionType,
    SlotStatus,
    SpecialtyCode,
    StartTime,
    StrictModel,
    UncertainResolution,
    UniqueList,
)
from .entities import (
    Alert,
    Candidate,
    ContactAttempt,
    Decision,
    ErrorResponse,
    Event,
    PatientInput,
    PatientSummary,
    ReplacementOffer,
    ReportedPreparation,
    RetryPolicy,
    SlotRequirements,
    SurgicalCase,
    SurgicalSlot,
    SurgicalTable,
)


class CreateTableRequest(StrictModel):
    title: str
    service_date: date
    mode: CreateTableMode
    script_guidance: str
    retry_policy: RetryPolicy


class UpdateTableRequest(StrictModel):
    expected_version: int = Field(ge=1)
    title: str | None = None
    script_guidance: str | None = None
    retry_policy: RetryPolicy | None = None


class TableReviewRequest(StrictModel):
    expected_version: int = Field(ge=1)
    notes: str | None = None


class TableCloseRequest(StrictModel):
    expected_version: int = Field(ge=1)
    reason: str | None = None


class CreateSlotRequest(StrictModel):
    external_row_id: str | None = None
    service_date: date | None = None
    operating_room: str
    block_code: str
    start_time: StartTime
    duration_minutes: int = Field(ge=1)
    specialty: SpecialtyCode
    procedure_name: str
    preop_instructions: str
    patient: PatientInput
    requirements: SlotRequirements


class UpdateSlotRequest(StrictModel):
    expected_version: int = Field(ge=1)
    external_row_id: str | None = None
    service_date: date | None = None
    operating_room: str | None = None
    block_code: str | None = None
    start_time: StartTime | None = None
    duration_minutes: Annotated[int, Field(ge=1)] | None = None
    specialty: SpecialtyCode | None = None
    procedure_name: str | None = None
    preop_instructions: str | None = None
    patient: PatientInput | None = None
    requirements: SlotRequirements | None = None


class SlotCloseRequest(StrictModel):
    expected_version: int = Field(ge=1)
    outcome: SlotCloseOutcome
    reason: str | None = None


class CreateCandidateRequest(StrictModel):
    external_candidate_id: str | None = None
    patient: PatientInput
    specialty: SpecialtyCode
    compatible_blocks: list[str] = Field(min_length=1)
    estimated_duration_minutes: int = Field(ge=1)
    preparation_valid_until: AwareDatetime
    required_notice_margin_minutes: int = Field(ge=0)
    requires_bed: bool
    bed_type: str | None
    required_supplies: list[str]
    priority: int = Field(ge=1)
    is_reserve: bool


class UpdateCandidateRequest(StrictModel):
    expected_version: int = Field(ge=1)
    external_candidate_id: str | None = None
    specialty: SpecialtyCode | None = None
    compatible_blocks: Annotated[list[str], Field(min_length=1)] | None = None
    estimated_duration_minutes: Annotated[int, Field(ge=1)] | None = None
    preparation_valid_until: AwareDatetime | None = None
    required_notice_margin_minutes: Annotated[int, Field(ge=0)] | None = None
    requires_bed: bool | None = None
    bed_type: str | None = None
    required_supplies: list[str] | None = None
    priority: Annotated[int, Field(ge=1)] | None = None
    is_reserve: bool | None = None


class ContactSlotRequest(StrictModel):
    expected_version: int = Field(ge=1)
    purpose: ContactRequestPurpose
    notes: str | None = None


class ContactBatchRequest(StrictModel):
    expected_version: int = Field(ge=1)
    purpose: ContactRequestPurpose
    slot_ids: list[UUID] | None = None
    notes: str | None = None


class RetryNowRequest(StrictModel):
    reason: str | None = None


class CancelAttemptRequest(StrictModel):
    reason: str


class ResolveUncertainAttemptRequest(StrictModel):
    resolution: UncertainResolution
    notes: str | None = None


class ManualOutcomeRequest(StrictModel):
    case_id: UUID
    expected_version: int = Field(ge=1)
    purpose: ContactPurpose
    conversational_outcome: ConversationalOutcome
    identity_verified: bool | None
    reported_preparation: ReportedPreparation | None
    alternative_availability: str | None
    conditional_availability_notes: str | None
    notes: str | None
    verbatim_quote: str | None


class NotifyChangeRequest(StrictModel):
    expected_version: int = Field(ge=1)
    reason: str


class ProbeRequest(StrictModel):
    expected_version: int = Field(ge=1)
    candidate_ids: list[UUID] | None = None
    notes: str | None = None


class ApproveReplacementRequest(StrictModel):
    expected_version: int = Field(ge=1)
    primary_candidate_id: UUID
    backup_candidate_ids: list[UUID]
    allow_reserve: bool
    reason: str


class AlertResolveRequest(StrictModel):
    expected_version: int = Field(ge=1)
    resolution_action: AlertResolutionAction
    resolution_notes: str


class DecisionPayload(StrictModel):
    notes: str | None = None


class DecisionCreateRequest(StrictModel):
    expected_version: int = Field(ge=1)
    decision_type: SlotDecisionType
    reason: str
    payload: DecisionPayload | None = None


class OfferManualOutcomeRequest(StrictModel):
    expected_version: int = Field(ge=1)
    outcome: OfferManualOutcomeValue
    notes: str | None
    conditional_availability_notes: str | None


class CandidateEligibilityItem(StrictModel):
    candidate_id: UUID
    patient: PatientSummary
    specialty: str
    compatible_blocks: list[str]
    estimated_duration_minutes: int = Field(ge=1)
    preparation_valid_until: AwareDatetime
    required_notice_margin_minutes: int = Field(ge=0)
    requires_bed: bool
    bed_type: str | None
    required_supplies: list[str]
    priority: int = Field(ge=1)
    list_order: int = Field(ge=1)
    is_reserve: bool
    status: CandidateStatus
    active_commitment_slot_id: UUID | None
    version: int = Field(ge=1)
    discard_reasons: UniqueList[DiscardReason]


class SlotCandidatesResponse(StrictModel):
    slot_id: UUID
    slot_version: int = Field(ge=1)
    polled_at: AwareDatetime
    updated_at: AwareDatetime
    eligible: list[CandidateEligibilityItem]
    reserves: list[CandidateEligibilityItem]
    discarded: list[CandidateEligibilityItem]


class SlotOffersApproval(StrictModel):
    approval_batch_id: UUID
    approved_at: AwareDatetime
    approved_by: str
    primary_offer_id: UUID
    backup_offer_ids: list[UUID]
    citation_deadline_at: AwareDatetime | None


class SlotOffersResponse(StrictModel):
    slot_id: UUID
    slot_version: int = Field(ge=1)
    polled_at: AwareDatetime
    updated_at: AwareDatetime
    approval: SlotOffersApproval | None
    offers: list[ReplacementOffer]


class ImportRowIssue(StrictModel):
    field: str | None
    code: ImportIssueCode
    message: str


class ImportTablePreviewRow(StrictModel):
    row_number: int = Field(ge=2)
    status: ImportRowStatus
    values: JsonObject
    issues: list[ImportRowIssue]


class ImportCandidatePreviewRow(StrictModel):
    row_number: int = Field(ge=2)
    status: ImportRowStatus
    values: JsonObject
    issues: list[ImportRowIssue]


class ImportTablePreviewResponse(StrictModel):
    preview_id: UUID
    template: ImportTemplate
    file_name: str
    file_sha256: Sha256Hex
    received_at: AwareDatetime
    expires_at: AwareDatetime
    total_rows: int = Field(ge=0)
    valid_rows: int = Field(ge=0)
    error_rows: int = Field(ge=0)
    service_dates: UniqueList[date]
    rows: list[ImportTablePreviewRow]


class ImportCandidatesPreviewResponse(StrictModel):
    preview_id: UUID
    template: ImportTemplate
    file_name: str
    file_sha256: Sha256Hex
    received_at: AwareDatetime
    expires_at: AwareDatetime
    total_rows: int = Field(ge=0)
    valid_rows: int = Field(ge=0)
    error_rows: int = Field(ge=0)
    rows: list[ImportCandidatePreviewRow]


class ImportTableCommitRequest(StrictModel):
    preview_id: UUID
    table_id: UUID | None = None
    mode: CreateTableMode
    expected_version: Annotated[int, Field(ge=1)] | None = None
    expected_versions_by_date: dict[str, Annotated[int, Field(ge=1)]] | None = None


class ImportTableCommitResponse(StrictModel):
    table: SurgicalTable
    tables: list[SurgicalTable]
    imported_rows: int = Field(ge=0)
    skipped_duplicate_rows: int = Field(ge=0)
    committed_at: AwareDatetime


class ImportCandidatesCommitRequest(StrictModel):
    preview_id: UUID


class ImportCandidatesCommitResponse(StrictModel):
    imported_candidates: int = Field(ge=0)
    skipped_duplicate_candidates: int = Field(ge=0)
    candidates: list[Candidate]
    committed_at: AwareDatetime


class TableListResponse(StrictModel):
    items: list[SurgicalTable]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime


class CandidateListResponse(StrictModel):
    items: list[Candidate]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime


class AttemptListResponse(StrictModel):
    items: list[ContactAttempt]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime
    updated_at: AwareDatetime


class AlertInboxSummary(StrictModel):
    open: int = Field(ge=0)
    in_review: int = Field(ge=0)
    resolved: int = Field(ge=0)
    dismissed: int = Field(ge=0)
    critical: int = Field(ge=0)


class AlertsListResponse(StrictModel):
    items: list[Alert]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime
    updated_at: AwareDatetime
    summary: AlertInboxSummary


class DecisionListResponse(StrictModel):
    items: list[Decision]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime


class EventsListResponse(StrictModel):
    items: list[Event]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    polled_at: AwareDatetime


class ContactDispatchResponse(StrictModel):
    attempt: ContactAttempt
    accepted_at: AwareDatetime
    poll_after_seconds: int = Field(ge=1)


class ContactBatchResponse(StrictModel):
    batch_id: UUID
    attempts: list[ContactAttempt]
    accepted_at: AwareDatetime
    poll_after_seconds: int = Field(ge=1)


class NotifyChangeResponse(StrictModel):
    attempt: ContactAttempt
    accepted_at: AwareDatetime
    poll_after_seconds: int = Field(ge=1)


class ManualOutcomeResponse(StrictModel):
    case: SurgicalCase
    attempt: ContactAttempt
    alert: Alert | None


class ProbeResponse(StrictModel):
    batch_id: UUID
    offers: list[ReplacementOffer]
    accepted_at: AwareDatetime
    poll_after_seconds: int = Field(ge=1)


class ApproveReplacementResponse(StrictModel):
    approval_batch_id: UUID
    slot: SurgicalSlot
    offers: list[ReplacementOffer]
    citation_deadline_at: AwareDatetime | None
    accepted_at: AwareDatetime
    poll_after_seconds: int = Field(ge=1)


class OfferManualOutcomeResponse(StrictModel):
    offer: ReplacementOffer
    slot: SurgicalSlot
    case: SurgicalCase | None


class DashboardSummary(StrictModel):
    total_slots: int = Field(ge=0)
    confirmed: int = Field(ge=0)
    at_risk: int = Field(ge=0)
    unconfirmed: int = Field(ge=0)
    reassigned: int = Field(ge=0)
    completed: int = Field(ge=0)
    suspended: int = Field(ge=0)
    open_alerts: int = Field(ge=0)
    pending_attempts: int = Field(ge=0)


class DashboardSlotItem(StrictModel):
    id: UUID
    table_id: UUID
    service_date: date
    start_time: StartTime
    scheduled_start_at: AwareDatetime
    scheduled_end_at: AwareDatetime
    operating_room: str
    block_code: str
    specialty: str
    procedure_name: str
    status: SlotStatus
    assignment_origin: AssignmentOrigin
    patient_full_name: str
    patient_phone_e164: PhoneE164
    case_id: UUID | None
    case_status: CaseStatus | None
    alert_count: int = Field(ge=0)
    next_attempt_at: AwareDatetime | None
    version: int = Field(ge=1)
    updated_at: AwareDatetime
    allowed_actions: UniqueList[SlotAllowedAction]


class DashboardAlertItem(StrictModel):
    id: UUID
    severity: AlertSeverity
    category: AlertCategory
    status: AlertStatus
    slot_id: UUID
    case_id: UUID | None
    offer_id: UUID | None
    attempt_id: UUID | None
    reason: str
    created_at: AwareDatetime


class DashboardDailyResponse(StrictModel):
    date: date
    version: int = Field(ge=1)
    polled_at: AwareDatetime
    updated_at: AwareDatetime
    summary: DashboardSummary
    tables: list[SurgicalTable]
    slots: list[DashboardSlotItem]
    alerts: list[DashboardAlertItem]


class DashboardDaySummary(StrictModel):
    date: date
    summary: DashboardSummary


class DashboardWeeklyResponse(StrictModel):
    start_date: date
    end_date: date
    version: int = Field(ge=1)
    polled_at: AwareDatetime
    updated_at: AwareDatetime
    summary: DashboardSummary
    days: list[DashboardDaySummary]
    tables: list[SurgicalTable]
    alerts: list[DashboardAlertItem]


class ErrorResponsesFixture(StrictModel):
    bad_request: ErrorResponse
    not_found: ErrorResponse
    version_conflict: ErrorResponse
    idempotency_key_reused: ErrorResponse
    invalid_state_transition: ErrorResponse
    candidate_not_eligible: ErrorResponse
    slot_already_assigned: ErrorResponse
    candidate_commitment_conflict: ErrorResponse
    import_validation_error: ErrorResponse
    provider_unavailable: ErrorResponse
    overlapping_slot: ErrorResponse
    synthetic_phone_not_callable: ErrorResponse
    unprocessable_entity: ErrorResponse
    internal_server_error: ErrorResponse
