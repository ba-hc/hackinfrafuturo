"""Pruebas de integración de la Unidad 4: orquestación transaccional y scheduler.

Todas las pruebas son offline: los puertos de voz, telefonía y extracción se
reemplazan por doubles en memoria. No se realiza ninguna llamada de red.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

from app.adapters.mistral import ExtractionValidationError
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
from app.core.errors import ProviderUnavailableError
from app.core.time import now_santiago
from app.db.models import (
    CandidateORM,
    ContactAttemptORM,
)
from app.main import create_app
from app.schemas.common import (
    AnsweredByType,
    ConversationalOutcome,
)
from app.schemas.entities import ExtractedPayload, ReportedPreparation

BACKEND_DIR = Path(__file__).resolve().parents[2]
SERVICE_DATE = (now_santiago().date() + timedelta(days=1)).isoformat()
RETRY_POLICY = {
    "window_start_at": f"{SERVICE_DATE}T00:00:00-03:00",
    "cutoff_at": f"{SERVICE_DATE}T23:00:00-03:00",
    "interval_minutes": 10,
    "max_attempts": 4,
    "citation_timeout_minutes": 15,
    "auto_probe_on_at_risk": False,
}


class RecordingVoiceCallAdapter(MockVoiceCallAdapter):
    """Mock de voz que registra cada despacho solicitado."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.requests: list[OutboundCallRequest] = []

    async def start_outbound_call(
        self, request: OutboundCallRequest
    ) -> OutboundCallResult:
        self.requests.append(request)
        return await super().start_outbound_call(request)

    def configure_conversation(
        self, conversation_id: str, detail: ConversationDetail
    ) -> None:
        self._conversations_by_id[conversation_id] = detail


