"""Pruebas de integración de la Unidad 3: API FastAPI sobre SQLite real."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest

from app import schemas
from app.core.config import Settings
from app.core.time import compute_slot_window, now_santiago
from app.db.models import (
    AlertORM,
    ContactAttemptORM,
    PatientORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parents[2]
CSV_FIXTURES = BACKEND_DIR / "fixtures" / "csv"

SERVICE_DATE = "2026-12-07"
SLOT_PATIENT = {
    "full_name": "María Fernanda Rojas Contreras",
    "phone_e164": "+56900000101",
    "birth_date": "1985-04-12",
    "identity_code": "FICT-000101",
    "authorized_representative": None,
}


def new_key() -> str:
    return str(uuid4())


def idempotency_headers(key: str | None = None) -> dict[str, str]:
    return {"Idempotency-Key": key or new_key()}


def table_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "title": "Tabla quirúrgica de prueba",
        "service_date": SERVICE_DATE,
        "mode": "daily",
        "script_guidance": "Confirmar identidad y leer las indicaciones del guion.",
        "retry_policy": {
            "window_start_at": f"{SERVICE_DATE}T07:00:00-03:00",
            "cutoff_at": f"{SERVICE_DATE}T11:30:00-03:00",
            "interval_minutes": 10,
            "max_attempts": 4,
            "citation_timeout_minutes": 15,
            "auto_probe_on_at_risk": True,
        },
    }
    payload.update(overrides)
    return payload


def slot_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "external_row_id": "EXT-T-001",
        "service_date": SERVICE_DATE,
        "operating_room": "Pabellón 3",
        "block_code": "PAB-3-M",
        "start_time": "08:30",
        "duration_minutes": 90,
        "specialty": "traumatology",
        "procedure_name": "Artroscopía de rodilla",
        "preop_instructions": "Presentarse en ayunas desde las 00:00.",
        "patient": dict(SLOT_PATIENT),
        "requirements": {
            "requires_bed": False,
            "bed_type": None,
            "bed_available": True,
            "required_supplies": ["suturas", "artroscopio"],
            "supplies_available": True,
        },
    }
    payload.update(overrides)
    return payload


@pytest.fixture
async def client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'unit3.db'}",
    )
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://127.0.0.1:8000",
        ) as http_client:
            yield http_client


async def create_table(
    client: httpx.AsyncClient,
    *,
    key: str | None = None,
    payload: dict[str, object] | None = None,
) -> dict:
    response = await client.post(
        "/api/v1/tables",
        json=payload or table_payload(),
        headers=idempotency_headers(key),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_slot(
    client: httpx.AsyncClient,
    table_id: str,
    *,
    key: str | None = None,
    payload: dict[str, object] | None = None,
) -> dict:
    response = await client.post(
        f"/api/v1/tables/{table_id}/slots",
        json=payload or slot_payload(),
        headers=idempotency_headers(key),
    )
    assert response.status_code == 201, response.text
    return response.json()


def csv_file(name: str) -> dict[str, tuple[str, bytes, str]]:
    return {
        "file": (
            name,
            (CSV_FIXTURES / name).read_bytes(),
            "text/csv",
        )
    }


async def preview_table(
    client: httpx.AsyncClient,
    name: str,
    *,
    key: str | None = None,
) -> dict:
    response = await client.post(
        "/api/v1/imports/tables/preview",
        files=csv_file(name),
        headers={"Idempotency-Key": key} if key else {},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def preview_candidates(
    client: httpx.AsyncClient,
    name: str,
    *,
    key: str | None = None,
) -> dict:
    response = await client.post(
        "/api/v1/imports/candidates/preview",
        files=csv_file(name),
        headers={"Idempotency-Key": key} if key else {},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_health_returns_contract_response(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health")

    assert response.status_code == 200
    payload = schemas.HealthResponse.model_validate(response.json())
    assert payload.status is schemas.HealthStatus.OK
    assert payload.checked_at.tzinfo is not None


async def test_table_lifecycle_review_and_version_conflict(
    client: httpx.AsyncClient,
) -> None:
    table = await create_table(client)
    table_id = table["id"]
    assert table["status"] == "draft"
    assert table["reviewed_revision"] == 0
    assert set(table["allowed_actions"]) == {"add_slot", "edit", "review", "view_history"}

    fetched = await client.get(f"/api/v1/tables/{table_id}")
    assert fetched.status_code == 200
    assert str(schemas.SurgicalTable.model_validate(fetched.json()).id) == table_id

    updated = await client.patch(
        f"/api/v1/tables/{table_id}",
        json={"expected_version": 1, "title": "Tabla editada"},
        headers=idempotency_headers(),
    )
    assert updated.status_code == 200, updated.text
    updated_payload = schemas.SurgicalTable.model_validate(updated.json())
    assert updated_payload.title == "Tabla editada"
    assert updated_payload.version == 2

    reviewed = await client.post(
        f"/api/v1/tables/{table_id}/review",
        json={"expected_version": 2, "notes": "Revisada antes de llamar."},
        headers=idempotency_headers(),
    )
    assert reviewed.status_code == 200, reviewed.text
    reviewed_payload = schemas.SurgicalTable.model_validate(reviewed.json())
    assert reviewed_payload.reviewed_revision == 1
    assert reviewed_payload.status is schemas.TableStatus.REVIEWED
    assert reviewed_payload.reviewed_at is not None
    assert reviewed_payload.version == 3

    reviewed_again = await client.post(
        f"/api/v1/tables/{table_id}/review",
        json={"expected_version": 3},
        headers=idempotency_headers(),
    )
    assert reviewed_again.status_code == 200, reviewed_again.text
    assert schemas.SurgicalTable.model_validate(
        reviewed_again.json()
    ).reviewed_revision == 2

    stale = await client.post(
        f"/api/v1/tables/{table_id}/review",
        json={"expected_version": 1},
        headers=idempotency_headers(),
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "VERSION_CONFLICT"
    assert stale.json()["details"] == {"expected_version": 1, "current_version": 4}


async def test_table_daily_duplicate_and_slot_service_date_mismatch(
    client: httpx.AsyncClient,
) -> None:
    table = await create_table(client)

    duplicate = await client.post(
        "/api/v1/tables",
        json=table_payload(),
        headers=idempotency_headers(),
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "INVALID_STATE_TRANSITION"

    mismatch = await client.post(
        f"/api/v1/tables/{table['id']}/slots",
        json=slot_payload(service_date="2026-12-08"),
        headers=idempotency_headers(),
    )
    assert mismatch.status_code == 400
    assert mismatch.json()["code"] == "VALIDATION_ERROR"

    weekly = await client.post(
        "/api/v1/tables",
        json=table_payload(service_date="2026-12-14", mode="weekly"),
        headers=idempotency_headers(),
    )
    assert weekly.status_code == 201, weekly.text
    assert weekly.json()["service_date"] == "2026-12-14"

    week = await client.get(
        "/api/v1/tables", params={"mode": "weekly", "start_date": "2026-12-14"}
    )
    assert week.status_code == 200, week.text
    assert schemas.TableListResponse.model_validate(week.json()).total == 7


async def test_slot_create_update_overlap_and_delete(
    client: httpx.AsyncClient,
) -> None:
    table = await create_table(client)
    table_id = table["id"]

    slot = await create_slot(client, table_id)
    slot_id = slot["id"]
    assert schemas.SurgicalSlot.model_validate(slot).original_case_id is not None

    updated = await client.patch(
        f"/api/v1/slots/{slot_id}",
        json={
            "expected_version": 1,
            "start_time": "09:00",
            "duration_minutes": 60,
        },
        headers=idempotency_headers(),
    )
    assert updated.status_code == 200, updated.text
    updated_payload = schemas.SurgicalSlot.model_validate(updated.json())
    assert updated_payload.start_time == "09:00"
    assert updated_payload.version == 2
    assert updated_payload.scheduled_end_at.hour == 10

    overlapping = await client.post(
        f"/api/v1/tables/{table_id}/slots",
        json=slot_payload(
            external_row_id="EXT-T-002",
            start_time="09:30",
            duration_minutes=30,
        ),
        headers=idempotency_headers(),
    )
    assert overlapping.status_code == 409, overlapping.text
    overlap_body = overlapping.json()
    assert overlap_body["code"] == "OVERLAPPING_SLOT"
    assert overlap_body["details"]["conflicting_slot_id"] == slot_id
    assert overlap_body["details"]["operating_room"] == "Pabellón 3"
    assert overlap_body["details"]["service_date"] == SERVICE_DATE
    assert set(overlap_body["details"]["existing_window"]) == {"start_at", "end_at"}
    assert set(overlap_body["details"]["requested_window"]) == {"start_at", "end_at"}

    late_slot = await create_slot(
        client,
        table_id,
        payload=slot_payload(external_row_id="EXT-T-003", start_time="15:00"),
    )

    stale_delete = await client.delete(
        f"/api/v1/slots/{late_slot['id']}",
        params={"expected_version": 2},
        headers=idempotency_headers(),
    )
    assert stale_delete.status_code == 409
    assert stale_delete.json()["code"] == "VERSION_CONFLICT"

    deleted = await client.delete(
        f"/api/v1/slots/{late_slot['id']}",
        params={"expected_version": 1},
        headers=idempotency_headers(),
    )
    assert deleted.status_code == 204, deleted.text

    missing = await client.get(f"/api/v1/slots/{late_slot['id']}")
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"


async def test_import_table_preview_errors_blocks_commit(
    client: httpx.AsyncClient,
) -> None:
    preview = await preview_table(client, "tabla_quirurgica_errores.csv")

    assert preview["template"] == "surgical_table"
    assert preview["total_rows"] == 6
    assert preview["valid_rows"] == 1
    assert preview["error_rows"] == 5
    schemas.ImportTablePreviewResponse.model_validate(preview)

    commit = await client.post(
        "/api/v1/imports/tables/commit",
        json={"preview_id": preview["preview_id"], "mode": "daily"},
        headers=idempotency_headers(),
    )
    assert commit.status_code == 422, commit.text
    body = commit.json()
    assert body["code"] == "IMPORT_VALIDATION_ERROR"
    assert body["details"]["error_rows"] == 5
    assert body["details"]["first_issue"]["code"]


async def test_import_table_valid_multiday_and_reimport_deduplicates(
    client: httpx.AsyncClient,
) -> None:
    first_preview = await preview_table(client, "tabla_quirurgica_valida.csv")
    second_preview = await preview_table(client, "tabla_quirurgica_valida.csv")

    assert first_preview["preview_id"] == second_preview["preview_id"]
    assert first_preview["service_dates"] == ["2026-12-07", "2026-12-08"]
    assert first_preview["valid_rows"] == 4
    assert first_preview["error_rows"] == 0
    schemas.ImportTablePreviewResponse.model_validate(first_preview)

    commit = await client.post(
        "/api/v1/imports/tables/commit",
        json={"preview_id": first_preview["preview_id"], "mode": "weekly"},
        headers=idempotency_headers(),
    )
    assert commit.status_code == 200, commit.text
    committed = schemas.ImportTableCommitResponse.model_validate(commit.json())
    assert committed.imported_rows == 4
    assert committed.skipped_duplicate_rows == 0
    assert len(committed.tables) == 2
    assert {table.service_date.isoformat() for table in committed.tables} == {
        "2026-12-07",
        "2026-12-08",
    }

    reimport = await client.post(
        "/api/v1/imports/tables/commit",
        json={"preview_id": first_preview["preview_id"], "mode": "weekly"},
        headers=idempotency_headers(),
    )
    assert reimport.status_code == 200, reimport.text
    reimported = schemas.ImportTableCommitResponse.model_validate(reimport.json())
    assert reimported.imported_rows == 0
    assert reimported.skipped_duplicate_rows == 4
    assert len(reimported.tables) == 2

    stale_commit = await client.post(
        "/api/v1/imports/tables/commit",
        json={
            "preview_id": first_preview["preview_id"],
            "mode": "weekly",
            "expected_versions_by_date": {"2026-12-07": 99},
        },
        headers=idempotency_headers(),
    )
    assert stale_commit.status_code == 409
    assert stale_commit.json()["code"] == "VERSION_CONFLICT"

    daily = await client.get("/api/v1/dashboard/daily", params={"date": "2026-12-07"})
    assert daily.status_code == 200
    assert len(daily.json()["slots"]) == 3

    next_day = await client.get(
        "/api/v1/dashboard/daily", params={"date": "2026-12-08"}
    )
    assert next_day.status_code == 200
    assert len(next_day.json()["slots"]) == 1


async def test_candidates_import_deduplicates_and_eligibility(
    client: httpx.AsyncClient,
) -> None:
    table = await create_table(client)
    slot = await create_slot(client, table["id"])

    preview = await preview_candidates(client, "pacientes_preparados_validos.csv")
    assert preview["valid_rows"] == 5
    assert preview["error_rows"] == 0
    schemas.ImportCandidatesPreviewResponse.model_validate(preview)

    commit = await client.post(
        "/api/v1/imports/candidates/commit",
        json={"preview_id": preview["preview_id"]},
        headers=idempotency_headers(),
    )
    assert commit.status_code == 200, commit.text
    first = schemas.ImportCandidatesCommitResponse.model_validate(commit.json())
    assert first.imported_candidates == 5
    assert first.skipped_duplicate_candidates == 0

    second_commit = await client.post(
        "/api/v1/imports/candidates/commit",
        json={"preview_id": preview["preview_id"]},
        headers=idempotency_headers(),
    )
    assert second_commit.status_code == 200, second_commit.text
    second = schemas.ImportCandidatesCommitResponse.model_validate(second_commit.json())
    assert second.imported_candidates == 0
    assert second.skipped_duplicate_candidates == 5

    listing = await client.get("/api/v1/candidates")
    assert listing.status_code == 200
    list_payload = schemas.CandidateListResponse.model_validate(listing.json())
    assert list_payload.total == 5

    candidate_id = list_payload.items[0].id
    fetched = await client.get(f"/api/v1/candidates/{candidate_id}")
    assert fetched.status_code == 200
    schemas.Candidate.model_validate(fetched.json())

    patched = await client.patch(
        f"/api/v1/candidates/{candidate_id}",
        json={"expected_version": 1, "priority": 9},
        headers=idempotency_headers(),
    )
    assert patched.status_code == 200, patched.text
    patched_payload = schemas.Candidate.model_validate(patched.json())
    assert patched_payload.priority == 9
    assert patched_payload.version == 2

    eligibility = await client.get(f"/api/v1/slots/{slot['id']}/candidates")
    assert eligibility.status_code == 200, eligibility.text
    eligibility_payload = schemas.SlotCandidatesResponse.model_validate(
        eligibility.json()
    )
    assert eligibility_payload.slot_id == UUID(slot["id"])
    assert eligibility_payload.eligible or eligibility_payload.discarded


async def test_idempotency_replay_and_key_reuse(client: httpx.AsyncClient) -> None:
    key = new_key()
    payload = table_payload(title="Tabla idempotente")

    first = await client.post(
        "/api/v1/tables",
        json=payload,
        headers={"Idempotency-Key": key},
    )
    assert first.status_code == 201, first.text

    replay = await client.post(
        "/api/v1/tables",
        json=payload,
        headers={"Idempotency-Key": key},
    )
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()

    reused = await client.post(
        "/api/v1/tables",
        json=table_payload(title="Otro contenido"),
        headers={"Idempotency-Key": key},
    )
    assert reused.status_code == 409
    assert reused.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    missing = await client.post("/api/v1/tables", json=payload)
    assert missing.status_code == 400
    assert missing.json()["code"] == "VALIDATION_ERROR"

    invalid = await client.post(
        "/api/v1/tables",
        json=payload,
        headers={"Idempotency-Key": "no-es-uuid"},
    )
    assert invalid.status_code == 400
    assert invalid.json()["code"] == "VALIDATION_ERROR"


async def test_read_only_queries_and_dashboard_contracts(
    client: httpx.AsyncClient,
) -> None:
    table = await create_table(client)
    slot = await create_slot(client, table["id"])

    await client.post(
        f"/api/v1/tables/{table['id']}/review",
        json={"expected_version": 1},
        headers=idempotency_headers(),
    )

    dashboard = await client.get("/api/v1/dashboard/daily", params={"date": SERVICE_DATE})
    assert dashboard.status_code == 200, dashboard.text
    daily = schemas.DashboardDailyResponse.model_validate(dashboard.json())
    assert daily.summary.total_slots == 1
    assert len(daily.slots) == 1
    assert daily.slots[0].case_id is not None

    weekly = await client.get(
        "/api/v1/dashboard/weekly", params={"start_date": SERVICE_DATE}
    )
    assert weekly.status_code == 200, weekly.text
    weekly_payload = schemas.DashboardWeeklyResponse.model_validate(weekly.json())
    assert len(weekly_payload.days) == 7
    assert weekly_payload.days[0].date.isoformat() == SERVICE_DATE

    detail = await client.get(f"/api/v1/slots/{slot['id']}")
    assert detail.status_code == 200, detail.text
    detail_payload = schemas.SurgicalSlotDetail.model_validate(detail.json())
    assert detail_payload.original_case is not None
    assert detail_payload.active_case is not None
    assert len(detail_payload.cases) == 1

    case = await client.get(f"/api/v1/cases/{detail_payload.original_case.id}")
    assert case.status_code == 200, case.text
    schemas.SurgicalCase.model_validate(case.json())

    alerts = await client.get("/api/v1/alerts")
    assert alerts.status_code == 200, alerts.text
    schemas.AlertsListResponse.model_validate(alerts.json())

    events = await client.get("/api/v1/events")
    assert events.status_code == 200, events.text
    events_payload = schemas.EventsListResponse.model_validate(events.json())
    assert events_payload.total >= 3

    attempts = await client.get("/api/v1/attempts")
    assert attempts.status_code == 200, attempts.text
    schemas.AttemptListResponse.model_validate(attempts.json())

    decisions = await client.get("/api/v1/decisions")
    assert decisions.status_code == 200, decisions.text
    decisions_payload = schemas.DecisionListResponse.model_validate(decisions.json())
    assert decisions_payload.total >= 1

    offers = await client.get(f"/api/v1/slots/{slot['id']}/offers")
    assert offers.status_code == 200, offers.text
    offers_payload = schemas.SlotOffersResponse.model_validate(offers.json())
    assert offers_payload.slot_id == UUID(slot["id"])


async def test_close_slot_and_close_table(client: httpx.AsyncClient) -> None:
    table = await create_table(client)
    slot = await create_slot(client, table["id"])

    closed_slot = await client.post(
        f"/api/v1/slots/{slot['id']}/close",
        json={"expected_version": 1, "outcome": "completed", "reason": "Cirugía realizada."},
        headers=idempotency_headers(),
    )
    assert closed_slot.status_code == 200, closed_slot.text
    closed_slot_payload = schemas.SurgicalSlot.model_validate(closed_slot.json())
    assert closed_slot_payload.status is schemas.SlotStatus.COMPLETED
    assert closed_slot_payload.version == 2

    closed_table = await client.post(
        f"/api/v1/tables/{table['id']}/close",
        json={"expected_version": 1, "reason": "Jornada terminada."},
        headers=idempotency_headers(),
    )
    assert closed_table.status_code == 200, closed_table.text
    closed_table_payload = schemas.SurgicalTable.model_validate(closed_table.json())
    assert closed_table_payload.status is schemas.TableStatus.CLOSED
    assert closed_table_payload.closed_at is not None

    decisions = await client.get("/api/v1/decisions", params={"slot_id": slot["id"]})
    assert decisions.status_code == 200
    decision_types = {item["decision_type"] for item in decisions.json()["items"]}
    assert "close_slot" in decision_types


async def test_attempt_and_alert_detail_endpoints(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'details.db'}",
    )
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        async with app.state.session_factory() as session:
            now = now_santiago()
            table = SurgicalTableORM(
                service_date=date.fromisoformat(SERVICE_DATE),
                title="Tabla con historial",
                script_guidance="Guion sintético.",
                window_start_at=now,
                cutoff_at=now + timedelta(hours=4),
            )
            session.add(table)
            await session.flush()
            patient = PatientORM(
                full_name="Paciente Sintético Historial",
                phone_e164="+56900000109",
                birth_date=date(1980, 1, 1),
                identity_code="FICT-000109",
            )
            session.add(patient)
            await session.flush()
            start_at, end_at = compute_slot_window(table.service_date, "08:30", 60)
            slot = SurgicalSlotORM(
                table_id=table.id,
                service_date=table.service_date,
                operating_room="Pabellón 1",
                block_code="PAB-1-M",
                start_time="08:30",
                scheduled_start_at=start_at,
                scheduled_end_at=end_at,
                duration_minutes=60,
                specialty="traumatology",
                procedure_name="Procedimiento de prueba",
                preop_instructions="Presentarse en ayunas.",
            )
            session.add(slot)
            await session.flush()
            attempt = ContactAttemptORM(
                slot_id=slot.id,
                patient_id=patient.id,
                purpose="confirmation",
                channel="voice_outbound",
                technical_status="completed",
                extraction_status="valid",
                attempt_number=1,
                scheduled_for=now,
                cutoff_at=now + timedelta(hours=4),
                destination_phone_e164=patient.phone_e164,
            )
            session.add(attempt)
            await session.flush()
            alert = AlertORM(
                slot_id=slot.id,
                attempt_id=attempt.id,
                severity="high",
                category="ambiguous_outcome",
                status="open",
                reason="Resultado ambiguo en la llamada.",
            )
            session.add(alert)
            await session.commit()
            attempt_id = attempt.id
            alert_id = alert.id
            slot_id = slot.id

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://127.0.0.1:8000"
        ) as http_client:
            attempt_response = await http_client.get(
                f"/api/v1/attempts/{attempt_id}"
            )
            assert attempt_response.status_code == 200, attempt_response.text
            assert schemas.ContactAttempt.model_validate(
                attempt_response.json()
            ).id == UUID(attempt_id)

            filtered = await http_client.get(
                "/api/v1/attempts",
                params={"slot_id": slot_id, "technical_status": "completed"},
            )
            assert filtered.status_code == 200, filtered.text
            assert schemas.AttemptListResponse.model_validate(
                filtered.json()
            ).total == 1

            alert_response = await http_client.get(f"/api/v1/alerts/{alert_id}")
            assert alert_response.status_code == 200, alert_response.text
            assert schemas.Alert.model_validate(alert_response.json()).id == UUID(
                alert_id
            )

            filtered_alerts = await http_client.get(
                "/api/v1/alerts",
                params={"slot_id": slot_id, "status": "open", "severity": "high"},
            )
            assert filtered_alerts.status_code == 200, filtered_alerts.text
            assert schemas.AlertsListResponse.model_validate(
                filtered_alerts.json()
            ).total == 1


async def test_download_templates(client: httpx.AsyncClient) -> None:
    surgical = await client.get("/api/v1/imports/templates/surgical-table.csv")
    assert surgical.status_code == 200
    assert surgical.headers["content-type"].startswith("text/csv")
    assert surgical.text.splitlines()[0].startswith("external_row_id,service_date")

    candidates = await client.get(
        "/api/v1/imports/templates/prepared-candidates.csv"
    )
    assert candidates.status_code == 200
    assert candidates.headers["content-type"].startswith("text/csv")
    assert candidates.text.splitlines()[0].startswith("external_candidate_id")
