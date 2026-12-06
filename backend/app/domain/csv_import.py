"""Validación e importación pura de las plantillas CSV del contrato."""

from __future__ import annotations

import csv
import hashlib
import io
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from app.core.errors import ImportValidationError
from app.core.time import (
    SANTIAGO_TZ,
    compute_slot_window,
    ensure_santiago,
    now_santiago,
)
from app.domain.phone_policy import is_valid_chilean_mobile
from app.schemas.api import (
    ImportCandidatePreviewRow,
    ImportRowIssue,
    ImportTablePreviewRow,
)
from app.schemas.common import (
    IDENTITY_CODE_PATTERN,
    SLUG_PATTERN,
    START_TIME_PATTERN,
    ImportIssueCode,
    ImportRowStatus,
)

SURGICAL_TABLE_HEADERS: tuple[str, ...] = (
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
)

PREPARED_CANDIDATES_HEADERS: tuple[str, ...] = (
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
)

_IDENTITY_PATTERN = re.compile(IDENTITY_CODE_PATTERN)
_START_TIME_PATTERN = re.compile(START_TIME_PATTERN)
_SLUG_PATTERN = re.compile(SLUG_PATTERN)
_INTEGER_PATTERN = re.compile(r"^[0-9]+$")
_DATE_PATTERN = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

_TABLE_REQUIRED_FIELDS = (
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
    "requires_bed",
    "bed_available",
    "supplies_available",
    "preop_instructions",
)

_CANDIDATE_REQUIRED_FIELDS = (
    "external_candidate_id",
    "patient_full_name",
    "patient_phone_e164",
    "patient_birth_date",
    "patient_identity_code",
    "specialty",
    "compatible_blocks",
    "estimated_duration_minutes",
    "preparation_valid_until",
    "required_notice_margin_minutes",
    "requires_bed",
    "priority",
    "is_reserve",
)

_TABLE_REQUIRED_MESSAGES = {
    "external_row_id": "El identificador de fila es obligatorio.",
    "service_date": "La fecha de servicio es obligatoria.",
    "start_time": "La hora de inicio es obligatoria.",
    "duration_minutes": "La duración es obligatoria.",
    "operating_room": "El pabellón es obligatorio.",
    "block_code": "El bloque es obligatorio.",
    "specialty": "La especialidad es obligatoria.",
    "procedure_name": "El procedimiento es obligatorio.",
    "patient_full_name": "El nombre del paciente es obligatorio.",
    "patient_phone_e164": "El teléfono del paciente es obligatorio.",
    "patient_birth_date": "La fecha de nacimiento es obligatoria.",
    "patient_identity_code": "El código de identidad es obligatorio.",
    "requires_bed": "Debe indicar si requiere cama.",
    "bed_available": "Debe indicar si hay cama disponible.",
    "supplies_available": "Debe indicar si hay insumos disponibles.",
    "preop_instructions": "Las indicaciones preoperatorias son obligatorias.",
}

_CANDIDATE_REQUIRED_MESSAGES = {
    "external_candidate_id": "El identificador de candidato es obligatorio.",
    "patient_full_name": "El nombre del paciente es obligatorio.",
    "patient_phone_e164": "El teléfono del paciente es obligatorio.",
    "patient_birth_date": "La fecha de nacimiento es obligatoria.",
    "patient_identity_code": "El código de identidad es obligatorio.",
    "specialty": "La especialidad es obligatoria.",
    "compatible_blocks": "Debe indicar al menos un bloque compatible.",
    "estimated_duration_minutes": "La duración estimada es obligatoria.",
    "preparation_valid_until": "La vigencia de la preparación es obligatoria.",
    "required_notice_margin_minutes": "El margen de aviso es obligatorio.",
    "requires_bed": "Debe indicar si requiere cama.",
    "priority": "La prioridad es obligatoria.",
    "is_reserve": "Debe indicar si es reserva.",
}


@dataclass(frozen=True, slots=True)
class ParsedTableCsvResult:
    """Resultado determinista de previsualizar una tabla quirúrgica."""

    file_sha256: str
    total_rows: int
    valid_rows: int
    error_rows: int
    service_dates: list[date]
    rows: list[ImportTablePreviewRow]


