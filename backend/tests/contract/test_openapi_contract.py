"""Pruebas de contrato del backend contra ``backend/openapi.yaml`` v1.1.0.

Validan el documento OpenAPI, la paridad de rutas con FastAPI, los fixtures
congelados y las respuestas reales de la API en SQLite temporal. Los adaptadores
de proveedores son mocks en memoria: no se realiza ninguna llamada de red.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import pytest
import yaml
from jsonschema import Draft202012Validator, FormatChecker
from openapi_spec_validator import validate
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

from app.adapters.mock_providers import (
    MockTelephonyLookupAdapter,
    MockTranscriptExtractorAdapter,
    MockVoiceCallAdapter,
)
from app.adapters.protocols import OutboundCallRequest, OutboundCallResult
from app.core.config import Settings
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parents[2]
OPENAPI_PATH = BACKEND_DIR / "openapi.yaml"
JSON_FIXTURES_DIR = BACKEND_DIR / "fixtures" / "json"
CSV_FIXTURES_DIR = BACKEND_DIR / "fixtures" / "csv"

HTTP_METHODS = {
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "options",
    "head",
    "trace",
}

with OPENAPI_PATH.open(encoding="utf-8") as spec_file:
    OPENAPI_SPEC: dict[str, Any] = yaml.safe_load(spec_file)

SCHEMA_URI = "urn:hackinfrafuturo:openapi"
SCHEMA_REGISTRY = Registry().with_resource(
    SCHEMA_URI,
    Resource.from_contents(
        OPENAPI_SPEC,
        default_specification=DRAFT202012,
    ),
)
FORMAT_CHECKER = FormatChecker()

FIXTURE_SCHEMAS: dict[str, str] = {
    "alerts_inbox.json": "AlertsListResponse",
    "attempts_timeline.json": "AttemptListResponse",
    "dashboard_daily.json": "DashboardDailyResponse",
    "dashboard_weekly.json": "DashboardWeeklyResponse",
    "error_responses.json": "ErrorResponsesFixture",
    "events_history.json": "EventsListResponse",
    "import_candidates_preview_errors.json": "ImportCandidatesPreviewResponse",
    "import_candidates_preview.json": "ImportCandidatesPreviewResponse",
    "import_table_preview_errors.json": "ImportTablePreviewResponse",
    "import_table_preview_valid.json": "ImportTablePreviewResponse",
    "slot_candidates_eligibility.json": "SlotCandidatesResponse",
    "slot_detail.json": "SurgicalSlotDetail",
    "slot_offers_and_citation.json": "SlotOffersResponse",
}

TZ = ZoneInfo("America/Santiago")


class RecordingVoiceCallAdapter(MockVoiceCallAdapter):
    """Mock de voz que registra los despachos que llegaron al proveedor."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.requests: list[OutboundCallRequest] = []

    async def start_outbound_call(
        self,
        request: OutboundCallRequest,
    ) -> OutboundCallResult:
        self.requests.append(request)
        return await super().start_outbound_call(request)


def new_key() -> str:
    return str(uuid4())


def idempotency_headers(key: str | None = None) -> dict[str, str]:
    return {"Idempotency-Key": key or new_key()}


def schema_validator(schema_name: str) -> Draft202012Validator:
    schema = {"$ref": f"{SCHEMA_URI}#/components/schemas/{schema_name}"}
    return Draft202012Validator(
        schema,
        registry=SCHEMA_REGISTRY,
        format_checker=FORMAT_CHECKER,
    )


def assert_matches_schema(payload: Any, schema_name: str) -> None:
    errors = sorted(
        schema_validator(schema_name).iter_errors(payload),
        key=lambda error: [str(part) for part in error.absolute_path],
    )
    if not errors:
        return

    rendered = []
    for error in errors:
        location = "/".join(str(part) for part in error.absolute_path) or "<root>"
        rendered.append(f"{location}: {error.message}")
    raise AssertionError(
        f"El payload no cumple {schema_name}:\n" + "\n".join(rendered)
    )


def assert_error_response(
    response: httpx.Response,
    *,
    status_code: int,
    code: str,
) -> dict[str, Any]:
    assert response.status_code == status_code, response.text
    body = response.json()
    assert_matches_schema(body, "ErrorResponse")
    assert body["code"] == code
    return body


