"""Adaptador de extracción estructurada sobre Mistral (API compatible OpenAI)."""

from __future__ import annotations

import json
from typing import Any

import httpx
from pydantic import SecretStr
from pydantic import ValidationError as PydanticValidationError

from app.core.errors import AppError, ProviderUnavailableError
from app.schemas.common import ContactPurpose, ConversationalOutcome
from app.schemas.entities import ExtractedPayload

from .protocols import TranscriptExtractionResult, TranscriptExtractorPort

DEFAULT_BASE_URL = "https://api.mistral.ai/openai/v1"
DEFAULT_MODEL = "deepseek-v4-1-flash-1017"
DEFAULT_TIMEOUT = httpx.Timeout(30.0, connect=5.0)

REPORTED_PREPARATION_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "attendance_confirmed",
        "fasting_understood",
        "medications_reported",
        "labs_ready",
        "key_instruction_repeated",
        "notes",
    ],
    "properties": {
        "attendance_confirmed": {"anyOf": [{"type": "boolean"}, {"type": "null"}]},
        "fasting_understood": {"anyOf": [{"type": "boolean"}, {"type": "null"}]},
        "medications_reported": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "labs_ready": {"anyOf": [{"type": "boolean"}, {"type": "null"}]},
        "key_instruction_repeated": {"anyOf": [{"type": "boolean"}, {"type": "null"}]},
        "notes": {"anyOf": [{"type": "string"}, {"type": "null"}]},
    },
}

EXTRACTED_PAYLOAD_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "identity_verified",
        "answered_by_type",
        "reported_preparation",
        "alternative_availability",
        "conditional_availability_notes",
        "alert_reason",
        "verbatim_quote",
        "is_ambiguous",
    ],
    "properties": {
        "identity_verified": {"anyOf": [{"type": "boolean"}, {"type": "null"}]},
        "answered_by_type": {
            "anyOf": [
                {
                    "type": "string",
                    "enum": [
                        "patient",
                        "authorized_representative",
                        "unauthorized_third_party",
                        "unknown",
                    ],
                },
                {"type": "null"},
            ]
        },
        "reported_preparation": {"anyOf": [REPORTED_PREPARATION_JSON_SCHEMA, {"type": "null"}]},
        "alternative_availability": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "conditional_availability_notes": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "alert_reason": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "verbatim_quote": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "is_ambiguous": {"type": "boolean"},
    },
}

EXTRACTION_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "conversational_outcome",
        "transcript_summary",
        "extracted_payload",
    ],
    "properties": {
        "conversational_outcome": {
            "type": "string",
            "enum": [outcome.value for outcome in ConversationalOutcome],
        },
        "transcript_summary": {"type": "string"},
        "extracted_payload": EXTRACTED_PAYLOAD_JSON_SCHEMA,
    },
}

_SYSTEM_PROMPT = """\
Eres el extractor estructurado del backend de coordinación quirúrgica de un \
hospital público. Recibes una transcripción sintética de una llamada y el \
propósito del contacto. Devuelve únicamente un objeto JSON que cumpla el \
esquema solicitado.

Reglas:
- No inventes información. Si un dato no aparece en la transcripción, usa null.
- identity_verified es true si la persona confirmó ser quien se buscaba (por \
ejemplo «sí, soy yo» o «sí, con ella») o su representante autorizado. La llamada \
no pide fecha de nacimiento ni código, así que no los exijas. Es false si dijo \
que no es esa persona y null si nunca lo confirmó.
- answered_by_type describe quién respondió: patient, authorized_representative, \
unauthorized_third_party o unknown.
- reported_preparation resume solo lo que la persona reportó sobre asistencia, \
ayuno, medicamentos, exámenes y repetición de la indicación. No agregues \
indicaciones clínicas ni consejos.
- alternative_availability registra una disponibilidad alternativa mencionada.
- conditional_availability_notes registra la condición textual cuando la \
disponibilidad es condicionada (por ejemplo "solo si me cambian la hora", \
"salvo que consiga transporte" o "depende de los exámenes"). Usa null si no hay \
condición.
- alert_reason explica brevemente por qué se requiere revisión humana.
- verbatim_quote conserva una cita textual de la persona cuando hay alerta o \
riesgo; en otro caso puede ser null.
- is_ambiguous es true si la respuesta no permite determinar el resultado con \
certeza.
- conversational_outcome debe ser uno de: confirmed, postponed, rejected, \
no_contact, alert, critical_risk.
- transcript_summary resume la conversación en una o dos frases.

Responde solo con el JSON, sin markdown ni texto adicional."""