@dataclass(frozen=True, slots=True)
class ParsedCandidatesCsvResult:
    """Resultado determinista de previsualizar pacientes preparados."""

    file_sha256: str
    total_rows: int
    valid_rows: int
    error_rows: int
    rows: list[ImportCandidatePreviewRow]


@dataclass(frozen=True, slots=True)
class _Window:
    external_row_id: str | None
    service_date: date
    operating_room: str
    start_at: datetime
    end_at: datetime


def render_surgical_table_template_csv() -> str:
    """Devuelve la plantilla CSV de tabla quirúrgica, solo con encabezados."""
    return ",".join(SURGICAL_TABLE_HEADERS) + "\n"


def render_prepared_candidates_template_csv() -> str:
    """Devuelve la plantilla CSV de pacientes preparados, solo con encabezados."""
    return ",".join(PREPARED_CANDIDATES_HEADERS) + "\n"


def parse_surgical_table_csv(
    content: bytes | str,
    existing_slots: Sequence[dict[str, Any]] = (),
) -> ParsedTableCsvResult:
    """Valida una tabla quirúrgica en memoria y devuelve la vista previa."""
    raw, text = _decode_content(content)
    headers = _validate_headers(text, SURGICAL_TABLE_HEADERS)
    existing_windows = _existing_windows(existing_slots)

    rows: list[ImportTablePreviewRow] = []
    accepted_windows: list[_Window] = []
    seen_external_ids: set[str] = set()
    service_dates: set[date] = set()

    for row_number, values, has_extra_columns in _iter_data_rows(text, headers):
        issues = _validate_table_values(values)
        if has_extra_columns:
            issues.append(
                _issue(
                    None,
                    ImportIssueCode.INVALID_FORMAT,
                    "La fila tiene más columnas que la plantilla.",
                )
            )
        external_row_id = values["external_row_id"].strip()

        if external_row_id:
            if external_row_id in seen_external_ids:
                issues.append(
                    _issue(
                        "external_row_id",
                        ImportIssueCode.DUPLICATE_EXTERNAL_ID,
                        "El identificador de fila ya aparece en este archivo o en la tabla de destino.",
                    )
                )
            seen_external_ids.add(external_row_id)

        if not issues:
            window = _table_window(values)
            conflict = _find_overlap(window, (*accepted_windows, *existing_windows))
            if conflict is not None:
                issues.append(
                    _issue(
                        "start_time",
                        ImportIssueCode.OVERLAPPING_SLOT,
                        _overlap_message(window, conflict),
                    )
                )
            else:
                accepted_windows.append(window)
                service_dates.add(window.service_date)

        issues = _sort_issues(issues, SURGICAL_TABLE_HEADERS)
        status = (
            ImportRowStatus.ERROR if issues else ImportRowStatus.VALID
        )
        rows.append(
            ImportTablePreviewRow(
                row_number=row_number,
                status=status,
                values=values,
                issues=issues,
            )
        )

    valid_rows = sum(1 for row in rows if row.status is ImportRowStatus.VALID)
    return ParsedTableCsvResult(
        file_sha256=hashlib.sha256(raw).hexdigest(),
        total_rows=len(rows),
        valid_rows=valid_rows,
        error_rows=len(rows) - valid_rows,
        service_dates=sorted(service_dates),
        rows=rows,
    )


