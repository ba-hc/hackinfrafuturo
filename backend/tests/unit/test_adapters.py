"""Pruebas offline de los adaptadores externos de la Unidad 5.

Ninguna prueba de este archivo realiza llamadas de red reales: los adaptadores
HTTP se ejercitan con ``httpx.MockTransport``.
"""

import json
from uuid import UUID

import httpx
import pytest

from app.adapters import (
    EXTRACTION_JSON_SCHEMA,
    ConversationDetail,
    ElevenLabsAdapter,
    ExtractionValidationError,
    MistralExtractorAdapter,
    MockTelephonyLookupAdapter,
    MockTranscriptExtractorAdapter,
    MockVoiceCallAdapter,
    OutboundCallRequest,
    OutboundCallResult,
    TranscriptExtractionResult,
    TwilioAdapter,
    TwilioCallStatus,
)
from app.core.errors import AppError, ProviderUnavailableError
from app.schemas.common import AnsweredByType, ContactPurpose, ConversationalOutcome
from app.schemas.entities import ExtractedPayload

SYNTHETIC_NUMBER = "+56900000101"
ATTEMPT_ID = UUID("11111111-1111-4111-8111-111111111111")
CONVERSATION_ID = "conv_mock_000001"
CALL_SID = "CA" + "0" * 32
FAKE_ELEVENLABS_KEY = "test-elevenlabs-key"
FAKE_MISTRAL_KEY = "test-mistral-key"


def _outbound_request(
    *,
    to_number: str = SYNTHETIC_NUMBER,
    purpose: ContactPurpose = ContactPurpose.CONFIRMATION,
    dynamic_variables: dict[str, str] | None = None,
    first_message_override: str | None = None,
) -> OutboundCallRequest:
    return OutboundCallRequest(
        attempt_id=ATTEMPT_ID,
        to_number=to_number,
        purpose=purpose,
        dynamic_variables=dynamic_variables or {"patient_name": "Paciente Sintético"},
        first_message_override=first_message_override,
    )


def _valid_extraction_payload(
    *,
    conditional_availability_notes: str | None = "Solo puede el jueves si le cambian la hora.",
) -> dict[str, object]:
    return {
        "identity_verified": True,
        "answered_by_type": "patient",
        "reported_preparation": {
            "attendance_confirmed": None,
            "fasting_understood": None,
            "medications_reported": None,
            "labs_ready": None,
            "key_instruction_repeated": None,
            "notes": None,
        },
        "alternative_availability": "Jueves por la mañana.",
        "conditional_availability_notes": conditional_availability_notes,
        "alert_reason": None,
        "verbatim_quote": None,
        "is_ambiguous": False,
    }


def _mistral_completion(content: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={"choices": [{"message": {"role": "assistant", "content": content}}]},
    )


# ---------------------------------------------------------------------------
# ElevenLabs
# ---------------------------------------------------------------------------


async def test_elevenlabs_adapter_initializes_without_agent_id_and_reads_conversation() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.path == f"/v1/convai/conversations/{CONVERSATION_ID}"
        assert request.headers["xi-api-key"] == FAKE_ELEVENLABS_KEY
        return httpx.Response(
            200,
            json={
                "conversation_id": CONVERSATION_ID,
                "status": "done",
                "transcript": [
                    {"role": "agent", "message": "Hola, llamo del hospital."},
                    {"role": "user", "message": "Sí, confirmo la asistencia."},
                ],
                "metadata": {
                    "call_duration_secs": 37,
                    "termination_reason": "user_hangup",
                },
            },
        )

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id=None,
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    detail = await adapter.get_conversation(CONVERSATION_ID)

    assert isinstance(detail, ConversationDetail)
    assert detail.conversation_id == CONVERSATION_ID
    assert detail.status == "done"
    assert detail.has_usable_conversation is True
    assert detail.call_duration_secs == 37
    assert detail.termination_reason == "user_hangup"
    assert "Sí, confirmo la asistencia." in (detail.transcript_text or "")
    assert detail.turns[1]["role"] == "user"


