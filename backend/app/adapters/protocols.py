"""Puertos hexagonales y modelos de transferencia de los proveedores externos."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol
from uuid import UUID

from app.schemas.common import ContactPurpose, ConversationalOutcome
from app.schemas.entities import ExtractedPayload


@dataclass(frozen=True, slots=True)
class OutboundCallRequest:
    """Solicitud de llamada saliente independiente del proveedor de voz."""

    attempt_id: UUID
    to_number: str
    purpose: ContactPurpose
    dynamic_variables: dict[str, str]
    first_message_override: str | None = None
    call_recording_enabled: bool = True


@dataclass(frozen=True, slots=True)
class OutboundCallResult:
    """Resultado de despacho.

    ``uncertain=True`` significa que el proveedor pudo haber aceptado la
    solicitud; el servicio debe marcarla como ``dispatch_uncertain`` y no
    reintentar a ciegas.
    """

    accepted: bool
    uncertain: bool
    conversation_id: str | None = None
    call_sid: str | None = None
    raw_message: str | None = None
    error_code: str | None = None


@dataclass(frozen=True, slots=True)
class ConversationDetail:
    """Estado y transcripción de una conversación de voz."""

    conversation_id: str
    status: str
    transcript_text: str | None = None
    turns: list[dict[str, Any]] = field(default_factory=list)
    has_usable_conversation: bool = False
    call_duration_secs: int | None = None
    termination_reason: str | None = None


@dataclass(frozen=True, slots=True)
class TwilioCallStatus:
    """Estado telefónico consultado por ``call_sid``."""

    call_sid: str
    status: str
    answered_by: str | None = None
    duration_secs: int | None = None


@dataclass(frozen=True, slots=True)
class TranscriptExtractionResult:
    """Resultado estructurado de una transcripción."""

    conversational_outcome: ConversationalOutcome
    extracted_payload: ExtractedPayload
    transcript_summary: str


class VoiceCallPort(Protocol):
    """Puerto de llamadas salientes y consulta de conversaciones."""

    async def start_outbound_call(self, request: OutboundCallRequest) -> OutboundCallResult: ...

    async def get_conversation(self, conversation_id: str) -> ConversationDetail: ...


class TelephonyLookupPort(Protocol):
    """Puerto de consulta del estado telefónico."""

    async def get_call_status(self, call_sid: str) -> TwilioCallStatus: ...


class TranscriptExtractorPort(Protocol):
    """Puerto de extracción estructurada desde una transcripción."""

    async def extract(
        self,
        transcript_text: str,
        purpose: ContactPurpose,
    ) -> TranscriptExtractionResult: ...