def parse_prepared_candidates_csv(content: bytes | str) -> ParsedCandidatesCsvResult:
    """Valida una lista de pacientes preparados en memoria."""
    raw, text = _decode_content(content)
    headers = _validate_headers(text, PREPARED_CANDIDATES_HEADERS)

    rows: list[ImportCandidatePreviewRow] = []
    seen_external_ids: set[str] = set()

    for row_number, values, has_extra_columns in _iter_data_rows(text, headers):
        issues = _validate_candidate_values(values)
        if has_extra_columns:
            issues.append(
                _issue(
                    None,
                    ImportIssueCode.INVALID_FORMAT,
                    "La fila tiene más columnas que la plantilla.",
                )
            )
        external_candidate_id = values["external_candidate_id"].strip()

        if external_candidate_id:
            if external_candidate_id in seen_external_ids:
                issues.append(
                    _issue(
                        "external_candidate_id",
                        ImportIssueCode.DUPLICATE_EXTERNAL_ID,
                        "El identificador de candidato ya aparece en este archivo o en la lista de destino.",
                    )
                )
            seen_external_ids.add(external_candidate_id)

        issues = _sort_issues(issues, PREPARED_CANDIDATES_HEADERS)
        status = (
            ImportRowStatus.ERROR if issues else ImportRowStatus.VALID
        )
        rows.append(
            ImportCandidatePreviewRow(
                row_number=row_number,
                status=status,
                values=values,
                issues=issues,
            )
        )

    valid_rows = sum(1 for row in rows if row.status is ImportRowStatus.VALID)
    return ParsedCandidatesCsvResult(
        file_sha256=hashlib.sha256(raw).hexdigest(),
        total_rows=len(rows),
        valid_rows=valid_rows,
        error_rows=len(rows) - valid_rows,
        rows=rows,
    )


def _decode_content(content: bytes | str) -> tuple[bytes, str]:
    raw = content.encode("utf-8") if isinstance(content, str) else content
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ImportValidationError(
            "El archivo debe estar codificado en UTF-8.",
            details={
                "issues": [
                    {
                        "field": None,
                        "code": ImportIssueCode.INVALID_FORMAT.value,
                        "message": "El archivo debe estar codificado en UTF-8.",
                    }
                ]
            },
        ) from error
    return raw, text


def _validate_headers(text: str, expected: tuple[str, ...]) -> list[str]:
    reader = csv.reader(io.StringIO(text, newline=""))
    header = next(reader, None)
    if header is None:
        header = []

    normalized = [column.strip() for column in header]
    if normalized and normalized[0] == "":
        normalized = normalized[1:]
    # El BOM ya se retiró al decodificar con utf-8-sig; este caso solo cubre
    # encabezados vacíos o archivos sin fila de encabezado.
    if len(normalized) == 1 and normalized[0] == "":
        normalized = []

    missing = [column for column in expected if column not in normalized]
    unknown = [column for column in normalized if column not in expected]
    seen: set[str] = set()
    for column in normalized:
        if column in seen and column not in unknown:
            unknown.append(column)
        seen.add(column)

    issues = [
        {
            "field": column,
            "code": ImportIssueCode.MISSING_COLUMN.value,
            "message": "Falta una columna obligatoria de la plantilla.",
        }
        for column in missing
    ] + [
        {
            "field": column,
            "code": ImportIssueCode.UNKNOWN_COLUMN.value,
            "message": "La columna no pertenece a la plantilla.",
        }
        for column in unknown
    ]

    if issues:
        raise ImportValidationError(
            "El encabezado del archivo no coincide con la plantilla.",
            details={"issues": issues},
        )

    return normalized


def _iter_data_rows(
    text: str,
    headers: list[str],
) -> list[tuple[int, dict[str, str], bool]]:
    reader = csv.reader(io.StringIO(text, newline=""))
    next(reader, None)
    rows: list[tuple[int, dict[str, str], bool]] = []

    for row_number, cells in enumerate(reader, start=2):
        if not cells or all(cell.strip() == "" for cell in cells):
            continue
        has_extra_columns = len(cells) > len(headers)
        padded = list(cells[: len(headers)])
        padded.extend([""] * (len(headers) - len(padded)))
        rows.append(
            (
                row_number,
                dict(zip(headers, padded)),
                has_extra_columns,
            )
        )

    return rows


