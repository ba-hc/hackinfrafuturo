import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
import yaml
from pydantic import SecretStr
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app import schemas
from app.core import errors
from app.core.config import Settings
from app.core.time import SANTIAGO_TZ, compute_slot_window, ensure_santiago, now_santiago
from app.db.engine import create_session_factory, write_transaction
from app.db.models import (
    CandidateORM,
    PatientORM,
    ReplacementOfferORM,
    SurgicalCaseORM,
    SurgicalSlotORM,
    SurgicalTableORM,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
FIXTURES_DIR = BACKEND_DIR / "fixtures" / "json"
OPENAPI_PATH = BACKEND_DIR / "openapi.yaml"

FIXTURE_MODEL_CASES = [
    ("dashboard_daily.json", schemas.DashboardDailyResponse),
    ("dashboard_weekly.json", schemas.DashboardWeeklyResponse),
    ("import_table_preview_valid.json", schemas.ImportTablePreviewResponse),
    ("import_table_preview_errors.json", schemas.ImportTablePreviewResponse),
    ("import_candidates_preview.json", schemas.ImportCandidatesPreviewResponse),
    ("import_candidates_preview_errors.json", schemas.ImportCandidatesPreviewResponse),
    ("slot_candidates_eligibility.json", schemas.SlotCandidatesResponse),
    ("slot_offers_and_citation.json", schemas.SlotOffersResponse),
    ("slot_detail.json", schemas.SurgicalSlotDetail),
    ("alerts_inbox.json", schemas.AlertsListResponse),
    ("attempts_timeline.json", schemas.AttemptListResponse),
    ("events_history.json", schemas.EventsListResponse),
]

ERROR_FIXTURE_KEYS = (
    "bad_request",
    "not_found",
    "version_conflict",
    "idempotency_key_reused",
    "invalid_state_transition",
    "candidate_not_eligible",
    "slot_already_assigned",
    "candidate_commitment_conflict",
    "import_validation_error",
    "provider_unavailable",
    "overlapping_slot",
    "synthetic_phone_not_callable",
    "unprocessable_entity",
    "internal_server_error",
)


def _clear_settings_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "APP_HOST",
        "APP_PORT",
        "DATABASE_URL",
        "TIMEZONE",
        "VOICE_PROVIDER_MODE",
        "TLS_VERIFY",
        "SYNTHETIC_PHONE_PREFIX",
        "TWILIO_ACCOUNT_SID",
        "TWILIO_AUTH_TOKEN",
        "MISTRAL_API_KEY",
        "MISTRAL_MODEL",
        "MISTRAL_BASE_URL",
        "ELEVENLABS_API_KEY",
        "ELEVENLABS_AGENT_ID",
        "ELEVENLABS_PHONE_NUMBER_ID",
        "ELEVENLABS_BASE_URL",
        "SCHEDULER_POLL_INTERVAL_SECONDS",
        "IMPORT_PREVIEW_TTL_MINUTES",
        "POLL_AFTER_SECONDS",
    ):
        monkeypatch.delenv(name, raising=False)


