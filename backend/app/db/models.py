"""Entidades SQLAlchemy 2.0 del dominio quirúrgico."""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    text,
)
from sqlalchemy.engine import Dialect
from sqlalchemy.ext.mutable import MutableDict, MutableList
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time import ensure_santiago, now_santiago

from .engine import Base

ACTIVE_OFFER_STATUSES_SQL = (
    "status IN ("
    "'probe_pending', "
    "'probe_in_progress', "
    "'probe_available', "
    "'approved_queued_backup', "
    "'citation_in_progress', "
    "'citation_confirmed'"
    ")"
)


class SantiagoDateTime(TypeDecorator[datetime]):
    """DateTime que exige zona al escribir y siempre devuelve Santiago."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Se requiere datetime con zona horaria")
        return ensure_santiago(value)

    def process_result_value(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        return ensure_santiago(value)


def new_uuid() -> str:
    return str(uuid.uuid4())


class PatientORM(Base):
    __tablename__ = "patients"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    phone_e164: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    birth_date: Mapped[date] = mapped_column(Date, nullable=False)
    identity_code: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    representative_full_name: Mapped[str | None] = mapped_column(String(200))
    representative_phone_e164: Mapped[str | None] = mapped_column(String(20))
    representative_relationship: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class SurgicalTableORM(Base):
    __tablename__ = "surgical_tables"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    service_date: Mapped[date] = mapped_column(
        Date, nullable=False, unique=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    reviewed_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reviewed_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    closed_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    script_guidance: Mapped[str] = mapped_column(Text, nullable=False, default="")
    window_start_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    cutoff_at: Mapped[datetime] = mapped_column(SantiagoDateTime, nullable=False)
    interval_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    citation_timeout_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False, default=15
    )
    auto_probe_on_at_risk: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class SurgicalSlotORM(Base):
    __tablename__ = "surgical_slots"
    __table_args__ = (
        Index(
            "uq_slot_table_external_row",
            "table_id",
            "external_row_id",
            unique=True,
            sqlite_where=text("external_row_id IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    table_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_tables.id"), nullable=False, index=True
    )
    external_row_id: Mapped[str | None] = mapped_column(String(100))
    service_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    operating_room: Mapped[str] = mapped_column(String(100), nullable=False)
    block_code: Mapped[str] = mapped_column(String(50), nullable=False)
    start_time: Mapped[str] = mapped_column(String(5), nullable=False)
    scheduled_start_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    scheduled_end_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    specialty: Mapped[str] = mapped_column(String(100), nullable=False)
    procedure_name: Mapped[str] = mapped_column(String(200), nullable=False)
    preop_instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    requires_bed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    bed_type: Mapped[str | None] = mapped_column(String(100))
    bed_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    required_supplies: Mapped[list[str]] = mapped_column(
        MutableList.as_mutable(JSON), nullable=False, default=list
    )
    supplies_available: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="scheduled"
    )
    assignment_origin: Mapped[str] = mapped_column(
        String(20), nullable=False, default="original"
    )
    active_case_id: Mapped[str | None] = mapped_column(String(36), index=True)
    original_case_id: Mapped[str | None] = mapped_column(String(36), index=True)
    backups_exhausted: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class SurgicalCaseORM(Base):
    __tablename__ = "surgical_cases"
    __table_args__ = (
        Index(
            "uq_active_case_per_slot",
            "slot_id",
            unique=True,
            sqlite_where=text("is_active_assignment = 1"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    slot_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_slots.id"), nullable=False, index=True
    )
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id"), nullable=False, index=True
    )
    candidate_id: Mapped[str | None] = mapped_column(
        ForeignKey("candidates.id"), index=True
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="original")
    is_active_assignment: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="pending_contact"
    )
    identity_verified: Mapped[bool | None] = mapped_column(Boolean)
    reported_preparation: Mapped[dict[str, Any] | None] = mapped_column(
        MutableDict.as_mutable(JSON)
    )
    alternative_availability: Mapped[str | None] = mapped_column(Text)
    late_reappearance: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class CandidateORM(Base):
    __tablename__ = "candidates"
    __table_args__ = (
        Index(
            "uq_candidate_external_id",
            "external_candidate_id",
            unique=True,
            sqlite_where=text("external_candidate_id IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    external_candidate_id: Mapped[str | None] = mapped_column(String(100))
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id"), nullable=False, index=True
    )
    specialty: Mapped[str] = mapped_column(String(100), nullable=False)
    compatible_blocks: Mapped[list[str]] = mapped_column(
        MutableList.as_mutable(JSON), nullable=False, default=list
    )
    estimated_duration_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    preparation_valid_until: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    required_notice_margin_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    requires_bed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    bed_type: Mapped[str | None] = mapped_column(String(100))
    required_supplies: Mapped[list[str]] = mapped_column(
        MutableList.as_mutable(JSON), nullable=False, default=list
    )
    priority: Mapped[int] = mapped_column(Integer, nullable=False)
    list_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_reserve: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    active_commitment_slot_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_slots.id"), index=True
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="available"
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class ContactAttemptORM(Base):
    __tablename__ = "contact_attempts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    case_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_cases.id"), index=True
    )
    slot_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_slots.id"), nullable=False, index=True
    )
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id"), nullable=False, index=True
    )
    offer_id: Mapped[str | None] = mapped_column(
        ForeignKey("replacement_offers.id"), index=True
    )
    candidate_id: Mapped[str | None] = mapped_column(
        ForeignKey("candidates.id"), index=True
    )
    purpose: Mapped[str] = mapped_column(String(30), nullable=False)
    channel: Mapped[str] = mapped_column(String(30), nullable=False)
    technical_status: Mapped[str] = mapped_column(String(30), nullable=False)
    conversational_outcome: Mapped[str | None] = mapped_column(String(30))
    extraction_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="not_applicable"
    )
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)
    scheduled_for: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    cutoff_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    next_retry_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    started_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    ended_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    destination_phone_e164: Mapped[str] = mapped_column(String(20), nullable=False)
    elevenlabs_conversation_id: Mapped[str | None] = mapped_column(String(200))
    twilio_call_sid: Mapped[str | None] = mapped_column(String(100))
    transcript_summary: Mapped[str | None] = mapped_column(Text)
    transcript: Mapped[str | None] = mapped_column(Text)
    extracted_payload: Mapped[dict[str, Any] | None] = mapped_column(MutableDict.as_mutable(JSON))
    error_detail: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class ReplacementOfferORM(Base):
    __tablename__ = "replacement_offers"
    __table_args__ = (
        Index(
            "uq_active_offer_per_candidate",
            "candidate_id",
            unique=True,
            sqlite_where=text(ACTIVE_OFFER_STATUSES_SQL),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    slot_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_slots.id"), nullable=False, index=True
    )
    candidate_id: Mapped[str] = mapped_column(
        ForeignKey("candidates.id"), nullable=False, index=True
    )
    case_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_cases.id"), index=True
    )
    stage: Mapped[str] = mapped_column(String(20), nullable=False, default="probe")
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="probe_pending"
    )
    approval_batch_id: Mapped[str | None] = mapped_column(String(36), index=True)
    rank_order: Mapped[int | None] = mapped_column(Integer)
    is_reserve_authorized: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    conditional_availability_notes: Mapped[str | None] = mapped_column(Text)
    citation_deadline_at: Mapped[datetime | None] = mapped_column(
        SantiagoDateTime
    )
    approved_by: Mapped[str | None] = mapped_column(String(200))
    approved_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    closed_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    closed_reason: Mapped[str | None] = mapped_column(String(200))
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class AlertORM(Base):
    __tablename__ = "alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    slot_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_slots.id"), nullable=False, index=True
    )
    case_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_cases.id"), index=True
    )
    offer_id: Mapped[str | None] = mapped_column(
        ForeignKey("replacement_offers.id"), index=True
    )
    attempt_id: Mapped[str | None] = mapped_column(
        ForeignKey("contact_attempts.id"), index=True
    )
    severity: Mapped[str] = mapped_column(String(20), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    verbatim_quote: Mapped[str | None] = mapped_column(Text)
    resolution_action: Mapped[str | None] = mapped_column(String(40))
    resolution_notes: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    updated_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime,
        nullable=False,
        default=now_santiago,
        onupdate=now_santiago,
    )


class DecisionORM(Base):
    __tablename__ = "decisions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    table_id: Mapped[str] = mapped_column(
        ForeignKey("surgical_tables.id"), nullable=False, index=True
    )
    slot_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_slots.id"), index=True
    )
    case_id: Mapped[str | None] = mapped_column(
        ForeignKey("surgical_cases.id"), index=True
    )
    offer_id: Mapped[str | None] = mapped_column(
        ForeignKey("replacement_offers.id"), index=True
    )
    alert_id: Mapped[str | None] = mapped_column(
        ForeignKey("alerts.id"), index=True
    )
    decision_type: Mapped[str] = mapped_column(String(40), nullable=False)
    actor: Mapped[str] = mapped_column(String(200), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(
        MutableDict.as_mutable(JSON), nullable=False, default=dict
    )
    idempotency_key: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )


class EventORM(Base):
    __tablename__ = "events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    table_id: Mapped[str | None] = mapped_column(String(36), index=True)
    slot_id: Mapped[str | None] = mapped_column(String(36), index=True)
    case_id: Mapped[str | None] = mapped_column(String(36), index=True)
    patient_id: Mapped[str | None] = mapped_column(String(36), index=True)
    candidate_id: Mapped[str | None] = mapped_column(String(36))
    attempt_id: Mapped[str | None] = mapped_column(String(36))
    offer_id: Mapped[str | None] = mapped_column(String(36))
    alert_id: Mapped[str | None] = mapped_column(String(36))
    decision_id: Mapped[str | None] = mapped_column(String(36))
    event_type: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    actor_type: Mapped[str] = mapped_column(String(20), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", MutableDict.as_mutable(JSON), nullable=False, default=dict
    )
    occurred_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago, index=True
    )


class ImportPreviewORM(Base):
    __tablename__ = "import_previews"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    template: Mapped[str] = mapped_column(String(30), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    service_dates_json: Mapped[list[str]] = mapped_column(
        MutableList.as_mutable(JSON), nullable=False, default=list
    )
    rows_json: Mapped[list[dict[str, Any]]] = mapped_column(
        MutableList.as_mutable(JSON), nullable=False, default=list
    )
    received_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
    expires_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False
    )
    committed_at: Mapped[datetime | None] = mapped_column(SantiagoDateTime)


class IdempotencyRecordORM(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (
        UniqueConstraint(
            "operation",
            "idempotency_key",
            name="uq_idempotency_operation_key",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    operation: Mapped[str] = mapped_column(String(200), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(36), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_json: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(
        MutableDict.as_mutable(JSON)
    )
    created_at: Mapped[datetime] = mapped_column(
        SantiagoDateTime, nullable=False, default=now_santiago
    )