def _validate_table_values(values: dict[str, str]) -> list:
    issues: list = []

    for field in _TABLE_REQUIRED_FIELDS:
        if not values[field].strip():
            issues.append(
                _issue(
                    field,
                    ImportIssueCode.REQUIRED,
                    _TABLE_REQUIRED_MESSAGES[field],
                )
            )

    service_date = _parse_date(values["service_date"])
    if values["service_date"].strip() and service_date is None:
        issues.append(
            _issue(
                "service_date",
                ImportIssueCode.INVALID_DATE,
                "La fecha debe usar el formato YYYY-MM-DD y ser una fecha válida.",
            )
        )

    if values["start_time"].strip() and not _START_TIME_PATTERN.fullmatch(
        values["start_time"].strip()
    ):
        issues.append(
            _issue(
                "start_time",
                ImportIssueCode.INVALID_TIME,
                "La hora debe usar el formato HH:MM.",
            )
        )

    duration = _parse_integer(values["duration_minutes"])
    if values["duration_minutes"].strip() and (
        duration is None or duration <= 0
    ):
        issues.append(
            _issue(
                "duration_minutes",
                ImportIssueCode.INVALID_NUMBER,
                "La duración debe ser un entero mayor que cero.",
            )
        )

    if values["specialty"].strip() and not _SLUG_PATTERN.fullmatch(
        values["specialty"].strip()
    ):
        issues.append(
            _issue(
                "specialty",
                ImportIssueCode.INVALID_FORMAT,
                "La especialidad debe usar el formato snake_case.",
            )
        )

    if values["patient_phone_e164"].strip() and not is_valid_chilean_mobile(
        values["patient_phone_e164"].strip()
    ):
        issues.append(
            _issue(
                "patient_phone_e164",
                ImportIssueCode.INVALID_PHONE,
                "El teléfono debe usar el formato E.164 chileno +569########.",
            )
        )

    birth_date = _parse_date(values["patient_birth_date"])
    if values["patient_birth_date"].strip() and (
        birth_date is None or birth_date > now_santiago().date()
    ):
        issues.append(
            _issue(
                "patient_birth_date",
                ImportIssueCode.INVALID_DATE,
                "La fecha de nacimiento debe usar el formato YYYY-MM-DD, ser válida y no futura.",
            )
        )

    if values["patient_identity_code"].strip() and not _IDENTITY_PATTERN.fullmatch(
        values["patient_identity_code"].strip()
    ):
        issues.append(
            _issue(
                "patient_identity_code",
                ImportIssueCode.INVALID_FORMAT,
                "El código de identidad debe usar el formato FICT-######.",
            )
        )

    if values["representative_phone_e164"].strip() and not is_valid_chilean_mobile(
        values["representative_phone_e164"].strip()
    ):
        issues.append(
            _issue(
                "representative_phone_e164",
                ImportIssueCode.INVALID_PHONE,
                "El teléfono del representante debe usar el formato E.164 chileno +569########.",
            )
        )

    requires_bed = _parse_boolean(values["requires_bed"])
    if values["requires_bed"].strip() and requires_bed is None:
        issues.append(
            _issue(
                "requires_bed",
                ImportIssueCode.INVALID_BOOLEAN,
                "El campo requiere_bed debe ser true o false.",
            )
        )

    if requires_bed is True and not values["bed_type"].strip():
        issues.append(
            _issue(
                "bed_type",
                ImportIssueCode.REQUIRED,
                "Debe indicar el tipo de cama cuando la fila requiere cama.",
            )
        )

    _parse_list(values["required_supplies"])

    bed_available = _parse_boolean(values["bed_available"])
    if values["bed_available"].strip() and bed_available is None:
        issues.append(
            _issue(
                "bed_available",
                ImportIssueCode.INVALID_BOOLEAN,
                "El campo bed_available debe ser true o false.",
            )
        )

    supplies_available = _parse_boolean(values["supplies_available"])
    if values["supplies_available"].strip() and supplies_available is None:
        issues.append(
            _issue(
                "supplies_available",
                ImportIssueCode.INVALID_BOOLEAN,
                "El campo supplies_available debe ser true o false.",
            )
        )

    return issues


