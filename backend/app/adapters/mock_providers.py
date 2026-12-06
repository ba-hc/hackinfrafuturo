"""Adaptadores mock deterministas para pruebas y números sintéticos.

No realizan ninguna llamada de red. Su configuración vive en memoria y debe
usarse únicamente con datos y números sintéticos autorizados.
"""

from __future__ import annotations

import copy

from app.schemas.common import AnsweredByType, ContactPurpose, ConversationalOutcome
from app.schemas.entities import ExtractedPayload, ReportedPreparation

from .protocols import (
    ConversationDetail,
    OutboundCallRequest,
    OutboundCallResult,
    TelephonyLookupPort,
    TranscriptExtractionResult,
    TranscriptExtractorPort,
    TwilioCallStatus,
    VoiceCallPort,
)


def _clone[T](value: T) -> T:
    return copy.deepcopy(value)


def _default_confirmed_extraction() -> TranscriptExtractionResult:
    return TranscriptExtractionResult(
        conversational_outcome=ConversationalOutcome.CONFIRMED,
        extracted_payload=ExtractedPayload(
            identity_verified=True,
            answered_by_type=AnsweredByType.PATIENT,
            reported_preparation=ReportedPreparation(
                attendance_confirmed=True,
                fasting_understood=True,
                medications_reported=None,
                labs_ready=True,
                key_instruction_repeated=True,
                notes="Preparación sintética de prueba.",
            ),
            alternative_availability=None,
            conditional_availability_notes=None,
            alert_reason=None,
            verbatim_quote=None,
            is_ambiguous=False,
        ),
        transcript_summary="Confirmación sintética utilizable.",
    )


class MockVoiceCallAdapter(VoiceCallPort):
    """Simula el despacho y la consulta de conversaciones de voz."""

    def __init__(
        self,
        results_by_number: dict[str, OutboundCallResult] | None = None,
        conversations_by_id: dict[str, ConversationDetail] | None = None,
        default_result: OutboundCallResult | None = None,
        default_conversation: ConversationDetail | None = None,
    ) -> None:
        self._results_by_number = dict(results_by_number or {})
        self._conversations_by_id = dict(conversations_by_id or {})
        self._default_result = default_result
        self._default_conversation = default_conversation

    async def start_outbound_call(self, request: OutboundCallRequest) -> OutboundCallResult:
        configured = self._results_by_number.get(request.to_number)
        if configured is not None:
            return _clone(configured)
        if self._default_result is not None:
            return _clone(self._default_result)

        suffix = request.attempt_id.hex
        return OutboundCallResult(
            accepted=True,
            uncertain=False,
            conversation_id=f"conv_mock_{suffix}",
            call_sid=f"CA{suffix}",
            raw_message="mock accepted",
        )

    async def get_conversation(self, conversation_id: str) -> ConversationDetail:
        configured = self._conversations_by_id.get(conversation_id)
        if configured is not None:
            return _clone(configured)
        if self._default_conversation is not None:
            return _clone(self._default_conversation)

        turns = [
            {
                "role": "agent",
                "message": "Hola, le hablo del hospital. ¿Confirma su asistencia?",
            },
            {"role": "user", "message": "Sí, confirmo mi asistencia."},
        ]
        return ConversationDetail(
            conversation_id=conversation_id,
            status="done",
            transcript_text="\n".join(f"{turn['role']}: {turn['message']}" for turn in turns),
            turns=turns,
            has_usable_conversation=True,
            call_duration_secs=25,
            termination_reason="user_hangup",
        )


class MockTelephonyLookupAdapter(TelephonyLookupPort):
    """Simula la consulta del estado telefónico en Twilio."""

    def __init__(
        self,
        statuses_by_call_sid: dict[str, TwilioCallStatus] | None = None,
        default_status: TwilioCallStatus | None = None,
    ) -> None:
        self._statuses_by_call_sid = dict(statuses_by_call_sid or {})
        self._default_status = default_status

    async def get_call_status(self, call_sid: str) -> TwilioCallStatus:
        configured = self._statuses_by_call_sid.get(call_sid)
        if configured is not None:
            return _clone(configured)
        if self._default_status is not None:
            return _clone(self._default_status)
        return TwilioCallStatus(
            call_sid=call_sid,
            status="completed",
            answered_by="human",
            duration_secs=30,
        )


class MockTranscriptExtractorAdapter(TranscriptExtractorPort):
    """Simula la extracción estructurada desde una transcripción."""

    def __init__(
        self,
        results_by_transcript: dict[str, TranscriptExtractionResult] | None = None,
        results_by_purpose: dict[ContactPurpose, TranscriptExtractionResult] | None = None,
        default_result: TranscriptExtractionResult | None = None,
    ) -> None:
        self._results_by_transcript = dict(results_by_transcript or {})
        self._results_by_purpose = dict(results_by_purpose or {})
        self._default_result = default_result

    async def extract(
        self,
        transcript_text: str,
        purpose: ContactPurpose,
    ) -> TranscriptExtractionResult:
        configured = self._results_by_transcript.get(transcript_text)
        if configured is not None:
            return _clone(configured)
        configured = self._results_by_purpose.get(purpose)
        if configured is not None:
            return _clone(configured)
        if self._default_result is not None:
            return _clone(self._default_result)
        return _default_confirmed_extraction()
