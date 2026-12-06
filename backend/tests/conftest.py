from collections.abc import AsyncIterator
from datetime import date, timedelta
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.time import compute_slot_window, now_santiago
from app.db.engine import create_session_factory, create_sqlite_engine, init_db
from app.db.models import PatientORM, SurgicalSlotORM, SurgicalTableORM

BACKEND_DIR = Path(__file__).resolve().parents[1]
FIXTURES_DIR = BACKEND_DIR / "fixtures" / "json"


@pytest.fixture
async def sqlite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    database_url = f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    engine = create_sqlite_engine(database_url)
    await init_db(engine)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
async def session(sqlite_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    session_factory = create_session_factory(sqlite_engine)
    async with session_factory() as db_session:
        yield db_session


@pytest.fixture
async def slot_context(
    session: AsyncSession,
) -> tuple[SurgicalSlotORM, PatientORM, SurgicalTableORM]:
    now = now_santiago()
    table = SurgicalTableORM(
        service_date=date(2026, 12, 7),
        title="Tabla de prueba",
        script_guidance="Guion sintético de prueba.",
        window_start_at=now,
        cutoff_at=now + timedelta(hours=4),
        interval_minutes=10,
        max_attempts=4,
        citation_timeout_minutes=15,
    )
    session.add(table)
    await session.flush()

    patient = PatientORM(
        full_name="Paciente Sintético de Prueba",
        phone_e164="+56900000101",
        birth_date=date(1985, 4, 12),
        identity_code="FICT-000101",
    )
    session.add(patient)
    await session.flush()

    scheduled_start_at, scheduled_end_at = compute_slot_window(
        table.service_date, "08:30", 90
    )
    slot = SurgicalSlotORM(
        table_id=table.id,
        service_date=table.service_date,
        operating_room="Pabellón 3",
        block_code="PAB-3-M",
        start_time="08:30",
        scheduled_start_at=scheduled_start_at,
        scheduled_end_at=scheduled_end_at,
        duration_minutes=90,
        specialty="traumatology",
        procedure_name="Artroscopía de rodilla",
        preop_instructions="Presentarse en ayunas.",
    )
    session.add(slot)
    await session.flush()
    await session.commit()
    return slot, patient, table