def _validate_candidate_values(values: dict[str, str]) -> list:
    issues: list = []

    for field in _CANDIDATE_REQUIRED_FIELDS:
        if not values[field].strip():
            issues.append(
                _issue(
                    field,
                    ImportIssueCode.REQUIRED,
                    _CANDIDATE_REQUIRED_MESSAGES[field],
                )
            )

    if values["patient_phone_e164"].strip() and not is_valid_chilean_mobile(
        values["patient_phone_e164"].strip()
    ):
        issues.append(
            _issue(
                "patient_phone_e164",
                ImportIssueCode.INVALID_PHONE,
                "El teléfono debe usar el formato E.164 chileno +569########.",
            )
        )

    birth_date = _parse_date(values["patient_birth_date"])
    if values["patient_birth_date"].strip() and (
        birth_date is None or birth_date > now_santiago().date()
    ):
        issues.append(
            _issue(
                "patient_birth_date",
                ImportIssueCode.INVALID_DATE,
                "La fecha de nacimiento debe usar el formato YYYY-MM-DD, ser válida y no futura.",
            )
        )

    if values["patient_identity_code"].strip() and not _IDENTITY_PATTERN.fullmatch(
        values["patient_identity_code"].strip()
    ):
        issues.append(
            _issue(
                "patient_identity_code",
                ImportIssueCode.INVALID_FORMAT,
                "El código de identidad debe usar el formato FICT-######.",
            )
        )

    if values["representative_phone_e164"].strip() and not is_valid_chilean_mobile(
        values["representative_phone_e164"].strip()
    ):
        issues.append(
            _issue(
                "representative_phone_e164",
                ImportIssueCode.INVALID_PHONE,
                "El teléfono del representante debe usar el formato E.164 chileno +569########.",
            )
        )

    if values["specialty"].strip() and not _SLUG_PATTERN.fullmatch(
        values["specialty"].strip()
    ):
        issues.append(
            _issue(
                "specialty",
                ImportIssueCode.INVALID_FORMAT,
                "La especialidad debe usar el formato snake_case.",
            )
        )

    if values["compatible_blocks"].strip() and not _parse_list(
        values["compatible_blocks"]
    ):
        issues.append(
            _issue(
                "compatible_blocks",
                ImportIssueCode.REQUIRED,
                "Debe indicar al menos un bloque compatible.",
            )
        )

    estimated_duration = _parse_integer(values["estimated_duration_minutes"])
    if values["estimated_duration_minutes"].strip() and (
        estimated_duration is None or estimated_duration < 1
    ):
        issues.append(
            _issue(
                "estimated_duration_minutes",
                ImportIssueCode.INVALID_NUMBER,
                "La duración estimada debe ser un entero mayor o igual a 1.",
            )
        )

    preparation_valid_until = _parse_aware_datetime(
        values["preparation_valid_until"]
    )
    if values["preparation_valid_until"].strip() and preparation_valid_until is None:
        issues.append(
            _issue(
                "preparation_valid_until",
                ImportIssueCode.INVALID_FORMAT,
                "La vigencia debe ser un timestamp ISO 8601 con zona horaria.",
            )
        )

    notice_margin = _parse_integer(values["required_notice_margin_minutes"])
    if values["required_notice_margin_minutes"].strip() and (
        notice_margin is None or notice_margin < 0
    ):
        issues.append(
            _issue(
                "required_notice_margin_minutes",
                ImportIssueCode.INVALID_NUMBER,
                "El margen de aviso debe ser un entero mayor o igual a 0.",
            )
        )

    requires_bed = _parse_boolean(values["requires_bed"])
    if values["requires_bed"].strip() and requires_bed is None:
        issues.append(
            _issue(
                "requires_bed",
                ImportIssueCode.INVALID_BOOLEAN,
                "El campo requires_bed debe ser true o false.",
            )
        )

    if requires_bed is True and not values["bed_type"].strip():
        issues.append(
            _issue(
                "bed_type",
                ImportIssueCode.REQUIRED,
                "Debe indicar el tipo de cama cuando el candidato requiere cama.",
            )
        )

    _parse_list(values["required_supplies"])

    priority = _parse_integer(values["priority"])
    if values["priority"].strip() and (priority is None or priority < 1):
        issues.append(
            _issue(
                "priority",
                ImportIssueCode.INVALID_NUMBER,
                "La prioridad debe ser un entero mayor o igual a 1.",
            )
        )

    is_reserve = _parse_boolean(values["is_reserve"])
    if values["is_reserve"].strip() and is_reserve is None:
        issues.append(
            _issue(
                "is_reserve",
                ImportIssueCode.INVALID_BOOLEAN,
                "El campo is_reserve debe ser true o false.",
            )
        )

    return issues