@pytest.mark.parametrize(
    "transcript",
    [
        [],
        [{"role": "agent", "message": "Hola, llamo del hospital."}],
        [{"role": "user", "message": "   "}],
    ],
    ids=["sin-turnos", "solo-agente", "usuario-vacio"],
)
async def test_elevenlabs_get_conversation_without_usable_dialogue(
    transcript: list[dict[str, object]],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "conversation_id": CONVERSATION_ID,
                "status": "done",
                "transcript": transcript,
                "metadata": {"call_duration_secs": 5, "termination_reason": "no_answer"},
            },
        )

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id=None,
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    detail = await adapter.get_conversation(CONVERSATION_ID)

    assert detail.has_usable_conversation is False


@pytest.mark.parametrize(
    ("api_key", "agent_id", "phone_number_id", "missing_name"),
    [
        (None, "agent_mock", "phone_mock", "ELEVENLABS_API_KEY"),
        (FAKE_ELEVENLABS_KEY, None, "phone_mock", "ELEVENLABS_AGENT_ID"),
        (FAKE_ELEVENLABS_KEY, "agent_mock", None, "ELEVENLABS_PHONE_NUMBER_ID"),
    ],
)
async def test_elevenlabs_start_outbound_call_requires_configuration(
    api_key: str | None,
    agent_id: str | None,
    phone_number_id: str | None,
    missing_name: str,
) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"success": True})

    adapter = ElevenLabsAdapter(
        api_key=api_key,
        agent_id=agent_id,
        phone_number_id=phone_number_id,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderUnavailableError) as exc_info:
        await adapter.start_outbound_call(_outbound_request())

    assert missing_name in str(exc_info.value)
    assert requests == []


async def test_elevenlabs_start_outbound_call_success() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["method"] = request.method
        seen["path"] = request.url.path
        seen["api_key"] = request.headers["xi-api-key"]
        seen["body"] = json.loads(request.content)
        assert FAKE_ELEVENLABS_KEY not in request.content.decode()
        return httpx.Response(
            200,
            json={
                "success": True,
                "message": "Call initiated successfully",
                "conversation_id": CONVERSATION_ID,
                "callSid": CALL_SID,
            },
        )

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id="agent_mock_0001",
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.start_outbound_call(
        _outbound_request(first_message_override="Hola, le habla el hospital.")
    )

    assert result == OutboundCallResult(
        accepted=True,
        uncertain=False,
        conversation_id=CONVERSATION_ID,
        call_sid=CALL_SID,
        raw_message="Call initiated successfully",
        error_code=None,
    )
    assert seen["method"] == "POST"
    assert seen["path"] == "/v1/convai/twilio/outbound-call"
    assert seen["api_key"] == FAKE_ELEVENLABS_KEY
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["agent_id"] == "agent_mock_0001"
    assert body["agent_phone_number_id"] == "phone_mock_0001"
    assert body["to_number"] == SYNTHETIC_NUMBER
    assert body["call_recording_enabled"] is True
    assert body["conversation_initiation_client_data"]["dynamic_variables"] == {
        "patient_name": "Paciente Sintético"
    }
    assert (
        body["conversation_initiation_client_data"]["conversation_config_override"]["agent"][
            "first_message"
        ]
        == "Hola, le habla el hospital."
    )


async def test_elevenlabs_start_outbound_call_4xx_is_clear_rejection() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(422, json={"message": "agent_id inválido"})

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id="agent_mock_0001",
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.start_outbound_call(_outbound_request())

    assert result.accepted is False
    assert result.uncertain is False
    assert result.conversation_id is None
    assert result.call_sid is None
    assert result.error_code == "http_422"
    assert result.raw_message == "agent_id inválido"
    assert len(requests) == 1


async def test_elevenlabs_start_outbound_call_read_timeout_is_uncertain_without_retry() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        raise httpx.ReadTimeout("timeout de lectura simulado", request=request)

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id="agent_mock_0001",
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.start_outbound_call(_outbound_request())

    assert result.accepted is False
    assert result.uncertain is True
    assert result.conversation_id is None
    assert result.call_sid is None
    assert len(requests) == 1


async def test_elevenlabs_start_outbound_call_5xx_is_uncertain_without_retry() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(503, text="upstream no disponible")

    adapter = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id="agent_mock_0001",
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.start_outbound_call(_outbound_request())

    assert result.accepted is False
    assert result.uncertain is True
    assert result.error_code == "http_503"
    assert len(requests) == 1


