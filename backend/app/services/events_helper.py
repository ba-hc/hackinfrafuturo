"""Registro de eventos de auditoría dentro de una transacción activa."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import now_santiago
from app.db.models import EventORM
from app.schemas.common import ActorType


async def record_event(
    session: AsyncSession,
    *,
    event_type: str,
    summary: str,
    actor_type: ActorType | str = ActorType.HUMAN,
    table_id: str | None = None,
    slot_id: str | None = None,
    case_id: str | None = None,
    patient_id: str | None = None,
    candidate_id: str | None = None,
    attempt_id: str | None = None,
    offer_id: str | None = None,
    alert_id: str | None = None,
    decision_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    occurred_at: datetime | None = None,
) -> EventORM:
    """Crea un ``EventORM`` y lo deja visible dentro de la transacción actual."""
    event = EventORM(
        table_id=table_id,
        slot_id=slot_id,
        case_id=case_id,
        patient_id=patient_id,
        candidate_id=candidate_id,
        attempt_id=attempt_id,
        offer_id=offer_id,
        alert_id=alert_id,
        decision_id=decision_id,
        event_type=event_type,
        actor_type=actor_type.value if isinstance(actor_type, ActorType) else actor_type,
        summary=summary,
        metadata_=metadata or {},
        occurred_at=occurred_at or now_santiago(),
    )
    session.add(event)
    await session.flush()
    return event