def spec_operations_from_document(document: dict[str, Any]) -> dict[tuple[str, str], str]:
    operations: dict[tuple[str, str], str] = {}
    for path, path_item in document.get("paths", {}).items():
        for method, operation in path_item.items():
            if method.lower() not in HTTP_METHODS:
                continue
            operation_id = operation.get("operationId")
            assert operation_id, f"Falta operationId en {method.upper()} {path}"
            operations[(path, method.lower())] = operation_id
    return operations


def fastapi_operations(app: Any) -> dict[tuple[str, str], str]:
    operations: dict[tuple[str, str], str] = {}

    def add(path: str, methods: set[str] | list[str], operation_id: str | None) -> None:
        if not path.startswith("/api/v1"):
            return
        for method in methods:
            normalized = method.lower()
            if normalized in HTTP_METHODS:
                operations[(path, normalized)] = operation_id or ""

    for route in app.routes:
        contexts = getattr(route, "effective_route_contexts", None)
        if callable(contexts):
            for context in contexts():
                add(context.path, context.methods, context.name)
            continue
        path = getattr(route, "path", None)
        methods = getattr(route, "methods", None)
        if path is not None and methods:
            add(
                path,
                methods,
                getattr(route, "operation_id", None) or getattr(route, "name", None),
            )
    return operations


def runtime_operations(app: Any) -> dict[tuple[str, str], str]:
    return spec_operations_from_document(app.openapi())


def table_payload(
    service_date: date,
    *,
    auto_probe_on_at_risk: bool = False,
    title: str = "Tabla de contrato",
) -> dict[str, Any]:
    now = datetime.now(TZ)
    return {
        "title": title,
        "service_date": service_date.isoformat(),
        "mode": "daily",
        "script_guidance": "Confirmar identidad y leer las indicaciones del guion.",
        "retry_policy": {
            "window_start_at": (now - timedelta(hours=1)).isoformat(),
            "cutoff_at": (now + timedelta(hours=4)).isoformat(),
            "interval_minutes": 10,
            "max_attempts": 4,
            "citation_timeout_minutes": 15,
            "auto_probe_on_at_risk": auto_probe_on_at_risk,
        },
    }


def slot_payload(
    service_date: date,
    *,
    external_row_id: str = "EXT-CONTRACT-001",
    start_time: str = "08:30",
    phone: str = "+56900000101",
    identity_code: str = "FICT-000101",
) -> dict[str, Any]:
    return {
        "external_row_id": external_row_id,
        "service_date": service_date.isoformat(),
        "operating_room": "Pabellón 3",
        "block_code": "PAB-3-M",
        "start_time": start_time,
        "duration_minutes": 90,
        "specialty": "traumatology",
        "procedure_name": "Artroscopía de rodilla",
        "preop_instructions": "Presentarse en ayunas desde las 00:00.",
        "patient": {
            "full_name": "Paciente Sintético de Contrato",
            "phone_e164": phone,
            "birth_date": "1985-04-12",
            "identity_code": identity_code,
            "authorized_representative": None,
        },
        "requirements": {
            "requires_bed": False,
            "bed_type": None,
            "bed_available": True,
            "required_supplies": ["suturas"],
            "supplies_available": True,
        },
    }


def candidate_payload(
    service_date: date,
    *,
    external_candidate_id: str,
    phone: str,
    identity_code: str,
    priority: int,
    is_reserve: bool = False,
) -> dict[str, Any]:
    prep_until = datetime.combine(
        service_date + timedelta(days=10),
        datetime.min.time(),
        tzinfo=TZ,
    )
    return {
        "external_candidate_id": external_candidate_id,
        "patient": {
            "full_name": f"Candidato Sintético {identity_code[-3:]}",
            "phone_e164": phone,
            "birth_date": "1980-01-01",
            "identity_code": identity_code,
            "authorized_representative": None,
        },
        "specialty": "traumatology",
        "compatible_blocks": ["PAB-3-M"],
        "estimated_duration_minutes": 60,
        "preparation_valid_until": (prep_until + timedelta(hours=20)).isoformat(),
        "required_notice_margin_minutes": 0,
        "requires_bed": False,
        "bed_type": None,
        "required_supplies": [],
        "priority": priority,
        "is_reserve": is_reserve,
    }


@asynccontextmanager
async def running_client(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://127.0.0.1:8000",
        ) as client:
            yield client