def test_settings_defaults_and_empty_agent_id(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _clear_settings_env(monkeypatch)

    settings = Settings(_env_file=None, elevenlabs_agent_id="")

    assert settings.app_host == "127.0.0.1"
    assert settings.app_port == 8000
    assert settings.database_url.startswith("sqlite+aiosqlite:///")
    assert settings.database_url.endswith("pabellon.db")
    assert settings.timezone == "America/Santiago"
    assert settings.voice_provider_mode == "mock"
    assert settings.tls_verify is True
    assert settings.synthetic_phone_prefix == "+56900000"
    assert settings.elevenlabs_agent_id is None
    assert settings.mistral_model == "deepseek-v4-1-flash-1017"
    assert settings.scheduler_poll_interval_seconds == 2.0
    assert settings.import_preview_ttl_minutes == 30
    assert settings.poll_after_seconds == 2


def test_settings_rejects_disabled_tls(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_settings_env(monkeypatch)

    assert Settings(_env_file=None).tls_verify is True

    with pytest.raises(PydanticValidationError):
        Settings(_env_file=None, tls_verify=False)

    with pytest.raises(PydanticValidationError):
        Settings(_env_file=None, tls_verify="false")


def test_settings_secrets_are_not_exposed_in_repr(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _clear_settings_env(monkeypatch)
    secret_values = (
        "twilio-account-secret",
        "twilio-auth-secret",
        "mistral-api-secret",
        "elevenlabs-api-secret",
    )

    settings = Settings(
        _env_file=None,
        twilio_account_sid=secret_values[0],
        twilio_auth_token=secret_values[1],
        mistral_api_key=secret_values[2],
        elevenlabs_api_key=secret_values[3],
    )

    rendered = f"{settings!r}\n{settings}"
    for secret in secret_values:
        assert secret not in rendered
    assert isinstance(settings.twilio_auth_token, SecretStr)
    assert settings.twilio_auth_token.get_secret_value() == "twilio-auth-secret"


def test_now_santiago_is_timezone_aware() -> None:
    current = now_santiago()

    assert current.tzinfo is not None
    assert current.utcoffset() is not None
    assert current.tzinfo == SANTIAGO_TZ


def test_ensure_santiago_converts_aware_datetimes() -> None:
    utc_value = datetime(2026, 12, 7, 11, 30, tzinfo=UTC)

    converted = ensure_santiago(utc_value)

    assert converted.hour == 8
    assert converted.minute == 30
    assert converted.tzinfo == SANTIAGO_TZ


def test_ensure_santiago_attaches_timezone_to_naive_datetimes() -> None:
    naive_value = datetime(2026, 12, 7, 8, 30)

    converted = ensure_santiago(naive_value)

    assert converted.tzinfo == SANTIAGO_TZ


def test_compute_slot_window_uses_santiago_timezone() -> None:
    start_at, end_at = compute_slot_window(date(2026, 12, 7), "08:30", 90)

    assert start_at == datetime(2026, 12, 7, 8, 30, tzinfo=SANTIAGO_TZ)
    assert end_at == datetime(2026, 12, 7, 10, 0, tzinfo=SANTIAGO_TZ)
    assert end_at - start_at == timedelta(minutes=90)


def test_retry_policy_rejects_naive_datetimes() -> None:
    payload = {
        "window_start_at": "2026-12-07T07:00:00",
        "cutoff_at": "2026-12-07T11:30:00-03:00",
        "interval_minutes": 10,
        "max_attempts": 4,
        "citation_timeout_minutes": 15,
        "auto_probe_on_at_risk": True,
    }

    with pytest.raises(PydanticValidationError):
        schemas.RetryPolicy.model_validate(payload)


def test_retry_policy_normalizes_aware_datetimes_to_santiago() -> None:
    payload = {
        "window_start_at": "2026-12-07T10:00:00Z",
        "cutoff_at": "2026-12-07T11:30:00-03:00",
        "interval_minutes": 10,
        "max_attempts": 4,
        "citation_timeout_minutes": 15,
        "auto_probe_on_at_risk": True,
    }

    policy = schemas.RetryPolicy.model_validate(payload)

    assert policy.window_start_at.tzinfo == SANTIAGO_TZ
    assert policy.window_start_at == datetime(2026, 12, 7, 7, 0, tzinfo=SANTIAGO_TZ)
    assert policy.cutoff_at.tzinfo == SANTIAGO_TZ


async def test_santiago_datetime_roundtrip(sqlite_engine: AsyncEngine) -> None:
    session_factory = create_session_factory(sqlite_engine)
    utc_value = datetime(2026, 12, 7, 11, 30, tzinfo=UTC)
    santiago_value = datetime(2026, 12, 7, 8, 30, tzinfo=SANTIAGO_TZ)

    async with session_factory() as db_session:
        table = SurgicalTableORM(
            service_date=date(2026, 12, 7),
            title="Tabla con fechas con zona",
            script_guidance="Guion de prueba.",
            window_start_at=utc_value,
            cutoff_at=santiago_value,
            interval_minutes=10,
            max_attempts=4,
            citation_timeout_minutes=15,
        )
        db_session.add(table)
        await db_session.commit()
        table_id = table.id

    async with session_factory() as db_session:
        loaded = await db_session.get(SurgicalTableORM, table_id)

    assert loaded is not None
    assert loaded.window_start_at.tzinfo == SANTIAGO_TZ
    assert loaded.window_start_at == utc_value
    assert loaded.cutoff_at.tzinfo == SANTIAGO_TZ
    assert loaded.cutoff_at == santiago_value
    assert isinstance(loaded.window_start_at - now_santiago(), timedelta)


async def test_sqlite_engine_enables_required_pragmas(sqlite_engine: AsyncEngine) -> None:
    async with sqlite_engine.connect() as connection:
        journal_mode = (
            await connection.exec_driver_sql("PRAGMA journal_mode")
        ).scalar_one()
        busy_timeout = (
            await connection.exec_driver_sql("PRAGMA busy_timeout")
        ).scalar_one()
        foreign_keys = (
            await connection.exec_driver_sql("PRAGMA foreign_keys")
        ).scalar_one()
        synchronous = (
            await connection.exec_driver_sql("PRAGMA synchronous")
        ).scalar_one()

    assert str(journal_mode).lower() == "wal"
    assert int(busy_timeout) >= 5000
    assert int(foreign_keys) == 1
    assert int(synchronous) == 1


async def test_init_db_creates_all_tables(sqlite_engine: AsyncEngine) -> None:
    async with sqlite_engine.connect() as connection:
        table_names = set(
            (
                await connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                )
            )
            .scalars()
            .all()
        )

    assert {
        "patients",
        "surgical_tables",
        "surgical_slots",
        "surgical_cases",
        "candidates",
        "contact_attempts",
        "replacement_offers",
        "alerts",
        "decisions",
        "events",
        "import_previews",
        "idempotency_records",
    } <= table_names


async def test_write_transaction_commits(
    sqlite_engine: AsyncEngine,
) -> None:
    session_factory = create_session_factory(sqlite_engine)

    async with session_factory() as db_session, write_transaction(db_session) as transaction:
        transaction.add(
            PatientORM(
                full_name="Paciente Sintético Transaccional",
                phone_e164="+56900000199",
                birth_date=date(1990, 1, 1),
                identity_code="FICT-000199",
            )
        )

    async with session_factory() as db_session:
        total = (
            await db_session.execute(select(func.count()).select_from(PatientORM))
        ).scalar_one()

    assert total == 1


async def test_only_one_active_case_per_slot(
    session: AsyncSession,
    slot_context: tuple,
) -> None:
    slot, patient, _ = slot_context

    first_case = SurgicalCaseORM(
        slot_id=slot.id,
        patient_id=patient.id,
        role="original",
        is_active_assignment=True,
        status="confirmed",
    )
    session.add(first_case)
    await session.commit()

    second_case = SurgicalCaseORM(
        slot_id=slot.id,
        patient_id=patient.id,
        role="replacement",
        is_active_assignment=True,
        status="confirmed",
    )
    session.add(second_case)

    with pytest.raises(IntegrityError):
        await session.commit()

    await session.rollback()


async def test_only_one_active_offer_per_candidate(
    session: AsyncSession,
    slot_context: tuple,
) -> None:
    slot, patient, _ = slot_context
    slot_id = slot.id
    candidate = CandidateORM(
        patient_id=patient.id,
        specialty="traumatology",
        compatible_blocks=["PAB-3-M"],
        estimated_duration_minutes=90,
        preparation_valid_until=now_santiago() + timedelta(days=10),
        required_notice_margin_minutes=60,
        priority=1,
        list_order=1,
        is_reserve=False,
    )
    session.add(candidate)
    await session.commit()
    candidate_id = candidate.id

    first_offer = ReplacementOfferORM(
        slot_id=slot_id,
        candidate_id=candidate_id,
        stage="citation",
        status="approved_queued_backup",
    )
    session.add(first_offer)
    await session.commit()

    second_offer = ReplacementOfferORM(
        slot_id=slot_id,
        candidate_id=candidate_id,
        stage="probe",
        status="probe_pending",
    )
    session.add(second_offer)

    with pytest.raises(IntegrityError):
        await session.commit()

    await session.rollback()

    closed_offer = ReplacementOfferORM(
        slot_id=slot_id,
        candidate_id=candidate_id,
        stage="probe",
        status="closed_obsolete",
    )
    session.add(closed_offer)
    await session.commit()


async def test_mutable_json_list_persists_in_place_changes(
    session: AsyncSession,
    sqlite_engine: AsyncEngine,
    slot_context: tuple,
) -> None:
    slot, _, _ = slot_context
    slot_id = slot.id

    slot.required_supplies.append("suturas")

    assert session.is_modified(slot)
    await session.commit()

    session_factory = create_session_factory(sqlite_engine)
    async with session_factory() as fresh_session:
        loaded = await fresh_session.get(SurgicalSlotORM, slot_id)

    assert loaded is not None
    assert loaded.required_supplies == ["suturas"]


async def test_mutable_json_dict_persists_in_place_changes(
    session: AsyncSession,
    sqlite_engine: AsyncEngine,
    slot_context: tuple,
) -> None:
    slot, patient, _ = slot_context
    case = SurgicalCaseORM(
        slot_id=slot.id,
        patient_id=patient.id,
        role="original",
        status="pending_contact",
        reported_preparation={"notes": "inicial"},
    )
    session.add(case)
    await session.commit()
    case_id = case.id

    case.reported_preparation["notes"] = "actualizado"

    assert session.is_modified(case)
    await session.commit()

    session_factory = create_session_factory(sqlite_engine)
    async with session_factory() as fresh_session:
        loaded = await fresh_session.get(SurgicalCaseORM, case_id)

    assert loaded is not None
    assert loaded.reported_preparation == {"notes": "actualizado"}


@pytest.mark.parametrize(
    ("fixture_name", "model_class"),
    FIXTURE_MODEL_CASES,
    ids=[case[0] for case in FIXTURE_MODEL_CASES],
)
def test_json_fixture_validates_with_schema(
    fixture_name: str,
    model_class: type,
) -> None:
    payload = json.loads((FIXTURES_DIR / fixture_name).read_text(encoding="utf-8"))

    parsed = model_class.model_validate(payload)

    assert parsed is not None


def test_thirteen_json_fixtures_exist() -> None:
    fixture_names = {path.name for path in FIXTURES_DIR.glob("*.json")}

    assert fixture_names == {case[0] for case in FIXTURE_MODEL_CASES} | {
        "error_responses.json"
    }
    assert len(fixture_names) == 13


@pytest.mark.parametrize("fixture_key", ERROR_FIXTURE_KEYS)
def test_error_response_fixtures_validate(fixture_key: str) -> None:
    payload = json.loads((FIXTURES_DIR / "error_responses.json").read_text(encoding="utf-8"))

    parsed = schemas.ErrorResponse.model_validate(payload[fixture_key])

    assert parsed.code in set(schemas.ErrorCode)


def test_error_responses_fixture_has_fourteen_entries() -> None:
    payload = json.loads((FIXTURES_DIR / "error_responses.json").read_text(encoding="utf-8"))

    assert set(payload) == set(ERROR_FIXTURE_KEYS)
    assert len(payload) == 14


def test_error_classes_map_to_openapi_codes_and_statuses() -> None:
    expected = {
        errors.ValidationError: ("VALIDATION_ERROR", 400),
        errors.NotFoundError: ("NOT_FOUND", 404),
        errors.VersionConflictError: ("VERSION_CONFLICT", 409),
        errors.IdempotencyKeyReusedError: ("IDEMPOTENCY_KEY_REUSED", 409),
        errors.InvalidStateTransitionError: ("INVALID_STATE_TRANSITION", 409),
        errors.CandidateNotEligibleError: ("CANDIDATE_NOT_ELIGIBLE", 409),
        errors.SlotAlreadyAssignedError: ("SLOT_ALREADY_ASSIGNED", 409),
        errors.CandidateCommitmentConflictError: ("CANDIDATE_COMMITMENT_CONFLICT", 409),
        errors.ImportValidationError: ("IMPORT_VALIDATION_ERROR", 422),
        errors.ProviderUnavailableError: ("PROVIDER_UNAVAILABLE", 500),
        errors.OverlappingSlotError: ("OVERLAPPING_SLOT", 409),
        errors.SyntheticPhoneNotCallableError: ("SYNTHETIC_PHONE_NOT_CALLABLE", 422),
        errors.AppError: ("UNKNOWN_ERROR", 500),
    }

    assert {code for code, _ in expected.values()} == {code.value for code in schemas.ErrorCode}

    for error_class, (code, status_code) in expected.items():
        assert error_class.code == code
        assert error_class.status_code == status_code
        error = error_class("mensaje de prueba", details={"detail": "sintético"})
        assert error.code == code
        assert error.status_code == status_code
        assert error.message == "mensaje de prueba"
        assert error.details == {"detail": "sintético"}


def test_every_openapi_schema_is_implemented_and_fields_match() -> None:
    spec = yaml.safe_load(OPENAPI_PATH.read_text(encoding="utf-8"))
    component_schemas = spec["components"]["schemas"]

    missing = [name for name in component_schemas if not hasattr(schemas, name)]
    assert missing == []

    for name, schema_definition in component_schemas.items():
        model = getattr(schemas, name)

        if schema_definition.get("type") == "string" and "enum" in schema_definition:
            assert [member.value for member in model] == schema_definition["enum"], name
            continue

        properties = schema_definition.get("properties")
        if properties is None:
            continue

        assert set(model.model_fields) == set(properties), name

        required_fields = set(schema_definition.get("required", []))
        declared_required = {
            field_name
            for field_name, field_info in model.model_fields.items()
            if field_info.is_required()
        }
        assert declared_required == required_fields, name

        if schema_definition.get("additionalProperties") is False:
            assert model.model_config.get("extra") == "forbid", name
