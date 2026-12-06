"""Pruebas E2E de los criterios de aceptación de la demo.

Cada prueba usa un archivo SQLite real en ``tmp_path``, la aplicación FastAPI
completa y adaptadores mock deterministas. No hay llamadas de red ni teléfonos
reales; todos los datos y números son sintéticos.
"""

from __future__ import annotations

import asyncio
import csv
import sqlite3
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx

from app.adapters.mock_providers import (
    MockTelephonyLookupAdapter,
    MockTranscriptExtractorAdapter,
    MockVoiceCallAdapter,
)
from app.adapters.protocols import (
    ConversationDetail,
    OutboundCallRequest,
    OutboundCallResult,
    TranscriptExtractionResult,
    TwilioCallStatus,
)
from app.core.config import Settings
from app.core.time import now_santiago
from app.db.models import ContactAttemptORM
from app.main import create_app
from app.schemas.common import AnsweredByType, ConversationalOutcome
from app.schemas.entities import ExtractedPayload, ReportedPreparation

TZ = ZoneInfo("America/Santiago")
TABLE_HEADERS = [
    "external_row_id",
    "service_date",
    "start_time",
    "duration_minutes",
    "operating_room",
    "block_code",
    "specialty",
    "procedure_name",
    "patient_full_name",
    "patient_phone_e164",
    "patient_birth_date",
    "patient_identity_code",
    "representative_name",
    "representative_phone_e164",
    "representative_relationship",
    "requires_bed",
    "bed_type",
    "required_supplies",
    "bed_available",
    "supplies_available",
    "preop_instructions",
]
CANDIDATE_HEADERS = [
    "external_candidate_id",
    "patient_full_name",
    "patient_phone_e164",
    "patient_birth_date",
    "patient_identity_code",
    "representative_name",
    "representative_phone_e164",
    "representative_relationship",
    "specialty",
    "compatible_blocks",
    "estimated_duration_minutes",
    "preparation_valid_until",
    "required_notice_margin_minutes",
    "requires_bed",
    "bed_type",
    "required_supplies",
    "priority",
    "is_reserve",
]