def build_app(
    database_path: Path,
    *,
    voice_provider_mode: str = "mock",
    voice: MockVoiceCallAdapter | None = None,
    telephony: MockTelephonyLookupAdapter | None = None,
    extractor: MockTranscriptExtractorAdapter | None = None,
) -> tuple[Any, MockVoiceCallAdapter]:
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{database_path}",
        voice_provider_mode=voice_provider_mode,
        scheduler_poll_interval_seconds=3600,
    )
    app = create_app(settings, enable_scheduler=False)
    resolved_voice = voice or RecordingVoiceCallAdapter()
    app.state.voice_call = resolved_voice
    app.state.telephony_lookup = telephony or MockTelephonyLookupAdapter()
    app.state.transcript_extractor = extractor or MockTranscriptExtractorAdapter()
    return app, resolved_voice


async def create_table(
    client: httpx.AsyncClient,
    service_date: date,
    *,
    auto_probe_on_at_risk: bool = False,
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/tables",
        json=table_payload(
            service_date,
            auto_probe_on_at_risk=auto_probe_on_at_risk,
        ),
        headers=idempotency_headers(),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert_matches_schema(body, "SurgicalTable")
    return body


async def create_slot(
    client: httpx.AsyncClient,
    table_id: str,
    service_date: date,
    *,
    external_row_id: str,
    start_time: str,
    phone: str,
    identity_code: str,
) -> dict[str, Any]:
    response = await client.post(
        f"/api/v1/tables/{table_id}/slots",
        json=slot_payload(
            service_date,
            external_row_id=external_row_id,
            start_time=start_time,
            phone=phone,
            identity_code=identity_code,
        ),
        headers=idempotency_headers(),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert_matches_schema(body, "SurgicalSlot")
    return body


async def create_candidate(
    client: httpx.AsyncClient,
    service_date: date,
    *,
    external_candidate_id: str,
    phone: str,
    identity_code: str,
    priority: int,
    is_reserve: bool = False,
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/candidates",
        json=candidate_payload(
            service_date,
            external_candidate_id=external_candidate_id,
            phone=phone,
            identity_code=identity_code,
            priority=priority,
            is_reserve=is_reserve,
        ),
        headers=idempotency_headers(),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert_matches_schema(body, "Candidate")
    return body


async def get_json(client: httpx.AsyncClient, url: str, **kwargs: Any) -> dict[str, Any]:
    response = await client.get(url, **kwargs)
    assert response.status_code == 200, response.text
    return response.json()


async def tick(app: Any, now: datetime | None = None) -> None:
    await app.state.scheduler.tick(now or datetime.now(TZ))


def csv_file(name: str) -> dict[str, tuple[str, bytes, str]]:
    return {
        "file": (
            name,
            (CSV_FIXTURES_DIR / name).read_bytes(),
            "text/csv",
        )
    }


# ---------------------------------------------------------------------------
# Documento OpenAPI, paridad de rutas y fixtures congelados
# ---------------------------------------------------------------------------


def test_openapi_document_is_valid() -> None:
    validate(OPENAPI_SPEC)


def test_fastapi_paths_methods_and_operation_ids_match_contract() -> None:
    app = create_app(Settings(_env_file=None))

    contract = spec_operations_from_document(OPENAPI_SPEC)
    generated = runtime_operations(app)
    routes = fastapi_operations(app)

    assert set(generated) == set(contract), {
        "solo_en_contrato": sorted(set(contract) - set(generated)),
        "solo_en_fastapi": sorted(set(generated) - set(contract)),
    }
    assert set(routes) == set(contract), {
        "solo_en_contrato": sorted(set(contract) - set(routes)),
        "solo_en_fastapi": sorted(set(routes) - set(contract)),
    }

    mismatches = {
        key: {"contrato": contract[key], "fastapi": generated[key]}
        for key in sorted(set(contract) & set(generated))
        if contract[key] != generated[key]
    }
    assert not mismatches


def test_json_fixture_catalog_matches_expected_schema_map() -> None:
    actual = {path.name for path in JSON_FIXTURES_DIR.glob("*.json")}
    assert actual == set(FIXTURE_SCHEMAS)


@pytest.mark.parametrize(
    ("file_name", "schema_name"),
    sorted(FIXTURE_SCHEMAS.items()),
    ids=sorted(FIXTURE_SCHEMAS),
)
def test_json_fixture_matches_openapi_schema(
    file_name: str,
    schema_name: str,
) -> None:
    payload = json.loads((JSON_FIXTURES_DIR / file_name).read_text(encoding="utf-8"))
    assert_matches_schema(payload, schema_name)


# ---------------------------------------------------------------------------
# CSV congelados contra los endpoints reales
# ---------------------------------------------------------------------------


async def test_table_csv_previews_match_contract(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path / "csv-preview-table.db")
    async with running_client(app) as client:
        for name, expected_valid, expected_errors in (
            ("tabla_quirurgica_valida.csv", 4, 0),
            ("tabla_quirurgica_errores.csv", 1, 5),
        ):
            response = await client.post(
                "/api/v1/imports/tables/preview",
                files=csv_file(name),
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert_matches_schema(body, "ImportTablePreviewResponse")
            assert body["template"] == "surgical_table"
            assert body["valid_rows"] == expected_valid
            assert body["error_rows"] == expected_errors
            assert body["total_rows"] == expected_valid + expected_errors


async def test_candidates_csv_previews_match_contract(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path / "csv-preview-candidates.db")
    async with running_client(app) as client:
        for name, expected_valid, expected_errors in (
            ("pacientes_preparados_validos.csv", 5, 0),
            ("pacientes_preparados_errores.csv", 1, 5),
        ):
            response = await client.post(
                "/api/v1/imports/candidates/preview",
                files=csv_file(name),
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert_matches_schema(body, "ImportCandidatesPreviewResponse")
            assert body["template"] == "prepared_candidates"
            assert body["valid_rows"] == expected_valid
            assert body["error_rows"] == expected_errors
            assert body["total_rows"] == expected_valid + expected_errors


async def test_table_csv_commit_and_reimport_deduplication(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path / "csv-commit-table.db")
    async with running_client(app) as client:
        preview = (
            await client.post(
                "/api/v1/imports/tables/preview",
                files=csv_file("tabla_quirurgica_valida.csv"),
            )
        ).json()
        assert preview["error_rows"] == 0

        first = await client.post(
            "/api/v1/imports/tables/commit",
            json={"preview_id": preview["preview_id"], "mode": "weekly"},
            headers=idempotency_headers(),
        )
        assert first.status_code == 200, first.text
        first_body = first.json()
        assert_matches_schema(first_body, "ImportTableCommitResponse")
        assert first_body["imported_rows"] == 4
        assert first_body["skipped_duplicate_rows"] == 0
        assert len(first_body["tables"]) == 2

        reloaded = await client.post(
            "/api/v1/imports/tables/preview",
            files=csv_file("tabla_quirurgica_valida.csv"),
        )
        assert reloaded.status_code == 200, reloaded.text
        assert reloaded.json()["preview_id"] == preview["preview_id"]

        second = await client.post(
            "/api/v1/imports/tables/commit",
            json={"preview_id": reloaded.json()["preview_id"], "mode": "weekly"},
            headers=idempotency_headers(),
        )
        assert second.status_code == 200, second.text
        second_body = second.json()
        assert_matches_schema(second_body, "ImportTableCommitResponse")
        assert second_body["imported_rows"] == 0
        assert second_body["skipped_duplicate_rows"] == 4

        daily = await get_json(
            client,
            "/api/v1/dashboard/daily",
            params={"date": "2026-12-07"},
        )
        assert_matches_schema(daily, "DashboardDailyResponse")
        assert len(daily["slots"]) == 3


async def test_candidates_csv_commit_and_reimport_deduplication(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path / "csv-commit-candidates.db")
    async with running_client(app) as client:
        preview = (
            await client.post(
                "/api/v1/imports/candidates/preview",
                files=csv_file("pacientes_preparados_validos.csv"),
            )
        ).json()
        assert preview["error_rows"] == 0

        first = await client.post(
            "/api/v1/imports/candidates/commit",
            json={"preview_id": preview["preview_id"]},
            headers=idempotency_headers(),
        )
        assert first.status_code == 200, first.text
        first_body = first.json()
        assert_matches_schema(first_body, "ImportCandidatesCommitResponse")
        assert first_body["imported_candidates"] == 5
        assert first_body["skipped_duplicate_candidates"] == 0

        reloaded = await client.post(
            "/api/v1/imports/candidates/preview",
            files=csv_file("pacientes_preparados_validos.csv"),
        )
        assert reloaded.status_code == 200, reloaded.text
        assert reloaded.json()["preview_id"] == preview["preview_id"]

        second = await client.post(
            "/api/v1/imports/candidates/commit",
            json={"preview_id": reloaded.json()["preview_id"]},
            headers=idempotency_headers(),
        )
        assert second.status_code == 200, second.text
        second_body = second.json()
        assert_matches_schema(second_body, "ImportCandidatesCommitResponse")
        assert second_body["imported_candidates"] == 0
        assert second_body["skipped_duplicate_candidates"] == 5

        listing = await get_json(client, "/api/v1/candidates")
        assert_matches_schema(listing, "CandidateListResponse")
        assert listing["total"] == 5


async def test_csv_with_errors_cannot_be_committed(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path / "csv-errors.db")
    async with running_client(app) as client:
        table_preview = (
            await client.post(
                "/api/v1/imports/tables/preview",
                files=csv_file("tabla_quirurgica_errores.csv"),
            )
        ).json()
        table_commit = await client.post(
            "/api/v1/imports/tables/commit",
            json={"preview_id": table_preview["preview_id"], "mode": "daily"},
            headers=idempotency_headers(),
        )
        table_error = assert_error_response(
            table_commit,
            status_code=422,
            code="IMPORT_VALIDATION_ERROR",
        )
        assert table_error["details"]["error_rows"] == 5
        tables = await get_json(client, "/api/v1/tables")
        assert tables["total"] == 0

        candidates_preview = (
            await client.post(
                "/api/v1/imports/candidates/preview",
                files=csv_file("pacientes_preparados_errores.csv"),
            )
        ).json()
        candidates_commit = await client.post(
            "/api/v1/imports/candidates/commit",
            json={"preview_id": candidates_preview["preview_id"]},
            headers=idempotency_headers(),
        )
        candidates_error = assert_error_response(
            candidates_commit,
            status_code=422,
            code="IMPORT_VALIDATION_ERROR",
        )
        assert candidates_error["details"]["error_rows"] == 5
        candidates = await get_json(client, "/api/v1/candidates")
        assert candidates["total"] == 0


# ---------------------------------------------------------------------------
# Respuestas de runtime contra los esquemas del contrato
# ---------------------------------------------------------------------------


async def test_runtime_success_payloads_match_contract(tmp_path: Path) -> None:
    service_date = date(2026, 12, 7)
    app, _ = build_app(tmp_path / "runtime-success.db")
    async with running_client(app) as client:
        health = await get_json(client, "/api/v1/health")
        assert_matches_schema(health, "HealthResponse")
        assert health["status"] == "ok"

        table = await create_table(
            client,
            service_date,
            auto_probe_on_at_risk=False,
        )
        table_id = table["id"]

        listing = await get_json(client, "/api/v1/tables")
        assert_matches_schema(listing, "TableListResponse")

        fetched = await get_json(client, f"/api/v1/tables/{table_id}")
        assert_matches_schema(fetched, "SurgicalTable")

        updated = await client.patch(
            f"/api/v1/tables/{table_id}",
            json={"expected_version": table["version"], "title": "Tabla editada"},
            headers=idempotency_headers(),
        )
        assert updated.status_code == 200, updated.text
        updated_table = updated.json()
        assert_matches_schema(updated_table, "SurgicalTable")

        reviewed = await client.post(
            f"/api/v1/tables/{table_id}/review",
            json={"expected_version": updated_table["version"]},
            headers=idempotency_headers(),
        )
        assert reviewed.status_code == 200, reviewed.text
        reviewed_table = reviewed.json()
        assert_matches_schema(reviewed_table, "SurgicalTable")

        first_slot = await create_slot(
            client,
            table_id,
            service_date,
            external_row_id="EXT-CONTRACT-001",
            start_time="08:30",
            phone="+56900000101",
            identity_code="FICT-000101",
        )
        second_slot = await create_slot(
            client,
            table_id,
            service_date,
            external_row_id="EXT-CONTRACT-002",
            start_time="10:30",
            phone="+56900000102",
            identity_code="FICT-000102",
        )

        patched_slot = await client.patch(
            f"/api/v1/slots/{first_slot['id']}",
            json={"expected_version": first_slot["version"], "start_time": "09:00"},
            headers=idempotency_headers(),
        )
        assert patched_slot.status_code == 200, patched_slot.text
        assert_matches_schema(patched_slot.json(), "SurgicalSlot")

        first_candidate = await create_candidate(
            client,
            service_date,
            external_candidate_id="CAND-CONTRACT-001",
            phone="+56900000121",
            identity_code="FICT-000201",
            priority=1,
        )
        second_candidate = await create_candidate(
            client,
            service_date,
            external_candidate_id="CAND-CONTRACT-002",
            phone="+56900000122",
            identity_code="FICT-000202",
            priority=2,
        )

        candidate_list = await get_json(client, "/api/v1/candidates")
        assert_matches_schema(candidate_list, "CandidateListResponse")
        candidate_detail = await get_json(
            client, f"/api/v1/candidates/{first_candidate['id']}"
        )
        assert_matches_schema(candidate_detail, "Candidate")

        eligibility = await get_json(
            client, f"/api/v1/slots/{second_slot['id']}/candidates"
        )
        assert_matches_schema(eligibility, "SlotCandidatesResponse")

        contacted = await client.post(
            f"/api/v1/slots/{first_slot['id']}/contact",
            json={"expected_version": 2, "purpose": "confirmation"},
            headers=idempotency_headers(),
        )
        assert contacted.status_code == 202, contacted.text
        dispatch = contacted.json()
        assert_matches_schema(dispatch, "ContactDispatchResponse")
        await tick(app)

        attempts = await get_json(
            client, "/api/v1/attempts", params={"slot_id": first_slot["id"]}
        )
        assert_matches_schema(attempts, "AttemptListResponse")
        assert attempts["items"]
        attempt_detail = await get_json(
            client, f"/api/v1/attempts/{attempts['items'][0]['id']}"
        )
        assert_matches_schema(attempt_detail, "ContactAttempt")

        daily = await get_json(
            client,
            "/api/v1/dashboard/daily",
            params={"date": service_date.isoformat()},
        )
        assert_matches_schema(daily, "DashboardDailyResponse")
        weekly = await get_json(
            client,
            "/api/v1/dashboard/weekly",
            params={"start_date": service_date.isoformat()},
        )
        assert_matches_schema(weekly, "DashboardWeeklyResponse")

        slot_detail = await get_json(client, f"/api/v1/slots/{first_slot['id']}")
        assert_matches_schema(slot_detail, "SurgicalSlotDetail")

        decision = await client.post(
            f"/api/v1/slots/{second_slot['id']}/decisions",
            json={
                "expected_version": second_slot["version"],
                "decision_type": "mark_slot_at_risk",
                "reason": "Cupo de contrato marcado en riesgo.",
            },
            headers=idempotency_headers(),
        )
        assert decision.status_code == 201, decision.text
        assert_matches_schema(decision.json(), "Decision")

        decisions = await get_json(
            client, "/api/v1/decisions", params={"slot_id": second_slot["id"]}
        )
        assert_matches_schema(decisions, "DecisionListResponse")

        risk_slot = await get_json(client, f"/api/v1/slots/{second_slot['id']}")
        probes = await client.post(
            f"/api/v1/slots/{second_slot['id']}/probes",
            json={"expected_version": risk_slot["version"]},
            headers=idempotency_headers(),
        )
        assert probes.status_code == 202, probes.text
        assert_matches_schema(probes.json(), "ProbeResponse")

        offers_payload = await get_json(
            client, f"/api/v1/slots/{second_slot['id']}/offers"
        )
        assert_matches_schema(offers_payload, "SlotOffersResponse")
        offers = offers_payload["offers"]
        assert {offer["candidate_id"] for offer in offers} == {
            first_candidate["id"],
            second_candidate["id"],
        }

        for offer in offers:
            available = await client.post(
                f"/api/v1/offers/{offer['id']}/manual-outcome",
                json={
                    "expected_version": offer["version"],
                    "outcome": "probe_available",
                    "notes": "Disponibilidad confirmada por coordinación.",
                    "conditional_availability_notes": None,
                },
                headers=idempotency_headers(),
            )
            assert available.status_code == 200, available.text
            assert_matches_schema(available.json(), "OfferManualOutcomeResponse")

        risk_slot = await get_json(client, f"/api/v1/slots/{second_slot['id']}")
        approved = await client.post(
            f"/api/v1/slots/{second_slot['id']}/approve-replacement",
            json={
                "expected_version": risk_slot["version"],
                "primary_candidate_id": first_candidate["id"],
                "backup_candidate_ids": [second_candidate["id"]],
                "allow_reserve": False,
                "reason": "Aprobación de contrato.",
            },
            headers=idempotency_headers(),
        )
        assert approved.status_code == 202, approved.text
        approved_body = approved.json()
        assert_matches_schema(approved_body, "ApproveReplacementResponse")

        primary_offer = next(
            offer for offer in approved_body["offers"] if offer["rank_order"] == 0
        )
        confirmed = await client.post(
            f"/api/v1/offers/{primary_offer['id']}/manual-outcome",
            json={
                "expected_version": primary_offer["version"],
                "outcome": "citation_confirmed",
                "notes": "Citación confirmada por coordinación.",
                "conditional_availability_notes": None,
            },
            headers=idempotency_headers(),
        )
        assert confirmed.status_code == 200, confirmed.text
        confirmed_body = confirmed.json()
        assert_matches_schema(confirmed_body, "OfferManualOutcomeResponse")
        assert confirmed_body["slot"]["status"] == "reassigned"

        slot_after = await get_json(client, f"/api/v1/slots/{second_slot['id']}")
        assert_matches_schema(slot_after, "SurgicalSlotDetail")
        original_case = await get_json(
            client, f"/api/v1/cases/{slot_after['original_case']['id']}"
        )
        assert_matches_schema(original_case, "SurgicalCase")

        late_outcome = await client.post(
            f"/api/v1/slots/{second_slot['id']}/manual-outcome",
            json={
                "case_id": original_case["id"],
                "expected_version": original_case["version"],
                "purpose": "confirmation",
                "conversational_outcome": "confirmed",
                "identity_verified": True,
                "reported_preparation": None,
                "alternative_availability": None,
                "conditional_availability_notes": None,
                "notes": "Reaparición tardía de contrato.",
                "verbatim_quote": "Todavía puedo asistir.",
            },
            headers=idempotency_headers(),
        )
        assert late_outcome.status_code == 200, late_outcome.text
        late_body = late_outcome.json()
        assert_matches_schema(late_body, "ManualOutcomeResponse")
        assert late_body["alert"] is not None

        alerts = await get_json(
            client, "/api/v1/alerts", params={"slot_id": second_slot["id"]}
        )
        assert_matches_schema(alerts, "AlertsListResponse")
        alert_detail = await get_json(
            client, f"/api/v1/alerts/{late_body['alert']['id']}"
        )
        assert_matches_schema(alert_detail, "Alert")

        resolved = await client.post(
            f"/api/v1/alerts/{alert_detail['id']}/resolve",
            json={
                "expected_version": alert_detail["version"],
                "resolution_action": "acknowledge_only",
                "resolution_notes": "Revisada por coordinación.",
            },
            headers=idempotency_headers(),
        )
        assert resolved.status_code == 200, resolved.text
        assert_matches_schema(resolved.json(), "Alert")

        notify = await client.post(
            f"/api/v1/cases/{original_case['id']}/notify-change",
            json={
                "expected_version": late_body["case"]["version"],
                "reason": "Se reasignó el cupo.",
            },
            headers=idempotency_headers(),
        )
        assert notify.status_code == 202, notify.text
        assert_matches_schema(notify.json(), "NotifyChangeResponse")

        events = await get_json(
            client,
            "/api/v1/events",
            params={"table_id": table_id},
        )
        assert_matches_schema(events, "EventsListResponse")
        event_types = {event["event_type"] for event in events["items"]}
        assert {
            "table_created",
            "table_updated",
            "table_reviewed",
            "slot_created",
            "contact_attempt_completed",
            "slot_decision_recorded",
            "probe_batch_started",
            "replacement_approved",
            "replacement_citation_confirmed",
            "late_original_reappearance",
        } <= event_types


async def test_runtime_error_payloads_match_contract(tmp_path: Path) -> None:
    service_date = date(2026, 12, 7)
    app, _ = build_app(tmp_path / "runtime-errors.db")
    async with running_client(app) as client:
        missing_key = await client.post(
            "/api/v1/tables",
            json=table_payload(service_date),
        )
        assert_error_response(
            missing_key,
            status_code=400,
            code="VALIDATION_ERROR",
        )

        missing = await client.get(f"/api/v1/tables/{uuid4()}")
        assert_error_response(missing, status_code=404, code="NOT_FOUND")

        table = await create_table(client, service_date)

        stale = await client.post(
            f"/api/v1/tables/{table['id']}/review",
            json={"expected_version": 99},
            headers=idempotency_headers(),
        )
        stale_body = assert_error_response(
            stale,
            status_code=409,
            code="VERSION_CONFLICT",
        )
        assert stale_body["details"]["current_version"] == table["version"]

        idempotent_date = date(2026, 12, 8)
        key = new_key()
        first = await client.post(
            "/api/v1/tables",
            json=table_payload(idempotent_date, title="Tabla con clave"),
            headers={"Idempotency-Key": key},
        )
        assert first.status_code == 201, first.text
        reused = await client.post(
            "/api/v1/tables",
            json=table_payload(idempotent_date, title="Otro contenido"),
            headers={"Idempotency-Key": key},
        )
        assert_error_response(
            reused,
            status_code=409,
            code="IDEMPOTENCY_KEY_REUSED",
        )

        conflict = await client.post(
            "/api/v1/tables",
            json=table_payload(idempotent_date, title="Tabla duplicada"),
            headers=idempotency_headers(),
        )
        assert_error_response(
            conflict,
            status_code=409,
            code="INVALID_STATE_TRANSITION",
        )

        invalid_schema = await client.post(
            "/api/v1/tables",
            json={},
            headers=idempotency_headers(),
        )
        invalid_body = assert_error_response(
            invalid_schema,
            status_code=422,
            code="VALIDATION_ERROR",
        )
        assert isinstance(invalid_body["details"], list)


async def test_synthetic_phone_blocked_in_live_before_calling(tmp_path: Path) -> None:
    service_date = date(2026, 12, 7)
    app, voice = build_app(
        tmp_path / "runtime-live.db",
        voice_provider_mode="live",
    )
    async with running_client(app) as client:
        table = await create_table(client, service_date)
        slot = await create_slot(
            client,
            table["id"],
            service_date,
            external_row_id="EXT-LIVE-001",
            start_time="08:30",
            phone="+56900000101",
            identity_code="FICT-000101",
        )

        blocked = await client.post(
            f"/api/v1/slots/{slot['id']}/contact",
            json={"expected_version": slot["version"], "purpose": "confirmation"},
            headers=idempotency_headers(),
        )
        body = assert_error_response(
            blocked,
            status_code=422,
            code="SYNTHETIC_PHONE_NOT_CALLABLE",
        )
        assert body["details"]["provider_mode"] == "live"
        assert isinstance(voice, RecordingVoiceCallAdapter)
        assert voice.requests == []

        attempts = await get_json(client, "/api/v1/attempts")
        assert attempts["total"] == 0


# ---------------------------------------------------------------------------
# Utilidades de validación de respuestas de runtime
# ---------------------------------------------------------------------------


def test_all_contract_schemas_referenced_by_fixtures_exist() -> None:
    components = OPENAPI_SPEC["components"]["schemas"]
    missing = sorted(set(FIXTURE_SCHEMAS.values()) - set(components))
    assert missing == []


def test_error_schema_admits_every_contract_error_code() -> None:
    expected = {
        "VALIDATION_ERROR",
        "NOT_FOUND",
        "VERSION_CONFLICT",
        "IDEMPOTENCY_KEY_REUSED",
        "INVALID_STATE_TRANSITION",
        "CANDIDATE_NOT_ELIGIBLE",
        "SLOT_ALREADY_ASSIGNED",
        "CANDIDATE_COMMITMENT_CONFLICT",
        "IMPORT_VALIDATION_ERROR",
        "PROVIDER_UNAVAILABLE",
        "OVERLAPPING_SLOT",
        "SYNTHETIC_PHONE_NOT_CALLABLE",
        "UNKNOWN_ERROR",
    }
    enum_values = set(
        OPENAPI_SPEC["components"]["schemas"]["ErrorResponse"]["properties"]["code"][
            "enum"
        ]
    )
    assert enum_values == expected