# ---------------------------------------------------------------------------
# Twilio
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "answered_by", "duration", "expected_duration"),
    [
        ("completed", "human", "31", 31),
        ("busy", None, "0", 0),
        ("no-answer", None, None, None),
        ("failed", "machine_start", "4", 4),
    ],
)
async def test_twilio_get_call_status_maps_telephony_states(
    status: str,
    answered_by: str | None,
    duration: str | None,
    expected_duration: int | None,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.path == f"/2010-04-01/Accounts/ACCOUNT_MOCK/Calls/{CALL_SID}.json"
        assert request.headers["authorization"].startswith("Basic ")
        return httpx.Response(
            200,
            json={
                "sid": CALL_SID,
                "status": status,
                "answered_by": answered_by,
                "duration": duration,
            },
        )

    adapter = TwilioAdapter(
        account_sid="ACCOUNT_MOCK",
        auth_token="test-twilio-token",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.get_call_status(CALL_SID)

    assert result == TwilioCallStatus(
        call_sid=CALL_SID,
        status=status,
        answered_by=answered_by,
        duration_secs=expected_duration,
    )


async def test_twilio_get_call_status_requires_credentials() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={})

    adapter = TwilioAdapter(
        account_sid=None,
        auth_token=None,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderUnavailableError):
        await adapter.get_call_status(CALL_SID)

    assert requests == []


async def test_twilio_get_call_status_raises_on_http_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"message": "call no encontrada"})

    adapter = TwilioAdapter(
        account_sid="ACCOUNT_MOCK",
        auth_token="test-twilio-token",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderUnavailableError):
        await adapter.get_call_status(CALL_SID)


# ---------------------------------------------------------------------------
# Mistral
# ---------------------------------------------------------------------------


def test_mistral_extraction_schema_contains_complete_extracted_payload() -> None:
    schema = EXTRACTION_JSON_SCHEMA

    assert schema["type"] == "object"
    assert schema["additionalProperties"] is False
    assert set(schema["properties"]) == {
        "conversational_outcome",
        "transcript_summary",
        "extracted_payload",
    }
    assert set(schema["required"]) == set(schema["properties"])
    assert schema["properties"]["conversational_outcome"]["enum"] == [
        "confirmed",
        "postponed",
        "rejected",
        "no_contact",
        "alert",
        "critical_risk",
    ]

    extracted_schema = schema["properties"]["extracted_payload"]
    assert extracted_schema["type"] == "object"
    assert extracted_schema["additionalProperties"] is False
    assert set(extracted_schema["properties"]) == {
        "identity_verified",
        "answered_by_type",
        "reported_preparation",
        "alternative_availability",
        "conditional_availability_notes",
        "alert_reason",
        "verbatim_quote",
        "is_ambiguous",
    }
    assert set(extracted_schema["required"]) == set(extracted_schema["properties"])
    assert extracted_schema["properties"]["conditional_availability_notes"] == {
        "anyOf": [{"type": "string"}, {"type": "null"}]
    }

    preparation_schema = extracted_schema["properties"]["reported_preparation"]["anyOf"][0]
    assert preparation_schema["additionalProperties"] is False
    assert set(preparation_schema["properties"]) == {
        "attendance_confirmed",
        "fasting_understood",
        "medications_reported",
        "labs_ready",
        "key_instruction_repeated",
        "notes",
    }
    assert set(preparation_schema["required"]) == set(preparation_schema["properties"])