class ExtractionValidationError(AppError):
    """La respuesta del extractor no cumple el contrato estructurado."""

    code = "UNKNOWN_ERROR"
    status_code = 500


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


def _message_content(payload: dict[str, Any]) -> str | None:
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        return None
    first_choice = choices[0]
    if not isinstance(first_choice, dict):
        return None
    message = first_choice.get("message")
    if not isinstance(message, dict):
        return None

    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for part in content:
            if isinstance(part, str):
                parts.append(part)
            elif isinstance(part, dict) and isinstance(part.get("text"), str):
                parts.append(part["text"])
        joined = "".join(parts)
        return joined or None
    return None


def _strip_code_fence(content: str) -> str:
    text = content.strip()
    if not text.startswith("```"):
        return text
    lines = text.splitlines()
    if lines and lines[0].strip().startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    return "\n".join(lines).strip()


def _validation_details(exc: PydanticValidationError) -> dict[str, object]:
    locations: list[str] = []
    error_types: list[str] = []
    for error in exc.errors():
        location = error.get("loc", ())
        locations.append(".".join(str(part) for part in location))
        error_type = error.get("type")
        if isinstance(error_type, str):
            error_types.append(error_type)
    return {
        "error_count": len(locations),
        "locations": locations,
        "types": error_types,
    }


class MistralExtractorAdapter(TranscriptExtractorPort):
    """Extrae el resultado estructurado y lo valida contra el contrato."""

    def __init__(
        self,
        api_key: str | SecretStr | None,
        base_url: str = DEFAULT_BASE_URL,
        model: str = DEFAULT_MODEL,
        timeout: httpx.Timeout = DEFAULT_TIMEOUT,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = _secret_value(api_key)
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._timeout = timeout
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        if not self._api_key:
            raise ProviderUnavailableError(
                "Falta MISTRAL_API_KEY para extraer el resultado de la transcripción."
            )
        return httpx.AsyncClient(
            base_url=self._base_url,
            timeout=self._timeout,
            transport=self._transport,
            verify=True,
        )

    async def extract(
        self,
        transcript_text: str,
        purpose: ContactPurpose,
    ) -> TranscriptExtractionResult:
        api_key = self._api_key
        if not api_key:
            raise ProviderUnavailableError(
                "Falta MISTRAL_API_KEY para extraer el resultado de la transcripción."
            )

        body = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": _SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": (
                        f"Propósito del contacto: {purpose.value}\n\n"
                        f"Transcripción:\n{transcript_text}"
                    ),
                },
            ],
            "temperature": 0,
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "transcript_extraction",
                    "strict": True,
                    "schema": EXTRACTION_JSON_SCHEMA,
                },
            },
        }

        try:
            async with self._client() as client:
                response = await client.post(
                    "/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json=body,
                )
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise ProviderUnavailableError(
                "No se pudo contactar a Mistral para extraer la transcripción."
            ) from exc

        if not 200 <= response.status_code < 300:
            raise ProviderUnavailableError(
                f"Mistral respondió HTTP {response.status_code} al extraer la transcripción."
            )

        payload = _json_object(response)
        if payload is None:
            raise ProviderUnavailableError(
                "Mistral devolvió una respuesta no JSON al extraer la transcripción."
            )

        content = _message_content(payload)
        if not content or not content.strip():
            raise ExtractionValidationError("El modelo no devolvió contenido para la extracción.")

        return self._parse_extraction(content)

    def _parse_extraction(self, content: str) -> TranscriptExtractionResult:
        try:
            data = json.loads(_strip_code_fence(content))
        except json.JSONDecodeError as exc:
            raise ExtractionValidationError(
                "El modelo no devolvió JSON válido para la extracción."
            ) from exc

        if not isinstance(data, dict):
            raise ExtractionValidationError("La extracción del modelo no es un objeto JSON.")

        raw_outcome = data.get("conversational_outcome")
        try:
            outcome = ConversationalOutcome(raw_outcome)
        except (TypeError, ValueError) as exc:
            raise ExtractionValidationError(
                "El resultado conversacional no pertenece al contrato."
            ) from exc

        summary = data.get("transcript_summary")
        if not isinstance(summary, str) or not summary.strip():
            raise ExtractionValidationError(
                "La extracción no incluye un resumen de transcripción utilizable."
            )

        try:
            extracted_payload = ExtractedPayload.model_validate(data.get("extracted_payload"))
        except PydanticValidationError as exc:
            raise ExtractionValidationError(
                "El payload extraído no cumple el esquema del contrato.",
                details=_validation_details(exc),
            ) from exc

        return TranscriptExtractionResult(
            conversational_outcome=outcome,
            extracted_payload=extracted_payload,
            transcript_summary=summary.strip(),
        )
