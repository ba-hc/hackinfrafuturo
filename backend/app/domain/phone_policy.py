"""Política telefónica pura de la demo."""

from __future__ import annotations

import re

from app.core.errors import SyntheticPhoneNotCallableError

CHILEAN_MOBILE_PATTERN = re.compile(r"^\+569[0-9]{8}$")
DEFAULT_SYNTHETIC_PREFIX = "+56900000"
_SYNTHETIC_SUFFIX_LENGTH = 3

LIVE_PROVIDER_MODE = "live"


def is_valid_chilean_mobile(phone: str) -> bool:
    """Indica si ``phone`` cumple el patrón E.164 móvil chileno del contrato."""
    return CHILEAN_MOBILE_PATTERN.fullmatch(phone) is not None


def is_synthetic_fixture_phone(
    phone: str,
    synthetic_prefix: str = DEFAULT_SYNTHETIC_PREFIX,
) -> bool:
    """Indica si ``phone`` pertenece al rango sintético reservado de fixtures.

    El rango es ``+56900000000``–``+56900000999``: el prefijo reservado seguido
    de tres dígitos decimales.
    """
    if not phone.startswith(synthetic_prefix):
        return False

    suffix = phone[len(synthetic_prefix) :]
    return len(suffix) == _SYNTHETIC_SUFFIX_LENGTH and suffix.isdigit()


def ensure_callable_in_live_mode(
    phone: str,
    voice_provider_mode: str,
    synthetic_prefix: str = DEFAULT_SYNTHETIC_PREFIX,
) -> None:
    """Bloquea números sintéticos antes de enviarlos a un proveedor real.

    Cualquier móvil chileno válido fuera del rango sintético se permite sin
    registro previo ni allowlist. Los modos distintos de ``live`` (por ejemplo
    ``mock``) pueden usar los números sintéticos de fixtures.
    """
    if voice_provider_mode != LIVE_PROVIDER_MODE:
        return

    if not is_synthetic_fixture_phone(phone, synthetic_prefix):
        return

    raise SyntheticPhoneNotCallableError(
        "El número pertenece al rango sintético y no puede enviarse a un proveedor real.",
        details={
            "phone_e164": phone,
            "synthetic_prefix": synthetic_prefix,
            "provider_mode": voice_provider_mode,
        },
    )