async def test_mistral_extract_validates_full_payload_with_conditional_notes() -> None:
    seen: dict[str, object] = {}
    transcript = (
        "Agente: ¿Puede asistir el miércoles?\n"
        "Paciente: El miércoles no puedo. El jueves sí, pero solo si me cambian la hora."
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen["method"] = request.method
        seen["url"] = str(request.url)
        seen["authorization"] = request.headers["authorization"]
        body = json.loads(request.content)
        seen["body"] = body
        assert FAKE_MISTRAL_KEY not in request.content.decode()
        return _mistral_completion(
            json.dumps(
                {
                    "conversational_outcome": "postponed",
                    "transcript_summary": "La paciente condiciona su disponibilidad al jueves.",
                    "extracted_payload": _valid_extraction_payload(),
                },
                ensure_ascii=False,
            )
        )

    adapter = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        base_url="https://api.mistral.ai/openai/v1",
        model="deepseek-v4-1-flash-1017",
        transport=httpx.MockTransport(handler),
    )

    result = await adapter.extract(transcript, ContactPurpose.AVAILABILITY_PROBE)

    assert isinstance(result, TranscriptExtractionResult)
    assert result.conversational_outcome is ConversationalOutcome.POSTPONED
    assert result.transcript_summary.startswith("La paciente condiciona")
    assert result.extracted_payload == ExtractedPayload.model_validate(_valid_extraction_payload())
    assert (
        result.extracted_payload.conditional_availability_notes
        == "Solo puede el jueves si le cambian la hora."
    )
    assert seen["method"] == "POST"
    assert seen["url"] == "https://api.mistral.ai/openai/v1/chat/completions"
    assert seen["authorization"] == f"Bearer {FAKE_MISTRAL_KEY}"
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["model"] == "deepseek-v4-1-flash-1017"
    response_format = body["response_format"]
    assert response_format["type"] == "json_schema"
    assert response_format["json_schema"]["name"] == "transcript_extraction"
    assert response_format["json_schema"]["strict"] is True
    assert response_format["json_schema"]["schema"] == EXTRACTION_JSON_SCHEMA
    assert "availability_probe" in json.dumps(body["messages"], ensure_ascii=False)
    assert "jueves" in json.dumps(body["messages"], ensure_ascii=False)


async def test_mistral_extract_rejects_invalid_json() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _mistral_completion("{esto no es json")

    adapter = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ExtractionValidationError) as exc_info:
        await adapter.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)

    assert isinstance(exc_info.value, AppError)
    assert FAKE_MISTRAL_KEY not in str(exc_info.value)


async def test_extraction_validation_error_is_not_provider_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _mistral_completion("{esto no es json")

    adapter = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ExtractionValidationError) as exc_info:
        await adapter.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)

    error = exc_info.value
    assert isinstance(error, AppError)
    assert not isinstance(error, ProviderUnavailableError)


@pytest.mark.parametrize(
    "payload",
    [
        {
            key: value
            for key, value in _valid_extraction_payload().items()
            if key != "conditional_availability_notes"
        },
        {**_valid_extraction_payload(), "campo_extra": "no permitido"},
        {**_valid_extraction_payload(), "answered_by_type": "vecino"},
        {**_valid_extraction_payload(), "is_ambiguous": None},
    ],
    ids=["falta-condicional", "campo-extra", "enum-invalido", "booleano-nulo"],
)
async def test_mistral_extract_rejects_schema_violation(payload: dict[str, object]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _mistral_completion(
            json.dumps(
                {
                    "conversational_outcome": "postponed",
                    "transcript_summary": "Resumen sintético.",
                    "extracted_payload": payload,
                },
                ensure_ascii=False,
            )
        )

    adapter = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ExtractionValidationError):
        await adapter.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)


async def test_mistral_extract_requires_api_key() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return _mistral_completion("{}")

    adapter = MistralExtractorAdapter(
        api_key=None,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderUnavailableError):
        await adapter.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)

    assert requests == []


async def test_mistral_extract_raises_provider_error_on_http_failure() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"message": "fallo del proveedor"})

    adapter = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderUnavailableError):
        await adapter.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)


# ---------------------------------------------------------------------------
# Adaptadores mock y TLS
# ---------------------------------------------------------------------------


async def test_mock_voice_call_adapter_is_deterministic_and_configurable() -> None:
    default_adapter = MockVoiceCallAdapter()

    first = await default_adapter.start_outbound_call(_outbound_request())
    second = await default_adapter.start_outbound_call(_outbound_request())

    assert first == second
    assert first.accepted is True
    assert first.uncertain is False
    assert first.conversation_id is not None
    assert first.call_sid is not None

    conversation = await default_adapter.get_conversation(first.conversation_id)
    assert conversation.conversation_id == first.conversation_id
    assert conversation.has_usable_conversation is True

    configured_result = OutboundCallResult(
        accepted=False,
        uncertain=False,
        conversation_id=None,
        call_sid=None,
        raw_message="rechazo configurado",
        error_code="mock_rejected",
    )
    configured_conversation = ConversationDetail(
        conversation_id=CONVERSATION_ID,
        status="done",
        transcript_text="agent: hola\nuser: no puedo",
        turns=[{"role": "user", "message": "no puedo"}],
        has_usable_conversation=True,
        call_duration_secs=12,
        termination_reason="user_hangup",
    )
    configured_adapter = MockVoiceCallAdapter(
        results_by_number={SYNTHETIC_NUMBER: configured_result},
        conversations_by_id={CONVERSATION_ID: configured_conversation},
    )

    assert await configured_adapter.start_outbound_call(_outbound_request()) == configured_result
    assert await configured_adapter.get_conversation(CONVERSATION_ID) == configured_conversation