def _table_window(values: dict[str, str]) -> _Window:
    service_date = _parse_date(values["service_date"])
    assert service_date is not None
    start_at, end_at = compute_slot_window(
        service_date,
        values["start_time"].strip(),
        _parse_integer(values["duration_minutes"]) or 0,
    )
    return _Window(
        external_row_id=values["external_row_id"].strip() or None,
        service_date=service_date,
        operating_room=values["operating_room"].strip(),
        start_at=start_at,
        end_at=end_at,
    )


def _existing_windows(slots: Sequence[dict[str, Any]]) -> list[_Window]:
    windows: list[_Window] = []
    for slot in slots:
        window = _existing_window(slot)
        if window is not None:
            windows.append(window)
    return windows


def _existing_window(slot: dict[str, Any]) -> _Window | None:
    service_date = slot.get("service_date")
    if isinstance(service_date, str):
        service_date = _parse_date(service_date)
    if not isinstance(service_date, date):
        return None

    operating_room = slot.get("operating_room")
    if not isinstance(operating_room, str):
        return None

    start_at = _coerce_datetime(slot.get("scheduled_start_at"))
    end_at = _coerce_datetime(slot.get("scheduled_end_at"))

    duration = slot.get("duration_minutes")
    if start_at is None and slot.get("start_time") and duration:
        try:
            start_at, derived_end = compute_slot_window(
                service_date,
                str(slot["start_time"]),
                int(duration),
            )
        except (TypeError, ValueError):
            return None
        if end_at is None:
            end_at = derived_end

    if start_at is None:
        return None

    if end_at is None:
        if duration is None:
            return None
        end_at = start_at + timedelta(minutes=int(duration))

    start_at = ensure_santiago(start_at)
    end_at = ensure_santiago(end_at)

    external_row_id = slot.get("external_row_id")
    return _Window(
        external_row_id=str(external_row_id) if external_row_id is not None else None,
        service_date=service_date,
        operating_room=operating_room,
        start_at=start_at,
        end_at=end_at,
    )


def _coerce_datetime(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None
    return None


def _find_overlap(window: _Window, existing: tuple[_Window, ...]) -> _Window | None:
    for other in existing:
        if other.service_date != window.service_date:
            continue
        if other.operating_room != window.operating_room:
            continue
        if (
            other.external_row_id is not None
            and window.external_row_id is not None
            and other.external_row_id == window.external_row_id
        ):
            continue
        if window.start_at < other.end_at and other.start_at < window.end_at:
            return other
    return None


def _overlap_message(window: _Window, conflict: _Window) -> str:
    conflict_id = conflict.external_row_id or "existente"
    return (
        f"La ventana {window.start_at:%H:%M}-{window.end_at:%H:%M} se solapa "
        f"con el cupo {conflict_id} "
        f"({conflict.start_at:%H:%M}-{conflict.end_at:%H:%M}) "
        f"en {window.operating_room} el {window.service_date.isoformat()}."
    )


def _issue(
    field: str | None,
    code: ImportIssueCode,
    message: str,
) -> ImportRowIssue:
    return ImportRowIssue(field=field, code=code, message=message)


def _sort_issues(issues: list, headers: tuple[str, ...]) -> list:
    order = {header: index for index, header in enumerate(headers)}
    return sorted(
        issues,
        key=lambda issue: order.get(issue.field, len(headers)),
    )


def _parse_date(value: str) -> date | None:
    normalized = value.strip()
    if not normalized or not _DATE_PATTERN.fullmatch(normalized):
        return None
    try:
        return date.fromisoformat(normalized)
    except ValueError:
        return None


def _parse_aware_datetime(value: str) -> datetime | None:
    if not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip())
    except ValueError:
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return None
    return parsed.astimezone(SANTIAGO_TZ)


def _parse_integer(value: str) -> int | None:
    normalized = value.strip()
    if not normalized or not _INTEGER_PATTERN.fullmatch(normalized):
        return None
    return int(normalized)


def _parse_boolean(value: str) -> bool | None:
    normalized = value.strip()
    if normalized == "true":
        return True
    if normalized == "false":
        return False
    return None


def _parse_list(value: str) -> list[str]:
    return [item.strip() for item in value.split("|") if item.strip()]
