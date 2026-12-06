"""Servicios de tablas, cupos, candidatos e importación CSV en dos fases."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID

from fastapi import UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import (
    ImportValidationError,
    InvalidStateTransitionError,
    NotFoundError,
    OverlappingSlotError,
    ValidationError,
    VersionConflictError,
)
from app.core.time import SANTIAGO_TZ, compute_slot_window, ensure_santiago, now_santiago
from app.db.engine import write_transaction
from app.db.models import (
    AlertORM,
    CandidateORM,
    ContactAttemptORM,
    DecisionORM,
    ImportPreviewORM,
    PatientORM,
    ReplacementOfferORM,
    SurgicalCaseORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)
from app.domain.csv_import import (
    ParsedCandidatesCsvResult,
    ParsedTableCsvResult,
    parse_prepared_candidates_csv,
    parse_surgical_table_csv,
    render_prepared_candidates_template_csv,
    render_surgical_table_template_csv,
)
from app.domain.phone_policy import is_valid_chilean_mobile
from app.domain.state_machines import validate_slot_close
from app.schemas.api import (
    CandidateListResponse,
    CreateCandidateRequest,
    CreateSlotRequest,
    CreateTableRequest,
    ImportCandidatesCommitRequest,
    ImportCandidatesCommitResponse,
    ImportCandidatesPreviewResponse,
    ImportTableCommitRequest,
    ImportTableCommitResponse,
    ImportTablePreviewResponse,
    SlotCloseRequest,
    TableCloseRequest,
    TableListResponse,
    TableReviewRequest,
    UpdateCandidateRequest,
    UpdateSlotRequest,
    UpdateTableRequest,
)
from app.schemas.common import (
    CandidateStatus,
    CreateTableMode,
    ImportRowStatus,
    SlotCloseOutcome,
    TableStatus,
)
from app.schemas.entities import PatientInput
from app.services.events_helper import record_event
from app.services.idempotency import run_idempotent
from app.services.mappers import (
    to_candidate_schema,
    to_slot_schema,
    to_table_schema,
)

ACTOR = "Coordinación de pabellones"
DEFAULT_SCRIPT_GUIDANCE = (
    "Confirmar identidad, informar fecha, hora, lugar e indicaciones del guion."
)


@dataclass(frozen=True, slots=True)
class _PatientValues:
    full_name: str
    phone_e164: str
    birth_date: date
    identity_code: str
    representative_full_name: str | None = None
    representative_phone_e164: str | None = None
    representative_relationship: str | None = None


@dataclass(frozen=True, slots=True)
class _SlotValues:
    external_row_id: str
    service_date: date
    operating_room: str
    block_code: str
    start_time: str
    duration_minutes: int
    specialty: str
    procedure_name: str
    preop_instructions: str
    requires_bed: bool
    bed_type: str | None
    bed_available: bool
    required_supplies: list[str]
    supplies_available: bool
    start_at: datetime
    end_at: datetime
    patient: _PatientValues


@dataclass(frozen=True, slots=True)
class _CandidateValues:
    external_candidate_id: str
    patient: _PatientValues
    specialty: str
    compatible_blocks: list[str]
    estimated_duration_minutes: int
    preparation_valid_until: datetime
    required_notice_margin_minutes: int
    requires_bed: bool
    bed_type: str | None
    required_supplies: list[str]
    priority: int
    is_reserve: bool


def _not_found(resource: str, identifier: str) -> NotFoundError:
    return NotFoundError(
        "No existe el recurso solicitado.",
        details={"resource": resource, f"{resource}_id": identifier},
    )


def _check_version(entity: Any, expected_version: int, **extra: Any) -> None:
    if entity.version != expected_version:
        raise VersionConflictError(
            "La versión enviada no coincide con la versión actual.",
            details={
                "expected_version": expected_version,
                "current_version": entity.version,
                **extra,
            },
        )


def _ensure_table_not_closed(table: SurgicalTableORM, action: str) -> None:
    if table.status == TableStatus.CLOSED.value:
        raise InvalidStateTransitionError(
            "La acción no está permitida para una tabla cerrada.",
            details={"current_status": table.status, "attempted_action": action},
        )


def _validate_patient_phones(patient: PatientInput) -> None:
    if not is_valid_chilean_mobile(patient.phone_e164):
        raise ValidationError(
            "El teléfono debe usar el formato E.164 chileno +569########.",
            details={"field": "patient.phone_e164", "value": patient.phone_e164},
        )
    representative = patient.authorized_representative
    if representative is not None and not is_valid_chilean_mobile(
        representative.phone_e164
    ):
        raise ValidationError(
            "El teléfono del representante debe usar el formato E.164 chileno "
            "+569########.",
            details={
                "field": "patient.authorized_representative.phone_e164",
                "value": representative.phone_e164,
            },
        )


def _patient_from_input(patient: PatientInput) -> PatientORM:
    representative = patient.authorized_representative
    return PatientORM(
        full_name=patient.full_name,
        phone_e164=patient.phone_e164,
        birth_date=patient.birth_date,
        identity_code=patient.identity_code,
        representative_full_name=representative.full_name if representative else None,
        representative_phone_e164=(
            representative.phone_e164 if representative else None
        ),
        representative_relationship=(
            representative.relationship if representative else None
        ),
    )


def _apply_patient_input(patient: PatientORM, data: PatientInput) -> None:
    patient.full_name = data.full_name
    patient.phone_e164 = data.phone_e164
    patient.birth_date = data.birth_date
    patient.identity_code = data.identity_code
    representative = data.authorized_representative
    patient.representative_full_name = (
        representative.full_name if representative else None
    )
    patient.representative_phone_e164 = (
        representative.phone_e164 if representative else None
    )
    patient.representative_relationship = (
        representative.relationship if representative else None
    )


def _patient_from_values(values: _PatientValues) -> PatientORM:
    return PatientORM(
        full_name=values.full_name,
        phone_e164=values.phone_e164,
        birth_date=values.birth_date,
        identity_code=values.identity_code,
        representative_full_name=values.representative_full_name,
        representative_phone_e164=values.representative_phone_e164,
        representative_relationship=values.representative_relationship,
    )


def _apply_patient_values(patient: PatientORM, values: _PatientValues) -> None:
    patient.full_name = values.full_name
    patient.phone_e164 = values.phone_e164
    patient.birth_date = values.birth_date
    patient.identity_code = values.identity_code
    patient.representative_full_name = values.representative_full_name
    patient.representative_phone_e164 = values.representative_phone_e164
    patient.representative_relationship = values.representative_relationship


def _patient_matches(patient: PatientORM, values: _PatientValues) -> bool:
    return (
        patient.full_name == values.full_name
        and patient.phone_e164 == values.phone_e164
        and patient.birth_date == values.birth_date
        and patient.identity_code == values.identity_code
        and patient.representative_full_name == values.representative_full_name
        and patient.representative_phone_e164 == values.representative_phone_e164
        and patient.representative_relationship == values.representative_relationship
    )


def _build_table(request: CreateTableRequest, service_date: date) -> SurgicalTableORM:
    day_offset = (service_date - request.service_date).days
    window_start_at = request.retry_policy.window_start_at + timedelta(days=day_offset)
    cutoff_at = request.retry_policy.cutoff_at + timedelta(days=day_offset)
    return SurgicalTableORM(
        service_date=service_date,
        title=request.title,
        status=TableStatus.DRAFT.value,
        script_guidance=request.script_guidance,
        window_start_at=ensure_santiago(window_start_at),
        cutoff_at=ensure_santiago(cutoff_at),
        interval_minutes=request.retry_policy.interval_minutes,
        max_attempts=request.retry_policy.max_attempts,
        citation_timeout_minutes=request.retry_policy.citation_timeout_minutes,
        auto_probe_on_at_risk=request.retry_policy.auto_probe_on_at_risk,
    )


def _build_import_table(service_date: date) -> SurgicalTableORM:
    """Crea la tabla diaria faltante con los valores predeterminados de la demo."""
    return SurgicalTableORM(
        service_date=service_date,
        title=f"Tabla quirúrgica {service_date.isoformat()}",
        status=TableStatus.DRAFT.value,
        script_guidance=DEFAULT_SCRIPT_GUIDANCE,
        window_start_at=datetime.combine(
            service_date, time(7, 0), tzinfo=SANTIAGO_TZ
        ),
        cutoff_at=datetime.combine(
            service_date, time(11, 30), tzinfo=SANTIAGO_TZ
        ),
        interval_minutes=10,
        max_attempts=4,
        citation_timeout_minutes=15,
        auto_probe_on_at_risk=True,
    )


async def _find_overlapping_slot(
    session: AsyncSession,
    *,
    service_date: date,
    operating_room: str,
    start_at: datetime,
    end_at: datetime,
    exclude_slot_id: str | None = None,
    exclude_external_row_id: str | None = None,
) -> SurgicalSlotORM | None:
    statement = (
        select(SurgicalSlotORM)
        .where(
            SurgicalSlotORM.service_date == service_date,
            SurgicalSlotORM.operating_room == operating_room,
            SurgicalSlotORM.scheduled_start_at < end_at,
            SurgicalSlotORM.scheduled_end_at > start_at,
        )
        .order_by(SurgicalSlotORM.scheduled_start_at)
        .limit(1)
    )
    if exclude_slot_id is not None:
        statement = statement.where(SurgicalSlotORM.id != exclude_slot_id)
    if exclude_external_row_id is not None:
        statement = statement.where(
            or_(
                SurgicalSlotORM.external_row_id.is_(None),
                SurgicalSlotORM.external_row_id != exclude_external_row_id,
            )
        )
    return await session.scalar(statement)


def _raise_overlap(
    conflict: SurgicalSlotORM,
    *,
    service_date: date,
    operating_room: str,
    start_at: datetime,
    end_at: datetime,
) -> None:
    raise OverlappingSlotError(
        "La ventana del cupo se solapa con otro cupo del mismo pabellón.",
        details={
            "conflicting_slot_id": conflict.id,
            "operating_room": operating_room,
            "service_date": service_date.isoformat(),
            "existing_window": {
                "start_at": ensure_santiago(conflict.scheduled_start_at).isoformat(),
                "end_at": ensure_santiago(conflict.scheduled_end_at).isoformat(),
            },
            "requested_window": {
                "start_at": ensure_santiago(start_at).isoformat(),
                "end_at": ensure_santiago(end_at).isoformat(),
            },
        },
    )


async def create_table(
    session: AsyncSession,
    *,
    request: CreateTableRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    """Crea una tabla diaria o asegura las tablas diarias de la semana."""

    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        if request.mode is CreateTableMode.DAILY:
            existing = await transaction.scalar(
                select(SurgicalTableORM).where(
                    SurgicalTableORM.service_date == request.service_date
                )
            )
            if existing is not None:
                raise InvalidStateTransitionError(
                    "Ya existe una tabla quirúrgica para la fecha de servicio.",
                    details={
                        "service_date": request.service_date.isoformat(),
                        "table_id": existing.id,
                    },
                )
            table = _build_table(request, request.service_date)
            transaction.add(table)
            await transaction.flush()
            await record_event(
                transaction,
                event_type="table_created",
                summary=(
                    "Coordinación creó la tabla quirúrgica del "
                    f"{request.service_date.isoformat()}."
                ),
                table_id=table.id,
                metadata={"mode": "daily", "service_date": request.service_date.isoformat()},
            )
            return 201, to_table_schema(table)

        monday = request.service_date - timedelta(days=request.service_date.weekday())
        sunday = monday + timedelta(days=6)
        tables = {
            table.service_date: table
            for table in (
                await transaction.scalars(
                    select(SurgicalTableORM).where(
                        SurgicalTableORM.service_date >= monday,
                        SurgicalTableORM.service_date <= sunday,
                    )
                )
            ).all()
        }

        for offset in range(7):
            service_date = monday + timedelta(days=offset)
            if service_date in tables:
                continue
            table = _build_table(request, service_date)
            transaction.add(table)
            await transaction.flush()
            tables[service_date] = table
            await record_event(
                transaction,
                event_type="table_created",
                summary=(
                    "Coordinación creó la tabla quirúrgica semanal del "
                    f"{service_date.isoformat()}."
                ),
                table_id=table.id,
                metadata={
                    "mode": "weekly",
                    "service_date": service_date.isoformat(),
                    "week_start": monday.isoformat(),
                },
            )

        return 201, to_table_schema(tables[request.service_date])

    return await run_idempotent(
        session,
        operation="create_table",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def update_table(
    session: AsyncSession,
    *,
    table_id: UUID,
    request: UpdateTableRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        table = await transaction.get(SurgicalTableORM, str(table_id))
        if table is None:
            raise _not_found("table", str(table_id))
        _check_version(table, request.expected_version)
        _ensure_table_not_closed(table, "update_table")

        if request.title is not None:
            table.title = request.title
        if request.script_guidance is not None:
            table.script_guidance = request.script_guidance
        if request.retry_policy is not None:
            policy = request.retry_policy
            table.window_start_at = ensure_santiago(policy.window_start_at)
            table.cutoff_at = ensure_santiago(policy.cutoff_at)
            table.interval_minutes = policy.interval_minutes
            table.max_attempts = policy.max_attempts
            table.citation_timeout_minutes = policy.citation_timeout_minutes
            table.auto_probe_on_at_risk = policy.auto_probe_on_at_risk

        table.version += 1
        table.updated_at = now_santiago()
        await transaction.flush()
        await record_event(
            transaction,
            event_type="table_updated",
            summary=f"Coordinación editó la tabla del {table.service_date.isoformat()}.",
            table_id=table.id,
            metadata={"version": table.version},
        )
        return 200, to_table_schema(table)

    return await run_idempotent(
        session,
        operation=f"update_table:{table_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def review_table(
    session: AsyncSession,
    *,
    table_id: UUID,
    request: TableReviewRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        table = await transaction.get(SurgicalTableORM, str(table_id))
        if table is None:
            raise _not_found("table", str(table_id))
        _check_version(table, request.expected_version)
        _ensure_table_not_closed(table, "review_table")

        table.reviewed_revision += 1
        table.reviewed_at = now_santiago()
        if table.status == TableStatus.DRAFT.value:
            table.status = TableStatus.REVIEWED.value
        table.version += 1
        table.updated_at = now_santiago()
        await transaction.flush()

        reason = request.notes or "Revisión de la tabla quirúrgica."
        decision = DecisionORM(
            table_id=table.id,
            decision_type="review_table",
            actor=ACTOR,
            reason=reason,
            payload={"notes": request.notes} if request.notes else {},
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="table_reviewed",
            summary=(
                f"Coordinación revisó la tabla del {table.service_date.isoformat()} "
                f"(revisión {table.reviewed_revision})."
            ),
            table_id=table.id,
            decision_id=decision.id,
            metadata={"reviewed_revision": table.reviewed_revision},
        )
        return 200, to_table_schema(table)

    return await run_idempotent(
        session,
        operation=f"review_table:{table_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def close_table(
    session: AsyncSession,
    *,
    table_id: UUID,
    request: TableCloseRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        table = await transaction.get(SurgicalTableORM, str(table_id))
        if table is None:
            raise _not_found("table", str(table_id))
        _check_version(table, request.expected_version)
        if table.status == TableStatus.CLOSED.value:
            raise InvalidStateTransitionError(
                "La jornada ya está cerrada.",
                details={
                    "current_status": table.status,
                    "attempted_action": "close_table",
                },
            )

        table.status = TableStatus.CLOSED.value
        table.closed_at = now_santiago()
        table.version += 1
        table.updated_at = now_santiago()
        await transaction.flush()

        reason = request.reason or "Cierre de la jornada quirúrgica."
        decision = DecisionORM(
            table_id=table.id,
            decision_type="close_table",
            actor=ACTOR,
            reason=reason,
            payload={"reason": request.reason} if request.reason else {},
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="table_closed",
            summary=(
                f"Coordinación cerró la jornada del {table.service_date.isoformat()}."
            ),
            table_id=table.id,
            decision_id=decision.id,
        )
        return 200, to_table_schema(table)

    return await run_idempotent(
        session,
        operation=f"close_table:{table_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def list_tables(
    session: AsyncSession,
    *,
    mode: CreateTableMode | None = None,
    service_date: date | None = None,
    start_date: date | None = None,
    status: TableStatus | None = None,
    limit: int = 50,
    offset: int = 0,
) -> TableListResponse:
    conditions = []
    if mode is CreateTableMode.WEEKLY and (service_date or start_date):
        anchor = service_date or start_date
        assert anchor is not None
        monday = anchor - timedelta(days=anchor.weekday())
        conditions.extend(
            [
                SurgicalTableORM.service_date >= monday,
                SurgicalTableORM.service_date <= monday + timedelta(days=6),
            ]
        )
    else:
        if service_date is not None:
            conditions.append(SurgicalTableORM.service_date == service_date)
        if start_date is not None:
            conditions.append(SurgicalTableORM.service_date >= start_date)
    if status is not None:
        conditions.append(SurgicalTableORM.status == status.value)

    total = await session.scalar(
        select(func.count()).select_from(SurgicalTableORM).where(*conditions)
    )
    tables = (
        await session.scalars(
            select(SurgicalTableORM)
            .where(*conditions)
            .order_by(SurgicalTableORM.service_date, SurgicalTableORM.created_at)
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return TableListResponse(
        items=[to_table_schema(table) for table in tables],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=now_santiago(),
    )


async def get_table(session: AsyncSession, table_id: UUID) -> Any:
    table = await session.get(SurgicalTableORM, str(table_id))
    if table is None:
        raise _not_found("table", str(table_id))
    return to_table_schema(table)


async def create_slot(
    session: AsyncSession,
    *,
    table_id: UUID,
    request: CreateSlotRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        table = await transaction.get(SurgicalTableORM, str(table_id))
        if table is None:
            raise _not_found("table", str(table_id))
        _ensure_table_not_closed(table, "create_slot")

        service_date = request.service_date or table.service_date
        if service_date != table.service_date:
            raise ValidationError(
                "service_date debe coincidir con la fecha de la tabla.",
                details={
                    "field": "service_date",
                    "value": service_date.isoformat(),
                    "table_service_date": table.service_date.isoformat(),
                },
            )
        if request.external_row_id is not None:
            duplicate = await transaction.scalar(
                select(SurgicalSlotORM)
                .where(
                    SurgicalSlotORM.table_id == table.id,
                    SurgicalSlotORM.external_row_id == request.external_row_id,
                )
                .limit(1)
            )
            if duplicate is not None:
                raise ValidationError(
                    "El external_row_id ya existe en la tabla.",
                    details={
                        "field": "external_row_id",
                        "value": request.external_row_id,
                        "slot_id": duplicate.id,
                    },
                )
        _validate_patient_phones(request.patient)

        start_at, end_at = compute_slot_window(
            service_date,
            request.start_time,
            request.duration_minutes,
        )
        conflict = await _find_overlapping_slot(
            transaction,
            service_date=service_date,
            operating_room=request.operating_room,
            start_at=start_at,
            end_at=end_at,
        )
        if conflict is not None:
            _raise_overlap(
                conflict,
                service_date=service_date,
                operating_room=request.operating_room,
                start_at=start_at,
                end_at=end_at,
            )

        patient = _patient_from_input(request.patient)
        transaction.add(patient)
        await transaction.flush()

        slot = SurgicalSlotORM(
            table_id=table.id,
            external_row_id=request.external_row_id,
            service_date=service_date,
            operating_room=request.operating_room,
            block_code=request.block_code,
            start_time=request.start_time,
            scheduled_start_at=start_at,
            scheduled_end_at=end_at,
            duration_minutes=request.duration_minutes,
            specialty=request.specialty,
            procedure_name=request.procedure_name,
            preop_instructions=request.preop_instructions,
            requires_bed=request.requirements.requires_bed,
            bed_type=request.requirements.bed_type,
            bed_available=request.requirements.bed_available,
            required_supplies=list(request.requirements.required_supplies),
            supplies_available=request.requirements.supplies_available,
        )
        transaction.add(slot)
        await transaction.flush()

        case = SurgicalCaseORM(
            slot_id=slot.id,
            patient_id=patient.id,
            role="original",
            is_active_assignment=True,
            status="pending_contact",
        )
        transaction.add(case)
        await transaction.flush()

        slot.active_case_id = case.id
        slot.original_case_id = case.id
        await transaction.flush()

        await record_event(
            transaction,
            event_type="slot_created",
            summary=(
                "Coordinación agregó el cupo de las "
                f"{slot.start_time} en {slot.operating_room}."
            ),
            table_id=table.id,
            slot_id=slot.id,
            case_id=case.id,
            patient_id=patient.id,
            metadata={"external_row_id": slot.external_row_id},
        )
        return 201, to_slot_schema(slot)

    return await run_idempotent(
        session,
        operation=f"create_slot:{table_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def update_slot(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: UpdateSlotRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot = await transaction.get(SurgicalSlotORM, str(slot_id))
        if slot is None:
            raise _not_found("slot", str(slot_id))
        _check_version(slot, request.expected_version)
        if slot.status not in {"scheduled", "confirmed", "at_risk"}:
            raise InvalidStateTransitionError(
                "La acción no está permitida para el estado actual del cupo.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "update_slot",
                },
            )

        if request.service_date is not None and request.service_date != slot.service_date:
            raise ValidationError(
                "service_date no puede cambiar en la edición de un cupo.",
                details={
                    "field": "service_date",
                    "current": slot.service_date.isoformat(),
                    "requested": request.service_date.isoformat(),
                },
            )

        start_time = request.start_time or slot.start_time
        duration_minutes = request.duration_minutes or slot.duration_minutes
        operating_room = request.operating_room or slot.operating_room
        service_date = slot.service_date

        if request.patient is not None:
            _validate_patient_phones(request.patient)

        start_at, end_at = compute_slot_window(
            service_date, start_time, duration_minutes
        )
        conflict = await _find_overlapping_slot(
            transaction,
            service_date=service_date,
            operating_room=operating_room,
            start_at=start_at,
            end_at=end_at,
            exclude_slot_id=slot.id,
        )
        if conflict is not None:
            _raise_overlap(
                conflict,
                service_date=service_date,
                operating_room=operating_room,
                start_at=start_at,
                end_at=end_at,
            )

        previous_start = slot.start_time
        previous_duration = slot.duration_minutes
        if (
            request.external_row_id is not None
            and request.external_row_id != slot.external_row_id
        ):
            duplicate = await transaction.scalar(
                select(SurgicalSlotORM)
                .where(
                    SurgicalSlotORM.table_id == slot.table_id,
                    SurgicalSlotORM.external_row_id == request.external_row_id,
                    SurgicalSlotORM.id != slot.id,
                )
                .limit(1)
            )
            if duplicate is not None:
                raise ValidationError(
                    "El external_row_id ya existe en la tabla.",
                    details={
                        "field": "external_row_id",
                        "value": request.external_row_id,
                        "slot_id": duplicate.id,
                    },
                )
        slot.external_row_id = request.external_row_id or slot.external_row_id
        slot.operating_room = operating_room
        slot.block_code = request.block_code or slot.block_code
        slot.start_time = start_time
        slot.duration_minutes = duration_minutes
        slot.scheduled_start_at = start_at
        slot.scheduled_end_at = end_at
        slot.specialty = request.specialty or slot.specialty
        slot.procedure_name = request.procedure_name or slot.procedure_name
        if request.preop_instructions is not None:
            slot.preop_instructions = request.preop_instructions
        if request.requirements is not None:
            slot.requires_bed = request.requirements.requires_bed
            slot.bed_type = request.requirements.bed_type
            slot.bed_available = request.requirements.bed_available
            slot.required_supplies = list(request.requirements.required_supplies)
            slot.supplies_available = request.requirements.supplies_available

        if request.patient is not None and slot.active_case_id is not None:
            case = await transaction.get(SurgicalCaseORM, slot.active_case_id)
            if case is not None:
                patient = await transaction.get(PatientORM, case.patient_id)
                if patient is not None:
                    _apply_patient_input(patient, request.patient)

        slot.version += 1
        slot.updated_at = now_santiago()
        await transaction.flush()

        event_type = (
            "slot_rescheduled"
            if start_time != previous_start or duration_minutes != previous_duration
            else "slot_updated"
        )
        await record_event(
            transaction,
            event_type=event_type,
            summary=(
                f"Coordinación editó el cupo de las {slot.start_time} "
                f"en {slot.operating_room}."
            ),
            table_id=slot.table_id,
            slot_id=slot.id,
            case_id=slot.active_case_id,
            metadata={"version": slot.version},
        )
        return 200, to_slot_schema(slot)

    return await run_idempotent(
        session,
        operation=f"update_slot:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def delete_slot(
    session: AsyncSession,
    *,
    slot_id: UUID,
    expected_version: int,
    idempotency_key: str,
) -> tuple[int, None]:
    async def action(transaction: AsyncSession) -> tuple[int, None]:
        slot = await transaction.get(SurgicalSlotORM, str(slot_id))
        if slot is None:
            raise _not_found("slot", str(slot_id))
        _check_version(slot, expected_version)
        if slot.status != "scheduled":
            raise InvalidStateTransitionError(
                "La acción no está permitida para el estado actual del cupo.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "delete_slot",
                },
            )

        has_history = any(
            [
                await transaction.scalar(
                    select(func.count())
                    .select_from(ContactAttemptORM)
                    .where(ContactAttemptORM.slot_id == slot.id)
                ),
                await transaction.scalar(
                    select(func.count())
                    .select_from(ReplacementOfferORM)
                    .where(ReplacementOfferORM.slot_id == slot.id)
                ),
                await transaction.scalar(
                    select(func.count())
                    .select_from(AlertORM)
                    .where(AlertORM.slot_id == slot.id)
                ),
                await transaction.scalar(
                    select(func.count())
                    .select_from(DecisionORM)
                    .where(DecisionORM.slot_id == slot.id)
                ),
            ]
        )
        if has_history:
            raise InvalidStateTransitionError(
                "El cupo tiene historial activo y no puede eliminarse.",
                details={
                    "current_status": slot.status,
                    "attempted_action": "delete_slot",
                },
            )

        table_id = slot.table_id
        cases = (
            await transaction.scalars(
                select(SurgicalCaseORM).where(SurgicalCaseORM.slot_id == slot.id)
            )
        ).all()
        for case in cases:
            await transaction.delete(case)
        await transaction.delete(slot)
        await record_event(
            transaction,
            event_type="slot_deleted",
            summary="Coordinación eliminó un cupo sin historial.",
            table_id=table_id,
            slot_id=slot.id,
            metadata={"external_row_id": slot.external_row_id},
        )
        return 204, None

    return await run_idempotent(
        session,
        operation=f"delete_slot:{slot_id}",
        idempotency_key=idempotency_key,
        payload={"slot_id": str(slot_id), "expected_version": expected_version},
        action=action,
    )


async def close_slot(
    session: AsyncSession,
    *,
    slot_id: UUID,
    request: SlotCloseRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        slot = await transaction.get(SurgicalSlotORM, str(slot_id))
        if slot is None:
            raise _not_found("slot", str(slot_id))
        _check_version(slot, request.expected_version)

        validate_slot_close(slot.status)

        outcome = request.outcome
        slot.status = (
            "completed" if outcome is SlotCloseOutcome.COMPLETED else "suspended"
        )
        slot.version += 1
        slot.updated_at = now_santiago()

        case = None
        if slot.active_case_id is not None:
            case = await transaction.get(SurgicalCaseORM, slot.active_case_id)
            if case is not None:
                case.status = slot.status
                case.version += 1
                case.updated_at = now_santiago()
        await transaction.flush()

        reason = request.reason or (
            "Cirugía marcada como realizada."
            if outcome is SlotCloseOutcome.COMPLETED
            else "Cirugía marcada como suspendida."
        )
        decision = DecisionORM(
            table_id=slot.table_id,
            slot_id=slot.id,
            case_id=slot.active_case_id,
            decision_type="close_slot",
            actor=ACTOR,
            reason=reason,
            payload={"outcome": outcome.value},
            idempotency_key=idempotency_key,
        )
        transaction.add(decision)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="slot_closed",
            summary=f"Coordinación cerró el cupo como {outcome.value}.",
            table_id=slot.table_id,
            slot_id=slot.id,
            case_id=slot.active_case_id,
            patient_id=case.patient_id if case is not None else None,
            decision_id=decision.id,
            metadata={"outcome": outcome.value},
        )
        return 200, to_slot_schema(slot)

    return await run_idempotent(
        session,
        operation=f"close_slot:{slot_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def list_candidates(
    session: AsyncSession,
    *,
    specialty: str | None = None,
    status: CandidateStatus | None = None,
    is_reserve: bool | None = None,
    limit: int = 50,
    offset: int = 0,
) -> CandidateListResponse:
    conditions = []
    if specialty is not None:
        conditions.append(CandidateORM.specialty == specialty)
    if status is not None:
        conditions.append(CandidateORM.status == status.value)
    if is_reserve is not None:
        conditions.append(CandidateORM.is_reserve == is_reserve)

    total = await session.scalar(
        select(func.count()).select_from(CandidateORM).where(*conditions)
    )
    candidates = (
        await session.scalars(
            select(CandidateORM)
            .where(*conditions)
            .order_by(CandidateORM.priority, CandidateORM.list_order)
            .limit(limit)
            .offset(offset)
        )
    ).all()
    patients = await _load_patients(session, [c.patient_id for c in candidates])
    return CandidateListResponse(
        items=[to_candidate_schema(candidate, patients[candidate.patient_id]) for candidate in candidates],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=now_santiago(),
    )


async def _load_patients(
    session: AsyncSession,
    patient_ids: list[str],
) -> dict[str, PatientORM]:
    if not patient_ids:
        return {}
    patients = (
        await session.scalars(
            select(PatientORM).where(PatientORM.id.in_(set(patient_ids)))
        )
    ).all()
    return {patient.id: patient for patient in patients}


async def get_candidate(session: AsyncSession, candidate_id: UUID) -> Any:
    candidate = await session.get(CandidateORM, str(candidate_id))
    if candidate is None:
        raise _not_found("candidate", str(candidate_id))
    patient = await session.get(PatientORM, candidate.patient_id)
    if patient is None:
        raise _not_found("patient", candidate.patient_id)
    return to_candidate_schema(candidate, patient)


async def create_candidate(
    session: AsyncSession,
    *,
    request: CreateCandidateRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        _validate_patient_phones(request.patient)
        if request.external_candidate_id is not None:
            duplicate = await transaction.scalar(
                select(CandidateORM)
                .where(
                    CandidateORM.external_candidate_id
                    == request.external_candidate_id
                )
                .limit(1)
            )
            if duplicate is not None:
                raise ValidationError(
                    "El external_candidate_id ya existe.",
                    details={
                        "field": "external_candidate_id",
                        "value": request.external_candidate_id,
                        "candidate_id": duplicate.id,
                    },
                )

        current_max = await transaction.scalar(select(func.max(CandidateORM.list_order)))
        patient = _patient_from_input(request.patient)
        transaction.add(patient)
        await transaction.flush()

        candidate = CandidateORM(
            external_candidate_id=request.external_candidate_id,
            patient_id=patient.id,
            specialty=request.specialty,
            compatible_blocks=list(request.compatible_blocks),
            estimated_duration_minutes=request.estimated_duration_minutes,
            preparation_valid_until=ensure_santiago(request.preparation_valid_until),
            required_notice_margin_minutes=request.required_notice_margin_minutes,
            requires_bed=request.requires_bed,
            bed_type=request.bed_type,
            required_supplies=list(request.required_supplies),
            priority=request.priority,
            list_order=(current_max or 0) + 1,
            is_reserve=request.is_reserve,
            status=CandidateStatus.AVAILABLE.value,
        )
        transaction.add(candidate)
        await transaction.flush()
        await record_event(
            transaction,
            event_type="candidate_created",
            summary=f"Coordinación agregó al candidato {candidate.external_candidate_id or candidate.id}.",
            patient_id=patient.id,
            candidate_id=candidate.id,
        )
        return 201, to_candidate_schema(candidate, patient)

    return await run_idempotent(
        session,
        operation="create_candidate",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def update_candidate(
    session: AsyncSession,
    *,
    candidate_id: UUID,
    request: UpdateCandidateRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        candidate = await transaction.get(CandidateORM, str(candidate_id))
        if candidate is None:
            raise _not_found("candidate", str(candidate_id))
        _check_version(candidate, request.expected_version)

        if request.external_candidate_id is not None:
            duplicate = await transaction.scalar(
                select(CandidateORM)
                .where(
                    CandidateORM.external_candidate_id
                    == request.external_candidate_id,
                    CandidateORM.id != candidate.id,
                )
                .limit(1)
            )
            if duplicate is not None:
                raise ValidationError(
                    "El external_candidate_id ya existe.",
                    details={
                        "field": "external_candidate_id",
                        "value": request.external_candidate_id,
                        "candidate_id": duplicate.id,
                    },
                )
            candidate.external_candidate_id = request.external_candidate_id
        if request.specialty is not None:
            candidate.specialty = request.specialty
        if request.compatible_blocks is not None:
            candidate.compatible_blocks = list(request.compatible_blocks)
        if request.estimated_duration_minutes is not None:
            candidate.estimated_duration_minutes = request.estimated_duration_minutes
        if request.preparation_valid_until is not None:
            candidate.preparation_valid_until = ensure_santiago(
                request.preparation_valid_until
            )
        if request.required_notice_margin_minutes is not None:
            candidate.required_notice_margin_minutes = (
                request.required_notice_margin_minutes
            )
        if request.requires_bed is not None:
            candidate.requires_bed = request.requires_bed
        if request.bed_type is not None:
            candidate.bed_type = request.bed_type
        if request.required_supplies is not None:
            candidate.required_supplies = list(request.required_supplies)
        if request.priority is not None:
            candidate.priority = request.priority
        if request.is_reserve is not None:
            candidate.is_reserve = request.is_reserve

        candidate.version += 1
        candidate.updated_at = now_santiago()
        await transaction.flush()
        patient = await transaction.get(PatientORM, candidate.patient_id)
        if patient is None:
            raise _not_found("patient", candidate.patient_id)
        await record_event(
            transaction,
            event_type="candidate_updated",
            summary=f"Coordinación editó el candidato {candidate.id}.",
            patient_id=patient.id,
            candidate_id=candidate.id,
            metadata={"version": candidate.version},
        )
        return 200, to_candidate_schema(candidate, patient)

    return await run_idempotent(
        session,
        operation=f"update_candidate:{candidate_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


def download_surgical_table_template() -> str:
    return render_surgical_table_template_csv()


def download_prepared_candidates_template() -> str:
    return render_prepared_candidates_template_csv()


async def preview_table_import(
    session: AsyncSession,
    *,
    file: UploadFile,
    settings: Settings,
) -> ImportTablePreviewResponse:
    content = await file.read()
    parsed = parse_surgical_table_csv(content)
    now = now_santiago()
    expires_at = now + timedelta(minutes=settings.import_preview_ttl_minutes)

    async with write_transaction(session) as transaction:
        existing = await transaction.scalar(
            select(ImportPreviewORM)
            .where(
                ImportPreviewORM.template == "surgical_table",
                ImportPreviewORM.file_sha256 == parsed.file_sha256,
                ImportPreviewORM.expires_at > now,
            )
            .order_by(ImportPreviewORM.received_at.desc())
            .limit(1)
        )
        if existing is not None:
            return _table_preview_response(existing)

        preview = ImportPreviewORM(
            template="surgical_table",
            file_name=file.filename or "tabla_quirurgica.csv",
            file_sha256=parsed.file_sha256,
            service_dates_json=[value.isoformat() for value in parsed.service_dates],
            rows_json=[row.model_dump(mode="json") for row in parsed.rows],
            received_at=now,
            expires_at=expires_at,
        )
        transaction.add(preview)
        await transaction.flush()
        return _table_preview_response(preview, parsed=parsed)


async def preview_candidates_import(
    session: AsyncSession,
    *,
    file: UploadFile,
    settings: Settings,
) -> ImportCandidatesPreviewResponse:
    content = await file.read()
    parsed = parse_prepared_candidates_csv(content)
    now = now_santiago()
    expires_at = now + timedelta(minutes=settings.import_preview_ttl_minutes)

    async with write_transaction(session) as transaction:
        existing = await transaction.scalar(
            select(ImportPreviewORM)
            .where(
                ImportPreviewORM.template == "prepared_candidates",
                ImportPreviewORM.file_sha256 == parsed.file_sha256,
                ImportPreviewORM.expires_at > now,
            )
            .order_by(ImportPreviewORM.received_at.desc())
            .limit(1)
        )
        if existing is not None:
            return _candidates_preview_response(existing)

        preview = ImportPreviewORM(
            template="prepared_candidates",
            file_name=file.filename or "pacientes_preparados.csv",
            file_sha256=parsed.file_sha256,
            service_dates_json=[],
            rows_json=[row.model_dump(mode="json") for row in parsed.rows],
            received_at=now,
            expires_at=expires_at,
        )
        transaction.add(preview)
        await transaction.flush()
        return _candidates_preview_response(preview, parsed=parsed)


def _table_preview_response(
    preview: ImportPreviewORM,
    *,
    parsed: ParsedTableCsvResult | None = None,
) -> ImportTablePreviewResponse:
    from app.schemas.api import ImportTablePreviewRow

    rows = (
        parsed.rows
        if parsed is not None
        else [ImportTablePreviewRow.model_validate(row) for row in preview.rows_json]
    )
    service_dates = (
        parsed.service_dates
        if parsed is not None
        else [date.fromisoformat(value) for value in preview.service_dates_json]
    )
    valid_rows = sum(1 for row in rows if row.status is ImportRowStatus.VALID)
    return ImportTablePreviewResponse(
        preview_id=preview.id,
        template=preview.template,
        file_name=preview.file_name,
        file_sha256=preview.file_sha256,
        received_at=ensure_santiago(preview.received_at),
        expires_at=ensure_santiago(preview.expires_at),
        total_rows=len(rows),
        valid_rows=valid_rows,
        error_rows=len(rows) - valid_rows,
        service_dates=service_dates,
        rows=rows,
    )


def _candidates_preview_response(
    preview: ImportPreviewORM,
    *,
    parsed: ParsedCandidatesCsvResult | None = None,
) -> ImportCandidatesPreviewResponse:
    from app.schemas.api import ImportCandidatePreviewRow

    rows = (
        parsed.rows
        if parsed is not None
        else [
            ImportCandidatePreviewRow.model_validate(row) for row in preview.rows_json
        ]
    )
    valid_rows = sum(1 for row in rows if row.status is ImportRowStatus.VALID)
    return ImportCandidatesPreviewResponse(
        preview_id=preview.id,
        template=preview.template,
        file_name=preview.file_name,
        file_sha256=preview.file_sha256,
        received_at=ensure_santiago(preview.received_at),
        expires_at=ensure_santiago(preview.expires_at),
        total_rows=len(rows),
        valid_rows=valid_rows,
        error_rows=len(rows) - valid_rows,
        rows=rows,
    )


async def commit_table_import(
    session: AsyncSession,
    *,
    request: ImportTableCommitRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        from app.schemas.api import ImportTablePreviewRow

        preview = await _load_preview(transaction, request.preview_id, "surgical_table")
        now = now_santiago()
        _ensure_preview_current(preview, now)

        rows = [ImportTablePreviewRow.model_validate(row) for row in preview.rows_json]
        errors = [row for row in rows if row.status is ImportRowStatus.ERROR]
        if errors:
            first = errors[0]
            first_issue = first.issues[0] if first.issues else None
            raise ImportValidationError(
                "La importación contiene filas inválidas y no puede confirmarse.",
                details={
                    "preview_id": str(preview.id),
                    "error_rows": len(errors),
                    "first_issue": {
                        "row_number": first.row_number,
                        "field": first_issue.field if first_issue else None,
                        "code": (
                            first_issue.code.value if first_issue else "invalid_format"
                        ),
                    },
                },
            )

        valid_rows = [row for row in rows if row.status is ImportRowStatus.VALID]
        grouped: dict[date, list[Any]] = {}
        for row in valid_rows:
            service_date = _row_date(row.values, "service_date")
            grouped.setdefault(service_date, []).append(row)
        if not grouped:
            raise ImportValidationError(
                "El archivo no contiene filas válidas para importar.",
                details={"preview_id": str(preview.id)},
            )

        tables_by_date = await _resolve_import_tables(
            transaction,
            request=request,
            grouped=grouped,
        )

        imported = 0
        skipped = 0
        counts_by_date: dict[date, tuple[int, int]] = {}
        for service_date in sorted(grouped):
            table = tables_by_date[service_date]
            date_imported = 0
            date_skipped = 0
            for row in grouped[service_date]:
                values = _slot_values(row.values)
                existing_slot = await transaction.scalar(
                    select(SurgicalSlotORM)
                    .where(
                        SurgicalSlotORM.table_id == table.id,
                        SurgicalSlotORM.external_row_id == values.external_row_id,
                    )
                    .limit(1)
                )
                if existing_slot is not None:
                    patient = await _slot_patient(transaction, existing_slot)
                    if patient is None:
                        raise ImportValidationError(
                            "El cupo existente no tiene un caso activo asociado.",
                            details={
                                "external_row_id": values.external_row_id,
                                "slot_id": existing_slot.id,
                            },
                        )
                    if _slot_matches(existing_slot, patient, values):
                        skipped += 1
                        date_skipped += 1
                        continue

                conflict = await _find_overlapping_slot(
                    transaction,
                    service_date=values.service_date,
                    operating_room=values.operating_room,
                    start_at=values.start_at,
                    end_at=values.end_at,
                    exclude_slot_id=existing_slot.id if existing_slot is not None else None,
                    exclude_external_row_id=values.external_row_id,
                )
                if conflict is not None:
                    _raise_overlap(
                        conflict,
                        service_date=values.service_date,
                        operating_room=values.operating_room,
                        start_at=values.start_at,
                        end_at=values.end_at,
                    )

                if existing_slot is not None and patient is not None:
                    _apply_slot_values(existing_slot, values)
                    _apply_patient_values(patient, values.patient)
                    existing_slot.version += 1
                    existing_slot.updated_at = now
                    imported += 1
                    date_imported += 1
                    await record_event(
                        transaction,
                        event_type="slot_reimported",
                        summary=(
                            f"Se actualizó el cupo {values.external_row_id} "
                            "desde la plantilla de tabla quirúrgica."
                        ),
                        table_id=table.id,
                        slot_id=existing_slot.id,
                        patient_id=patient.id,
                        metadata={
                            "external_row_id": values.external_row_id,
                            "file_name": preview.file_name,
                            "preview_id": str(preview.id),
                        },
                    )
                else:
                    patient = _patient_from_values(values.patient)
                    transaction.add(patient)
                    await transaction.flush()
                    slot = _slot_from_values(values, table.id)
                    transaction.add(slot)
                    await transaction.flush()
                    case = SurgicalCaseORM(
                        slot_id=slot.id,
                        patient_id=patient.id,
                        role="original",
                        is_active_assignment=True,
                        status="pending_contact",
                    )
                    transaction.add(case)
                    await transaction.flush()
                    slot.active_case_id = case.id
                    slot.original_case_id = case.id
                    imported += 1
                    date_imported += 1
                    await record_event(
                        transaction,
                        event_type="slot_imported",
                        summary=(
                            f"Se importó la fila {values.external_row_id} desde la "
                            "plantilla de tabla quirúrgica."
                        ),
                        table_id=table.id,
                        slot_id=slot.id,
                        case_id=case.id,
                        patient_id=patient.id,
                        metadata={
                            "external_row_id": values.external_row_id,
                            "file_name": preview.file_name,
                            "preview_id": str(preview.id),
                        },
                    )
            counts_by_date[service_date] = (date_imported, date_skipped)

        for service_date, table in tables_by_date.items():
            date_imported, _ = counts_by_date.get(service_date, (0, 0))
            if date_imported:
                table.version += 1
                table.updated_at = now

        await transaction.flush()

        for service_date in sorted(grouped):
            table = tables_by_date[service_date]
            date_imported, date_skipped = counts_by_date.get(service_date, (0, 0))
            await record_event(
                transaction,
                event_type="import_committed",
                summary=(
                    "Coordinación confirmó la importación de la tabla quirúrgica "
                    f"del {service_date.isoformat()}."
                ),
                table_id=table.id,
                metadata={
                    "preview_id": str(preview.id),
                    "file_name": preview.file_name,
                    "imported_rows": date_imported,
                    "skipped_duplicate_rows": date_skipped,
                },
            )

        preview.committed_at = now
        primary_date = min(grouped)
        ordered_tables = [tables_by_date[key] for key in sorted(tables_by_date)]
        response = ImportTableCommitResponse(
            table=to_table_schema(tables_by_date[primary_date]),
            tables=[to_table_schema(table) for table in ordered_tables],
            imported_rows=imported,
            skipped_duplicate_rows=skipped,
            committed_at=now,
        )
        return 200, response

    return await run_idempotent(
        session,
        operation=f"commit_table_import:{request.preview_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def commit_candidates_import(
    session: AsyncSession,
    *,
    request: ImportCandidatesCommitRequest,
    idempotency_key: str,
) -> tuple[int, dict[str, Any]]:
    async def action(transaction: AsyncSession) -> tuple[int, Any]:
        from app.schemas.api import ImportCandidatePreviewRow

        preview = await _load_preview(
            transaction, request.preview_id, "prepared_candidates"
        )
        now = now_santiago()
        _ensure_preview_current(preview, now)

        rows = [
            ImportCandidatePreviewRow.model_validate(row)
            for row in preview.rows_json
        ]
        errors = [row for row in rows if row.status is ImportRowStatus.ERROR]
        if errors:
            first = errors[0]
            first_issue = first.issues[0] if first.issues else None
            raise ImportValidationError(
                "La importación contiene filas inválidas y no puede confirmarse.",
                details={
                    "preview_id": str(preview.id),
                    "error_rows": len(errors),
                    "first_issue": {
                        "row_number": first.row_number,
                        "field": first_issue.field if first_issue else None,
                        "code": (
                            first_issue.code.value if first_issue else "invalid_format"
                        ),
                    },
                },
            )

        valid_rows = [row for row in rows if row.status is ImportRowStatus.VALID]
        imported = 0
        skipped = 0
        candidates: list[CandidateORM] = []
        patients: dict[str, PatientORM] = {}

        for list_order, row in enumerate(valid_rows, start=1):
            values = _candidate_values(row.values)
            existing = await transaction.scalar(
                select(CandidateORM)
                .where(
                    CandidateORM.external_candidate_id
                    == values.external_candidate_id
                )
                .limit(1)
            )
            if existing is not None:
                patient = await transaction.get(PatientORM, existing.patient_id)
                if patient is not None and _candidate_matches(
                    existing, patient, values, list_order
                ):
                    skipped += 1
                    candidates.append(existing)
                    patients[patient.id] = patient
                    continue
                if patient is not None:
                    _apply_patient_values(patient, values.patient)
                    _apply_candidate_values(existing, values, list_order)
                    existing.version += 1
                    existing.updated_at = now
                    imported += 1
                    candidates.append(existing)
                    patients[patient.id] = patient
                    await record_event(
                        transaction,
                        event_type="candidate_reimported",
                        summary=(
                            f"Se actualizó el candidato {values.external_candidate_id} "
                            "desde la plantilla de pacientes preparados."
                        ),
                        patient_id=patient.id,
                        candidate_id=existing.id,
                        metadata={
                            "external_candidate_id": values.external_candidate_id,
                            "file_name": preview.file_name,
                            "preview_id": str(preview.id),
                        },
                    )
                    continue

            patient = _patient_from_values(values.patient)
            transaction.add(patient)
            await transaction.flush()
            candidate = CandidateORM(
                external_candidate_id=values.external_candidate_id,
                patient_id=patient.id,
                specialty=values.specialty,
                compatible_blocks=list(values.compatible_blocks),
                estimated_duration_minutes=values.estimated_duration_minutes,
                preparation_valid_until=values.preparation_valid_until,
                required_notice_margin_minutes=values.required_notice_margin_minutes,
                requires_bed=values.requires_bed,
                bed_type=values.bed_type,
                required_supplies=list(values.required_supplies),
                priority=values.priority,
                list_order=list_order,
                is_reserve=values.is_reserve,
                status=CandidateStatus.AVAILABLE.value,
            )
            transaction.add(candidate)
            await transaction.flush()
            imported += 1
            candidates.append(candidate)
            patients[patient.id] = patient
            await record_event(
                transaction,
                event_type="candidate_imported",
                summary=(
                    f"Se importó el candidato {values.external_candidate_id} desde "
                    "la plantilla de pacientes preparados."
                ),
                patient_id=patient.id,
                candidate_id=candidate.id,
                metadata={
                    "external_candidate_id": values.external_candidate_id,
                    "file_name": preview.file_name,
                    "preview_id": str(preview.id),
                },
            )

        await transaction.flush()
        preview.committed_at = now
        await record_event(
            transaction,
            event_type="candidates_import_committed",
            summary="Coordinación confirmó la importación de pacientes preparados.",
            metadata={
                "preview_id": str(preview.id),
                "file_name": preview.file_name,
                "imported_candidates": imported,
                "skipped_duplicate_candidates": skipped,
            },
        )
        response = ImportCandidatesCommitResponse(
            imported_candidates=imported,
            skipped_duplicate_candidates=skipped,
            candidates=[
                to_candidate_schema(candidate, patients[candidate.patient_id])
                for candidate in candidates
            ],
            committed_at=now,
        )
        return 200, response

    return await run_idempotent(
        session,
        operation=f"commit_candidates_import:{request.preview_id}",
        idempotency_key=idempotency_key,
        payload=request,
        action=action,
    )


async def _load_preview(
    session: AsyncSession,
    preview_id: UUID,
    template: str,
) -> ImportPreviewORM:
    preview = await session.get(ImportPreviewORM, str(preview_id))
    if preview is None or preview.template != template:
        raise NotFoundError(
            "No existe la vista previa solicitada.",
            details={"resource": "import_preview", "preview_id": str(preview_id)},
        )
    return preview


def _ensure_preview_current(preview: ImportPreviewORM, now: datetime) -> None:
    if ensure_santiago(preview.expires_at) <= now:
        raise ImportValidationError(
            "La vista previa expiró y debe volver a cargarse.",
            details={
                "preview_id": str(preview.id),
                "expires_at": ensure_santiago(preview.expires_at).isoformat(),
            },
        )


async def _resolve_import_tables(
    session: AsyncSession,
    *,
    request: ImportTableCommitRequest,
    grouped: dict[date, list[Any]],
) -> dict[date, SurgicalTableORM]:
    tables: dict[date, SurgicalTableORM] = {}
    if request.table_id is not None:
        table = await session.get(SurgicalTableORM, str(request.table_id))
        if table is None:
            raise _not_found("table", str(request.table_id))
        for service_date in grouped:
            if service_date != table.service_date:
                raise ImportValidationError(
                    "La tabla de destino no corresponde a todas las filas del archivo.",
                    details={
                        "table_id": table.id,
                        "table_service_date": table.service_date.isoformat(),
                        "row_service_date": service_date.isoformat(),
                    },
                )
        if request.expected_version is not None:
            _check_version(table, request.expected_version)
        tables[table.service_date] = table
        return tables

    existing = {
        table.service_date: table
        for table in (
            await session.scalars(
                select(SurgicalTableORM).where(
                    SurgicalTableORM.service_date.in_(list(grouped))
                )
            )
        ).all()
    }
    expected_versions = request.expected_versions_by_date or {}

    for service_date in sorted(grouped):
        table = existing.get(service_date)
        if table is not None:
            expected = expected_versions.get(service_date.isoformat())
            if expected is None:
                if not await _table_rows_are_duplicates(
                    session, table, grouped[service_date]
                ):
                    raise VersionConflictError(
                        "La versión enviada no coincide con la versión actual.",
                        details={
                            "expected_version": None,
                            "current_version": table.version,
                            "service_date": service_date.isoformat(),
                        },
                    )
            elif expected != table.version:
                raise VersionConflictError(
                    "La versión enviada no coincide con la versión actual.",
                    details={
                        "expected_version": expected,
                        "current_version": table.version,
                        "service_date": service_date.isoformat(),
                    },
                )
            tables[service_date] = table
            continue

        table = _build_import_table(service_date)
        session.add(table)
        await session.flush()
        tables[service_date] = table
        await record_event(
            session,
            event_type="table_created",
            summary=(
                "La importación creó la tabla quirúrgica del "
                f"{service_date.isoformat()}."
            ),
            table_id=table.id,
            actor_type="system",
            metadata={"mode": "daily", "service_date": service_date.isoformat()},
        )
    return tables


async def _slot_patient(
    session: AsyncSession,
    slot: SurgicalSlotORM,
) -> PatientORM | None:
    case = await session.scalar(
        select(SurgicalCaseORM)
        .where(
            SurgicalCaseORM.slot_id == slot.id,
            SurgicalCaseORM.is_active_assignment.is_(True),
        )
        .limit(1)
    )
    if case is None:
        return None
    return await session.get(PatientORM, case.patient_id)


async def _table_rows_are_duplicates(
    session: AsyncSession,
    table: SurgicalTableORM,
    rows: list[Any],
) -> bool:
    """Indica si todas las filas ya existen idénticas en la tabla.

    Permite que una reimportación sin cambios sea un no-op aunque el cliente no
    envíe ``expected_versions_by_date``. Si alguna fila cambiaría la tabla, la
    versión sigue siendo obligatoria.
    """
    for row in rows:
        values = _slot_values(row.values)
        existing_slot = await session.scalar(
            select(SurgicalSlotORM)
            .where(
                SurgicalSlotORM.table_id == table.id,
                SurgicalSlotORM.external_row_id == values.external_row_id,
            )
            .limit(1)
        )
        if existing_slot is None:
            return False
        patient = await _slot_patient(session, existing_slot)
        if patient is None or not _slot_matches(existing_slot, patient, values):
            return False
    return True


def _slot_from_values(values: _SlotValues, table_id: str) -> SurgicalSlotORM:
    return SurgicalSlotORM(
        table_id=table_id,
        external_row_id=values.external_row_id,
        service_date=values.service_date,
        operating_room=values.operating_room,
        block_code=values.block_code,
        start_time=values.start_time,
        scheduled_start_at=values.start_at,
        scheduled_end_at=values.end_at,
        duration_minutes=values.duration_minutes,
        specialty=values.specialty,
        procedure_name=values.procedure_name,
        preop_instructions=values.preop_instructions,
        requires_bed=values.requires_bed,
        bed_type=values.bed_type,
        bed_available=values.bed_available,
        required_supplies=list(values.required_supplies),
        supplies_available=values.supplies_available,
    )


def _apply_slot_values(slot: SurgicalSlotORM, values: _SlotValues) -> None:
    slot.external_row_id = values.external_row_id
    slot.service_date = values.service_date
    slot.operating_room = values.operating_room
    slot.block_code = values.block_code
    slot.start_time = values.start_time
    slot.scheduled_start_at = values.start_at
    slot.scheduled_end_at = values.end_at
    slot.duration_minutes = values.duration_minutes
    slot.specialty = values.specialty
    slot.procedure_name = values.procedure_name
    slot.preop_instructions = values.preop_instructions
    slot.requires_bed = values.requires_bed
    slot.bed_type = values.bed_type
    slot.bed_available = values.bed_available
    slot.required_supplies = list(values.required_supplies)
    slot.supplies_available = values.supplies_available


def _slot_matches(
    slot: SurgicalSlotORM,
    patient: PatientORM,
    values: _SlotValues,
) -> bool:
    return (
        slot.external_row_id == values.external_row_id
        and slot.service_date == values.service_date
        and slot.operating_room == values.operating_room
        and slot.block_code == values.block_code
        and slot.start_time == values.start_time
        and ensure_santiago(slot.scheduled_start_at) == values.start_at
        and ensure_santiago(slot.scheduled_end_at) == values.end_at
        and slot.duration_minutes == values.duration_minutes
        and slot.specialty == values.specialty
        and slot.procedure_name == values.procedure_name
        and slot.preop_instructions == values.preop_instructions
        and slot.requires_bed == values.requires_bed
        and (slot.bed_type or None) == values.bed_type
        and slot.bed_available == values.bed_available
        and list(slot.required_supplies) == values.required_supplies
        and slot.supplies_available == values.supplies_available
        and _patient_matches(patient, values.patient)
    )


def _slot_values(values: dict[str, Any]) -> _SlotValues:
    service_date = _row_date(values, "service_date")
    start_time = _row_text(values, "start_time")
    duration_minutes = _row_int(values, "duration_minutes")
    if duration_minutes < 1:
        raise ImportValidationError(
            "La duración debe ser mayor que cero.",
            details={"field": "duration_minutes", "value": duration_minutes},
        )
    start_at, end_at = compute_slot_window(
        service_date, start_time, duration_minutes
    )
    patient = _patient_values(values)
    return _SlotValues(
        external_row_id=_row_text(values, "external_row_id"),
        service_date=service_date,
        operating_room=_row_text(values, "operating_room"),
        block_code=_row_text(values, "block_code"),
        start_time=start_time,
        duration_minutes=duration_minutes,
        specialty=_row_text(values, "specialty"),
        procedure_name=_row_text(values, "procedure_name"),
        preop_instructions=_row_text(values, "preop_instructions"),
        requires_bed=_row_bool(values, "requires_bed"),
        bed_type=_row_optional_text(values, "bed_type"),
        bed_available=_row_bool(values, "bed_available"),
        required_supplies=_row_list(values, "required_supplies"),
        supplies_available=_row_bool(values, "supplies_available"),
        start_at=start_at,
        end_at=end_at,
        patient=patient,
    )


def _candidate_values(values: dict[str, Any]) -> _CandidateValues:
    return _CandidateValues(
        external_candidate_id=_row_text(values, "external_candidate_id"),
        patient=_patient_values(values),
        specialty=_row_text(values, "specialty"),
        compatible_blocks=_row_list(values, "compatible_blocks"),
        estimated_duration_minutes=_row_int(values, "estimated_duration_minutes"),
        preparation_valid_until=_row_datetime(values, "preparation_valid_until"),
        required_notice_margin_minutes=_row_int(
            values, "required_notice_margin_minutes"
        ),
        requires_bed=_row_bool(values, "requires_bed"),
        bed_type=_row_optional_text(values, "bed_type"),
        required_supplies=_row_list(values, "required_supplies"),
        priority=_row_int(values, "priority"),
        is_reserve=_row_bool(values, "is_reserve"),
    )


def _patient_values(values: dict[str, Any]) -> _PatientValues:
    phone = _row_text(values, "patient_phone_e164")
    if not is_valid_chilean_mobile(phone):
        raise ImportValidationError(
            "El teléfono debe usar el formato E.164 chileno +569########.",
            details={"field": "patient_phone_e164", "value": phone},
        )
    representative_name = _row_optional_text(values, "representative_name")
    representative_phone = _row_optional_text(
        values, "representative_phone_e164"
    )
    representative_relationship = _row_optional_text(
        values, "representative_relationship"
    )
    if representative_name is None or representative_phone is None:
        representative_name = None
        representative_phone = None
        representative_relationship = None
    elif not is_valid_chilean_mobile(representative_phone):
        raise ImportValidationError(
            "El teléfono del representante debe usar el formato E.164 chileno "
            "+569########.",
            details={
                "field": "representative_phone_e164",
                "value": representative_phone,
            },
        )

    return _PatientValues(
        full_name=_row_text(values, "patient_full_name"),
        phone_e164=phone,
        birth_date=_row_date(values, "patient_birth_date"),
        identity_code=_row_text(values, "patient_identity_code"),
        representative_full_name=representative_name,
        representative_phone_e164=representative_phone,
        representative_relationship=representative_relationship,
    )


def _candidate_matches(
    candidate: CandidateORM,
    patient: PatientORM,
    values: _CandidateValues,
    list_order: int,
) -> bool:
    return (
        candidate.external_candidate_id == values.external_candidate_id
        and candidate.specialty == values.specialty
        and list(candidate.compatible_blocks) == values.compatible_blocks
        and candidate.estimated_duration_minutes
        == values.estimated_duration_minutes
        and ensure_santiago(candidate.preparation_valid_until)
        == values.preparation_valid_until
        and candidate.required_notice_margin_minutes
        == values.required_notice_margin_minutes
        and candidate.requires_bed == values.requires_bed
        and (candidate.bed_type or None) == values.bed_type
        and list(candidate.required_supplies) == values.required_supplies
        and candidate.priority == values.priority
        and candidate.list_order == list_order
        and candidate.is_reserve == values.is_reserve
        and _patient_matches(patient, values.patient)
    )


def _apply_candidate_values(
    candidate: CandidateORM,
    values: _CandidateValues,
    list_order: int,
) -> None:
    candidate.external_candidate_id = values.external_candidate_id
    candidate.specialty = values.specialty
    candidate.compatible_blocks = list(values.compatible_blocks)
    candidate.estimated_duration_minutes = values.estimated_duration_minutes
    candidate.preparation_valid_until = values.preparation_valid_until
    candidate.required_notice_margin_minutes = (
        values.required_notice_margin_minutes
    )
    candidate.requires_bed = values.requires_bed
    candidate.bed_type = values.bed_type
    candidate.required_supplies = list(values.required_supplies)
    candidate.priority = values.priority
    candidate.list_order = list_order
    candidate.is_reserve = values.is_reserve


def _row_text(values: dict[str, Any], field: str) -> str:
    value = str(values.get(field, "")).strip()
    if not value:
        raise ImportValidationError(
            f"El campo {field} es obligatorio.",
            details={"field": field},
        )
    return value


def _row_optional_text(values: dict[str, Any], field: str) -> str | None:
    value = str(values.get(field, "")).strip()
    return value or None


def _row_date(values: dict[str, Any], field: str) -> date:
    try:
        return date.fromisoformat(str(values.get(field, "")).strip())
    except ValueError as error:
        raise ImportValidationError(
            f"El campo {field} no contiene una fecha válida.",
            details={"field": field, "value": values.get(field)},
        ) from error


def _row_int(values: dict[str, Any], field: str) -> int:
    try:
        return int(str(values.get(field, "")).strip())
    except ValueError as error:
        raise ImportValidationError(
            f"El campo {field} no contiene un entero válido.",
            details={"field": field, "value": values.get(field)},
        ) from error


def _row_bool(values: dict[str, Any], field: str) -> bool:
    value = str(values.get(field, "")).strip()
    if value == "true":
        return True
    if value == "false":
        return False
    raise ImportValidationError(
        f"El campo {field} debe ser true o false.",
        details={"field": field, "value": value},
    )


def _row_list(values: dict[str, Any], field: str) -> list[str]:
    return [
        item.strip()
        for item in str(values.get(field, "")).split("|")
        if item.strip()
    ]


def _row_datetime(values: dict[str, Any], field: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(str(values.get(field, "")).strip())
    except ValueError as error:
        raise ImportValidationError(
            f"El campo {field} no contiene un timestamp válido.",
            details={"field": field, "value": values.get(field)},
        ) from error
    if parsed.tzinfo is None:
        raise ImportValidationError(
            f"El campo {field} requiere zona horaria.",
            details={"field": field, "value": values.get(field)},
        )
    return parsed.astimezone(SANTIAGO_TZ)
