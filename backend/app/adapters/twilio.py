"""Adaptador de consulta del estado telefónico en Twilio."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx
from pydantic import SecretStr

from app.core.errors import ProviderUnavailableError

from .protocols import TelephonyLookupPort, TwilioCallStatus

DEFAULT_BASE_URL = "https://api.twilio.com"
DEFAULT_TIMEOUT = httpx.Timeout(15.0, connect=5.0)
CALL_PATH = "/2010-04-01/Accounts/{account_sid}/Calls/{call_sid}.json"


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


class TwilioAdapter(TelephonyLookupPort):
    """Consulta ``Calls/{sid}.json`` con autenticación básica y TLS estricto."""

    def __init__(
        self,
        account_sid: str | SecretStr | None,
        auth_token: str | SecretStr | None,
        base_url: str = DEFAULT_BASE_URL,
        timeout: httpx.Timeout = DEFAULT_TIMEOUT,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._account_sid = _secret_value(account_sid)
        self._auth_token = _secret_value(auth_token)
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        if not self._account_sid or not self._auth_token:
            raise ProviderUnavailableError(
                "Faltan TWILIO_ACCOUNT_SID o TWILIO_AUTH_TOKEN para consultar la llamada."
            )
        return httpx.AsyncClient(
            base_url=self._base_url,
            timeout=self._timeout,
            transport=self._transport,
            verify=True,
            auth=httpx.BasicAuth(self._account_sid, self._auth_token),
        )

    async def get_call_status(self, call_sid: str) -> TwilioCallStatus:
        path = CALL_PATH.format(
            account_sid=quote(self._account_sid or "", safe=""),
            call_sid=quote(call_sid, safe=""),
        )

        try:
            async with self._client() as client:
                response = await client.get(path)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise ProviderUnavailableError(
                "No se pudo consultar el estado de la llamada en Twilio."
            ) from exc

        if not 200 <= response.status_code < 300:
            raise ProviderUnavailableError(
                f"Twilio respondió HTTP {response.status_code} al consultar la llamada."
            )

        payload = _json_object(response)
        if payload is None:
            raise ProviderUnavailableError("Twilio devolvió una respuesta no JSON para la llamada.")

        raw_sid = payload.get("sid")
        raw_status = payload.get("status")
        raw_answered_by = payload.get("answered_by")
        return TwilioCallStatus(
            call_sid=raw_sid if isinstance(raw_sid, str) and raw_sid else call_sid,
            status=(raw_status if isinstance(raw_status, str) and raw_status else "unknown"),
            answered_by=(
                raw_answered_by if isinstance(raw_answered_by, str) and raw_answered_by else None
            ),
            duration_secs=_as_int(payload.get("duration")),
        )
