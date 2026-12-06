"""Consultas agregadas y de solo lectura para tableros, listados y detalle."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.time import ensure_santiago, now_santiago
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
from app.domain.eligibility import (
    CandidateEligibilityInput,
    SlotEligibilityInput,
    SlotRequirementsInput,
    evaluate_candidates_for_slot,
)
from app.schemas.api import (
    AlertInboxSummary,
    AlertsListResponse,
    AttemptListResponse,
    CandidateEligibilityItem,
    DashboardDailyResponse,
    DashboardDaySummary,
    DashboardSummary,
    DashboardWeeklyResponse,
    DecisionListResponse,
    EventsListResponse,
    SlotCandidatesResponse,
    SlotOffersApproval,
    SlotOffersResponse,
)
from app.schemas.common import (
    AlertSeverity,
    AlertStatus,
    AttemptTechnicalStatus,
    CandidateStatus,
    DecisionType,
    SlotStatus,
)
from app.schemas.entities import SurgicalCase
from app.services.mappers import (
    to_alert_schema,
    to_attempt_schema,
    to_case_schema,
    to_dashboard_alert_item,
    to_dashboard_slot_item,
    to_decision_schema,
    to_event_schema,
    to_offer_schema,
    to_patient_summary,
    to_slot_detail_schema,
    to_table_schema,
)

ALERT_REVIEW_STATUSES = {AlertStatus.OPEN.value, AlertStatus.IN_REVIEW.value}
ACTIVE_OFFER_STATUSES = {
    "probe_pending",
    "probe_in_progress",
    "probe_available",
    "approved_queued_backup",
    "citation_in_progress",
    "citation_confirmed",
}
OPEN_OFFER_STATUSES = ACTIVE_OFFER_STATUSES - {"citation_confirmed"}
CLOSED_OFFER_STATUSES = {
    "probe_declined",
    "probe_no_contact",
    "citation_declined",
    "citation_expired",
    "closed_obsolete",
}
PENDING_ATTEMPT_STATUSES = {AttemptTechnicalStatus.SCHEDULED.value}


def _not_found(resource: str, identifier: str) -> NotFoundError:
    return NotFoundError(
        "No existe el recurso solicitado.",
        details={"resource": resource, f"{resource}_id": identifier},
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


def _latest(values: list[datetime], fallback: datetime) -> datetime:
    aware = [ensure_santiago(value) for value in values if value is not None]
    return max(aware) if aware else fallback


def _build_summary(
    slots: list[SurgicalSlotORM],
    alerts: list[AlertORM],
    pending_attempts: int,
) -> DashboardSummary:
    statuses = [SlotStatus(slot.status) for slot in slots]
    return DashboardSummary(
        total_slots=len(slots),
        confirmed=statuses.count(SlotStatus.CONFIRMED),
        at_risk=statuses.count(SlotStatus.AT_RISK),
        unconfirmed=statuses.count(SlotStatus.SCHEDULED),
        reassigned=statuses.count(SlotStatus.REASSIGNED),
        completed=statuses.count(SlotStatus.COMPLETED),
        suspended=statuses.count(SlotStatus.SUSPENDED),
        open_alerts=len(alerts),
        pending_attempts=pending_attempts,
    )


async def _offer_flags(
    session: AsyncSession,
    slot_ids: list[str],
) -> tuple[dict[str, bool], dict[str, bool]]:
    approvals: dict[str, bool] = {slot_id: False for slot_id in slot_ids}
    open_offers: dict[str, bool] = {slot_id: False for slot_id in slot_ids}
    if not slot_ids:
        return approvals, open_offers

    offers = (
        await session.scalars(
            select(ReplacementOfferORM).where(
                ReplacementOfferORM.slot_id.in_(set(slot_ids))
            )
        )
    ).all()
    for offer in offers:
        if offer.status in OPEN_OFFER_STATUSES:
            open_offers[offer.slot_id] = True
        if (
            offer.approval_batch_id is not None
            and offer.status not in CLOSED_OFFER_STATUSES
        ):
            approvals[offer.slot_id] = True
    return approvals, open_offers


async def _next_attempts(
    session: AsyncSession,
    slot_ids: list[str],
) -> tuple[dict[str, datetime], dict[str, int]]:
    next_by_slot: dict[str, datetime] = {}
    pending_by_slot: dict[str, int] = {slot_id: 0 for slot_id in slot_ids}
    if not slot_ids:
        return next_by_slot, pending_by_slot

    attempts = (
        await session.scalars(
            select(ContactAttemptORM).where(
                ContactAttemptORM.slot_id.in_(set(slot_ids)),
                ContactAttemptORM.technical_status.in_(PENDING_ATTEMPT_STATUSES),
            )
        )
    ).all()
    for attempt in attempts:
        pending_by_slot[attempt.slot_id] = pending_by_slot.get(attempt.slot_id, 0) + 1
        candidate_time = attempt.next_retry_at or attempt.scheduled_for
        candidate_time = ensure_santiago(candidate_time)
        current = next_by_slot.get(attempt.slot_id)
        if current is None or candidate_time < current:
            next_by_slot[attempt.slot_id] = candidate_time
    return next_by_slot, pending_by_slot


async def _alerts_for_slots(
    session: AsyncSession,
    slot_ids: list[str],
) -> list[AlertORM]:
    if not slot_ids:
        return []
    alerts = (
        await session.scalars(
            select(AlertORM).where(
                AlertORM.slot_id.in_(set(slot_ids)),
                AlertORM.status.in_(ALERT_REVIEW_STATUSES),
            )
        )
    ).all()
    severity_order = {
        AlertSeverity.CRITICAL.value: 0,
        AlertSeverity.HIGH.value: 1,
        AlertSeverity.MEDIUM.value: 2,
    }
    return sorted(
        alerts,
        key=lambda alert: (
            severity_order.get(alert.severity, 99),
            ensure_santiago(alert.created_at),
        ),
    )


async def get_daily_dashboard(
    session: AsyncSession,
    service_date: date,
) -> DashboardDailyResponse:
    polled_at = now_santiago()
    tables = list(
        (
            await session.scalars(
                select(SurgicalTableORM)
                .where(SurgicalTableORM.service_date == service_date)
                .order_by(SurgicalTableORM.created_at)
            )
        ).all()
    )
    slots = list(
        (
            await session.scalars(
                select(SurgicalSlotORM)
                .where(SurgicalSlotORM.service_date == service_date)
                .order_by(
                    SurgicalSlotORM.operating_room,
                    SurgicalSlotORM.scheduled_start_at,
                )
            )
        ).all()
    )
    slot_ids = [slot.id for slot in slots]
    cases = list(
        (
            await session.scalars(
                select(SurgicalCaseORM).where(
                    SurgicalCaseORM.slot_id.in_(set(slot_ids))
                )
            )
        ).all()
    ) if slot_ids else []
    cases_by_id = {case.id: case for case in cases}
    patients = await _load_patients(
        session, [case.patient_id for case in cases]
    )

    alerts = await _alerts_for_slots(session, slot_ids)
    alert_counts: dict[str, int] = {slot_id: 0 for slot_id in slot_ids}
    for alert in alerts:
        alert_counts[alert.slot_id] = alert_counts.get(alert.slot_id, 0) + 1

    next_attempts, pending_by_slot = await _next_attempts(session, slot_ids)
    approvals, open_offers = await _offer_flags(session, slot_ids)

    items = []
    for slot in slots:
        case = (
            cases_by_id.get(slot.active_case_id)
            if slot.active_case_id is not None
            else None
        )
        if case is None and slot.original_case_id is not None:
            case = cases_by_id.get(slot.original_case_id)
        patient = patients.get(case.patient_id) if case is not None else None
        if patient is None:
            continue
        items.append(
            to_dashboard_slot_item(
                slot=slot,
                patient=patient,
                case=cases_by_id.get(slot.active_case_id)
                if slot.active_case_id is not None
                else None,
                alert_count=alert_counts.get(slot.id, 0),
                next_attempt_at=next_attempts.get(slot.id),
                has_active_approval=approvals.get(slot.id, False),
                has_open_offers=open_offers.get(slot.id, False),
            )
        )

    summary = _build_summary(
        slots, alerts, sum(pending_by_slot.values())
    )
    version = max(
        [1]
        + [table.version for table in tables]
        + [slot.version for slot in slots]
        + [alert.version for alert in alerts]
    )
    updated_at = _latest(
        [table.updated_at for table in tables]
        + [slot.updated_at for slot in slots]
        + [alert.updated_at for alert in alerts],
        polled_at,
    )
    return DashboardDailyResponse(
        date=service_date,
        version=version,
        polled_at=polled_at,
        updated_at=updated_at,
        summary=summary,
        tables=[to_table_schema(table) for table in tables],
        slots=items,
        alerts=[to_dashboard_alert_item(alert) for alert in alerts],
    )


async def get_weekly_dashboard(
    session: AsyncSession,
    start_date: date,
) -> DashboardWeeklyResponse:
    end_date = start_date + timedelta(days=6)
    polled_at = now_santiago()
    tables = list(
        (
            await session.scalars(
                select(SurgicalTableORM)
                .where(
                    SurgicalTableORM.service_date >= start_date,
                    SurgicalTableORM.service_date <= end_date,
                )
                .order_by(SurgicalTableORM.service_date)
            )
        ).all()
    )
    slots = list(
        (
            await session.scalars(
                select(SurgicalSlotORM)
                .where(
                    SurgicalSlotORM.service_date >= start_date,
                    SurgicalSlotORM.service_date <= end_date,
                )
                .order_by(
                    SurgicalSlotORM.service_date,
                    SurgicalSlotORM.operating_room,
                    SurgicalSlotORM.scheduled_start_at,
                )
            )
        ).all()
    )
    slot_ids = [slot.id for slot in slots]
    alerts = await _alerts_for_slots(session, slot_ids)
    _, pending_by_slot = await _next_attempts(session, slot_ids)

    days = []
    for offset in range(7):
        day = start_date + timedelta(days=offset)
        day_slots = [slot for slot in slots if slot.service_date == day]
        day_slot_ids = {slot.id for slot in day_slots}
        day_alerts = [alert for alert in alerts if alert.slot_id in day_slot_ids]
        day_pending = sum(
            pending_by_slot.get(slot.id, 0) for slot in day_slots
        )
        days.append(
            DashboardDaySummary(
                date=day,
                summary=_build_summary(day_slots, day_alerts, day_pending),
            )
        )

    # El resumen semanal se calcula sobre el conjunto completo.
    summary = _build_summary(
        slots, alerts, sum(pending_by_slot.values())
    )
    version = max(
        [1]
        + [table.version for table in tables]
        + [slot.version for slot in slots]
        + [alert.version for alert in alerts]
    )
    updated_at = _latest(
        [table.updated_at for table in tables]
        + [slot.updated_at for slot in slots]
        + [alert.updated_at for alert in alerts],
        polled_at,
    )
    return DashboardWeeklyResponse(
        start_date=start_date,
        end_date=end_date,
        version=version,
        polled_at=polled_at,
        updated_at=updated_at,
        summary=summary,
        days=days,
        tables=[to_table_schema(table) for table in tables],
        alerts=[to_dashboard_alert_item(alert) for alert in alerts],
    )


async def get_slot_detail(session: AsyncSession, slot_id: UUID) -> object:
    slot = await session.get(SurgicalSlotORM, str(slot_id))
    if slot is None:
        raise _not_found("slot", str(slot_id))
    cases = list(
        (
            await session.scalars(
                select(SurgicalCaseORM)
                .where(SurgicalCaseORM.slot_id == slot.id)
                .order_by(SurgicalCaseORM.created_at)
            )
        ).all()
    )
    patients = await _load_patients(session, [case.patient_id for case in cases])
    approvals, open_offers = await _offer_flags(session, [slot.id])
    return to_slot_detail_schema(
        slot,
        cases=cases,
        patients=patients,
        polled_at=now_santiago(),
        has_active_approval=approvals.get(slot.id, False),
        has_open_offers=open_offers.get(slot.id, False),
    )


async def get_case(session: AsyncSession, case_id: UUID) -> SurgicalCase:
    case = await session.get(SurgicalCaseORM, str(case_id))
    if case is None:
        raise _not_found("case", str(case_id))
    patient = await session.get(PatientORM, case.patient_id)
    if patient is None:
        raise _not_found("patient", case.patient_id)
    slot = await session.get(SurgicalSlotORM, case.slot_id)
    if slot is None:
        raise _not_found("slot", case.slot_id)
    approvals, _ = await _offer_flags(session, [slot.id])
    return to_case_schema(
        case,
        patient,
        slot,
        has_active_approval=approvals.get(slot.id, False),
    )


async def list_slot_candidates(
    session: AsyncSession,
    slot_id: UUID,
) -> SlotCandidatesResponse:
    slot = await session.get(SurgicalSlotORM, str(slot_id))
    if slot is None:
        raise _not_found("slot", str(slot_id))

    candidates = list(
        (
            await session.scalars(
                select(CandidateORM).order_by(
                    CandidateORM.priority, CandidateORM.list_order
                )
            )
        ).all()
    )
    patients = await _load_patients(
        session, [candidate.patient_id for candidate in candidates]
    )

    slot_input = SlotEligibilityInput(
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
    candidate_inputs = [
        CandidateEligibilityInput(
            id=UUID(candidate.id),
            specialty=candidate.specialty,
            compatible_blocks=list(candidate.compatible_blocks),
            estimated_duration_minutes=candidate.estimated_duration_minutes,
            preparation_valid_until=ensure_santiago(
                candidate.preparation_valid_until
            ),
            required_notice_margin_minutes=(
                candidate.required_notice_margin_minutes
            ),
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
        for candidate in candidates
    ]
    evaluation = evaluate_candidates_for_slot(
        slot_input,
        candidate_inputs,
        now_santiago(),
    )
    candidates_by_id = {candidate.id: candidate for candidate in candidates}

    def build_item(result: object) -> CandidateEligibilityItem:
        candidate_input = result.candidate
        candidate = candidates_by_id[str(candidate_input.id)]
        patient = patients[candidate.patient_id]
        return CandidateEligibilityItem(
            candidate_id=candidate.id,
            patient=to_patient_summary(patient),
            specialty=candidate.specialty,
            compatible_blocks=list(candidate.compatible_blocks),
            estimated_duration_minutes=candidate.estimated_duration_minutes,
            preparation_valid_until=ensure_santiago(
                candidate.preparation_valid_until
            ),
            required_notice_margin_minutes=(
                candidate.required_notice_margin_minutes
            ),
            requires_bed=candidate.requires_bed,
            bed_type=candidate.bed_type,
            required_supplies=list(candidate.required_supplies),
            priority=candidate.priority,
            list_order=candidate.list_order,
            is_reserve=candidate.is_reserve,
            status=CandidateStatus(candidate.status),
            active_commitment_slot_id=candidate.active_commitment_slot_id,
            version=candidate.version,
            discard_reasons=list(result.discard_reasons),
        )

    updated_at = _latest(
        [slot.updated_at]
        + [candidate.updated_at for candidate in candidates],
        now_santiago(),
    )
    return SlotCandidatesResponse(
        slot_id=slot.id,
        slot_version=slot.version,
        polled_at=now_santiago(),
        updated_at=updated_at,
        eligible=[build_item(result) for result in evaluation.eligible],
        reserves=[build_item(result) for result in evaluation.reserves],
        discarded=[build_item(result) for result in evaluation.discarded],
    )


async def list_slot_offers(
    session: AsyncSession,
    slot_id: UUID,
) -> SlotOffersResponse:
    slot = await session.get(SurgicalSlotORM, str(slot_id))
    if slot is None:
        raise _not_found("slot", str(slot_id))

    offers = list(
        (
            await session.scalars(
                select(ReplacementOfferORM)
                .where(ReplacementOfferORM.slot_id == slot.id)
                .order_by(
                    ReplacementOfferORM.rank_order,
                    ReplacementOfferORM.created_at,
                )
            )
        ).all()
    )
    candidates = {
        candidate.id: candidate
        for candidate in (
            await session.scalars(
                select(CandidateORM).where(
                    CandidateORM.id.in_(
                        {offer.candidate_id for offer in offers}
                    )
                )
            )
        ).all()
    } if offers else {}
    patients = await _load_patients(
        session, [candidate.patient_id for candidate in candidates.values()]
    )
    offer_schemas = [
        to_offer_schema(
            offer,
            candidates[offer.candidate_id],
            patients[candidates[offer.candidate_id].patient_id],
        )
        for offer in offers
    ]

    approval = None
    batches: dict[str, list[ReplacementOfferORM]] = {}
    for offer in offers:
        if offer.approval_batch_id is not None:
            batches.setdefault(offer.approval_batch_id, []).append(offer)
    if batches:
        batch_id, batch_offers = max(
            batches.items(),
            key=lambda item: _latest(
                [
                    offer.approved_at
                    for offer in item[1]
                    if offer.approved_at is not None
                ],
                now_santiago(),
            ),
        )
        ordered = sorted(
            batch_offers,
            key=lambda offer: (
                offer.rank_order if offer.rank_order is not None else 99,
                offer.created_at,
            ),
        )
        primary = ordered[0]
        active_citation = next(
            (
                offer
                for offer in ordered
                if offer.status == "citation_in_progress"
            ),
            None,
        )
        deadline_source = active_citation
        if deadline_source is None or deadline_source.citation_deadline_at is None:
            with_deadline = [
                offer for offer in ordered if offer.citation_deadline_at is not None
            ]
            deadline_source = (
                max(
                    with_deadline,
                    key=lambda offer: ensure_santiago(offer.updated_at),
                )
                if with_deadline
                else None
            )
        approval = SlotOffersApproval(
            approval_batch_id=batch_id,
            approved_at=ensure_santiago(primary.approved_at)
            if primary.approved_at is not None
            else now_santiago(),
            approved_by=primary.approved_by or "Coordinación de pabellones",
            primary_offer_id=primary.id,
            backup_offer_ids=[offer.id for offer in ordered[1:]],
            citation_deadline_at=(
                ensure_santiago(deadline_source.citation_deadline_at)
                if deadline_source is not None
                and deadline_source.citation_deadline_at is not None
                else None
            ),
        )

    return SlotOffersResponse(
        slot_id=slot.id,
        slot_version=slot.version,
        polled_at=now_santiago(),
        updated_at=_latest(
            [slot.updated_at] + [offer.updated_at for offer in offers],
            now_santiago(),
        ),
        approval=approval,
        offers=offer_schemas,
    )


async def list_attempts(
    session: AsyncSession,
    *,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    case_id: UUID | None = None,
    offer_id: UUID | None = None,
    technical_status: AttemptTechnicalStatus | None = None,
    purpose: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AttemptListResponse:
    conditions = []
    if table_id is not None:
        conditions.append(SurgicalSlotORM.table_id == str(table_id))
    if slot_id is not None:
        conditions.append(ContactAttemptORM.slot_id == str(slot_id))
    if case_id is not None:
        conditions.append(ContactAttemptORM.case_id == str(case_id))
    if offer_id is not None:
        conditions.append(ContactAttemptORM.offer_id == str(offer_id))
    if technical_status is not None:
        conditions.append(
            ContactAttemptORM.technical_status == technical_status.value
        )
    if purpose is not None:
        conditions.append(ContactAttemptORM.purpose == purpose)

    base = select(ContactAttemptORM).join(
        SurgicalSlotORM, ContactAttemptORM.slot_id == SurgicalSlotORM.id
    )
    count_base = (
        select(func.count())
        .select_from(ContactAttemptORM)
        .join(SurgicalSlotORM, ContactAttemptORM.slot_id == SurgicalSlotORM.id)
    )
    attempts = list(
        (
            await session.scalars(
                base.where(*conditions)
                .order_by(
                    ContactAttemptORM.created_at.desc(),
                    ContactAttemptORM.attempt_number.desc(),
                )
                .limit(limit)
                .offset(offset)
            )
        ).all()
    )
    total = await session.scalar(count_base.where(*conditions))
    polled_at = now_santiago()
    return AttemptListResponse(
        items=[to_attempt_schema(attempt) for attempt in attempts],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=polled_at,
        updated_at=_latest(
            [attempt.updated_at for attempt in attempts], polled_at
        ),
    )


async def get_attempt(session: AsyncSession, attempt_id: UUID) -> object:
    attempt = await session.get(ContactAttemptORM, str(attempt_id))
    if attempt is None:
        raise _not_found("attempt", str(attempt_id))
    return to_attempt_schema(attempt)


async def list_alerts(
    session: AsyncSession,
    *,
    status: AlertStatus | None = None,
    severity: AlertSeverity | None = None,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AlertsListResponse:
    conditions = []
    if status is not None:
        conditions.append(AlertORM.status == status.value)
    if severity is not None:
        conditions.append(AlertORM.severity == severity.value)
    if table_id is not None:
        conditions.append(SurgicalSlotORM.table_id == str(table_id))
    if slot_id is not None:
        conditions.append(AlertORM.slot_id == str(slot_id))

    base = select(AlertORM).join(
        SurgicalSlotORM, AlertORM.slot_id == SurgicalSlotORM.id
    )
    count_base = (
        select(func.count())
        .select_from(AlertORM)
        .join(SurgicalSlotORM, AlertORM.slot_id == SurgicalSlotORM.id)
    )
    severity_rank = case(
        (AlertORM.severity == AlertSeverity.CRITICAL.value, 0),
        (AlertORM.severity == AlertSeverity.HIGH.value, 1),
        else_=2,
    )
    alerts = list(
        (
            await session.scalars(
                base.where(*conditions)
                .order_by(severity_rank, AlertORM.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
    )
    total = await session.scalar(count_base.where(*conditions))

    status_counts = {
        value: count
        for value, count in (
            await session.execute(
                select(AlertORM.status, func.count()).group_by(AlertORM.status)
            )
        ).all()
    }
    critical = await session.scalar(
        select(func.count())
        .select_from(AlertORM)
        .where(AlertORM.severity == AlertSeverity.CRITICAL.value)
    )
    polled_at = now_santiago()
    all_updated = await session.scalar(select(func.max(AlertORM.updated_at)))
    return AlertsListResponse(
        items=[to_alert_schema(alert) for alert in alerts],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=polled_at,
        updated_at=(
            ensure_santiago(all_updated) if all_updated is not None else polled_at
        ),
        summary=AlertInboxSummary(
            open=status_counts.get(AlertStatus.OPEN.value, 0),
            in_review=status_counts.get(AlertStatus.IN_REVIEW.value, 0),
            resolved=status_counts.get(AlertStatus.RESOLVED.value, 0),
            dismissed=status_counts.get(AlertStatus.DISMISSED.value, 0),
            critical=critical or 0,
        ),
    )


async def get_alert(session: AsyncSession, alert_id: UUID) -> object:
    alert = await session.get(AlertORM, str(alert_id))
    if alert is None:
        raise _not_found("alert", str(alert_id))
    return to_alert_schema(alert)


async def list_decisions(
    session: AsyncSession,
    *,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    case_id: UUID | None = None,
    decision_type: DecisionType | None = None,
    limit: int = 50,
    offset: int = 0,
) -> DecisionListResponse:
    conditions = []
    if table_id is not None:
        conditions.append(DecisionORM.table_id == str(table_id))
    if slot_id is not None:
        conditions.append(DecisionORM.slot_id == str(slot_id))
    if case_id is not None:
        conditions.append(DecisionORM.case_id == str(case_id))
    if decision_type is not None:
        conditions.append(DecisionORM.decision_type == decision_type.value)

    total = await session.scalar(
        select(func.count()).select_from(DecisionORM).where(*conditions)
    )
    decisions = list(
        (
            await session.scalars(
                select(DecisionORM)
                .where(*conditions)
                .order_by(DecisionORM.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
    )
    return DecisionListResponse(
        items=[to_decision_schema(decision) for decision in decisions],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=now_santiago(),
    )


async def list_events(
    session: AsyncSession,
    *,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    patient_id: UUID | None = None,
    case_id: UUID | None = None,
    event_type: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> EventsListResponse:
    conditions = []
    if table_id is not None:
        conditions.append(EventORM.table_id == str(table_id))
    if slot_id is not None:
        conditions.append(EventORM.slot_id == str(slot_id))
    if patient_id is not None:
        conditions.append(EventORM.patient_id == str(patient_id))
    if case_id is not None:
        conditions.append(EventORM.case_id == str(case_id))
    if event_type is not None:
        conditions.append(EventORM.event_type == event_type)

    total = await session.scalar(
        select(func.count()).select_from(EventORM).where(*conditions)
    )
    events = list(
        (
            await session.scalars(
                select(EventORM)
                .where(*conditions)
                .order_by(EventORM.occurred_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
    )
    return EventsListResponse(
        items=[to_event_schema(event) for event in events],
        total=total or 0,
        limit=limit,
        offset=offset,
        polled_at=now_santiago(),
    )
