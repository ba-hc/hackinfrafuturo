"""Adaptador de llamadas salientes y conversaciones de ElevenLabs.

Solo usa los dos endpoints necesarios: el despacho por Twilio y la consulta de
la conversación. No consulta usuario ni suscripción. TLS se mantiene activo y
ningún secreto se registra ni se devuelve.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx
from pydantic import SecretStr

from app.core.errors import ProviderUnavailableError

from .protocols import (
    ConversationDetail,
    OutboundCallRequest,
    OutboundCallResult,
    VoiceCallPort,
)

OUTBOUND_CALL_PATH = "/v1/convai/twilio/outbound-call"
CONVERSATION_PATH = "/v1/convai/conversations/{conversation_id}"
DEFAULT_BASE_URL = "https://api.elevenlabs.io"
DEFAULT_TIMEOUT = httpx.Timeout(15.0, connect=5.0)


def _secret_value(value: str | SecretStr | None) -> str | None:
    if value is None:
        return None
    raw = value.get_secret_value() if isinstance(value, SecretStr) else value
    return raw.strip() or None


def _json_object(response: httpx.Response) -> dict[str, Any] | None:
    try:
        payload = response.json()
    except ValueError:
        return None
    return payload if isinstance(payload, dict) else None


def _response_message(response: httpx.Response, payload: dict[str, Any] | None) -> str | None:
    if payload is not None:
        for key in ("message", "detail"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:500]
        error = payload.get("error")
        if isinstance(error, str) and error.strip():
            return error.strip()[:500]
        if isinstance(error, dict):
            value = error.get("message")
            if isinstance(value, str) and value.strip():
                return value.strip()[:500]
    text = response.text.strip()
    return text[:500] if text else None


def _as_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _transport_error_code(exc: httpx.TransportError) -> str:
    if isinstance(exc, httpx.ReadTimeout):
        return "read_timeout"
    if isinstance(exc, httpx.ConnectTimeout):
        return "connect_timeout"
    if isinstance(exc, httpx.TimeoutException):
        return "timeout"
    if isinstance(exc, httpx.RemoteProtocolError):
        return "remote_protocol_error"
    return type(exc).__name__.lower()


class ElevenLabsAdapter(VoiceCallPort):
    """Despacha llamadas y consulta conversaciones sin exigir ``agent_id``."""

    def __init__(
        self,
        api_key: str | SecretStr | None,
        agent_id: str | None,
        phone_number_id: str | None,
        base_url: str = DEFAULT_BASE_URL,
        timeout: httpx.Timeout = DEFAULT_TIMEOUT,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = _secret_value(api_key)
        self._agent_id = agent_id.strip() if isinstance(agent_id, str) else None
        self._agent_id = self._agent_id or None
        self._phone_number_id = (
            phone_number_id.strip() if isinstance(phone_number_id, str) else None
        )
        self._phone_number_id = self._phone_number_id or None
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._base_url,
            timeout=self._timeout,
            transport=self._transport,
            verify=True,
        )

    def _missing_configuration(self) -> list[str]:
        missing: list[str] = []
        if not self._api_key:
            missing.append("ELEVENLABS_API_KEY")
        if not self._agent_id:
            missing.append("ELEVENLABS_AGENT_ID")
        if not self._phone_number_id:
            missing.append("ELEVENLABS_PHONE_NUMBER_ID")
        return missing

    def _require_api_key(self, action: str) -> str:
        if not self._api_key:
            raise ProviderUnavailableError(f"Falta ELEVENLABS_API_KEY para {action}.")
        return self._api_key

    async def start_outbound_call(self, request: OutboundCallRequest) -> OutboundCallResult:
        missing = self._missing_configuration()
        if missing:
            raise ProviderUnavailableError(
                "Faltan variables de configuración de ElevenLabs: " + ", ".join(missing)
            )
        api_key = self._require_api_key("iniciar llamadas")

        conversation_initiation: dict[str, Any] = {
            "dynamic_variables": dict(request.dynamic_variables)
        }
        if request.first_message_override is not None:
            conversation_initiation["conversation_config_override"] = {
                "agent": {"first_message": request.first_message_override}
            }

        body = {
            "agent_id": self._agent_id,
            "agent_phone_number_id": self._phone_number_id,
            "to_number": request.to_number,
            "call_recording_enabled": request.call_recording_enabled,
            "conversation_initiation_client_data": conversation_initiation,
        }

        try:
            async with self._client() as client:
                response = await client.post(
                    OUTBOUND_CALL_PATH,
                    headers={"xi-api-key": api_key},
                    json=body,
                )
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            # No se conoce si el proveedor alcanzó a aceptar la solicitud.
            return OutboundCallResult(
                accepted=False,
                uncertain=True,
                raw_message=None,
                error_code=_transport_error_code(exc),
            )

        payload = _json_object(response)
        message = _response_message(response, payload)
        status_code = response.status_code

        if 400 <= status_code < 500:
            return OutboundCallResult(
                accepted=False,
                uncertain=False,
                raw_message=message,
                error_code=f"http_{status_code}",
            )

        if status_code >= 500:
            return OutboundCallResult(
                accepted=False,
                uncertain=True,
                raw_message=message,
                error_code=f"http_{status_code}",
            )

        if not 200 <= status_code < 300 or payload is None:
            return OutboundCallResult(
                accepted=False,
                uncertain=True,
                raw_message=message,
                error_code=f"http_{status_code}"
                if not 200 <= status_code < 300
                else "invalid_response",
            )

        success = payload.get("success")
        if success is True:
            conversation_id = payload.get("conversation_id")
            call_sid = payload.get("callSid") or payload.get("call_sid")
            return OutboundCallResult(
                accepted=True,
                uncertain=False,
                conversation_id=(conversation_id if isinstance(conversation_id, str) else None),
                call_sid=call_sid if isinstance(call_sid, str) else None,
                raw_message=message,
            )

        if success is False:
            return OutboundCallResult(
                accepted=False,
                uncertain=False,
                raw_message=message,
                error_code="provider_rejected",
            )

        # Una respuesta 2xx sin ``success`` booleano es ambigua: el proveedor
        # pudo haber encolado la llamada.
        return OutboundCallResult(
            accepted=False,
            uncertain=True,
            raw_message=message,
            error_code="ambiguous_response",
        )

    async def get_conversation(self, conversation_id: str) -> ConversationDetail:
        api_key = self._require_api_key("consultar conversaciones")
        path = CONVERSATION_PATH.format(conversation_id=quote(conversation_id, safe=""))

        try:
            async with self._client() as client:
                response = await client.get(
                    path,
                    headers={"xi-api-key": api_key},
                )
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise ProviderUnavailableError(
                "No se pudo consultar la conversación en ElevenLabs."
            ) from exc

        if not 200 <= response.status_code < 300:
            raise ProviderUnavailableError(
                f"ElevenLabs respondió HTTP {response.status_code} al consultar la conversación."
            )

        payload = _json_object(response)
        if payload is None:
            raise ProviderUnavailableError(
                "ElevenLabs devolvió una respuesta no JSON para la conversación."
            )

        raw_turns = payload.get("transcript")
        turns: list[dict[str, Any]] = []
        if isinstance(raw_turns, list):
            turns = [dict(turn) for turn in raw_turns if isinstance(turn, dict)]

        messages: list[str] = []
        user_has_dialogue = False
        for turn in turns:
            role = turn.get("role")
            message = turn.get("message")
            role_text = role if isinstance(role, str) and role.strip() else "unknown"
            message_text = message.strip() if isinstance(message, str) else ""
            if message_text:
                messages.append(f"{role_text}: {message_text}")
            if role_text.lower() in {"user", "human"} and message_text:
                user_has_dialogue = True

        transcript_text = "\n".join(messages) or None
        raw_status = payload.get("status")
        status = raw_status if isinstance(raw_status, str) and raw_status else "unknown"

        raw_metadata = payload.get("metadata")
        metadata = raw_metadata if isinstance(raw_metadata, dict) else {}

        duration_raw = payload.get("call_duration_secs")
        if duration_raw is None:
            duration_raw = metadata.get("call_duration_secs")
        termination_raw = payload.get("termination_reason")
        if termination_raw is None:
            termination_raw = metadata.get("termination_reason")

        return ConversationDetail(
            conversation_id=conversation_id,
            status=status,
            transcript_text=transcript_text,
            turns=turns,
            has_usable_conversation=status == "done" and user_has_dialogue,
            call_duration_secs=_as_int(duration_raw),
            termination_reason=(
                termination_raw.strip()
                if isinstance(termination_raw, str) and termination_raw.strip()
                else None
            ),
        )