class RecordingVoiceCallAdapter(MockVoiceCallAdapter):
    """Mock de voz que registra cada despacho solicitado."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.requests: list[OutboundCallRequest] = []

    async def start_outbound_call(
        self,
        request: OutboundCallRequest,
    ) -> OutboundCallResult:
        self.requests.append(request)
        return await super().start_outbound_call(request)


def new_key() -> str:
    return str(uuid4())


def headers(key: str | None = None) -> dict[str, str]:
    return {"Idempotency-Key": key or new_key()}


def service_date(days_ahead: int = 1) -> date:
    return now_santiago().date() + timedelta(days=days_ahead)


def usable_conversation(text: str = "Paciente: Sí, confirmo.") -> ConversationDetail:
    return ConversationDetail(
        conversation_id="conversation",
        status="done",
        transcript_text=text,
        turns=[{"role": "user", "message": text}],
        has_usable_conversation=True,
        call_duration_secs=20,
        termination_reason="user_hangup",
    )


def pending_conversation() -> ConversationDetail:
    return ConversationDetail(
        conversation_id="pending",
        status="in_progress",
        has_usable_conversation=False,
    )


def voicemail_conversation() -> ConversationDetail:
    return ConversationDetail(
        conversation_id="voicemail",
        status="done",
        transcript_text="Buzón de voz: deje su mensaje después del tono.",
        turns=[{"role": "user", "message": "Buzón de voz."}],
        has_usable_conversation=False,
    )


def confirmed_extraction(
    *,
    answered_by_type: AnsweredByType = AnsweredByType.PATIENT,
) -> TranscriptExtractionResult:
    return TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.CONFIRMED,
        extracted_payload=ExtractedPayload(
            identity_verified=True,
            answered_by_type=answered_by_type,
            reported_preparation=ReportedPreparation(
                attendance_confirmed=True,
                fasting_understood=True,
                medications_reported="Los toma según indicación.",
                labs_ready=True,
                key_instruction_repeated=True,
                notes=None,
            ),
            alternative_availability=None,
            conditional_availability_notes=None,
            alert_reason=None,
            verbatim_quote=None,
            is_ambiguous=False,
        ),
        transcript_summary="Confirmación sintética utilizable.",
    )


def clinical_extraction() -> TranscriptExtractionResult:
    return TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.ALERT,
        extracted_payload=ExtractedPayload(
            identity_verified=True,
            answered_by_type=AnsweredByType.PATIENT,
            reported_preparation=None,
            alternative_availability=None,
            conditional_availability_notes=None,
            alert_reason="Duda clínica sobre la medicación habitual.",
            verbatim_quote="¿Todavía tengo que tomar el medicamento para la presión?",
            is_ambiguous=False,
        ),
        transcript_summary="Duda clínica derivada a revisión humana.",
    )


def critical_extraction() -> TranscriptExtractionResult:
    return TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.CRITICAL_RISK,
        extracted_payload=ExtractedPayload(
            identity_verified=True,
            answered_by_type=AnsweredByType.PATIENT,
            reported_preparation=None,
            alternative_availability=None,
            conditional_availability_notes=None,
            alert_reason="Dolor torácico y dificultad para respirar.",
            verbatim_quote="Tengo dolor en el pecho y no puedo respirar bien.",
            is_ambiguous=False,
        ),
        transcript_summary="Riesgo grave; se detuvo el guion automático.",
    )


@asynccontextmanager
async def running_client(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://127.0.0.1:8000",
        ) as client:
            yield client


def build_app(
    database_path: Path,
    *,
    voice_provider_mode: str = "mock",
    voice: MockVoiceCallAdapter | None = None,
    telephony: MockTelephonyLookupAdapter | None = None,
    extractor: MockTranscriptExtractorAdapter | None = None,
) -> tuple[Any, RecordingVoiceCallAdapter]:
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{database_path}",
        voice_provider_mode=voice_provider_mode,
        scheduler_poll_interval_seconds=3600,
        poll_after_seconds=1,
    )
    app = create_app(settings, enable_scheduler=False)
    resolved_voice = voice or RecordingVoiceCallAdapter()
    app.state.voice_call = resolved_voice
    app.state.telephony_lookup = telephony or MockTelephonyLookupAdapter()
    app.state.transcript_extractor = extractor or MockTranscriptExtractorAdapter()
    return app, resolved_voice  # type: ignore[return-value]


def table_payload(
    day: date,
    *,
    auto_probe_on_at_risk: bool = False,
    interval_minutes: int = 10,
    max_attempts: int = 4,
    citation_timeout_minutes: int = 15,
    cutoff_at: datetime | None = None,
) -> dict[str, Any]:
    now = now_santiago()
    return {
        "title": f"Tabla de aceptación {day.isoformat()}",
        "service_date": day.isoformat(),
        "mode": "daily",
        "script_guidance": "Confirmar identidad y leer las indicaciones del guion.",
        "retry_policy": {
            "window_start_at": (now - timedelta(hours=1)).isoformat(),
            "cutoff_at": (cutoff_at or (now + timedelta(hours=4))).isoformat(),
            "interval_minutes": interval_minutes,
            "max_attempts": max_attempts,
            "citation_timeout_minutes": citation_timeout_minutes,
            "auto_probe_on_at_risk": auto_probe_on_at_risk,
        },
    }


def slot_payload(
    day: date,
    *,
    external_row_id: str,
    start_time: str,
    phone: str,
    identity_code: str,
    full_name: str,
    representative: dict[str, str] | None = None,
    specialty: str = "traumatology",
    block_code: str = "PAB-3-M",
) -> dict[str, Any]:
    return {
        "external_row_id": external_row_id,
        "service_date": day.isoformat(),
        "operating_room": "Pabellón 3",
        "block_code": block_code,
        "start_time": start_time,
        "duration_minutes": 90,
        "specialty": specialty,
        "procedure_name": "Artroscopía de rodilla",
        "preop_instructions": "Presentarse en ayunas desde las 00:00.",
        "patient": {
            "full_name": full_name,
            "phone_e164": phone,
            "birth_date": "1985-04-12",
            "identity_code": identity_code,
            "authorized_representative": representative,
        },
        "requirements": {
            "requires_bed": False,
            "bed_type": None,
            "bed_available": True,
            "required_supplies": [],
            "supplies_available": True,
        },
    }


def candidate_payload(
    day: date,
    *,
    external_candidate_id: str,
    phone: str,
    identity_code: str,
    priority: int,
    specialty: str = "traumatology",
    compatible_blocks: list[str] | None = None,
    estimated_duration_minutes: int = 60,
    preparation_valid_until: datetime | None = None,
    required_notice_margin_minutes: int = 0,
    requires_bed: bool = False,
    bed_type: str | None = None,
    required_supplies: list[str] | None = None,
    is_reserve: bool = False,
) -> dict[str, Any]:
    prep_until = preparation_valid_until or (
        datetime.combine(day + timedelta(days=10), datetime.min.time(), tzinfo=TZ)
        + timedelta(hours=20)
    )
    return {
        "external_candidate_id": external_candidate_id,
        "patient": {
            "full_name": f"Candidato Sintético {identity_code[-3:]}",
            "phone_e164": phone,
            "birth_date": "1980-01-01",
            "identity_code": identity_code,
            "authorized_representative": None,
        },
        "specialty": specialty,
        "compatible_blocks": compatible_blocks or ["PAB-3-M"],
        "estimated_duration_minutes": estimated_duration_minutes,
        "preparation_valid_until": prep_until.isoformat(),
        "required_notice_margin_minutes": required_notice_margin_minutes,
        "requires_bed": requires_bed,
        "bed_type": bed_type,
        "required_supplies": required_supplies or [],
        "priority": priority,
        "is_reserve": is_reserve,
    }


async def create_table(
    client: httpx.AsyncClient,
    payload: dict[str, Any],
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/tables",
        json=payload,
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_slot(
    client: httpx.AsyncClient,
    table_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    response = await client.post(
        f"/api/v1/tables/{table_id}/slots",
        json=payload,
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_candidate(
    client: httpx.AsyncClient,
    payload: dict[str, Any],
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/candidates",
        json=payload,
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def get_slot(client: httpx.AsyncClient, slot_id: str) -> dict[str, Any]:
    response = await client.get(f"/api/v1/slots/{slot_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def get_case(client: httpx.AsyncClient, case_id: str) -> dict[str, Any]:
    response = await client.get(f"/api/v1/cases/{case_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def get_offers(client: httpx.AsyncClient, slot_id: str) -> dict[str, Any]:
    response = await client.get(f"/api/v1/slots/{slot_id}/offers")
    assert response.status_code == 200, response.text
    return response.json()


async def list_attempts(client: httpx.AsyncClient, **params: Any) -> list[dict[str, Any]]:
    response = await client.get("/api/v1/attempts", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def list_alerts(client: httpx.AsyncClient, **params: Any) -> list[dict[str, Any]]:
    response = await client.get("/api/v1/alerts", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def list_events(client: httpx.AsyncClient, **params: Any) -> list[dict[str, Any]]:
    response = await client.get("/api/v1/events", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def tick(app: Any, now: datetime | None = None) -> None:
    await app.state.scheduler.tick(now or now_santiago())


async def mark_at_risk(
    client: httpx.AsyncClient,
    slot_id: str,
    *,
    expected_version: int,
) -> httpx.Response:
    return await client.post(
        f"/api/v1/slots/{slot_id}/decisions",
        json={
            "expected_version": expected_version,
            "decision_type": "mark_slot_at_risk",
            "reason": "Cupo en riesgo para la prueba de aceptación.",
        },
        headers=headers(),
    )


async def approve(
    client: httpx.AsyncClient,
    slot_id: str,
    *,
    expected_version: int,
    primary: str,
    backups: list[str],
    allow_reserve: bool = False,
    key: str | None = None,
) -> httpx.Response:
    return await client.post(
        f"/api/v1/slots/{slot_id}/approve-replacement",
        json={
            "expected_version": expected_version,
            "primary_candidate_id": primary,
            "backup_candidate_ids": backups,
            "allow_reserve": allow_reserve,
            "reason": "Aprobación de aceptación.",
        },
        headers=headers(key),
    )


async def record_case_outcome(
    client: httpx.AsyncClient,
    slot_id: str,
    *,
    case_id: str,
    expected_version: int,
    outcome: str,
    identity_verified: bool = True,
    key: str | None = None,
) -> httpx.Response:
    return await client.post(
        f"/api/v1/slots/{slot_id}/manual-outcome",
        json={
            "case_id": case_id,
            "expected_version": expected_version,
            "purpose": "confirmation",
            "conversational_outcome": outcome,
            "identity_verified": identity_verified,
            "reported_preparation": None,
            "alternative_availability": None,
            "conditional_availability_notes": None,
            "notes": "Resultado manual de aceptación.",
            "verbatim_quote": "Cita sintética de aceptación.",
        },
        headers=headers(key),
    )


async def record_offer_outcome(
    client: httpx.AsyncClient,
    offer_id: str,
    *,
    expected_version: int,
    outcome: str,
    notes: str,
) -> httpx.Response:
    return await client.post(
        f"/api/v1/offers/{offer_id}/manual-outcome",
        json={
            "expected_version": expected_version,
            "outcome": outcome,
            "notes": notes,
            "conditional_availability_notes": None,
        },
        headers=headers(),
    )


async def start_probes(
    client: httpx.AsyncClient,
    slot_id: str,
    *,
    expected_version: int,
) -> list[dict[str, Any]]:
    response = await client.post(
        f"/api/v1/slots/{slot_id}/probes",
        json={"expected_version": expected_version},
        headers=headers(),
    )
    assert response.status_code == 202, response.text
    return response.json()["offers"]


async def mark_probes_available(
    client: httpx.AsyncClient,
    offers: list[dict[str, Any]],
) -> None:
    for offer in offers:
        response = await record_offer_outcome(
            client,
            offer["id"],
            expected_version=offer["version"],
            outcome="probe_available",
            notes="Disponibilidad confirmada por coordinación.",
        )
        assert response.status_code == 200, response.text


def write_table_csv(path: Path, rows: list[dict[str, str]]) -> bytes:
    with path.open("w", encoding="utf-8", newline="") as csv_file:
        writer = csv.DictWriter(csv_file, fieldnames=TABLE_HEADERS)
        writer.writeheader()
        writer.writerows(rows)
    return path.read_bytes()


def write_candidates_csv(path: Path, rows: list[dict[str, str]]) -> bytes:
    with path.open("w", encoding="utf-8", newline="") as csv_file:
        writer = csv.DictWriter(csv_file, fieldnames=CANDIDATE_HEADERS)
        writer.writeheader()
        writer.writerows(rows)
    return path.read_bytes()


def upload(name: str, content: bytes) -> dict[str, tuple[str, bytes, str]]:
    return {"file": (name, content, "text/csv")}


# ---------------------------------------------------------------------------
# Criterio 1: importar, revisar, contactar y ver el reflejo exacto
# ---------------------------------------------------------------------------


async def test_criterion_1_import_review_batch_and_confirmation(tmp_path: Path) -> None:
    day = service_date()
    database_path = tmp_path / "criterion-1.db"
    voice = RecordingVoiceCallAdapter(default_conversation=usable_conversation())
    extractor = MockTranscriptExtractorAdapter(
        default_result=confirmed_extraction(
            answered_by_type=AnsweredByType.AUTHORIZED_REPRESENTATIVE
        )
    )
    app, _ = build_app(database_path, voice=voice, extractor=extractor)

    table_csv = write_table_csv(
        tmp_path / "tabla.csv",
        [
            {
                "external_row_id": "EXT-E2E-001",
                "service_date": day.isoformat(),
                "start_time": "08:00",
                "duration_minutes": "90",
                "operating_room": "Pabellón 1",
                "block_code": "PAB-1-M",
                "specialty": "traumatology",
                "procedure_name": "Artroscopía de rodilla",
                "patient_full_name": "María Elena Rojas Contreras",
                "patient_phone_e164": "+56900000101",
                "patient_birth_date": "1985-04-12",
                "patient_identity_code": "FICT-000101",
                "representative_name": "Carla Rojas Muñoz",
                "representative_phone_e164": "+56900000111",
                "representative_relationship": "hija",
                "requires_bed": "false",
                "bed_type": "",
                "required_supplies": "suturas",
                "bed_available": "true",
                "supplies_available": "true",
                "preop_instructions": "Presentarse en ayunas desde las 00:00.",
            },
            {
                "external_row_id": "EXT-E2E-002",
                "service_date": day.isoformat(),
                "start_time": "10:00",
                "duration_minutes": "60",
                "operating_room": "Pabellón 2",
                "block_code": "PAB-2-M",
                "specialty": "general_surgery",
                "procedure_name": "Hernioplastía inguinal",
                "patient_full_name": "José Antonio Muñoz Salazar",
                "patient_phone_e164": "+56900000102",
                "patient_birth_date": "1972-11-23",
                "patient_identity_code": "FICT-000102",
                "representative_name": "",
                "representative_phone_e164": "",
                "representative_relationship": "",
                "requires_bed": "false",
                "bed_type": "",
                "required_supplies": "",
                "bed_available": "true",
                "supplies_available": "true",
                "preop_instructions": "Presentarse en ayunas desde las 00:00.",
            },
        ],
    )
    candidates_csv = write_candidates_csv(
        tmp_path / "candidatos.csv",
        [
            {
                "external_candidate_id": "CAND-E2E-001",
                "patient_full_name": "Patricia Elena Vera Morales",
                "patient_phone_e164": "+56900000121",
                "patient_birth_date": "1978-09-03",
                "patient_identity_code": "FICT-000201",
                "representative_name": "",
                "representative_phone_e164": "",
                "representative_relationship": "",
                "specialty": "traumatology",
                "compatible_blocks": "PAB-1-M",
                "estimated_duration_minutes": "60",
                "preparation_valid_until": (
                    datetime.combine(
                        day + timedelta(days=10),
                        datetime.min.time(),
                        tzinfo=TZ,
                    )
                    + timedelta(hours=20)
                ).isoformat(),
                "required_notice_margin_minutes": "0",
                "requires_bed": "false",
                "bed_type": "",
                "required_supplies": "suturas",
                "priority": "1",
                "is_reserve": "false",
            },
            {
                "external_candidate_id": "CAND-E2E-002",
                "patient_full_name": "Ricardo Andrés Soto Vega",
                "patient_phone_e164": "+56900000122",
                "patient_birth_date": "1975-01-22",
                "patient_identity_code": "FICT-000202",
                "representative_name": "",
                "representative_phone_e164": "",
                "representative_relationship": "",
                "specialty": "general_surgery",
                "compatible_blocks": "PAB-2-M",
                "estimated_duration_minutes": "60",
                "preparation_valid_until": (
                    datetime.combine(
                        day + timedelta(days=10),
                        datetime.min.time(),
                        tzinfo=TZ,
                    )
                    + timedelta(hours=20)
                ).isoformat(),
                "required_notice_margin_minutes": "0",
                "requires_bed": "false",
                "bed_type": "",
                "required_supplies": "",
                "priority": "2",
                "is_reserve": "false",
            },
        ],
    )

    async with running_client(app) as client:
        table_preview = await client.post(
            "/api/v1/imports/tables/preview",
            files=upload("tabla.csv", table_csv),
        )
        assert table_preview.status_code == 200, table_preview.text
        preview_body = table_preview.json()
        assert preview_body["valid_rows"] == 2
        assert preview_body["error_rows"] == 0
        assert preview_body["service_dates"] == [day.isoformat()]

        committed = await client.post(
            "/api/v1/imports/tables/commit",
            json={"preview_id": preview_body["preview_id"], "mode": "daily"},
            headers=headers(),
        )
        assert committed.status_code == 200, committed.text
        commit_body = committed.json()
        assert commit_body["imported_rows"] == 2
        table = commit_body["table"]
        table_id = table["id"]

        table_reimport = await client.post(
            "/api/v1/imports/tables/commit",
            json={"preview_id": preview_body["preview_id"], "mode": "daily"},
            headers=headers(),
        )
        assert table_reimport.status_code == 200, table_reimport.text
        assert table_reimport.json()["imported_rows"] == 0
        assert table_reimport.json()["skipped_duplicate_rows"] == 2

        candidate_preview = await client.post(
            "/api/v1/imports/candidates/preview",
            files=upload("candidatos.csv", candidates_csv),
        )
        assert candidate_preview.status_code == 200, candidate_preview.text
        candidate_preview_body = candidate_preview.json()
        assert candidate_preview_body["valid_rows"] == 2
        candidate_commit = await client.post(
            "/api/v1/imports/candidates/commit",
            json={"preview_id": candidate_preview_body["preview_id"]},
            headers=headers(),
        )
        assert candidate_commit.status_code == 200, candidate_commit.text
        assert candidate_commit.json()["imported_candidates"] == 2

        candidate_reimport = await client.post(
            "/api/v1/imports/candidates/commit",
            json={"preview_id": candidate_preview_body["preview_id"]},
            headers=headers(),
        )
        assert candidate_reimport.status_code == 200, candidate_reimport.text
        assert candidate_reimport.json()["imported_candidates"] == 0
        assert candidate_reimport.json()["skipped_duplicate_candidates"] == 2

        reviewed = await client.post(
            f"/api/v1/tables/{table_id}/review",
            json={"expected_version": table["version"], "notes": "Revisada."},
            headers=headers(),
        )
        assert reviewed.status_code == 200, reviewed.text
        reviewed_table = reviewed.json()
        assert reviewed_table["reviewed_revision"] == 1
        assert reviewed_table["status"] == "reviewed"

        daily_before = await client.get(
            "/api/v1/dashboard/daily", params={"date": day.isoformat()}
        )
        assert daily_before.status_code == 200, daily_before.text
        before_body = daily_before.json()
        assert before_body["summary"]["total_slots"] == 2
        first_slot = next(
            slot for slot in before_body["slots"] if slot["start_time"] == "08:00"
        )
        second_slot = next(
            slot for slot in before_body["slots"] if slot["start_time"] == "10:00"
        )

        batch = await client.post(
            f"/api/v1/tables/{table_id}/contact-batch",
            json={
                "expected_version": reviewed_table["version"],
                "purpose": "confirmation",
                "slot_ids": [first_slot["id"]],
            },
            headers=headers(),
        )
        assert batch.status_code == 202, batch.text
        assert len(batch.json()["attempts"]) == 1
        assert batch.json()["attempts"][0]["technical_status"] == "in_progress"
        assert len(voice.requests) == 1

        await tick(app)

        confirmed_slot = await get_slot(client, first_slot["id"])
        assert confirmed_slot["status"] == "confirmed"
        assert confirmed_slot["assignment_origin"] == "original"
        assert confirmed_slot["original_case"]["status"] == "confirmed"
        assert confirmed_slot["original_case"]["identity_verified"] is True
        assert confirmed_slot["original_case"]["reported_preparation"] == {
            "attendance_confirmed": True,
            "fasting_understood": True,
            "medications_reported": "Los toma según indicación.",
            "labs_ready": True,
            "key_instruction_repeated": True,
            "notes": None,
        }

        attempts = await list_attempts(client, slot_id=first_slot["id"])
        assert len(attempts) == 1
        assert attempts[0]["technical_status"] == "completed"
        assert attempts[0]["conversational_outcome"] == "confirmed"
        assert attempts[0]["extracted_payload"]["answered_by_type"] == (
            "authorized_representative"
        )
        assert attempts[0]["extracted_payload"]["identity_verified"] is True
        assert attempts[0]["extracted_payload"]["is_ambiguous"] is False

        daily_after = await client.get(
            "/api/v1/dashboard/daily", params={"date": day.isoformat()}
        )
        assert daily_after.status_code == 200, daily_after.text
        daily_body = daily_after.json()
        assert daily_body["summary"] == {
            "total_slots": 2,
            "confirmed": 1,
            "at_risk": 0,
            "unconfirmed": 1,
            "reassigned": 0,
            "completed": 0,
            "suspended": 0,
            "open_alerts": 0,
            "pending_attempts": 0,
        }
        daily_slots = {slot["id"]: slot for slot in daily_body["slots"]}
        assert daily_slots[first_slot["id"]]["status"] == "confirmed"
        assert daily_slots[first_slot["id"]]["case_status"] == "confirmed"
        assert daily_slots[second_slot["id"]]["status"] == "scheduled"
        assert daily_slots[second_slot["id"]]["case_status"] == "pending_contact"
        assert daily_body["tables"][0]["reviewed_revision"] == 1

        weekly = await client.get(
            "/api/v1/dashboard/weekly",
            params={"start_date": day.isoformat()},
        )
        assert weekly.status_code == 200, weekly.text
        weekly_body = weekly.json()
        assert weekly_body["summary"] == daily_body["summary"]
        assert weekly_body["days"][0]["date"] == day.isoformat()
        assert weekly_body["days"][0]["summary"] == daily_body["summary"]

        events = await list_events(client, table_id=table_id)
        event_types = {event["event_type"] for event in events}
        assert {
            "slot_imported",
            "import_committed",
            "table_reviewed",
            "contact_attempt_registered",
            "contact_attempt_started",
            "contact_attempt_completed",
        } <= event_types
        assert all(event["table_id"] == table_id for event in events)


# ---------------------------------------------------------------------------
# Criterio 2: reintentos, corte, sondeo, aprobación y citación
# ---------------------------------------------------------------------------


async def test_criterion_2_retry_cutoff_auto_probe_and_approval(tmp_path: Path) -> None:
    day = service_date()
    database_path = tmp_path / "criterion-2.db"
    voice = RecordingVoiceCallAdapter(default_conversation=voicemail_conversation())
    telephony = MockTelephonyLookupAdapter(
        default_status=TwilioCallStatus(
            call_sid="ignored",
            status="completed",
            answered_by="machine",
            duration_secs=3,
        )
    )
    app, _ = build_app(database_path, voice=voice, telephony=telephony)

    now = now_santiago()
    cutoff_at = now + timedelta(minutes=2)
    table_payload_data = table_payload(
        day,
        auto_probe_on_at_risk=True,
        interval_minutes=1,
        max_attempts=4,
        cutoff_at=cutoff_at,
    )

    async with running_client(app) as client:
        table = await create_table(client, table_payload_data)
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C2-001",
                start_time="08:30",
                phone="+56900000103",
                identity_code="FICT-000103",
                full_name="Paciente Original Criterio Dos",
            ),
        )
        primary = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C2-001",
                phone="+56900000121",
                identity_code="FICT-000201",
                priority=1,
            ),
        )
        backup = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C2-002",
                phone="+56900000122",
                identity_code="FICT-000202",
                priority=2,
            ),
        )
        reserve = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C2-003",
                phone="+56900000123",
                identity_code="FICT-000203",
                priority=5,
                is_reserve=True,
            ),
        )
        discarded = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C2-004",
                phone="+56900000124",
                identity_code="FICT-000204",
                priority=3,
                specialty="gynecology",
            ),
        )

        eligibility = await client.get(f"/api/v1/slots/{slot['id']}/candidates")
        assert eligibility.status_code == 200, eligibility.text
        eligibility_body = eligibility.json()
        assert {item["candidate_id"] for item in eligibility_body["eligible"]} == {
            primary["id"],
            backup["id"],
        }
        assert [item["candidate_id"] for item in eligibility_body["reserves"]] == [
            reserve["id"]
        ]
        assert [item["candidate_id"] for item in eligibility_body["discarded"]] == [
            discarded["id"]
        ]
        assert eligibility_body["discarded"][0]["discard_reasons"] == [
            "specialty_mismatch"
        ]

        contacted = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert contacted.status_code == 202, contacted.text
        assert contacted.json()["attempt"]["technical_status"] == "in_progress"
        assert len(voice.requests) == 1

        await tick(app, now)

        first_attempts = await list_attempts(client, slot_id=slot["id"])
        first_attempt = next(
            attempt for attempt in first_attempts if attempt["attempt_number"] == 1
        )
        assert first_attempt["technical_status"] == "voicemail_or_no_conversation"
        assert first_attempt["conversational_outcome"] == "no_contact"
        assert first_attempt["next_retry_at"] is not None
        assert any(
            attempt["technical_status"] == "scheduled" for attempt in first_attempts
        )
        assert (await get_slot(client, slot["id"]))["status"] == "scheduled"

        await tick(app, cutoff_at + timedelta(seconds=1))

        at_risk = await get_slot(client, slot["id"])
        assert at_risk["status"] == "at_risk"
        assert at_risk["original_case"]["status"] == "unconfirmed"
        assert at_risk["original_case"]["identity_verified"] is not True
        alerts = await list_alerts(client, slot_id=slot["id"])
        cutoff_alert = next(
            alert for alert in alerts if alert["category"] == "cutoff_unconfirmed"
        )
        assert cutoff_alert["status"] == "open"
        assert len(voice.requests) == 1

        offers_response = await get_offers(client, slot["id"])
        offers = offers_response["offers"]
        assert {offer["candidate_id"] for offer in offers} == {
            primary["id"],
            backup["id"],
        }
        assert all(offer["stage"] == "probe" for offer in offers)
        assert all(offer["status"] == "probe_pending" for offer in offers)
        probe_attempts = await list_attempts(client, slot_id=slot["id"])
        assert sum(
            attempt["purpose"] == "availability_probe"
            and attempt["technical_status"] == "scheduled"
            for attempt in probe_attempts
        ) == 2

        await mark_probes_available(client, offers)

        current_slot = await get_slot(client, slot["id"])
        blocked_reserve = await approve(
            client,
            slot["id"],
            expected_version=current_slot["version"],
            primary=reserve["id"],
            backups=[],
            allow_reserve=False,
        )
        assert blocked_reserve.status_code == 409, blocked_reserve.text
        assert blocked_reserve.json()["code"] == "CANDIDATE_NOT_ELIGIBLE"

        approved = await approve(
            client,
            slot["id"],
            expected_version=current_slot["version"],
            primary=primary["id"],
            backups=[backup["id"]],
        )
        assert approved.status_code == 202, approved.text
        approved_body = approved.json()
        assert approved_body["slot"]["status"] == "reassignment_pending"
        primary_offer = next(
            offer for offer in approved_body["offers"] if offer["rank_order"] == 0
        )
        backup_offer = next(
            offer for offer in approved_body["offers"] if offer["rank_order"] == 1
        )
        assert primary_offer["status"] == "citation_in_progress"
        assert backup_offer["status"] == "approved_queued_backup"

        second_table = await create_table(
            client,
            table_payload(service_date(2), auto_probe_on_at_risk=False),
        )
        second_slot = await create_slot(
            client,
            second_table["id"],
            slot_payload(
                service_date(2),
                external_row_id="EXT-E2E-C2-002",
                start_time="14:00",
                phone="+56900000104",
                identity_code="FICT-000104",
                full_name="Paciente Original Segundo Cupo",
            ),
        )
        second_marked = await mark_at_risk(
            client,
            second_slot["id"],
            expected_version=second_slot["version"],
        )
        assert second_marked.status_code == 201, second_marked.text
        second_current = await get_slot(client, second_slot["id"])
        commitment_conflict = await approve(
            client,
            second_slot["id"],
            expected_version=second_current["version"],
            primary=primary["id"],
            backups=[],
        )
        assert commitment_conflict.status_code == 409, commitment_conflict.text
        assert commitment_conflict.json()["code"] == "CANDIDATE_COMMITMENT_CONFLICT"

        citation_confirmed = await record_offer_outcome(
            client,
            primary_offer["id"],
            expected_version=primary_offer["version"],
            outcome="citation_confirmed",
            notes="Citación confirmada por coordinación.",
        )
        assert citation_confirmed.status_code == 200, citation_confirmed.text
        citation_body = citation_confirmed.json()
        assert citation_body["slot"]["status"] == "reassigned"
        assert citation_body["slot"]["assignment_origin"] == "replacement"
        assert citation_body["case"]["role"] == "replacement"
        assert citation_body["case"]["is_active_assignment"] is True

        final_slot = await get_slot(client, slot["id"])
        assert final_slot["status"] == "reassigned"
        assert final_slot["original_case"]["status"] == "pending_reschedule"
        assert final_slot["original_case"]["is_active_assignment"] is False
        assert final_slot["active_case"]["candidate_id"] == primary["id"]

        final_offers = (await get_offers(client, slot["id"]))["offers"]
        released_backup = next(
            offer for offer in final_offers if offer["id"] == backup_offer["id"]
        )
        assert released_backup["status"] == "closed_obsolete"
        assert released_backup["closed_reason"] == "replacement_confirmed"

        backup_detail = await client.get(f"/api/v1/candidates/{backup['id']}")
        assert backup_detail.status_code == 200, backup_detail.text
        assert backup_detail.json()["status"] == "available"
        assert backup_detail.json()["active_commitment_slot_id"] is None

        events = await list_events(client, slot_id=slot["id"])
        event_types = {event["event_type"] for event in events}
        assert {
            "contact_retry_scheduled",
            "case_unconfirmed",
            "auto_probe_started",
            "replacement_approved",
            "replacement_citation_confirmed",
        } <= event_types


# ---------------------------------------------------------------------------
# Criterio 3: riesgo, duda clínica, despacho incierto y suplentes
# ---------------------------------------------------------------------------


async def test_criterion_3_critical_risk_stops_retries_and_opens_alert(
    tmp_path: Path,
) -> None:
    day = service_date()
    extractor = MockTranscriptExtractorAdapter(default_result=critical_extraction())
    app, _ = build_app(
        tmp_path / "criterion-3-critical.db",
        voice=RecordingVoiceCallAdapter(default_conversation=usable_conversation()),
        extractor=extractor,
    )

    async with running_client(app) as client:
        table = await create_table(
            client,
            table_payload(day, auto_probe_on_at_risk=False),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C3-001",
                start_time="08:30",
                phone="+56900000105",
                identity_code="FICT-000105",
                full_name="Paciente Riesgo Crítico",
            ),
        )
        contacted = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert contacted.status_code == 202, contacted.text
        await tick(app)

        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "at_risk"
        assert detail["original_case"]["status"] == "alert_review"
        alerts = await list_alerts(client, slot_id=slot["id"])
        critical = next(alert for alert in alerts if alert["category"] == "critical_risk")
        assert critical["severity"] == "critical"
        assert critical["status"] == "open"
        assert critical["verbatim_quote"] == (
            "Tengo dolor en el pecho y no puedo respirar bien."
        )
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert not any(
            attempt["technical_status"] == "scheduled" for attempt in attempts
        )
        assert all(
            attempt["technical_status"] in {"completed", "cancelled"}
            for attempt in attempts
        )

        await tick(app, now_santiago() + timedelta(minutes=5))
        attempts_after = await list_attempts(client, slot_id=slot["id"])
        assert [attempt["id"] for attempt in attempts_after] == [
            attempt["id"] for attempt in attempts
        ]


async def test_criterion_3_clinical_question_opens_critical_alert(
    tmp_path: Path,
) -> None:
    day = service_date()
    extractor = MockTranscriptExtractorAdapter(default_result=clinical_extraction())
    app, _ = build_app(
        tmp_path / "criterion-3-clinical.db",
        voice=RecordingVoiceCallAdapter(default_conversation=usable_conversation()),
        extractor=extractor,
    )

    async with running_client(app) as client:
        table = await create_table(
            client,
            table_payload(day, auto_probe_on_at_risk=False),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C3-002",
                start_time="08:30",
                phone="+56900000106",
                identity_code="FICT-000106",
                full_name="Paciente Duda Clínica",
            ),
        )
        contacted = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert contacted.status_code == 202, contacted.text
        await tick(app)

        alerts = await list_alerts(client, slot_id=slot["id"])
        clinical = next(
            alert for alert in alerts if alert["category"] == "clinical_question"
        )
        assert clinical["severity"] == "critical"
        assert clinical["verbatim_quote"] == (
            "¿Todavía tengo que tomar el medicamento para la presión?"
        )
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "at_risk"
        assert detail["original_case"]["status"] == "alert_review"
        assert not any(
            attempt["technical_status"] == "scheduled"
            for attempt in await list_attempts(client, slot_id=slot["id"])
        )


async def test_criterion_3_uncertain_dispatch_requires_resolution(
    tmp_path: Path,
) -> None:
    day = service_date()
    voice = RecordingVoiceCallAdapter(
        default_result=OutboundCallResult(
            accepted=False,
            uncertain=True,
            error_code="read_timeout",
            raw_message="Timeout sintético del proveedor.",
        )
    )
    app, _ = build_app(tmp_path / "criterion-3-uncertain.db", voice=voice)

    async with running_client(app) as client:
        table = await create_table(
            client,
            table_payload(day, auto_probe_on_at_risk=False),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C3-003",
                start_time="08:30",
                phone="+56900000107",
                identity_code="FICT-000107",
                full_name="Paciente Despacho Incierto",
            ),
        )
        contacted = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert contacted.status_code == 202, contacted.text
        attempt = contacted.json()["attempt"]
        assert attempt["technical_status"] == "dispatch_uncertain"
        assert len(voice.requests) == 1

        alerts = await list_alerts(client, slot_id=slot["id"])
        uncertain_alert = next(
            alert
            for alert in alerts
            if alert["category"] == "uncertain_provider_dispatch"
        )
        assert uncertain_alert["status"] == "open"

        await tick(app)
        assert len(voice.requests) == 1
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert len(attempts) == 1
        assert attempts[0]["technical_status"] == "dispatch_uncertain"

        retry = await client.post(
            f"/api/v1/attempts/{attempt['id']}/retry-now",
            json={"reason": "Intento de reintento sobre un despacho incierto."},
            headers=headers(),
        )
        assert retry.status_code == 409, retry.text
        assert retry.json()["code"] == "INVALID_STATE_TRANSITION"

        resolved = await client.post(
            f"/api/v1/attempts/{attempt['id']}/resolve-uncertain",
            json={
                "resolution": "not_delivered",
                "notes": "El proveedor confirmó que no recibió la llamada.",
            },
            headers=headers(),
        )
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["technical_status"] == "cancelled"
        assert len(voice.requests) == 1

        attempts_after = await list_attempts(client, slot_id=slot["id"])
        assert any(
            item["technical_status"] == "scheduled" for item in attempts_after
        )
        alerts_after = await list_alerts(client, slot_id=slot["id"])
        assert all(
            alert["status"] != "open"
            for alert in alerts_after
            if alert["category"] == "uncertain_provider_dispatch"
        )


async def test_criterion_3_citation_expiry_promotes_then_exhausts_backups(
    tmp_path: Path,
) -> None:
    day = service_date()
    app, _ = build_app(tmp_path / "criterion-3-expiry.db")

    async with running_client(app) as client:
        table = await create_table(
            client,
            table_payload(
                day,
                auto_probe_on_at_risk=False,
                citation_timeout_minutes=5,
            ),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C3-004",
                start_time="08:30",
                phone="+56900000108",
                identity_code="FICT-000108",
                full_name="Paciente con Suplentes",
            ),
        )
        marked = await mark_at_risk(
            client,
            slot["id"],
            expected_version=slot["version"],
        )
        assert marked.status_code == 201, marked.text
        primary = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C3-001",
                phone="+56900000125",
                identity_code="FICT-000205",
                priority=1,
            ),
        )
        backup = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C3-002",
                phone="+56900000126",
                identity_code="FICT-000206",
                priority=2,
            ),
        )
        current_slot = await get_slot(client, slot["id"])
        approved = await approve(
            client,
            slot["id"],
            expected_version=current_slot["version"],
            primary=primary["id"],
            backups=[backup["id"]],
        )
        assert approved.status_code == 202, approved.text
        approved_body = approved.json()
        primary_offer = next(
            offer for offer in approved_body["offers"] if offer["rank_order"] == 0
        )

        declined = await record_offer_outcome(
            client,
            primary_offer["id"],
            expected_version=primary_offer["version"],
            outcome="citation_declined",
            notes="La candidata no puede asistir.",
        )
        assert declined.status_code == 200, declined.text
        assert declined.json()["offer"]["status"] == "citation_declined"
        promoted_offers = (await get_offers(client, slot["id"]))["offers"]
        promoted = next(offer for offer in promoted_offers if offer["rank_order"] == 1)
        assert promoted["status"] == "citation_in_progress"
        assert promoted["citation_deadline_at"] is not None
        primary_detail = await client.get(f"/api/v1/candidates/{primary['id']}")
        assert primary_detail.json()["active_commitment_slot_id"] is None

        deadline = datetime.fromisoformat(promoted["citation_deadline_at"])
        await tick(app, deadline + timedelta(seconds=1))

        final_slot = await get_slot(client, slot["id"])
        assert final_slot["status"] == "at_risk"
        assert final_slot["backups_exhausted"] is True
        final_offers = (await get_offers(client, slot["id"]))["offers"]
        statuses = {offer["id"]: offer["status"] for offer in final_offers}
        assert statuses[primary_offer["id"]] == "citation_declined"
        assert statuses[promoted["id"]] == "citation_expired"
        assert all(offer["closed_at"] is not None for offer in final_offers)

        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "cutoff_unconfirmed"
            and "suplentes" in alert["reason"]
            and alert["status"] == "open"
            for alert in alerts
        )
        assert not any(
            attempt["technical_status"] == "scheduled"
            and attempt["purpose"] == "citation"
            for attempt in await list_attempts(client, slot_id=slot["id"])
        )


async def test_criterion_3_late_original_does_not_displace_replacement(
    tmp_path: Path,
) -> None:
    day = service_date()
    app, _ = build_app(tmp_path / "criterion-3-late.db")

    async with running_client(app) as client:
        table = await create_table(
            client,
            table_payload(day, auto_probe_on_at_risk=False),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C3-005",
                start_time="08:30",
                phone="+56900000109",
                identity_code="FICT-000109",
                full_name="Paciente Original Tardío",
            ),
        )
        marked = await mark_at_risk(
            client,
            slot["id"],
            expected_version=slot["version"],
        )
        assert marked.status_code == 201, marked.text
        slot_detail = await get_slot(client, slot["id"])
        original = slot_detail["original_case"]
        postponed = await record_case_outcome(
            client,
            slot["id"],
            case_id=original["id"],
            expected_version=original["version"],
            outcome="postponed",
        )
        assert postponed.status_code == 200, postponed.text
        assert postponed.json()["case"]["status"] == "postponed"

        candidate = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C3-003",
                phone="+56900000127",
                identity_code="FICT-000207",
                priority=1,
            ),
        )
        current_slot = await get_slot(client, slot["id"])
        approved = await approve(
            client,
            slot["id"],
            expected_version=current_slot["version"],
            primary=candidate["id"],
            backups=[],
        )
        assert approved.status_code == 202, approved.text
        primary_offer = next(
            offer for offer in approved.json()["offers"] if offer["rank_order"] == 0
        )
        confirmed = await record_offer_outcome(
            client,
            primary_offer["id"],
            expected_version=primary_offer["version"],
            outcome="citation_confirmed",
            notes="Citación confirmada.",
        )
        assert confirmed.status_code == 200, confirmed.text
        assert confirmed.json()["slot"]["status"] == "reassigned"
        assert confirmed.json()["slot"]["assignment_origin"] == "replacement"

        reassigned_slot = await get_slot(client, slot["id"])
        assert reassigned_slot["original_case"]["status"] == "pending_reschedule"
        late_case = reassigned_slot["original_case"]
        late = await record_case_outcome(
            client,
            slot["id"],
            case_id=late_case["id"],
            expected_version=late_case["version"],
            outcome="confirmed",
        )
        assert late.status_code == 200, late.text
        assert late.json()["case"]["late_reappearance"] is True
        assert late.json()["case"]["status"] == "pending_reschedule"

        after_late = await get_slot(client, slot["id"])
        assert after_late["status"] == "reassigned"
        assert after_late["assignment_origin"] == "replacement"
        assert after_late["active_case"]["candidate_id"] == candidate["id"]
        assert after_late["original_case"]["late_reappearance"] is True
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "late_original_reappearance"
            and alert["severity"] == "medium"
            for alert in alerts
        )
        assert any(
            event["event_type"] == "late_original_reappearance"
            for event in await list_events(client, slot_id=slot["id"])
        )


# ---------------------------------------------------------------------------
# Criterio 4: bloqueo de teléfonos sintéticos en modo live
# ---------------------------------------------------------------------------


async def test_criterion_4_synthetic_phone_live_vs_mock(tmp_path: Path) -> None:
    day = service_date()

    live_app, live_voice = build_app(
        tmp_path / "criterion-4-live.db",
        voice_provider_mode="live",
    )
    async with running_client(live_app) as client:
        table = await create_table(client, table_payload(day))
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C4-001",
                start_time="08:30",
                phone="+56900000110",
                identity_code="FICT-000110",
                full_name="Paciente Sintético Live",
            ),
        )
        blocked = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert blocked.status_code == 422, blocked.text
        assert blocked.json()["code"] == "SYNTHETIC_PHONE_NOT_CALLABLE"
        assert live_voice.requests == []

        batch = await client.post(
            f"/api/v1/tables/{table['id']}/contact-batch",
            json={
                "expected_version": table["version"],
                "purpose": "confirmation",
                "slot_ids": [slot["id"]],
            },
            headers=headers(),
        )
        assert batch.status_code == 422, batch.text
        assert batch.json()["code"] == "SYNTHETIC_PHONE_NOT_CALLABLE"
        assert live_voice.requests == []

        attempts = await client.get("/api/v1/attempts")
        assert attempts.status_code == 200
        assert attempts.json()["total"] == 0
        events = await list_events(client, table_id=table["id"])
        assert not any(
            event["event_type"].startswith("contact_attempt")
            for event in events
        )
        decisions = await client.get(
            "/api/v1/decisions", params={"table_id": table["id"]}
        )
        assert decisions.status_code == 200
        assert decisions.json()["total"] == 0

    mock_app, mock_voice = build_app(tmp_path / "criterion-4-mock.db")
    async with running_client(mock_app) as client:
        table = await create_table(client, table_payload(day))
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C4-002",
                start_time="08:30",
                phone="+56900000110",
                identity_code="FICT-000110",
                full_name="Paciente Sintético Mock",
            ),
        )
        allowed = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert allowed.status_code == 202, allowed.text
        assert len(mock_voice.requests) == 1
        await tick(mock_app)
        assert (await get_slot(client, slot["id"]))["status"] == "confirmed"


# ---------------------------------------------------------------------------
# Criterio 5: reinicio y concurrencia real sobre SQLite WAL
# ---------------------------------------------------------------------------


async def test_criterion_5_restart_preserves_inflight_state(tmp_path: Path) -> None:
    day = service_date()
    database_path = tmp_path / "criterion-5-restart.db"
    first_app, first_voice = build_app(
        database_path,
        voice=RecordingVoiceCallAdapter(default_conversation=pending_conversation()),
    )

    async with running_client(first_app) as client:
        table = await create_table(
            client,
            table_payload(
                day,
                auto_probe_on_at_risk=False,
                interval_minutes=60,
            ),
        )
        first_slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C5-001",
                start_time="08:30",
                phone="+56900000111",
                identity_code="FICT-000111",
                full_name="Paciente en Curso",
            ),
        )
        second_slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C5-002",
                start_time="10:30",
                phone="+56900000112",
                identity_code="FICT-000112",
                full_name="Paciente Programado",
            ),
        )
        contacted = await client.post(
            f"/api/v1/slots/{first_slot['id']}/contact",
            json={"expected_version": first_slot["version"], "purpose": "confirmation"},
            headers=headers(),
        )
        assert contacted.status_code == 202, contacted.text
        assert contacted.json()["attempt"]["technical_status"] == "in_progress"
        assert len(first_voice.requests) == 1

        first_detail = await get_slot(client, first_slot["id"])
        second_detail = await get_slot(client, second_slot["id"])
        now = now_santiago()
        async with first_app.state.session_factory() as session:
            scheduled = ContactAttemptORM(
                case_id=second_detail["original_case"]["id"],
                slot_id=second_slot["id"],
                patient_id=second_detail["original_case"]["patient_id"],
                purpose="confirmation",
                channel="voice_outbound",
                technical_status="scheduled",
                extraction_status="not_applicable",
                attempt_number=1,
                scheduled_for=now + timedelta(hours=1),
                cutoff_at=now + timedelta(hours=4),
                destination_phone_e164=second_detail["original_case"]["patient"]["phone_e164"],
            )
            dispatching = ContactAttemptORM(
                case_id=first_detail["original_case"]["id"],
                slot_id=first_slot["id"],
                patient_id=first_detail["original_case"]["patient_id"],
                purpose="confirmation",
                channel="voice_outbound",
                technical_status="dispatching",
                extraction_status="not_applicable",
                attempt_number=2,
                scheduled_for=now,
                cutoff_at=now + timedelta(hours=4),
                started_at=now,
                destination_phone_e164=first_detail["original_case"]["patient"]["phone_e164"],
            )
            session.add_all([scheduled, dispatching])
            await session.commit()
            scheduled_id = scheduled.id
            dispatching_id = dispatching.id
            in_progress_id = contacted.json()["attempt"]["id"]

        before_restart = await list_attempts(client, table_id=table["id"])
        assert {item["id"] for item in before_restart} == {
            in_progress_id,
            scheduled_id,
            dispatching_id,
        }

    second_app, second_voice = build_app(
        database_path,
        voice=RecordingVoiceCallAdapter(default_conversation=usable_conversation()),
    )
    async with running_client(second_app) as client:
        assert second_voice.requests == []
        await second_app.state.scheduler.recover_on_startup()
        await tick(second_app)

        assert second_voice.requests == []
        attempts = await list_attempts(client, table_id=table["id"])
        by_id = {attempt["id"]: attempt for attempt in attempts}
        assert set(by_id) == {in_progress_id, scheduled_id, dispatching_id}
        assert by_id[in_progress_id]["technical_status"] == "completed"
        assert by_id[in_progress_id]["conversational_outcome"] == "confirmed"
        assert by_id[dispatching_id]["technical_status"] == "dispatch_uncertain"
        assert by_id[scheduled_id]["technical_status"] == "scheduled"

        first_after = await get_slot(client, first_slot["id"])
        assert first_after["status"] == "confirmed"
        alerts = await list_alerts(client, slot_id=first_slot["id"])
        assert any(
            alert["category"] == "uncertain_provider_dispatch"
            and alert["status"] == "open"
            for alert in alerts
        )

        await tick(second_app)
        stable = await list_attempts(client, table_id=table["id"])
        assert {item["id"] for item in stable} == {
            in_progress_id,
            scheduled_id,
            dispatching_id,
        }
        assert second_voice.requests == []


async def test_criterion_5_sqlite_wal_concurrent_approvals(tmp_path: Path) -> None:
    day = service_date()
    database_path = tmp_path / "criterion-5-concurrency.db"
    app, _ = build_app(database_path)

    async with running_client(app) as client:
        with sqlite3.connect(database_path) as connection:
            journal_mode = connection.execute("PRAGMA journal_mode").fetchone()[0]
        assert str(journal_mode).lower() == "wal"

        table = await create_table(
            client,
            table_payload(day, auto_probe_on_at_risk=False),
        )
        slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C5-003",
                start_time="08:30",
                phone="+56900000113",
                identity_code="FICT-000113",
                full_name="Paciente Concurrencia",
            ),
        )
        marked = await mark_at_risk(
            client,
            slot["id"],
            expected_version=slot["version"],
        )
        assert marked.status_code == 201, marked.text
        primary = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C5-001",
                phone="+56900000131",
                identity_code="FICT-000211",
                priority=1,
            ),
        )
        backup = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C5-002",
                phone="+56900000132",
                identity_code="FICT-000212",
                priority=2,
            ),
        )
        current_slot = await get_slot(client, slot["id"])
        offers = await start_probes(
            client,
            slot["id"],
            expected_version=current_slot["version"],
        )
        await mark_probes_available(client, offers)
        current_slot = await get_slot(client, slot["id"])
        payload = {
            "expected_version": current_slot["version"],
            "primary_candidate_id": primary["id"],
            "backup_candidate_ids": [backup["id"]],
            "allow_reserve": False,
            "reason": "Aprobación concurrente.",
        }
        first_key = new_key()
        second_key = new_key()
        responses = await asyncio.gather(
            client.post(
                f"/api/v1/slots/{slot['id']}/approve-replacement",
                json=payload,
                headers=headers(first_key),
            ),
            client.post(
                f"/api/v1/slots/{slot['id']}/approve-replacement",
                json=payload,
                headers=headers(second_key),
            ),
        )
        statuses = sorted(response.status_code for response in responses)
        assert statuses == [202, 409], [response.text for response in responses]
        winner = next(response for response in responses if response.status_code == 202)
        loser = next(response for response in responses if response.status_code == 409)
        assert winner.json()["slot"]["status"] == "reassignment_pending"
        assert loser.json()["code"] in {
            "VERSION_CONFLICT",
            "SLOT_ALREADY_ASSIGNED",
        }
        assert "database is locked" not in loser.text.lower()

        offers_after = (await get_offers(client, slot["id"]))["offers"]
        assert len(offers_after) == 2
        events = await list_events(client, slot_id=slot["id"])
        assert sum(
            event["event_type"] == "replacement_approved" for event in events
        ) == 1

        replay_slot = await create_slot(
            client,
            table["id"],
            slot_payload(
                day,
                external_row_id="EXT-E2E-C5-004",
                start_time="14:00",
                phone="+56900000114",
                identity_code="FICT-000114",
                full_name="Paciente Replay",
            ),
        )
        replay_marked = await mark_at_risk(
            client,
            replay_slot["id"],
            expected_version=replay_slot["version"],
        )
        assert replay_marked.status_code == 201, replay_marked.text
        replay_candidate = await create_candidate(
            client,
            candidate_payload(
                day,
                external_candidate_id="CAND-C5-003",
                phone="+56900000133",
                identity_code="FICT-000213",
                priority=1,
            ),
        )
        replay_current = await get_slot(client, replay_slot["id"])
        replay_payload = {
            "expected_version": replay_current["version"],
            "primary_candidate_id": replay_candidate["id"],
            "backup_candidate_ids": [],
            "allow_reserve": False,
            "reason": "Replay idempotente concurrente.",
        }
        replay_key = new_key()
        replayed = await asyncio.gather(
            client.post(
                f"/api/v1/slots/{replay_slot['id']}/approve-replacement",
                json=replay_payload,
                headers=headers(replay_key),
            ),
            client.post(
                f"/api/v1/slots/{replay_slot['id']}/approve-replacement",
                json=replay_payload,
                headers=headers(replay_key),
            ),
        )
        assert [response.status_code for response in replayed] == [202, 202]
        assert replayed[0].json() == replayed[1].json()
        replay_offers = (await get_offers(client, replay_slot["id"]))["offers"]
        assert len(replay_offers) == 1
        replay_events = await list_events(client, slot_id=replay_slot["id"])
        assert sum(
            event["event_type"] == "replacement_approved"
            for event in replay_events
        ) == 1

        final_replay_slot = await get_slot(client, replay_slot["id"])
        assert final_replay_slot["version"] == replay_current["version"] + 1
