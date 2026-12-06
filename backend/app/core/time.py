"""Utilidades de tiempo con la zona horaria de la demo."""

import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

SANTIAGO_TZ = ZoneInfo("America/Santiago")

_START_TIME_PATTERN = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


def now_santiago() -> datetime:
    """Devuelve la hora actual con zona horaria de America/Santiago."""
    return datetime.now(tz=SANTIAGO_TZ)


def ensure_santiago(value: datetime) -> datetime:
    """Normaliza un datetime a America/Santiago.

    Un datetime sin zona se interpreta como hora local de Santiago.
    """
    if value.tzinfo is None:
        return value.replace(tzinfo=SANTIAGO_TZ)
    return value.astimezone(SANTIAGO_TZ)


def compute_slot_window(
    service_date: date,
    start_time: str,
    duration_minutes: int,
) -> tuple[datetime, datetime]:
    """Deriva la ventana del cupo desde fecha, hora y duración."""
    if not _START_TIME_PATTERN.fullmatch(start_time):
        raise ValueError("start_time debe usar el formato HH:MM")
    if duration_minutes < 1:
        raise ValueError("duration_minutes debe ser mayor que cero")

    parsed_time = time.fromisoformat(start_time)
    start_at = datetime.combine(service_date, parsed_time, tzinfo=SANTIAGO_TZ)
    end_at = start_at + timedelta(minutes=duration_minutes)
    return start_at, end_at