class RecordingTranscriptExtractor(MockTranscriptExtractorAdapter):
    """Mock de extracción que registra las transcripciones procesadas."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.transcripts: list[str] = []

    async def extract(
        self, transcript_text: str, purpose: Any
    ) -> TranscriptExtractionResult:
        self.transcripts.append(transcript_text)
        return await super().extract(transcript_text, purpose)


class RaisingTranscriptExtractor(MockTranscriptExtractorAdapter):
    def __init__(self, error: Exception) -> None:
        super().__init__()
        self.error = error
        self.calls = 0

    async def extract(
        self, transcript_text: str, purpose: Any
    ) -> TranscriptExtractionResult:
        self.calls += 1
        raise self.error


class RecordingTelephonyLookup(MockTelephonyLookupAdapter):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.calls: list[str] = []

    async def get_call_status(self, call_sid: str) -> TwilioCallStatus:
        self.calls.append(call_sid)
        return await super().get_call_status(call_sid)


def new_key() -> str:
    return str(uuid4())


def headers(key: str | None = None) -> dict[str, str]:
    return {"Idempotency-Key": key or new_key()}


def confirmed_extraction() -> TranscriptExtractionResult:
    return TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.CONFIRMED,
        extracted_payload=ExtractedPayload(
            identity_verified=True,
            answered_by_type=AnsweredByType.PATIENT,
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
        transcript_summary="Confirmación sintética de prueba.",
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
        transcript_summary="Riesgo grave reportado; se cortó el guion.",
    )


def build_app(
    database_path: Path,
    *,
    voice_provider_mode: str = "mock",
    voice: MockVoiceCallAdapter | None = None,
    telephony: MockTelephonyLookupAdapter | None = None,
    extractor: MockTranscriptExtractorAdapter | None = None,
    retry_policy: dict[str, Any] | None = None,
) -> tuple[Any, RecordingVoiceCallAdapter, RecordingTelephonyLookup, RecordingTranscriptExtractor]:
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{database_path}",
        voice_provider_mode=voice_provider_mode,
        scheduler_poll_interval_seconds=3600,
    )
    app = create_app(settings, enable_scheduler=False)
    resolved_voice = voice or RecordingVoiceCallAdapter()
    resolved_telephony = telephony or RecordingTelephonyLookup()
    resolved_extractor = extractor or RecordingTranscriptExtractor()
    app.state.voice_call = resolved_voice
    app.state.telephony_lookup = resolved_telephony
    app.state.transcript_extractor = resolved_extractor
    app.state.retry_policy = retry_policy
    return app, resolved_voice, resolved_telephony, resolved_extractor


@asynccontextmanager
async def running_client(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://127.0.0.1:8000"
        ) as client:
            yield client


def table_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "title": "Tabla quirúrgica Unidad 4",
        "service_date": SERVICE_DATE,
        "mode": "daily",
        "script_guidance": "Confirmar identidad y leer las indicaciones del guion.",
        "retry_policy": dict(RETRY_POLICY),
    }
    payload.update(overrides)
    return payload


def slot_payload(
    *,
    external_row_id: str = "EXT-U4-001",
    start_time: str = "08:30",
    patient: dict[str, Any] | None = None,
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "external_row_id": external_row_id,
        "service_date": SERVICE_DATE,
        "operating_room": "Pabellón 3",
        "block_code": "PAB-3-M",
        "start_time": start_time,
        "duration_minutes": 90,
        "specialty": "traumatology",
        "procedure_name": "Artroscopía de rodilla",
        "preop_instructions": "Presentarse en ayunas desde las 00:00.",
        "patient": patient
        or {
            "full_name": "Paciente Original Sintético",
            "phone_e164": "+56900000101",
            "birth_date": "1985-04-12",
            "identity_code": "FICT-000101",
            "authorized_representative": None,
        },
        "requirements": {
            "requires_bed": False,
            "bed_type": None,
            "bed_available": True,
            "required_supplies": [],
            "supplies_available": True,
        },
    }
    payload.update(overrides)
    return payload


def candidate_payload(
    *,
    phone: str = "+56900000121",
    identity_code: str = "FICT-000201",
    priority: int = 1,
    is_reserve: bool = False,
    specialty: str = "traumatology",
    compatible_blocks: list[str] | None = None,
    preparation_valid_until: str | None = None,
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "external_candidate_id": None,
        "patient": {
            "full_name": f"Candidato Sintético {phone[-3:]}",
            "phone_e164": phone,
            "birth_date": "1980-01-01",
            "identity_code": identity_code,
            "authorized_representative": None,
        },
        "specialty": specialty,
        "compatible_blocks": compatible_blocks or ["PAB-3-M"],
        "estimated_duration_minutes": 60,
        "preparation_valid_until": (
            preparation_valid_until or f"{SERVICE_DATE}T23:00:00-03:00"
        ),
        "required_notice_margin_minutes": 0,
        "requires_bed": False,
        "bed_type": None,
        "required_supplies": [],
        "priority": priority,
        "is_reserve": is_reserve,
    }
    payload.update(overrides)
    return payload


async def create_table(
    client: httpx.AsyncClient, *, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/tables",
        json=payload or table_payload(),
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_slot(
    client: httpx.AsyncClient,
    table_id: str,
    *,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    response = await client.post(
        f"/api/v1/tables/{table_id}/slots",
        json=payload or slot_payload(),
        headers=headers(),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_candidate(
    client: httpx.AsyncClient, *, payload: dict[str, Any] | None = None
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/candidates",
        json=payload or candidate_payload(),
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


async def list_attempts(
    client: httpx.AsyncClient, **params: Any
) -> list[dict[str, Any]]:
    response = await client.get("/api/v1/attempts", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def list_alerts(client: httpx.AsyncClient, **params: Any) -> list[dict[str, Any]]:
    response = await client.get("/api/v1/alerts", params=params)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def tick(app: Any, now: datetime | None = None) -> None:
    await app.state.scheduler.tick(now or now_santiago())


async def contact_slot(
    client: httpx.AsyncClient,
    slot_id: str,
    *,
    key: str | None = None,
    expected_version: int = 1,
    purpose: str = "confirmation",
) -> httpx.Response:
    return await client.post(
        f"/api/v1/slots/{slot_id}/contact",
        json={"expected_version": expected_version, "purpose": purpose},
        headers=headers(key),
    )


async def mark_at_risk(
    client: httpx.AsyncClient, slot_id: str, *, expected_version: int = 1
) -> httpx.Response:
    return await client.post(
        f"/api/v1/slots/{slot_id}/decisions",
        json={
            "expected_version": expected_version,
            "decision_type": "mark_slot_at_risk",
            "reason": "Cupo marcado en riesgo para la prueba.",
        },
        headers=headers(),
    )


async def record_manual_outcome(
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
            "notes": "Registro manual de prueba.",
            "verbatim_quote": "Cita sintética de prueba.",
        },
        headers=headers(key),
    )


async def setup_at_risk_slot(
    client: httpx.AsyncClient,
    *,
    auto_probe: bool = False,
    max_attempts: int = 4,
) -> dict[str, Any]:
    table = await create_table(
        client,
        payload=table_payload(
            retry_policy={
                **RETRY_POLICY,
                "auto_probe_on_at_risk": auto_probe,
                "max_attempts": max_attempts,
            }
        ),
    )
    slot = await create_slot(client, table["id"])
    response = await mark_at_risk(client, slot["id"])
    assert response.status_code == 201, response.text
    return await get_slot(client, slot["id"])


# ---------------------------------------------------------------------------
# Contacto del original
# ---------------------------------------------------------------------------


async def test_contact_confirms_original_and_idempotent_replay_does_not_repeat_call(
    tmp_path: Path,
) -> None:
    app, voice, _, extractor = build_app(tmp_path / "confirm.db")
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        key = new_key()

        response = await contact_slot(client, slot["id"], key=key)
        assert response.status_code == 202, response.text
        dispatched = response.json()
        assert dispatched["attempt"]["technical_status"] == "in_progress"
        assert len(voice.requests) == 1

        await tick(app)
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "confirmed"
        assert detail["active_case"]["status"] == "confirmed"
        case = detail["active_case"]
        assert case["identity_verified"] is True
        assert case["reported_preparation"]["attendance_confirmed"] is True
        assert case["reported_preparation"]["key_instruction_repeated"] is True
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert len(attempts) == 1
        assert attempts[0]["technical_status"] == "completed"
        assert attempts[0]["conversational_outcome"] == "confirmed"
        assert attempts[0]["extraction_status"] == "valid"
        assert extractor.transcripts

        replay = await contact_slot(client, slot["id"], key=key)
        assert replay.status_code == 202, replay.text
        assert len(voice.requests) == 1
        assert replay.json()["attempt"]["id"] == dispatched["attempt"]["id"]


async def test_contact_rejects_synthetic_phone_in_live_mode_before_calling(
    tmp_path: Path,
) -> None:
    app, voice, _, _ = build_app(
        tmp_path / "live.db", voice_provider_mode="live"
    )
    async with running_client(app) as client:
        table = await create_table(client)
        first = await create_slot(client, table["id"])
        second = await create_slot(
            client,
            table["id"],
            payload=slot_payload(
                external_row_id="EXT-U4-002",
                start_time="10:30",
                patient={
                    "full_name": "Paciente Sintético Dos",
                    "phone_e164": "+56900000102",
                    "birth_date": "1986-02-02",
                    "identity_code": "FICT-000102",
                    "authorized_representative": None,
                },
            ),
        )

        response = await contact_slot(client, first["id"])
        assert response.status_code == 422, response.text
        assert response.json()["code"] == "SYNTHETIC_PHONE_NOT_CALLABLE"
        assert voice.requests == []
        assert await list_attempts(client) == []

        batch = await client.post(
            f"/api/v1/tables/{table['id']}/contact-batch",
            json={
                "expected_version": 1,
                "purpose": "confirmation",
                "slot_ids": [first["id"], second["id"]],
            },
            headers=headers(),
        )
        assert batch.status_code == 422, batch.text
        assert batch.json()["code"] == "SYNTHETIC_PHONE_NOT_CALLABLE"
        assert voice.requests == []


async def test_scheduler_blocks_synthetic_probes_without_stopping_queue(
    tmp_path: Path,
) -> None:
    app, voice, _, _ = build_app(
        tmp_path / "scheduler-live.db", voice_provider_mode="live"
    )
    async with running_client(app) as client:
        table = await create_table(
            client,
            payload=table_payload(
                retry_policy={**RETRY_POLICY, "auto_probe_on_at_risk": True}
            ),
        )
        slot = await create_slot(client, table["id"])
        await create_candidate(client, payload=candidate_payload(priority=1))
        await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000122", identity_code="FICT-000202", priority=2
            ),
        )
        marked = await mark_at_risk(client, slot["id"])
        assert marked.status_code == 201, marked.text
        await tick(app)

        attempts = await list_attempts(client, slot_id=slot["id"])
        probes = [
            attempt
            for attempt in attempts
            if attempt["purpose"] == "availability_probe"
        ]
        assert len(probes) == 2
        assert all(
            attempt["technical_status"] == "provider_failed"
            for attempt in probes
        )
        assert voice.requests == []
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert sum(
            alert["category"] == "provider_or_extraction_failure"
            for alert in alerts
        ) == 2


async def test_voicemail_never_confirms_and_cutoff_triggers_auto_probe(
    tmp_path: Path,
) -> None:
    voicemail_conversation = ConversationDetail(
        conversation_id="ignored",
        status="done",
        transcript_text="Buzón de voz: deje su mensaje después del tono.",
        turns=[{"role": "user", "message": "Buzón de voz."}],
        has_usable_conversation=False,
    )
    voice = RecordingVoiceCallAdapter(
        default_conversation=voicemail_conversation
    )
    telephony = RecordingTelephonyLookup(
        default_status=TwilioCallStatus(
            call_sid="ignored",
            status="completed",
            answered_by="machine",
            duration_secs=3,
        )
    )
    app, _, _, _ = build_app(
        tmp_path / "voicemail.db",
        voice=voice,
        telephony=telephony,
        retry_policy={**RETRY_POLICY, "max_attempts": 2, "auto_probe_on_at_risk": True},
    )
    async with running_client(app) as client:
        table = await create_table(
            client,
            payload=table_payload(
                retry_policy={
                    **RETRY_POLICY,
                    "max_attempts": 2,
                    "auto_probe_on_at_risk": True,
                }
            ),
        )
        slot = await create_slot(client, table["id"])
        await create_candidate(client, payload=candidate_payload(priority=1))
        await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000122", identity_code="FICT-000202", priority=2
            ),
        )

        response = await contact_slot(client, slot["id"])
        assert response.status_code == 202, response.text
        await tick(app)

        attempts = await list_attempts(client, slot_id=slot["id"])
        first = next(a for a in attempts if a["attempt_number"] == 1)
        assert first["technical_status"] == "voicemail_or_no_conversation"
        assert first["conversational_outcome"] == "no_contact"
        assert first["next_retry_at"] is not None
        assert (await get_slot(client, slot["id"]))["status"] == "scheduled"
        assert any(a["technical_status"] == "scheduled" for a in attempts)

        next_due = datetime.fromisoformat(first["next_retry_at"]) + timedelta(seconds=1)
        await tick(app, next_due)

        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "at_risk"
        assert detail["original_case"]["status"] == "unconfirmed"
        assert detail["original_case"]["identity_verified"] is not True
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(a["category"] == "cutoff_unconfirmed" for a in alerts)
        offers = await list_offers(client, slot["id"])
        assert len(offers) == 2
        assert all(offer["stage"] == "probe" for offer in offers)
        probe_attempts = await list_attempts(client, slot_id=slot["id"])
        assert any(
            attempt["purpose"] == "availability_probe"
            and attempt["technical_status"] == "scheduled"
            for attempt in probe_attempts
        )


# ---------------------------------------------------------------------------
# Despacho incierto
# ---------------------------------------------------------------------------


async def test_contact_batch_dispatches_each_slot_and_is_idempotent(
    tmp_path: Path,
) -> None:
    app, voice, _, _ = build_app(tmp_path / "batch.db")
    async with running_client(app) as client:
        table = await create_table(client)
        first = await create_slot(client, table["id"])
        second = await create_slot(
            client,
            table["id"],
            payload=slot_payload(
                external_row_id="EXT-U4-BATCH-2",
                start_time="10:30",
                patient={
                    "full_name": "Paciente Sintético Batch",
                    "phone_e164": "+56900000102",
                    "birth_date": "1987-03-03",
                    "identity_code": "FICT-000103",
                    "authorized_representative": None,
                },
            ),
        )
        key = new_key()
        payload = {
            "expected_version": 1,
            "purpose": "confirmation",
            "slot_ids": [first["id"], second["id"]],
        }
        response = await client.post(
            f"/api/v1/tables/{table['id']}/contact-batch",
            json=payload,
            headers=headers(key),
        )
        assert response.status_code == 202, response.text
        body = response.json()
        assert len(body["attempts"]) == 2
        assert all(
            attempt["technical_status"] == "in_progress"
            for attempt in body["attempts"]
        )
        assert len(voice.requests) == 2

        replay = await client.post(
            f"/api/v1/tables/{table['id']}/contact-batch",
            json=payload,
            headers=headers(key),
        )
        assert replay.status_code == 202, replay.text
        assert replay.json() == body
        assert len(voice.requests) == 2


async def test_busy_and_no_answer_schedule_retries(
    tmp_path: Path,
) -> None:
    busy_telephony = RecordingTelephonyLookup(
        default_status=TwilioCallStatus(
            call_sid="ignored",
            status="busy",
            answered_by=None,
            duration_secs=None,
        )
    )
    unusable = ConversationDetail(
        conversation_id="ignored",
        status="done",
        has_usable_conversation=False,
    )
    busy_voice = RecordingVoiceCallAdapter(default_conversation=unusable)
    app, _, _, _ = build_app(
        tmp_path / "busy.db", voice=busy_voice, telephony=busy_telephony
    )
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        response = await contact_slot(client, slot["id"])
        assert response.status_code == 202, response.text
        await tick(app)
        attempts = await list_attempts(client, slot_id=slot["id"])
        first = next(
            attempt for attempt in attempts if attempt["attempt_number"] == 1
        )
        assert first["technical_status"] == "busy"
        assert first["next_retry_at"] is not None
        assert any(
            attempt["technical_status"] == "scheduled" for attempt in attempts
        )
        assert (await get_slot(client, slot["id"]))["status"] == "scheduled"

    no_answer_telephony = RecordingTelephonyLookup(
        default_status=TwilioCallStatus(
            call_sid="ignored",
            status="no-answer",
            answered_by=None,
            duration_secs=None,
        )
    )
    no_answer_voice = RecordingVoiceCallAdapter(default_conversation=unusable)
    app, _, _, _ = build_app(
        tmp_path / "no-answer.db",
        voice=no_answer_voice,
        telephony=no_answer_telephony,
    )
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        await tick(app)
        attempts = await list_attempts(client, slot_id=slot["id"])
        first = next(
            attempt for attempt in attempts if attempt["attempt_number"] == 1
        )
        assert first["technical_status"] == "no_answer"
        assert first["next_retry_at"] is not None


async def test_uncertain_dispatch_opens_alert_and_resolve_uncertain(
    tmp_path: Path,
) -> None:
    voice = RecordingVoiceCallAdapter(
        default_result=OutboundCallResult(
            accepted=False,
            uncertain=True,
            error_code="read_timeout",
            raw_message="timeout sintético",
        )
    )
    app, _, _, _ = build_app(tmp_path / "uncertain.db", voice=voice)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])

        response = await contact_slot(client, slot["id"])
        assert response.status_code == 202, response.text
        attempt = response.json()["attempt"]
        assert attempt["technical_status"] == "dispatch_uncertain"
        assert attempt["error_detail"]
        alerts = await list_alerts(client, slot_id=slot["id"])
        uncertain_alert = next(
            a for a in alerts if a["category"] == "uncertain_provider_dispatch"
        )
        assert uncertain_alert["status"] == "open"
        assert uncertain_alert["severity"] == "high"

        attempts = await list_attempts(client, slot_id=slot["id"])
        assert len(attempts) == 1

        resolved = await client.post(
            f"/api/v1/attempts/{attempt['id']}/resolve-uncertain",
            json={"resolution": "delivered", "notes": "Confirmado con el proveedor."},
            headers=headers(),
        )
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["technical_status"] == "in_progress"
        await tick(app)
        still_open = next(
            item
            for item in await list_attempts(client, slot_id=slot["id"])
            if item["id"] == attempt["id"]
        )
        assert still_open["technical_status"] == "in_progress"
        updated_alerts = await list_alerts(client, slot_id=slot["id"])
        assert all(
            alert["status"] != "open"
            for alert in updated_alerts
            if alert["category"] == "uncertain_provider_dispatch"
        )


async def test_uncertain_not_delivered_schedules_retry_without_blind_recall(
    tmp_path: Path,
) -> None:
    voice = RecordingVoiceCallAdapter(
        default_result=OutboundCallResult(
            accepted=False,
            uncertain=True,
            error_code="http_500",
        )
    )
    app, _, _, _ = build_app(tmp_path / "uncertain-retry.db", voice=voice)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        response = await contact_slot(client, slot["id"])
        attempt = response.json()["attempt"]

        resolved = await client.post(
            f"/api/v1/attempts/{attempt['id']}/resolve-uncertain",
            json={"resolution": "not_delivered", "notes": "El proveedor no recibió la llamada."},
            headers=headers(),
        )
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["technical_status"] == "cancelled"
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert any(a["technical_status"] == "scheduled" for a in attempts)
        assert len(voice.requests) == 1


# ---------------------------------------------------------------------------
# Riesgo crítico y fallos de extracción
# ---------------------------------------------------------------------------


async def test_critical_risk_stops_retries_and_creates_critical_alert(
    tmp_path: Path,
) -> None:
    extractor = RecordingTranscriptExtractor(default_result=critical_extraction())
    app, _, _, _ = build_app(tmp_path / "critical.db", extractor=extractor)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        response = await contact_slot(client, slot["id"])
        assert response.status_code == 202, response.text
        await tick(app)

        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "at_risk"
        assert detail["original_case"]["status"] == "alert_review"
        alerts = await list_alerts(client, slot_id=slot["id"])
        critical = next(a for a in alerts if a["category"] == "critical_risk")
        assert critical["severity"] == "critical"
        assert critical["verbatim_quote"] == (
            "Tengo dolor en el pecho y no puedo respirar bien."
        )
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert all(
            attempt["technical_status"]
            in {"completed", "cancelled", "stale_ignored"}
            for attempt in attempts
        )
        assert not any(a["technical_status"] == "scheduled" for a in attempts)


async def test_extraction_schema_failure_and_provider_failure_are_distinct(
    tmp_path: Path,
) -> None:
    schema_extractor = RaisingTranscriptExtractor(
        ExtractionValidationError("Esquema inválido.")
    )
    app, _, _, _ = build_app(tmp_path / "extract-schema.db", extractor=schema_extractor)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        await tick(app)
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert attempts[0]["extraction_status"] == "invalid_schema"
        assert attempts[0]["conversational_outcome"] != "confirmed"
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            a["category"] == "provider_or_extraction_failure" for a in alerts
        )
        assert (await get_slot(client, slot["id"]))["status"] != "confirmed"

    provider_extractor = RaisingTranscriptExtractor(
        ProviderUnavailableError("Timeout de red.")
    )
    app, _, _, _ = build_app(
        tmp_path / "extract-provider.db", extractor=provider_extractor
    )
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        await tick(app)
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert attempts[0]["extraction_status"] == "pending"
        assert attempts[0]["technical_status"] == "in_progress"
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            a["category"] == "provider_or_extraction_failure" for a in alerts
        )
        assert (await get_slot(client, slot["id"]))["status"] != "confirmed"


# ---------------------------------------------------------------------------
# Outcomes manuales y aviso de cambio
# ---------------------------------------------------------------------------


async def test_manual_outcome_validates_version_membership_and_terminal_state(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "manual.db")
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        other_slot = await create_slot(
            client,
            table["id"],
            payload=slot_payload(
                external_row_id="EXT-U4-OTHER", start_time="10:30"
            ),
        )
        detail = await get_slot(client, slot["id"])
        case_id = detail["original_case"]["id"]
        other_case_id = (await get_slot(client, other_slot["id"]))["original_case"]["id"]

        mismatch = await record_manual_outcome(
            client,
            slot["id"],
            case_id=other_case_id,
            expected_version=1,
            outcome="confirmed",
        )
        assert mismatch.status_code == 400, mismatch.text
        assert mismatch.json()["code"] == "VALIDATION_ERROR"

        stale = await record_manual_outcome(
            client,
            slot["id"],
            case_id=case_id,
            expected_version=99,
            outcome="confirmed",
        )
        assert stale.status_code == 409, stale.text
        assert stale.json()["code"] == "VERSION_CONFLICT"
        assert stale.json()["details"]["resource"] == "surgical_case"

        confirmed = await record_manual_outcome(
            client,
            slot["id"],
            case_id=case_id,
            expected_version=1,
            outcome="confirmed",
        )
        assert confirmed.status_code == 200, confirmed.text
        body = confirmed.json()
        assert body["case"]["status"] == "confirmed"
        assert body["attempt"]["channel"] == "human_record"
        assert body["attempt"]["technical_status"] == "recorded_manually"
        assert (await get_slot(client, slot["id"]))["status"] == "confirmed"

        slot_after_outcome = await get_slot(client, slot["id"])
        closed = await client.post(
            f"/api/v1/slots/{slot['id']}/close",
            json={
                "expected_version": slot_after_outcome["version"],
                "outcome": "completed",
            },
            headers=headers(),
        )
        assert closed.status_code == 200, closed.text
        closed_detail = await get_slot(client, slot["id"])
        terminal_outcome = await record_manual_outcome(
            client,
            slot["id"],
            case_id=case_id,
            expected_version=closed_detail["original_case"]["version"],
            outcome="postponed",
        )
        assert terminal_outcome.status_code == 409
        assert terminal_outcome.json()["code"] == "INVALID_STATE_TRANSITION"

        second_slot = await create_slot(
            client,
            table["id"],
            payload=slot_payload(
                external_row_id="EXT-U4-IDENTITY", start_time="13:00"
            ),
        )
        second_case = (await get_slot(client, second_slot["id"]))["original_case"]
        not_verified = await record_manual_outcome(
            client,
            second_slot["id"],
            case_id=second_case["id"],
            expected_version=second_case["version"],
            outcome="confirmed",
            identity_verified=False,
        )
        assert not_verified.status_code == 200, not_verified.text
        assert not_verified.json()["case"]["status"] == "alert_review"
        assert not_verified.json()["alert"] is not None
        assert not_verified.json()["alert"]["category"] == "identity_unverified"
        assert (await get_slot(client, second_slot["id"]))["status"] == "at_risk"


# ---------------------------------------------------------------------------
# Sondeos, aprobación, reservas y compromisos
# ---------------------------------------------------------------------------


async def list_offers(client: httpx.AsyncClient, slot_id: str) -> list[dict[str, Any]]:
    response = await client.get(f"/api/v1/slots/{slot_id}/offers")
    assert response.status_code == 200, response.text
    return response.json()["offers"]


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
            "reason": "Aprobación sintética de reemplazo.",
        },
        headers=headers(key),
    )


async def test_probes_approve_replacement_idempotency_and_version_conflict(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "approve.db")
    async with running_client(app) as client:
        slot = await setup_at_risk_slot(client)
        first = await create_candidate(client, payload=candidate_payload(priority=1))
        second = await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000122", identity_code="FICT-000202", priority=2
            ),
        )

        probes = await client.post(
            f"/api/v1/slots/{slot['id']}/probes",
            json={"expected_version": slot["version"]},
            headers=headers(),
        )
        assert probes.status_code == 202, probes.text
        offered = probes.json()["offers"]
        assert len(offered) == 2
        assert all(offer["stage"] == "probe" for offer in offered)
        assert all(offer["status"] == "probe_pending" for offer in offered)
        queued_attempts = await list_attempts(client, slot_id=slot["id"])
        assert sum(
            attempt["purpose"] == "availability_probe"
            and attempt["technical_status"] == "scheduled"
            for attempt in queued_attempts
        ) == 2

        for offer in offered:
            available = await client.post(
                f"/api/v1/offers/{offer['id']}/manual-outcome",
                json={
                    "expected_version": offer["version"],
                    "outcome": "probe_available",
                    "notes": "Disponibilidad confirmada por coordinación.",
                    "conditional_availability_notes": None,
                },
                headers=headers(),
            )
            assert available.status_code == 200, available.text
            assert available.json()["offer"]["status"] == "probe_available"

        key = new_key()
        response = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=first["id"],
            backups=[second["id"]],
            key=key,
        )
        assert response.status_code == 202, response.text
        body = response.json()
        assert body["slot"]["status"] == "reassignment_pending"
        assert body["slot"]["version"] == slot["version"] + 1
        assert body["citation_deadline_at"] is not None
        primary_offer = next(
            offer for offer in body["offers"] if offer["rank_order"] == 0
        )
        backup_offer = next(
            offer for offer in body["offers"] if offer["rank_order"] == 1
        )
        assert primary_offer["status"] == "citation_in_progress"
        assert backup_offer["status"] == "approved_queued_backup"
        assert primary_offer["candidate"]["status"] == "cited"
        assert backup_offer["candidate"]["status"] == "committed"
        citation_attempts = await list_attempts(client, slot_id=slot["id"])
        assert any(
            attempt["purpose"] == "citation"
            and attempt["technical_status"] == "scheduled"
            for attempt in citation_attempts
        )

        replay = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=first["id"],
            backups=[second["id"]],
            key=key,
        )
        assert replay.status_code == 202, replay.text
        assert replay.json() == body
        assert len(await list_offers(client, slot["id"])) == 2

        already = await approve(
            client,
            slot["id"],
            expected_version=body["slot"]["version"],
            primary=first["id"],
            backups=[second["id"]],
        )
        assert already.status_code == 409, already.text
        assert already.json()["code"] == "SLOT_ALREADY_ASSIGNED"

        stale = await approve(
            client,
            slot["id"],
            expected_version=slot["version"] - 1,
            primary=first["id"],
            backups=[second["id"]],
        )
        assert stale.status_code == 409, stale.text
        assert stale.json()["code"] == "VERSION_CONFLICT"


async def test_approve_rejects_commitment_conflict_and_unauthorized_reserve(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "conflicts.db")
    async with running_client(app) as client:
        table = await create_table(client)
        first_slot = await create_slot(client, table["id"])
        second_slot = await create_slot(
            client,
            table["id"],
            payload=slot_payload(
                external_row_id="EXT-U4-SECOND",
                start_time="10:30",
                patient={
                    "full_name": "Paciente Sintético Segundo",
                    "phone_e164": "+56900000102",
                    "birth_date": "1986-02-02",
                    "identity_code": "FICT-000102",
                    "authorized_representative": None,
                },
            ),
        )
        assert (await mark_at_risk(client, first_slot["id"])).status_code == 201
        assert (await mark_at_risk(client, second_slot["id"])).status_code == 201
        first_slot = await get_slot(client, first_slot["id"])
        second_slot = await get_slot(client, second_slot["id"])
        candidate = await create_candidate(client)

        approved = await approve(
            client,
            first_slot["id"],
            expected_version=first_slot["version"],
            primary=candidate["id"],
            backups=[],
        )
        assert approved.status_code == 202, approved.text

        conflict = await approve(
            client,
            second_slot["id"],
            expected_version=second_slot["version"],
            primary=candidate["id"],
            backups=[],
        )
        assert conflict.status_code == 409, conflict.text
        assert conflict.json()["code"] == "CANDIDATE_COMMITMENT_CONFLICT"
        assert conflict.json()["details"]["candidate_id"] == candidate["id"]

        reserve = await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000123",
                identity_code="FICT-000203",
                priority=3,
                is_reserve=True,
            ),
        )
        blocked = await approve(
            client,
            second_slot["id"],
            expected_version=second_slot["version"],
            primary=reserve["id"],
            backups=[],
            allow_reserve=False,
        )
        assert blocked.status_code == 409, blocked.text
        assert blocked.json()["code"] == "CANDIDATE_NOT_ELIGIBLE"

        allowed = await approve(
            client,
            second_slot["id"],
            expected_version=second_slot["version"],
            primary=reserve["id"],
            backups=[],
            allow_reserve=True,
        )
        assert allowed.status_code == 202, allowed.text


# ---------------------------------------------------------------------------
# Citación: vencimiento, promoción y agotamiento de suplentes
# ---------------------------------------------------------------------------


async def test_citation_expiry_releases_commitment_and_promotes_backup(
    tmp_path: Path,
) -> None:
    voice = RecordingVoiceCallAdapter(
        default_conversation=ConversationDetail(
            conversation_id="ignored",
            status="in_progress",
            has_usable_conversation=False,
        )
    )
    app, _, _, _ = build_app(tmp_path / "citation-expiry.db", voice=voice)
    async with running_client(app) as client:
        slot = await setup_at_risk_slot(client)
        primary = await create_candidate(client, payload=candidate_payload(priority=1))
        backup = await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000122", identity_code="FICT-000202", priority=2
            ),
        )
        approved = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=primary["id"],
            backups=[backup["id"]],
        )
        assert approved.status_code == 202, approved.text
        primary_offer = next(
            offer for offer in approved.json()["offers"] if offer["rank_order"] == 0
        )
        deadline = datetime.fromisoformat(primary_offer["citation_deadline_at"])

        await tick(app, deadline + timedelta(seconds=1))

        offers = await list_offers(client, slot["id"])
        expired = next(offer for offer in offers if offer["rank_order"] == 0)
        promoted = next(offer for offer in offers if offer["rank_order"] == 1)
        assert expired["status"] == "citation_expired"
        assert expired["closed_reason"] == "citation_timeout"
        assert expired["closed_at"] is not None
        assert expired["candidate"]["status"] == "available"
        assert promoted["status"] == "citation_in_progress"
        assert promoted["candidate"]["status"] == "cited"
        assert promoted["citation_deadline_at"] is not None
        assert datetime.fromisoformat(
            promoted["citation_deadline_at"]
        ) > deadline
        offers_response = await client.get(f"/api/v1/slots/{slot['id']}/offers")
        assert offers_response.status_code == 200, offers_response.text
        approval = offers_response.json()["approval"]
        assert approval is not None
        assert datetime.fromisoformat(
            approval["citation_deadline_at"]
        ) == datetime.fromisoformat(promoted["citation_deadline_at"])
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert any(
            attempt["purpose"] == "citation"
            and attempt["technical_status"] in {"scheduled", "in_progress"}
            and attempt["offer_id"] == promoted["id"]
            for attempt in attempts
        )

        # El candidato saliente quedó libre antes de promover al suplente.
        async with app.state.session_factory() as session:
            primary_candidate = await session.get(CandidateORM, primary["id"])
            assert primary_candidate is not None
            assert primary_candidate.active_commitment_slot_id is None

        final_deadline = datetime.fromisoformat(promoted["citation_deadline_at"])
        await tick(app, final_deadline + timedelta(seconds=1))
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "at_risk"
        assert detail["backups_exhausted"] is True
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "cutoff_unconfirmed"
            and "suplentes" in alert["reason"]
            and alert["status"] == "open"
            for alert in alerts
        )


# ---------------------------------------------------------------------------
# Reaparición tardía, confirmación de citación y aviso de cambio
# ---------------------------------------------------------------------------


async def test_citation_declined_promotes_backup(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "citation-declined.db")
    async with running_client(app) as client:
        slot = await setup_at_risk_slot(client)
        primary = await create_candidate(client, payload=candidate_payload(priority=1))
        backup = await create_candidate(
            client,
            payload=candidate_payload(
                phone="+56900000122", identity_code="FICT-000202", priority=2
            ),
        )
        approved = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=primary["id"],
            backups=[backup["id"]],
        )
        assert approved.status_code == 202, approved.text
        primary_offer = next(
            offer for offer in approved.json()["offers"] if offer["rank_order"] == 0
        )

        declined = await client.post(
            f"/api/v1/offers/{primary_offer['id']}/manual-outcome",
            json={
                "expected_version": primary_offer["version"],
                "outcome": "citation_declined",
                "notes": "La candidata no puede asistir.",
                "conditional_availability_notes": None,
            },
            headers=headers(),
        )
        assert declined.status_code == 200, declined.text
        body = declined.json()
        assert body["offer"]["status"] == "citation_declined"
        assert body["offer"]["closed_reason"] == "La candidata no puede asistir."
        offers = await list_offers(client, slot["id"])
        promoted = next(offer for offer in offers if offer["rank_order"] == 1)
        assert promoted["status"] == "citation_in_progress"
        assert promoted["candidate"]["status"] == "cited"
        assert any(
            attempt["purpose"] == "citation"
            and attempt["technical_status"] == "scheduled"
            and attempt["offer_id"] == promoted["id"]
            for attempt in await list_attempts(client, slot_id=slot["id"])
        )


async def test_late_original_reappearance_does_not_displace_replacement_and_revert_is_blocked(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "late-original.db")
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await mark_at_risk(client, slot["id"])
        slot = await get_slot(client, slot["id"])
        original = slot["original_case"]

        postponed = await record_manual_outcome(
            client,
            slot["id"],
            case_id=original["id"],
            expected_version=original["version"],
            outcome="postponed",
        )
        assert postponed.status_code == 200, postponed.text
        slot = await get_slot(client, slot["id"])
        original = slot["original_case"]
        assert original["status"] == "postponed"
        assert slot["status"] == "at_risk"

        candidate = await create_candidate(client)
        approved = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=candidate["id"],
            backups=[],
        )
        assert approved.status_code == 202, approved.text
        slot = await get_slot(client, slot["id"])
        assert slot["status"] == "reassignment_pending"
        original = slot["original_case"]

        late = await record_manual_outcome(
            client,
            slot["id"],
            case_id=original["id"],
            expected_version=original["version"],
            outcome="confirmed",
        )
        assert late.status_code == 200, late.text
        assert late.json()["case"]["late_reappearance"] is True
        slot_after_late = await get_slot(client, slot["id"])
        assert slot_after_late["status"] == "reassignment_pending"
        assert slot_after_late["assignment_origin"] == "original"
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "late_original_reappearance"
            and alert["severity"] == "medium"
            for alert in alerts
        )

        revert = await client.post(
            f"/api/v1/slots/{slot['id']}/decisions",
            json={
                "expected_version": slot_after_late["version"],
                "decision_type": "revert_postponement",
                "reason": "El original reapareció.",
            },
            headers=headers(),
        )
        assert revert.status_code == 409, revert.text
        assert revert.json()["code"] == "INVALID_STATE_TRANSITION"

        primary_offer = next(
            offer
            for offer in approved.json()["offers"]
            if offer["rank_order"] == 0
        )
        confirmed = await client.post(
            f"/api/v1/offers/{primary_offer['id']}/manual-outcome",
            json={
                "expected_version": primary_offer["version"],
                "outcome": "citation_confirmed",
                "notes": "Citación confirmada por coordinación.",
                "conditional_availability_notes": None,
            },
            headers=headers(),
        )
        assert confirmed.status_code == 200, confirmed.text
        confirmed_body = confirmed.json()
        assert confirmed_body["slot"]["status"] == "reassigned"
        assert confirmed_body["slot"]["assignment_origin"] == "replacement"
        assert confirmed_body["offer"]["status"] == "citation_confirmed"
        assert confirmed_body["case"]["role"] == "replacement"
        assert confirmed_body["case"]["status"] == "confirmed"
        assert confirmed_body["case"]["is_active_assignment"] is True

        slot = await get_slot(client, confirmed_body["slot"]["id"])
        assert slot["original_case"]["status"] == "pending_reschedule"
        assert slot["original_case"]["is_active_assignment"] is False
        assert slot["active_case"]["candidate_id"] == candidate["id"]
        assert set(slot["allowed_actions"]) == {
            "contact",
            "manual_outcome",
            "close",
            "notify_change",
        }

        notify = await client.post(
            f"/api/v1/cases/{slot['original_case']['id']}/notify-change",
            json={
                "expected_version": slot["original_case"]["version"],
                "reason": "Se reasignó el cupo.",
            },
            headers=headers(),
        )
        assert notify.status_code == 202, notify.text
        assert notify.json()["attempt"]["purpose"] == "change_notice"
        await tick(app)
        original = await get_case(client, slot["original_case"]["id"])
        assert original["status"] == "reschedule_notified"


# ---------------------------------------------------------------------------
# Respuestas obsoletas y alertas
# ---------------------------------------------------------------------------


async def test_late_original_detected_from_conversation_poll(
    tmp_path: Path,
) -> None:
    pending = ConversationDetail(
        conversation_id="pending",
        status="in_progress",
        has_usable_conversation=False,
    )
    voice = RecordingVoiceCallAdapter(default_conversation=pending)
    app, _, _, _ = build_app(tmp_path / "late-poll.db", voice=voice)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        contacted = await contact_slot(client, slot["id"])
        assert contacted.status_code == 202, contacted.text
        attempt = contacted.json()["attempt"]
        voice.configure_conversation(
            attempt["provider_refs"]["elevenlabs_conversation_id"],
            ConversationDetail(
                conversation_id="confirmed",
                status="done",
                transcript_text="Paciente: Sí, confirmo mi asistencia.",
                turns=[{"role": "user", "message": "Sí, confirmo mi asistencia."}],
                has_usable_conversation=True,
            ),
        )

        assert (await mark_at_risk(client, slot["id"])).status_code == 201
        slot = await get_slot(client, slot["id"])
        candidate = await create_candidate(client)
        approved = await approve(
            client,
            slot["id"],
            expected_version=slot["version"],
            primary=candidate["id"],
            backups=[],
        )
        assert approved.status_code == 202, approved.text

        await tick(app)
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "reassignment_pending"
        assert detail["active_case"]["id"] == detail["original_case"]["id"]
        assert detail["original_case"]["late_reappearance"] is True
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "late_original_reappearance"
            and alert["severity"] == "medium"
            for alert in alerts
        )


async def test_revert_postponement_restores_original_and_closes_probes(
    tmp_path: Path,
) -> None:
    app, _, _, _ = build_app(tmp_path / "revert.db")
    async with running_client(app) as client:
        table = await create_table(
            client,
            payload=table_payload(
                retry_policy={**RETRY_POLICY, "auto_probe_on_at_risk": True}
            ),
        )
        slot = await create_slot(client, table["id"])
        candidate = await create_candidate(client)
        assert candidate["id"]
        await mark_at_risk(client, slot["id"])
        slot = await get_slot(client, slot["id"])
        original = slot["original_case"]
        postponed = await record_manual_outcome(
            client,
            slot["id"],
            case_id=original["id"],
            expected_version=original["version"],
            outcome="postponed",
        )
        assert postponed.status_code == 200, postponed.text
        slot = await get_slot(client, slot["id"])
        offers = await list_offers(client, slot["id"])
        assert offers

        revert = await client.post(
            f"/api/v1/slots/{slot['id']}/decisions",
            json={
                "expected_version": slot["version"],
                "decision_type": "revert_postponement",
                "reason": "El original recuperó su hora.",
            },
            headers=headers(),
        )
        assert revert.status_code == 201, revert.text
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "confirmed"
        assert detail["original_case"]["status"] == "confirmed"
        assert detail["original_case"]["is_active_assignment"] is True
        final_offers = await list_offers(client, slot["id"])
        assert all(
            offer["status"] == "closed_obsolete"
            and offer["closed_reason"] == "original_reconfirmed"
            for offer in final_offers
        )
        assert all(
            attempt["technical_status"] != "scheduled"
            for attempt in await list_attempts(client, slot_id=slot["id"])
        )


async def test_stale_poll_after_slot_suspension_is_ignored(
    tmp_path: Path,
) -> None:
    voicemail_voice = RecordingVoiceCallAdapter(
        default_conversation=ConversationDetail(
            conversation_id="ignored",
            status="done",
            transcript_text="Buzón de voz.",
            has_usable_conversation=False,
        )
    )
    app, _, _, _ = build_app(tmp_path / "stale.db", voice=voicemail_voice)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        closed = await client.post(
            f"/api/v1/slots/{slot['id']}/close",
            json={"expected_version": 1, "outcome": "suspended"},
            headers=headers(),
        )
        assert closed.status_code == 200, closed.text
        await tick(app, now_santiago() + timedelta(minutes=1))
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert attempts[0]["extraction_status"] == "stale_ignored"
        assert (await get_slot(client, slot["id"]))["status"] == "suspended"


async def test_stale_probe_after_offer_closed_is_ignored(
    tmp_path: Path,
) -> None:
    pending = ConversationDetail(
        conversation_id="pending",
        status="in_progress",
        has_usable_conversation=False,
    )
    voice = RecordingVoiceCallAdapter(default_conversation=pending)
    app, _, _, _ = build_app(tmp_path / "stale-offer.db", voice=voice)
    async with running_client(app) as client:
        slot = await setup_at_risk_slot(client)
        candidate = await create_candidate(client)
        probes = await client.post(
            f"/api/v1/slots/{slot['id']}/probes",
            json={"expected_version": slot["version"]},
            headers=headers(),
        )
        assert probes.status_code == 202, probes.text
        await tick(app)

        offer = (await list_offers(client, slot["id"]))[0]
        assert offer["status"] == "probe_in_progress"
        attempt = next(
            item
            for item in await list_attempts(client, slot_id=slot["id"])
            if item["purpose"] == "availability_probe"
        )
        assert attempt["technical_status"] == "in_progress"
        voice.configure_conversation(
            attempt["provider_refs"]["elevenlabs_conversation_id"],
            ConversationDetail(
                conversation_id="late-probe",
                status="done",
                transcript_text="Candidato: Sí, tengo disponibilidad.",
                has_usable_conversation=True,
                turns=[{"role": "user", "message": "Sí, tengo disponibilidad."}],
            ),
        )

        declined = await client.post(
            f"/api/v1/offers/{offer['id']}/manual-outcome",
            json={
                "expected_version": offer["version"],
                "outcome": "probe_declined",
                "notes": "La candidata ya no está disponible.",
                "conditional_availability_notes": None,
            },
            headers=headers(),
        )
        assert declined.status_code == 200, declined.text
        await tick(app)

        stale_attempt = next(
            item
            for item in await list_attempts(client, slot_id=slot["id"])
            if item["id"] == attempt["id"]
        )
        assert stale_attempt["extraction_status"] == "stale_ignored"
        assert (await get_slot(client, slot["id"]))["status"] == "at_risk"
        assert candidate["id"]
        async with app.state.session_factory() as session:
            stored = await session.get(CandidateORM, candidate["id"])
            assert stored is not None
            assert stored.active_commitment_slot_id is None


async def test_resolve_alert_controls_version_and_updates_state(
    tmp_path: Path,
) -> None:
    extractor = RecordingTranscriptExtractor(default_result=critical_extraction())
    app, _, _, _ = build_app(tmp_path / "alert-resolve.db", extractor=extractor)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        await tick(app)
        alerts = await list_alerts(client, slot_id=slot["id"])
        critical = next(a for a in alerts if a["category"] == "critical_risk")

        stale = await client.post(
            f"/api/v1/alerts/{critical['id']}/resolve",
            json={
                "expected_version": critical["version"] + 1,
                "resolution_action": "acknowledge_only",
                "resolution_notes": "Revisada.",
            },
            headers=headers(),
        )
        assert stale.status_code == 409, stale.text
        assert stale.json()["code"] == "VERSION_CONFLICT"

        dismissed = await client.post(
            f"/api/v1/alerts/{critical['id']}/resolve",
            json={
                "expected_version": critical["version"],
                "resolution_action": "acknowledge_only",
                "resolution_notes": "Revisada sin cambios.",
            },
            headers=headers(),
        )
        assert dismissed.status_code == 200, dismissed.text
        assert dismissed.json()["status"] == "dismissed"
        assert dismissed.json()["resolved_at"] is not None


# ---------------------------------------------------------------------------
# Recuperación tras reinicio y cancelación/reintento
# ---------------------------------------------------------------------------


async def test_restart_recovers_in_progress_and_dispatching_without_losing_state(
    tmp_path: Path,
) -> None:
    database_path = tmp_path / "restart.db"
    app, voice, _, _ = build_app(database_path)
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        response = await contact_slot(client, slot["id"])
        attempt_id = response.json()["attempt"]["id"]
        assert len(voice.requests) == 1

    app2, voice2, _, _ = build_app(database_path)
    async with running_client(app2) as client:
        assert voice2.requests == []
        await app2.state.scheduler.recover_on_startup()
        await tick(app2)
        detail = await get_slot(client, slot["id"])
        assert detail["status"] == "confirmed"
        assert voice2.requests == []
        attempts = await list_attempts(client, slot_id=slot["id"])
        assert len(attempts) == 1
        assert attempts[0]["id"] == attempt_id
        assert attempts[0]["technical_status"] == "completed"

        async with app2.state.session_factory() as session:
            patient = await session.get(
                __import__("app.db.models", fromlist=["PatientORM"]).PatientORM,
                detail["active_case"]["patient_id"],
            )
            assert patient is not None
            orphan = ContactAttemptORM(
                case_id=detail["active_case"]["id"],
                slot_id=slot["id"],
                patient_id=patient.id,
                purpose="confirmation",
                channel="voice_outbound",
                technical_status="dispatching",
                extraction_status="not_applicable",
                attempt_number=2,
                scheduled_for=now_santiago(),
                cutoff_at=now_santiago() + timedelta(hours=1),
                destination_phone_e164=patient.phone_e164,
                started_at=now_santiago(),
            )
            session.add(orphan)
            await session.commit()

        await app2.state.scheduler.recover_on_startup()
        attempts = await list_attempts(client, slot_id=slot["id"])
        recovered = next(a for a in attempts if a["attempt_number"] == 2)
        assert recovered["technical_status"] == "dispatch_uncertain"
        alerts = await list_alerts(client, slot_id=slot["id"])
        assert any(
            alert["category"] == "uncertain_provider_dispatch"
            and alert["status"] == "open"
            for alert in alerts
        )


async def test_cancel_and_retry_now_endpoints(tmp_path: Path) -> None:
    app, voice, _, _ = build_app(tmp_path / "cancel-retry.db")
    async with running_client(app) as client:
        table = await create_table(client)
        slot = await create_slot(client, table["id"])
        await contact_slot(client, slot["id"])
        attempts = await list_attempts(client, slot_id=slot["id"])
        attempt = attempts[0]

        retried = await client.post(
            f"/api/v1/attempts/{attempt['id']}/retry-now",
            json={"reason": "Reintento manual."},
            headers=headers(),
        )
        assert retried.status_code == 202, retried.text
        assert retried.json()["attempt"]["technical_status"] == "in_progress"
        assert len(voice.requests) == 1

        attempts = await list_attempts(client, slot_id=slot["id"])
        assert len(attempts) == 1

        assert (await mark_at_risk(client, slot["id"])).status_code == 201
        candidate = await create_candidate(client)
        slot = await get_slot(client, slot["id"])
        probes = await client.post(
            f"/api/v1/slots/{slot['id']}/probes",
            json={"expected_version": slot["version"]},
            headers=headers(),
        )
        assert probes.status_code == 202, probes.text
        assert candidate["id"]
        scheduled = next(
            item
            for item in await list_attempts(client, slot_id=slot["id"])
            if item["purpose"] == "availability_probe"
            and item["technical_status"] == "scheduled"
        )

        missing_key = await client.post(
            f"/api/v1/attempts/{scheduled['id']}/cancel",
            json={"reason": "Cancelado por coordinación."},
        )
        assert missing_key.status_code == 400, missing_key.text
        assert missing_key.json()["code"] == "VALIDATION_ERROR"
        still_scheduled = next(
            item
            for item in await list_attempts(client, slot_id=slot["id"])
            if item["id"] == scheduled["id"]
        )
        assert still_scheduled["technical_status"] == "scheduled"

        cancel_key = new_key()
        cancel_payload = {"reason": "Cancelado por coordinación."}
        cancelled = await client.post(
            f"/api/v1/attempts/{scheduled['id']}/cancel",
            json=cancel_payload,
            headers=headers(cancel_key),
        )
        assert cancelled.status_code == 200, cancelled.text
        assert cancelled.json()["technical_status"] == "cancelled"

        replay = await client.post(
            f"/api/v1/attempts/{scheduled['id']}/cancel",
            json=cancel_payload,
            headers=headers(cancel_key),
        )
        assert replay.status_code == 200, replay.text
        assert replay.json() == cancelled.json()
