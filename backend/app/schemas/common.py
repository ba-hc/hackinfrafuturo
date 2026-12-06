"""Enums, tipos restringidos y bases Pydantic del contrato v1.1.0."""

from datetime import datetime
from enum import Enum
from typing import Annotated, Any, TypeVar

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints

from app.core.time import ensure_santiago

PHONE_PATTERN = r"^\+569[0-9]{8}$"
IDENTITY_CODE_PATTERN = r"^FICT-[0-9]{6}$"
START_TIME_PATTERN = r"^([01][0-9]|2[0-3]):[0-5][0-9]$"
SLUG_PATTERN = r"^[a-z][a-z0-9_]*$"
SHA256_PATTERN = r"^[a-f0-9]{64}$"


def require_aware_datetime(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Se requiere datetime con zona horaria")
    return ensure_santiago(value)


AwareDatetime = Annotated[datetime, AfterValidator(require_aware_datetime)]


class StrictModel(BaseModel):
    """Modelo que rechaza propiedades adicionales, como el contrato."""

    model_config = ConfigDict(extra="forbid")


T = TypeVar("T")


def _ensure_unique[T](values: list[T]) -> list[T]:
    seen: list[T] = []
    for value in values:
        if value in seen:
            raise ValueError("los elementos deben ser únicos")
        seen.append(value)
    return values


UniqueList = Annotated[list[T], AfterValidator(_ensure_unique)]

PhoneE164 = Annotated[str, StringConstraints(pattern=PHONE_PATTERN)]
IdentityCode = Annotated[str, StringConstraints(pattern=IDENTITY_CODE_PATTERN)]
StartTime = Annotated[str, StringConstraints(pattern=START_TIME_PATTERN)]
SpecialtyCode = Annotated[str, StringConstraints(pattern=SLUG_PATTERN)]
EventTypeCode = Annotated[str, StringConstraints(pattern=SLUG_PATTERN)]
Sha256Hex = Annotated[str, StringConstraints(pattern=SHA256_PATTERN)]
JsonObject = dict[str, Any]


class ErrorCode(str, Enum):
    VALIDATION_ERROR = "VALIDATION_ERROR"
    NOT_FOUND = "NOT_FOUND"
    VERSION_CONFLICT = "VERSION_CONFLICT"
    IDEMPOTENCY_KEY_REUSED = "IDEMPOTENCY_KEY_REUSED"
    INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION"
    CANDIDATE_NOT_ELIGIBLE = "CANDIDATE_NOT_ELIGIBLE"
    SLOT_ALREADY_ASSIGNED = "SLOT_ALREADY_ASSIGNED"
    CANDIDATE_COMMITMENT_CONFLICT = "CANDIDATE_COMMITMENT_CONFLICT"
    IMPORT_VALIDATION_ERROR = "IMPORT_VALIDATION_ERROR"
    PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
    OVERLAPPING_SLOT = "OVERLAPPING_SLOT"
    SYNTHETIC_PHONE_NOT_CALLABLE = "SYNTHETIC_PHONE_NOT_CALLABLE"
    UNKNOWN_ERROR = "UNKNOWN_ERROR"


class HealthStatus(str, Enum):
    OK = "ok"
    DEGRADED = "degraded"


class TableStatus(str, Enum):
    DRAFT = "draft"
    REVIEWED = "reviewed"
    ACTIVE = "active"
    CLOSED = "closed"


class TableAllowedAction(str, Enum):
    ADD_SLOT = "add_slot"
    EDIT = "edit"
    REVIEW = "review"
    CLOSE = "close"
    CONTACT_BATCH = "contact_batch"
    VIEW_HISTORY = "view_history"


class SlotStatus(str, Enum):
    SCHEDULED = "scheduled"
    CONFIRMED = "confirmed"
    AT_RISK = "at_risk"
    REASSIGNMENT_PENDING = "reassignment_pending"
    REASSIGNED = "reassigned"
    COMPLETED = "completed"
    SUSPENDED = "suspended"


class AssignmentOrigin(str, Enum):
    ORIGINAL = "original"
    REPLACEMENT = "replacement"
    RESERVE = "reserve"


class SlotAllowedAction(str, Enum):
    EDIT = "edit"
    DELETE = "delete"
    CONTACT = "contact"
    CLOSE = "close"
    MANUAL_OUTCOME = "manual_outcome"
    VIEW_CANDIDATES = "view_candidates"
    PROBE_CANDIDATES = "probe_candidates"
    APPROVE_REPLACEMENT = "approve_replacement"
    VIEW_OFFERS = "view_offers"
    NOTIFY_CHANGE = "notify_change"
    REVERT_POSTPONEMENT = "revert_postponement"


class CaseRole(str, Enum):
    ORIGINAL = "original"
    REPLACEMENT = "replacement"
    RESERVE = "reserve"


class CaseStatus(str, Enum):
    PENDING_CONTACT = "pending_contact"
    CONTACT_IN_PROGRESS = "contact_in_progress"
    CONFIRMED = "confirmed"
    POSTPONED = "postponed"
    REJECTED = "rejected"
    UNCONFIRMED = "unconfirmed"
    ALERT_REVIEW = "alert_review"
    PENDING_RESCHEDULE = "pending_reschedule"
    RESCHEDULE_NOTIFIED = "reschedule_notified"
    COMPLETED = "completed"
    SUSPENDED = "suspended"
    CANCELLED = "cancelled"


class CaseAllowedAction(str, Enum):
    CONTACT = "contact"
    MANUAL_OUTCOME = "manual_outcome"
    NOTIFY_CHANGE = "notify_change"
    REVERT_POSTPONEMENT = "revert_postponement"
    RESOLVE_ALERT = "resolve_alert"
    VIEW_HISTORY = "view_history"


class CandidateStatus(str, Enum):
    AVAILABLE = "available"
    PROBING = "probing"
    COMMITTED = "committed"
    CITED = "cited"
    ASSIGNED = "assigned"
    UNAVAILABLE = "unavailable"
    EXPIRED = "expired"


class CandidateAllowedAction(str, Enum):
    EDIT = "edit"
    PROBE = "probe"
    APPROVE = "approve"
    VIEW_HISTORY = "view_history"


class ContactPurpose(str, Enum):
    NOTICE = "notice"
    CONFIRMATION = "confirmation"
    NOTICE_AND_CONFIRMATION = "notice_and_confirmation"
    AVAILABILITY_PROBE = "availability_probe"
    CITATION = "citation"
    CHANGE_NOTICE = "change_notice"


class ContactChannel(str, Enum):
    VOICE_OUTBOUND = "voice_outbound"
    MANUAL_CALLBACK = "manual_callback"
    HUMAN_RECORD = "human_record"


class AttemptTechnicalStatus(str, Enum):
    SCHEDULED = "scheduled"
    DISPATCHING = "dispatching"
    DISPATCH_UNCERTAIN = "dispatch_uncertain"
    INITIATED = "initiated"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    BUSY = "busy"
    NO_ANSWER = "no_answer"
    VOICEMAIL_OR_NO_CONVERSATION = "voicemail_or_no_conversation"
    CALL_DROPPED = "call_dropped"
    PROVIDER_FAILED = "provider_failed"
    CANCELLED = "cancelled"
    RECORDED_MANUALLY = "recorded_manually"


class ConversationalOutcome(str, Enum):
    CONFIRMED = "confirmed"
    POSTPONED = "postponed"
    REJECTED = "rejected"
    NO_CONTACT = "no_contact"
    ALERT = "alert"
    CRITICAL_RISK = "critical_risk"


class ExtractionStatus(str, Enum):
    NOT_APPLICABLE = "not_applicable"
    PENDING = "pending"
    VALID = "valid"
    INVALID_SCHEMA = "invalid_schema"
    STALE_IGNORED = "stale_ignored"


class AttemptAllowedAction(str, Enum):
    RETRY_NOW = "retry_now"
    CANCEL = "cancel"
    RESOLVE_UNCERTAIN = "resolve_uncertain"
    RECORD_MANUAL_OUTCOME = "record_manual_outcome"
    VIEW_TRANSCRIPT = "view_transcript"


class AnsweredByType(str, Enum):
    PATIENT = "patient"
    AUTHORIZED_REPRESENTATIVE = "authorized_representative"
    UNAUTHORIZED_THIRD_PARTY = "unauthorized_third_party"
    UNKNOWN = "unknown"


class OfferStage(str, Enum):
    PROBE = "probe"
    CITATION = "citation"


class OfferStatus(str, Enum):
    PROBE_PENDING = "probe_pending"
    PROBE_IN_PROGRESS = "probe_in_progress"
    PROBE_AVAILABLE = "probe_available"
    PROBE_DECLINED = "probe_declined"
    PROBE_NO_CONTACT = "probe_no_contact"
    APPROVED_QUEUED_BACKUP = "approved_queued_backup"
    CITATION_IN_PROGRESS = "citation_in_progress"
    CITATION_CONFIRMED = "citation_confirmed"
    CITATION_DECLINED = "citation_declined"
    CITATION_EXPIRED = "citation_expired"
    CLOSED_OBSOLETE = "closed_obsolete"


class OfferAllowedAction(str, Enum):
    MANUAL_OUTCOME = "manual_outcome"
    VIEW_ATTEMPTS = "view_attempts"


class AlertSeverity(str, Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"


class AlertCategory(str, Enum):
    CRITICAL_RISK = "critical_risk"
    CLINICAL_QUESTION = "clinical_question"
    IDENTITY_UNVERIFIED = "identity_unverified"
    COMMUNICATION_BARRIER = "communication_barrier"
    REFUSAL_TO_CONTINUE = "refusal_to_continue"
    UNAUTHORIZED_THIRD_PARTY = "unauthorized_third_party"
    AMBIGUOUS_OUTCOME = "ambiguous_outcome"
    LATE_ORIGINAL_REAPPEARANCE = "late_original_reappearance"
    UNCERTAIN_PROVIDER_DISPATCH = "uncertain_provider_dispatch"
    PROVIDER_OR_EXTRACTION_FAILURE = "provider_or_extraction_failure"
    CUTOFF_UNCONFIRMED = "cutoff_unconfirmed"


class AlertStatus(str, Enum):
    OPEN = "open"
    IN_REVIEW = "in_review"
    RESOLVED = "resolved"
    DISMISSED = "dismissed"


class AlertResolutionAction(str, Enum):
    KEEP_ORIGINAL = "keep_original"
    MARK_AT_RISK = "mark_at_risk"
    SUSPEND_SLOT = "suspend_slot"
    RESUME_CONTACT = "resume_contact"
    MANUAL_CONFIRM = "manual_confirm"
    RESCHEDULE_ORIGINAL = "reschedule_original"
    ACKNOWLEDGE_ONLY = "acknowledge_only"


class AlertAllowedAction(str, Enum):
    RESOLVE = "resolve"
    DISMISS = "dismiss"
    VIEW_EVIDENCE = "view_evidence"
    OPEN_SLOT = "open_slot"
    OPEN_CASE = "open_case"


class SlotDecisionType(str, Enum):
    KEEP_ORIGINAL = "keep_original"
    MARK_SLOT_AT_RISK = "mark_slot_at_risk"
    SUSPEND_SLOT = "suspend_slot"
    REVERT_POSTPONEMENT = "revert_postponement"


class DecisionType(str, Enum):
    REVIEW_TABLE = "review_table"
    KEEP_ORIGINAL = "keep_original"
    MARK_SLOT_AT_RISK = "mark_slot_at_risk"
    SUSPEND_SLOT = "suspend_slot"
    APPROVE_REPLACEMENT = "approve_replacement"
    AUTHORIZE_RESERVE = "authorize_reserve"
    REVERT_POSTPONEMENT = "revert_postponement"
    RECORD_MANUAL_OUTCOME = "record_manual_outcome"
    RESOLVE_ALERT = "resolve_alert"
    RESOLVE_UNCERTAIN_ATTEMPT = "resolve_uncertain_attempt"
    CLOSE_SLOT = "close_slot"
    CLOSE_TABLE = "close_table"


class ActorType(str, Enum):
    HUMAN = "human"
    SYSTEM = "system"
    VOICE_AGENT = "voice_agent"
    PROVIDER = "provider"


class ImportTemplate(str, Enum):
    SURGICAL_TABLE = "surgical_table"
    PREPARED_CANDIDATES = "prepared_candidates"


class ImportRowStatus(str, Enum):
    VALID = "valid"
    ERROR = "error"


class ImportIssueCode(str, Enum):
    REQUIRED = "required"
    INVALID_FORMAT = "invalid_format"
    INVALID_PHONE = "invalid_phone"
    INVALID_DATE = "invalid_date"
    INVALID_TIME = "invalid_time"
    INVALID_BOOLEAN = "invalid_boolean"
    INVALID_NUMBER = "invalid_number"
    INVALID_ENUM = "invalid_enum"
    INVALID_LIST = "invalid_list"
    DUPLICATE_EXTERNAL_ID = "duplicate_external_id"
    OVERLAPPING_SLOT = "overlapping_slot"
    UNKNOWN_COLUMN = "unknown_column"
    MISSING_COLUMN = "missing_column"


class DiscardReason(str, Enum):
    SPECIALTY_MISMATCH = "specialty_mismatch"
    BLOCK_INCOMPATIBLE = "block_incompatible"
    DURATION_EXCEEDS_SLOT = "duration_exceeds_slot"
    PREPARATION_EXPIRED = "preparation_expired"
    INSUFFICIENT_NOTICE_MARGIN = "insufficient_notice_margin"
    BED_UNAVAILABLE = "bed_unavailable"
    SUPPLIES_UNAVAILABLE = "supplies_unavailable"
    ACTIVE_COMMITMENT_CONFLICT = "active_commitment_conflict"
    CANDIDATE_UNAVAILABLE = "candidate_unavailable"


class CreateTableMode(str, Enum):
    DAILY = "daily"
    WEEKLY = "weekly"


class SlotCloseOutcome(str, Enum):
    COMPLETED = "completed"
    SUSPENDED = "suspended"


class UncertainResolution(str, Enum):
    DELIVERED = "delivered"
    NOT_DELIVERED = "not_delivered"


class OfferManualOutcomeValue(str, Enum):
    PROBE_AVAILABLE = "probe_available"
    PROBE_DECLINED = "probe_declined"
    PROBE_NO_CONTACT = "probe_no_contact"
    CITATION_CONFIRMED = "citation_confirmed"
    CITATION_DECLINED = "citation_declined"


class ContactRequestPurpose(str, Enum):
    NOTICE = "notice"
    CONFIRMATION = "confirmation"
    NOTICE_AND_CONFIRMATION = "notice_and_confirmation"