async def test_mock_telephony_lookup_adapter_is_deterministic_and_configurable() -> None:
    configured = TwilioCallStatus(
        call_sid=CALL_SID,
        status="busy",
        answered_by=None,
        duration_secs=0,
    )
    adapter = MockTelephonyLookupAdapter(statuses_by_call_sid={CALL_SID: configured})

    assert await adapter.get_call_status(CALL_SID) == configured
    assert await adapter.get_call_status(CALL_SID) == configured

    default_status = await adapter.get_call_status("CA" + "1" * 32)
    assert default_status.status == "completed"
    assert default_status.call_sid == "CA" + "1" * 32


async def test_mock_transcript_extractor_adapter_is_deterministic_and_configurable() -> None:
    default_adapter = MockTranscriptExtractorAdapter()
    transcript = "Paciente: sí, confirmo mi asistencia."

    first = await default_adapter.extract(transcript, ContactPurpose.CONFIRMATION)
    second = await default_adapter.extract(transcript, ContactPurpose.CONFIRMATION)

    assert first == second
    assert first.conversational_outcome is ConversationalOutcome.CONFIRMED
    assert first.extracted_payload.identity_verified is True
    assert first.extracted_payload.answered_by_type is AnsweredByType.PATIENT
    assert first.extracted_payload.is_ambiguous is False
    assert first.extracted_payload.conditional_availability_notes is None

    configured = TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.POSTPONED,
        extracted_payload=ExtractedPayload.model_validate(_valid_extraction_payload()),
        transcript_summary="Disponibilidad condicionada.",
    )
    configured_adapter = MockTranscriptExtractorAdapter(
        results_by_purpose={ContactPurpose.AVAILABILITY_PROBE: configured}
    )

    result = await configured_adapter.extract(transcript, ContactPurpose.AVAILABILITY_PROBE)

    assert result == configured
    assert result.extracted_payload.conditional_availability_notes is not None


async def test_real_adapters_enforce_tls_verification(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_kwargs: list[dict[str, object]] = []
    real_client = httpx.AsyncClient

    class RecordingAsyncClient(real_client):
        def __init__(self, *args: object, **kwargs: object) -> None:
            captured_kwargs.append(dict(kwargs))
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", RecordingAsyncClient)

    elevenlabs = ElevenLabsAdapter(
        api_key=FAKE_ELEVENLABS_KEY,
        agent_id=None,
        phone_number_id="phone_mock_0001",
        transport=httpx.MockTransport(
            lambda request: httpx.Response(
                200,
                json={"conversation_id": CONVERSATION_ID, "status": "done", "transcript": []},
            )
        ),
    )
    await elevenlabs.get_conversation(CONVERSATION_ID)

    twilio = TwilioAdapter(
        account_sid="ACCOUNT_MOCK",
        auth_token="test-twilio-token",
        transport=httpx.MockTransport(
            lambda request: httpx.Response(200, json={"sid": CALL_SID, "status": "completed"})
        ),
    )
    await twilio.get_call_status(CALL_SID)

    mistral = MistralExtractorAdapter(
        api_key=FAKE_MISTRAL_KEY,
        transport=httpx.MockTransport(
            lambda request: _mistral_completion(
                json.dumps(
                    {
                        "conversational_outcome": "confirmed",
                        "transcript_summary": "Resumen.",
                        "extracted_payload": _valid_extraction_payload(
                            conditional_availability_notes=None
                        ),
                    }
                )
            )
        ),
    )
    await mistral.extract("Transcripción sintética.", ContactPurpose.CONFIRMATION)

    assert len(captured_kwargs) == 3
    assert all(kwargs.get("verify") is True for kwargs in captured_kwargs)
