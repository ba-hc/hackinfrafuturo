"""Consultas GET estrictamente de solo lectura."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import SessionDep
from app.schemas.api import (
    AlertsListResponse,
    AttemptListResponse,
    DecisionListResponse,
    EventsListResponse,
    SlotCandidatesResponse,
    SlotOffersResponse,
)
from app.schemas.common import (
    AlertSeverity,
    AlertStatus,
    AttemptTechnicalStatus,
    ContactPurpose,
    DecisionType,
)
from app.schemas.entities import Alert, ContactAttempt, SurgicalCase, SurgicalSlotDetail
from app.services import dashboard_service

router = APIRouter(tags=["queries"])


@router.get("/slots/{slot_id}", response_model=SurgicalSlotDetail)
async def get_slot(session: SessionDep, slot_id: UUID) -> SurgicalSlotDetail:
    return await dashboard_service.get_slot_detail(session, slot_id)


@router.get("/slots/{slot_id}/candidates", response_model=SlotCandidatesResponse)
async def list_slot_candidates(
    session: SessionDep,
    slot_id: UUID,
) -> SlotCandidatesResponse:
    return await dashboard_service.list_slot_candidates(session, slot_id)


@router.get("/slots/{slot_id}/offers", response_model=SlotOffersResponse)
async def list_slot_offers(
    session: SessionDep,
    slot_id: UUID,
) -> SlotOffersResponse:
    return await dashboard_service.list_slot_offers(session, slot_id)


@router.get("/cases/{case_id}", response_model=SurgicalCase)
async def get_case(session: SessionDep, case_id: UUID) -> SurgicalCase:
    return await dashboard_service.get_case(session, case_id)


@router.get("/attempts", response_model=AttemptListResponse)
async def list_attempts(
    session: SessionDep,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    case_id: UUID | None = None,
    offer_id: UUID | None = None,
    technical_status: AttemptTechnicalStatus | None = None,
    purpose: ContactPurpose | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AttemptListResponse:
    return await dashboard_service.list_attempts(
        session,
        table_id=table_id,
        slot_id=slot_id,
        case_id=case_id,
        offer_id=offer_id,
        technical_status=technical_status,
        purpose=purpose.value if purpose is not None else None,
        limit=limit,
        offset=offset,
    )


@router.get("/attempts/{attempt_id}", response_model=ContactAttempt)
async def get_attempt(session: SessionDep, attempt_id: UUID) -> ContactAttempt:
    return await dashboard_service.get_attempt(session, attempt_id)


@router.get("/alerts", response_model=AlertsListResponse)
async def list_alerts(
    session: SessionDep,
    status: AlertStatus | None = None,
    severity: AlertSeverity | None = None,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AlertsListResponse:
    return await dashboard_service.list_alerts(
        session,
        status=status,
        severity=severity,
        table_id=table_id,
        slot_id=slot_id,
        limit=limit,
        offset=offset,
    )


@router.get("/alerts/{alert_id}", response_model=Alert)
async def get_alert(session: SessionDep, alert_id: UUID) -> Alert:
    return await dashboard_service.get_alert(session, alert_id)


@router.get("/decisions", response_model=DecisionListResponse)
async def list_decisions(
    session: SessionDep,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    case_id: UUID | None = None,
    decision_type: DecisionType | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DecisionListResponse:
    return await dashboard_service.list_decisions(
        session,
        table_id=table_id,
        slot_id=slot_id,
        case_id=case_id,
        decision_type=decision_type,
        limit=limit,
        offset=offset,
    )


@router.get("/events", response_model=EventsListResponse)
async def list_events(
    session: SessionDep,
    table_id: UUID | None = None,
    slot_id: UUID | None = None,
    patient_id: UUID | None = None,
    case_id: UUID | None = None,
    event_type: Annotated[
        str | None, Query(pattern=r"^[a-z][a-z0-9_]*$")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EventsListResponse:
    return await dashboard_service.list_events(
        session,
        table_id=table_id,
        slot_id=slot_id,
        patient_id=patient_id,
        case_id=case_id,
        event_type=event_type,
        limit=limit,
        offset=offset,
    )
