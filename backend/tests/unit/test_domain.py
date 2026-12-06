"""Pruebas de la Unidad 2: dominio puro de coordinación quirúrgica."""

import hashlib
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from uuid import UUID

import pytest

from app.core.errors import (
    ImportValidationError,
    InvalidStateTransitionError,
    SyntheticPhoneNotCallableError,
)
from app.core.time import SANTIAGO_TZ
from app.domain.csv_import import (
    PREPARED_CANDIDATES_HEADERS,
    SURGICAL_TABLE_HEADERS,
    parse_prepared_candidates_csv,
    parse_surgical_table_csv,
    render_prepared_candidates_template_csv,
    render_surgical_table_template_csv,
)
from app.domain.eligibility import (
    CandidateEligibilityInput,
    SlotEligibilityInput,
    SlotRequirementsInput,
    evaluate_candidates_for_slot,
)
from app.domain.phone_policy import (
    ensure_callable_in_live_mode,
    is_synthetic_fixture_phone,
    is_valid_chilean_mobile,
)
from app.domain.state_machines import (
    alert_allowed_actions,
    attempt_allowed_actions,
    candidate_allowed_actions,
    case_allowed_actions,
    offer_allowed_actions,
    slot_allowed_actions,
    table_allowed_actions,
    validate_conversational_invariants,
    validate_slot_close,
)
from app.schemas.common import (
    AlertAllowedAction,
    AlertStatus,
    AnsweredByType,
    AttemptAllowedAction,
    AttemptTechnicalStatus,
    CandidateAllowedAction,
    CandidateStatus,
    CaseAllowedAction,
    CaseRole,
    CaseStatus,
    ConversationalOutcome,
    DiscardReason,
    ImportIssueCode,
    ImportRowStatus,
    OfferAllowedAction,
    OfferStatus,
    SlotAllowedAction,
    SlotStatus,
    TableAllowedAction,
    TableStatus,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
CSV_FIXTURES_DIR = BACKEND_DIR / "fixtures" / "csv"
JSON_FIXTURES_DIR = BACKEND_DIR / "fixtures" / "json"

# ---------------------------------------------------------------------------
# Política telefónica
# ---------------------------------------------------------------------------


def test_valid_chilean_mobile_accepts_e164_mobile_numbers() -> None:
    assert is_valid_chilean_mobile("+56987654321")
    assert is_valid_chilean_mobile("+56900000101")


@pytest.mark.parametrize(
    "phone",
    [
        "56987654321",
        "+56123456789",
        "+5698765432",
        "+569876543210",
        "+5698765432a",
        "",
    ],
)
def test_valid_chilean_mobile_rejects_invalid_numbers(phone: str) -> None:
    assert not is_valid_chilean_mobile(phone)


def test_synthetic_fixture_phone_uses_reserved_range() -> None:
    assert is_synthetic_fixture_phone("+56900000000")
    assert is_synthetic_fixture_phone("+56900000999")
    assert is_synthetic_fixture_phone("+56900000101")
    assert not is_synthetic_fixture_phone("+56900001000")
    assert not is_synthetic_fixture_phone("+56987654321")


def test_synthetic_fixture_phone_respects_custom_prefix() -> None:
    assert is_synthetic_fixture_phone("+56900000101", synthetic_prefix="+56900000")
    assert not is_synthetic_fixture_phone("+56900000101", synthetic_prefix="+56999999")


def test_live_mode_blocks_synthetic_phone() -> None:
    with pytest.raises(SyntheticPhoneNotCallableError) as exc_info:
        ensure_callable_in_live_mode("+56900000101", "live")

    assert exc_info.value.details == {
        "phone_e164": "+56900000101",
        "synthetic_prefix": "+56900000",
        "provider_mode": "live",
    }


def test_live_mode_allows_real_mobile_without_allowlist() -> None:
    assert ensure_callable_in_live_mode("+56987654321", "live") is None


def test_mock_mode_allows_synthetic_phone() -> None:
    assert ensure_callable_in_live_mode("+56900000101", "mock") is None


def test_live_mode_allows_phone_outside_synthetic_range() -> None:
    assert ensure_callable_in_live_mode("+56900001000", "live") is None


# ---------------------------------------------------------------------------
# Máquinas de estado
# ---------------------------------------------------------------------------


def test_table_allowed_actions_follow_table_status() -> None:
    assert table_allowed_actions(TableStatus.DRAFT) == [
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.REVIEW,
        TableAllowedAction.VIEW_HISTORY,
    ]
    assert table_allowed_actions(TableStatus.REVIEWED) == [
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.REVIEW,
        TableAllowedAction.CONTACT_BATCH,
        TableAllowedAction.CLOSE,
        TableAllowedAction.VIEW_HISTORY,
    ]
    assert table_allowed_actions(TableStatus.ACTIVE) == [
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.CONTACT_BATCH,
        TableAllowedAction.CLOSE,
        TableAllowedAction.VIEW_HISTORY,
    ]
    assert table_allowed_actions(TableStatus.CLOSED) == [
        TableAllowedAction.VIEW_HISTORY,
    ]


def test_slot_allowed_actions_scheduled() -> None:
    assert slot_allowed_actions(
        SlotStatus.SCHEDULED,
        has_active_approval=False,
        has_open_offers=False,
        is_reassigned_or_pending=False,
    ) == [
        SlotAllowedAction.EDIT,
        SlotAllowedAction.DELETE,
        SlotAllowedAction.CONTACT,
        SlotAllowedAction.MANUAL_OUTCOME,
        SlotAllowedAction.CLOSE,
    ]


def test_slot_allowed_actions_confirmed_matches_fixture() -> None:
    assert slot_allowed_actions(
        SlotStatus.CONFIRMED,
        has_active_approval=False,
        has_open_offers=False,
        is_reassigned_or_pending=False,
    ) == [
        SlotAllowedAction.EDIT,
        SlotAllowedAction.CONTACT,
        SlotAllowedAction.MANUAL_OUTCOME,
        SlotAllowedAction.CLOSE,
    ]


def test_slot_allowed_actions_at_risk_without_approval_matches_fixture() -> None:
    assert slot_allowed_actions(
        SlotStatus.AT_RISK,
        has_active_approval=False,
        has_open_offers=True,
        is_reassigned_or_pending=False,
    ) == [
        SlotAllowedAction.EDIT,
        SlotAllowedAction.CONTACT,
        SlotAllowedAction.MANUAL_OUTCOME,
        SlotAllowedAction.CLOSE,
        SlotAllowedAction.VIEW_CANDIDATES,
        SlotAllowedAction.PROBE_CANDIDATES,
        SlotAllowedAction.APPROVE_REPLACEMENT,
        SlotAllowedAction.VIEW_OFFERS,
        SlotAllowedAction.REVERT_POSTPONEMENT,
    ]


def test_slot_allowed_actions_at_risk_with_approval_blocks_revert_and_probes() -> None:
    actions = slot_allowed_actions(
        SlotStatus.AT_RISK,
        has_active_approval=True,
        has_open_offers=True,
        is_reassigned_or_pending=False,
    )

    assert SlotAllowedAction.REVERT_POSTPONEMENT not in actions
    assert SlotAllowedAction.PROBE_CANDIDATES not in actions
    assert SlotAllowedAction.APPROVE_REPLACEMENT not in actions
    assert SlotAllowedAction.VIEW_OFFERS in actions


def test_slot_allowed_actions_reassignment_pending_matches_fixture() -> None:
    assert slot_allowed_actions(
        SlotStatus.REASSIGNMENT_PENDING,
        has_active_approval=True,
        has_open_offers=True,
        is_reassigned_or_pending=True,
    ) == [
        SlotAllowedAction.CONTACT,
        SlotAllowedAction.MANUAL_OUTCOME,
        SlotAllowedAction.CLOSE,
        SlotAllowedAction.VIEW_CANDIDATES,
        SlotAllowedAction.VIEW_OFFERS,
        SlotAllowedAction.NOTIFY_CHANGE,
    ]


def test_slot_allowed_actions_reassigned_matches_fixture() -> None:
    assert slot_allowed_actions(
        SlotStatus.REASSIGNED,
        has_active_approval=False,
        has_open_offers=False,
        is_reassigned_or_pending=True,
    ) == [
        SlotAllowedAction.CONTACT,
        SlotAllowedAction.MANUAL_OUTCOME,
        SlotAllowedAction.CLOSE,
        SlotAllowedAction.NOTIFY_CHANGE,
    ]


def test_slot_allowed_actions_reassigned_adds_offer_view_when_open_offers_exist() -> None:
    actions = slot_allowed_actions(
        SlotStatus.REASSIGNED,
        has_active_approval=False,
        has_open_offers=True,
        is_reassigned_or_pending=True,
    )

    assert SlotAllowedAction.VIEW_OFFERS in actions


@pytest.mark.parametrize("status", [SlotStatus.COMPLETED, SlotStatus.SUSPENDED])
def test_slot_allowed_actions_terminal_status_has_no_actions(status: SlotStatus) -> None:
    assert (
        slot_allowed_actions(
            status,
            has_active_approval=False,
            has_open_offers=False,
            is_reassigned_or_pending=False,
        )
        == []
    )


def test_slot_allowed_actions_inconsistent_reassigned_flag_blocks_revert() -> None:
    actions = slot_allowed_actions(
        SlotStatus.AT_RISK,
        has_active_approval=False,
        has_open_offers=True,
        is_reassigned_or_pending=True,
    )

    assert SlotAllowedAction.REVERT_POSTPONEMENT not in actions
    assert SlotAllowedAction.NOTIFY_CHANGE in actions


def test_case_allowed_actions_pending_contact() -> None:
    assert case_allowed_actions(
        CaseStatus.PENDING_CONTACT,
        CaseRole.ORIGINAL,
        SlotStatus.SCHEDULED,
        has_active_approval=False,
    ) == [
        CaseAllowedAction.CONTACT,
        CaseAllowedAction.MANUAL_OUTCOME,
        CaseAllowedAction.VIEW_HISTORY,
    ]


def test_case_allowed_actions_postponed_original_can_revert_before_approval() -> None:
    assert case_allowed_actions(
        CaseStatus.POSTPONED,
        CaseRole.ORIGINAL,
        SlotStatus.AT_RISK,
        has_active_approval=False,
    ) == [
        CaseAllowedAction.REVERT_POSTPONEMENT,
        CaseAllowedAction.VIEW_HISTORY,
    ]


def test_case_allowed_actions_postponed_original_cannot_revert_after_approval() -> None:
    assert case_allowed_actions(
        CaseStatus.POSTPONED,
        CaseRole.ORIGINAL,
        SlotStatus.AT_RISK,
        has_active_approval=True,
    ) == [CaseAllowedAction.VIEW_HISTORY]


def test_case_allowed_actions_postponed_replacement_never_reverts() -> None:
    assert case_allowed_actions(
        CaseStatus.POSTPONED,
        CaseRole.REPLACEMENT,
        SlotStatus.AT_RISK,
        has_active_approval=False,
    ) == [CaseAllowedAction.VIEW_HISTORY]


def test_case_allowed_actions_pending_reschedule_matches_fixture() -> None:
    assert case_allowed_actions(
        CaseStatus.PENDING_RESCHEDULE,
        CaseRole.ORIGINAL,
        SlotStatus.REASSIGNMENT_PENDING,
        has_active_approval=True,
    ) == [
        CaseAllowedAction.NOTIFY_CHANGE,
        CaseAllowedAction.VIEW_HISTORY,
    ]


def test_case_allowed_actions_alert_review() -> None:
    assert case_allowed_actions(
        CaseStatus.ALERT_REVIEW,
        CaseRole.ORIGINAL,
        SlotStatus.CONFIRMED,
        has_active_approval=False,
    ) == [
        CaseAllowedAction.RESOLVE_ALERT,
        CaseAllowedAction.VIEW_HISTORY,
    ]


def test_case_allowed_actions_terminal_case_only_history() -> None:
    assert case_allowed_actions(
        CaseStatus.COMPLETED,
        CaseRole.REPLACEMENT,
        SlotStatus.REASSIGNED,
        has_active_approval=False,
    ) == [CaseAllowedAction.VIEW_HISTORY]


def test_candidate_allowed_actions_available() -> None:
    assert candidate_allowed_actions(
        CandidateStatus.AVAILABLE,
        has_active_commitment=False,
    ) == [
        CandidateAllowedAction.EDIT,
        CandidateAllowedAction.PROBE,
        CandidateAllowedAction.APPROVE,
        CandidateAllowedAction.VIEW_HISTORY,
    ]


def test_candidate_allowed_actions_available_with_commitment_blocks_approval() -> None:
    actions = candidate_allowed_actions(
        CandidateStatus.AVAILABLE,
        has_active_commitment=True,
    )

    assert CandidateAllowedAction.APPROVE not in actions
    assert CandidateAllowedAction.PROBE not in actions


@pytest.mark.parametrize(
    "status",
    [
        CandidateStatus.PROBING,
        CandidateStatus.COMMITTED,
        CandidateStatus.CITED,
        CandidateStatus.ASSIGNED,
    ],
)
def test_candidate_allowed_actions_committed_statuses_only_history(
    status: CandidateStatus,
) -> None:
    assert candidate_allowed_actions(status, has_active_commitment=True) == [
        CandidateAllowedAction.VIEW_HISTORY
    ]


def test_candidate_allowed_actions_unavailable_and_expired_can_be_edited() -> None:
    assert candidate_allowed_actions(
        CandidateStatus.UNAVAILABLE,
        has_active_commitment=False,
    ) == [
        CandidateAllowedAction.EDIT,
        CandidateAllowedAction.VIEW_HISTORY,
    ]
    assert candidate_allowed_actions(
        CandidateStatus.EXPIRED,
        has_active_commitment=False,
    ) == [
        CandidateAllowedAction.EDIT,
        CandidateAllowedAction.VIEW_HISTORY,
    ]


@pytest.mark.parametrize(
    "status",
    [AttemptTechnicalStatus.SCHEDULED, AttemptTechnicalStatus.BUSY],
)
def test_attempt_allowed_actions_retry_and_cancel(status: AttemptTechnicalStatus) -> None:
    assert attempt_allowed_actions(status, has_transcript=False) == [
        AttemptAllowedAction.RETRY_NOW,
        AttemptAllowedAction.CANCEL,
    ]


def test_attempt_allowed_actions_dispatching_can_cancel() -> None:
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.DISPATCHING,
        has_transcript=False,
    ) == [AttemptAllowedAction.CANCEL]


def test_attempt_allowed_actions_uncertain_matches_fixture_order() -> None:
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.DISPATCH_UNCERTAIN,
        has_transcript=False,
    ) == [
        AttemptAllowedAction.RESOLVE_UNCERTAIN,
        AttemptAllowedAction.CANCEL,
    ]


@pytest.mark.parametrize(
    "status",
    [
        AttemptTechnicalStatus.NO_ANSWER,
        AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
        AttemptTechnicalStatus.CALL_DROPPED,
        AttemptTechnicalStatus.PROVIDER_FAILED,
    ],
)
def test_attempt_allowed_actions_retryable_failures(status: AttemptTechnicalStatus) -> None:
    actions = attempt_allowed_actions(status, has_transcript=False)

    assert AttemptAllowedAction.RETRY_NOW in actions
    assert AttemptAllowedAction.CANCEL in actions


def test_attempt_allowed_actions_view_transcript() -> None:
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.CALL_DROPPED,
        has_transcript=True,
    ) == [
        AttemptAllowedAction.RETRY_NOW,
        AttemptAllowedAction.CANCEL,
        AttemptAllowedAction.VIEW_TRANSCRIPT,
    ]
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.COMPLETED,
        has_transcript=True,
    ) == [AttemptAllowedAction.VIEW_TRANSCRIPT]
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.COMPLETED,
        has_transcript=False,
    ) == []
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.CANCELLED,
        has_transcript=True,
    ) == [AttemptAllowedAction.VIEW_TRANSCRIPT]


def test_attempt_allowed_actions_in_progress_does_not_cancel() -> None:
    assert attempt_allowed_actions(
        AttemptTechnicalStatus.IN_PROGRESS,
        has_transcript=False,
    ) == []


@pytest.mark.parametrize(
    "status",
    [
        OfferStatus.PROBE_PENDING,
        OfferStatus.PROBE_IN_PROGRESS,
        OfferStatus.PROBE_AVAILABLE,
        OfferStatus.APPROVED_QUEUED_BACKUP,
        OfferStatus.CITATION_IN_PROGRESS,
    ],
)
def test_offer_allowed_actions_manual_outcome_when_open(status: OfferStatus) -> None:
    assert offer_allowed_actions(status) == [
        OfferAllowedAction.MANUAL_OUTCOME,
        OfferAllowedAction.VIEW_ATTEMPTS,
    ]


@pytest.mark.parametrize(
    "status",
    [
        OfferStatus.PROBE_DECLINED,
        OfferStatus.PROBE_NO_CONTACT,
        OfferStatus.CITATION_CONFIRMED,
        OfferStatus.CITATION_DECLINED,
        OfferStatus.CITATION_EXPIRED,
        OfferStatus.CLOSED_OBSOLETE,
    ],
)
def test_offer_allowed_actions_closed_only_view_attempts(status: OfferStatus) -> None:
    assert offer_allowed_actions(status) == [OfferAllowedAction.VIEW_ATTEMPTS]


def test_alert_allowed_actions_with_case() -> None:
    case_id = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01")

    assert alert_allowed_actions(AlertStatus.OPEN, case_id) == [
        AlertAllowedAction.RESOLVE,
        AlertAllowedAction.DISMISS,
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
        AlertAllowedAction.OPEN_CASE,
    ]
    assert alert_allowed_actions(AlertStatus.IN_REVIEW, case_id) == [
        AlertAllowedAction.RESOLVE,
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
        AlertAllowedAction.OPEN_CASE,
    ]
    assert alert_allowed_actions(AlertStatus.RESOLVED, case_id) == [
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
        AlertAllowedAction.OPEN_CASE,
    ]


def test_alert_allowed_actions_without_case_never_opens_case() -> None:
    assert alert_allowed_actions(AlertStatus.OPEN, None) == [
        AlertAllowedAction.RESOLVE,
        AlertAllowedAction.DISMISS,
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
    ]
    assert alert_allowed_actions(AlertStatus.IN_REVIEW, None) == [
        AlertAllowedAction.RESOLVE,
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
    ]


@pytest.mark.parametrize("status", [SlotStatus.COMPLETED, SlotStatus.SUSPENDED])
def test_validate_slot_close_rejects_terminal_status(status: SlotStatus) -> None:
    with pytest.raises(InvalidStateTransitionError) as exc_info:
        validate_slot_close(status)

    assert exc_info.value.details == {
        "current_status": status.value,
        "attempted_action": "close_slot",
    }


@pytest.mark.parametrize(
    "status",
    [
        SlotStatus.SCHEDULED,
        SlotStatus.CONFIRMED,
        SlotStatus.AT_RISK,
        SlotStatus.REASSIGNMENT_PENDING,
        SlotStatus.REASSIGNED,
    ],
)
def test_validate_slot_close_allows_open_statuses(status: SlotStatus) -> None:
    assert validate_slot_close(status) is None


def test_confirmation_requires_positive_identity() -> None:
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.COMPLETED,
            conversational_outcome=ConversationalOutcome.CONFIRMED,
            identity_verified=True,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.PATIENT,
        )
        is ConversationalOutcome.CONFIRMED
    )
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.COMPLETED,
            conversational_outcome=ConversationalOutcome.CONFIRMED,
            identity_verified=True,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.AUTHORIZED_REPRESENTATIVE,
        )
        is ConversationalOutcome.CONFIRMED
    )


@pytest.mark.parametrize(
    ("identity_verified", "is_ambiguous", "answered_by_type"),
    [
        (None, False, AnsweredByType.PATIENT),
        (False, False, AnsweredByType.PATIENT),
        (True, True, AnsweredByType.PATIENT),
        (True, False, AnsweredByType.UNAUTHORIZED_THIRD_PARTY),
        (True, False, AnsweredByType.UNKNOWN),
        (True, False, None),
    ],
)
def test_incomplete_confirmation_derives_to_alert(
    identity_verified: bool | None,
    is_ambiguous: bool,
    answered_by_type: AnsweredByType | None,
) -> None:
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.COMPLETED,
            conversational_outcome=ConversationalOutcome.CONFIRMED,
            identity_verified=identity_verified,
            is_ambiguous=is_ambiguous,
            answered_by_type=answered_by_type,
        )
        is ConversationalOutcome.ALERT
    )


def test_voicemail_confirmed_degrades_to_no_contact() -> None:
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
            conversational_outcome=ConversationalOutcome.CONFIRMED,
            identity_verified=True,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.PATIENT,
        )
        is ConversationalOutcome.NO_CONTACT
    )


def test_voicemail_without_confirmation_is_preserved() -> None:
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
            conversational_outcome=ConversationalOutcome.NO_CONTACT,
            identity_verified=None,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.UNKNOWN,
        )
        is ConversationalOutcome.NO_CONTACT
    )
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
            conversational_outcome=None,
            identity_verified=None,
            is_ambiguous=False,
            answered_by_type=None,
        )
        is None
    )


def test_critical_risk_never_confirms_and_is_preserved() -> None:
    assert (
        validate_conversational_invariants(
            technical_status=AttemptTechnicalStatus.COMPLETED,
            conversational_outcome=ConversationalOutcome.CRITICAL_RISK,
            identity_verified=True,
            is_ambiguous=False,
            answered_by_type=AnsweredByType.PATIENT,
        )
        is ConversationalOutcome.CRITICAL_RISK
    )


def test_other_outcomes_are_preserved() -> None:
    for outcome in (
        ConversationalOutcome.POSTPONED,
        ConversationalOutcome.REJECTED,
        ConversationalOutcome.ALERT,
        ConversationalOutcome.NO_CONTACT,
        None,
    ):
        assert (
            validate_conversational_invariants(
                technical_status=AttemptTechnicalStatus.COMPLETED,
                conversational_outcome=outcome,
                identity_verified=True,
                is_ambiguous=False,
                answered_by_type=AnsweredByType.PATIENT,
            )
            is outcome
        )

# ---------------------------------------------------------------------------
# Importación CSV
# ---------------------------------------------------------------------------


def _read_csv_fixture(name: str) -> bytes:
    return (CSV_FIXTURES_DIR / name).read_bytes()


def _issue_codes(row: object) -> list[ImportIssueCode]:
    return [issue.code for issue in row.issues]  # type: ignore[attr-defined]


def test_csv_headers_match_openapi_contract() -> None:
    assert SURGICAL_TABLE_HEADERS == (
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
    assert PREPARED_CANDIDATES_HEADERS == (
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
    assert len(SURGICAL_TABLE_HEADERS) == 21
    assert len(PREPARED_CANDIDATES_HEADERS) == 18


def test_csv_templates_render_exact_headers() -> None:
    assert render_surgical_table_template_csv() == (
        ",".join(SURGICAL_TABLE_HEADERS) + "\n"
    )
    assert render_prepared_candidates_template_csv() == (
        ",".join(PREPARED_CANDIDATES_HEADERS) + "\n"
    )


def test_parse_valid_surgical_table_fixture() -> None:
    content = _read_csv_fixture("tabla_quirurgica_valida.csv")

    result = parse_surgical_table_csv(content)

    assert result.total_rows == 4
    assert result.valid_rows == 4
    assert result.error_rows == 0
    assert result.service_dates == [date(2026, 12, 7), date(2026, 12, 8)]
    assert result.file_sha256 == hashlib.sha256(content).hexdigest()
    assert [row.row_number for row in result.rows] == [2, 3, 4, 5]
    assert all(row.status is ImportRowStatus.VALID for row in result.rows)
    assert all(row.issues == [] for row in result.rows)
    assert result.rows[0].values["external_row_id"] == "EXT-0001"
    assert result.rows[0].values["required_supplies"] == "suturas|artroscopio"


def test_parse_surgical_table_fixture_with_errors() -> None:
    content = _read_csv_fixture("tabla_quirurgica_errores.csv")

    result = parse_surgical_table_csv(content)

    assert result.total_rows == 6
    assert result.valid_rows == 1
    assert result.error_rows == 5
    assert result.service_dates == [date(2026, 12, 9)]
    assert result.file_sha256 == hashlib.sha256(content).hexdigest()

    rows = {row.row_number: row for row in result.rows}
    assert _issue_codes(rows[2]) == [ImportIssueCode.INVALID_TIME]
    assert _issue_codes(rows[3]) == [ImportIssueCode.INVALID_DATE]
    assert _issue_codes(rows[4]) == [
        ImportIssueCode.INVALID_NUMBER,
        ImportIssueCode.REQUIRED,
    ]
    # El primer EXT-1001 es inválido, pero sigue reservando la clave de archivo.
    assert _issue_codes(rows[5]) == [ImportIssueCode.DUPLICATE_EXTERNAL_ID]
    assert rows[6].status is ImportRowStatus.VALID
    assert _issue_codes(rows[7]) == [ImportIssueCode.OVERLAPPING_SLOT]
    assert rows[7].values["external_row_id"] == "EXT-1004"
    assert rows[6].values["external_row_id"] == "EXT-1005"


def test_parse_valid_prepared_candidates_fixture() -> None:
    content = _read_csv_fixture("pacientes_preparados_validos.csv")

    result = parse_prepared_candidates_csv(content)

    assert result.total_rows == 5
    assert result.valid_rows == 5
    assert result.error_rows == 0
    assert result.file_sha256 == hashlib.sha256(content).hexdigest()
    assert [row.row_number for row in result.rows] == [2, 3, 4, 5, 6]
    assert all(row.status is ImportRowStatus.VALID for row in result.rows)
    assert result.rows[0].values["compatible_blocks"] == "PAB-3-M|PAB-3-T"
    assert result.rows[1].values["representative_phone_e164"] == "+56900000131"


def test_parse_prepared_candidates_fixture_with_errors() -> None:
    content = _read_csv_fixture("pacientes_preparados_errores.csv")

    result = parse_prepared_candidates_csv(content)

    assert result.total_rows == 6
    assert result.valid_rows == 1
    assert result.error_rows == 5
    assert result.file_sha256 == hashlib.sha256(content).hexdigest()

    rows = {row.row_number: row for row in result.rows}
    assert _issue_codes(rows[2]) == [ImportIssueCode.INVALID_DATE]
    assert _issue_codes(rows[3]) == [ImportIssueCode.INVALID_NUMBER]
    assert _issue_codes(rows[4]) == [ImportIssueCode.INVALID_FORMAT]
    assert _issue_codes(rows[5]) == [ImportIssueCode.REQUIRED]
    assert _issue_codes(rows[6]) == [ImportIssueCode.DUPLICATE_EXTERNAL_ID]
    assert rows[7].status is ImportRowStatus.VALID
    assert rows[7].values["external_candidate_id"] == "CAND-1006"


def test_parse_csv_accepts_utf8_bom() -> None:
    content = b"\xef\xbb\xbf" + _read_csv_fixture("tabla_quirurgica_valida.csv")

    result = parse_surgical_table_csv(content)

    assert result.valid_rows == 4
    assert result.error_rows == 0


def test_parse_csv_rejects_invalid_utf8() -> None:
    with pytest.raises(ImportValidationError) as exc_info:
        parse_surgical_table_csv(b"\xff\xfe\x00\x00")

    issues = exc_info.value.details["issues"]
    assert issues[0]["code"] == ImportIssueCode.INVALID_FORMAT.value


def test_parse_surgical_table_reports_missing_column() -> None:
    header = ",".join(SURGICAL_TABLE_HEADERS[:-1])

    with pytest.raises(ImportValidationError) as exc_info:
        parse_surgical_table_csv(header)

    issues = exc_info.value.details["issues"]
    assert [issue["code"] for issue in issues] == [
        ImportIssueCode.MISSING_COLUMN.value
    ]
    assert issues[0]["field"] == "preop_instructions"


def test_parse_surgical_table_reports_unknown_column() -> None:
    header = ",".join((*SURGICAL_TABLE_HEADERS, "extra_column"))

    with pytest.raises(ImportValidationError) as exc_info:
        parse_surgical_table_csv(header)

    issues = exc_info.value.details["issues"]
    assert [issue["code"] for issue in issues] == [
        ImportIssueCode.UNKNOWN_COLUMN.value
    ]
    assert issues[0]["field"] == "extra_column"


def test_parse_surgical_table_detects_overlap_with_existing_slot() -> None:
    content = b"\n".join(
        _read_csv_fixture("tabla_quirurgica_valida.csv").splitlines()[:2]
    ) + b"\n"
    existing_slot = {
        "external_row_id": "EXT-9999",
        "service_date": date(2026, 12, 7),
        "operating_room": "Pabellón 3",
        "scheduled_start_at": datetime(2026, 12, 7, 9, 0, tzinfo=SANTIAGO_TZ),
        "scheduled_end_at": datetime(2026, 12, 7, 9, 30, tzinfo=SANTIAGO_TZ),
    }

    result = parse_surgical_table_csv(content, existing_slots=[existing_slot])

    assert result.valid_rows == 0
    assert result.error_rows == 1
    assert _issue_codes(result.rows[0]) == [ImportIssueCode.OVERLAPPING_SLOT]


def test_parse_surgical_table_allows_existing_slot_with_same_external_id() -> None:
    content = b"\n".join(
        _read_csv_fixture("tabla_quirurgica_valida.csv").splitlines()[:2]
    ) + b"\n"
    existing_slot = {
        "external_row_id": "EXT-0001",
        "service_date": date(2026, 12, 7),
        "operating_room": "Pabellón 3",
        "scheduled_start_at": datetime(2026, 12, 7, 8, 45, tzinfo=SANTIAGO_TZ),
        "scheduled_end_at": datetime(2026, 12, 7, 9, 15, tzinfo=SANTIAGO_TZ),
    }

    result = parse_surgical_table_csv(content, existing_slots=[existing_slot])

    assert result.valid_rows == 1
    assert result.error_rows == 0


def test_parse_surgical_table_uses_half_open_windows() -> None:
    content = b"\n".join(
        _read_csv_fixture("tabla_quirurgica_valida.csv").splitlines()[:2]
    ) + b"\n"
    existing_slot = {
        "external_row_id": "EXT-9999",
        "service_date": date(2026, 12, 7),
        "operating_room": "Pabellón 3",
        "scheduled_start_at": datetime(2026, 12, 7, 10, 0, tzinfo=SANTIAGO_TZ),
        "scheduled_end_at": datetime(2026, 12, 7, 10, 30, tzinfo=SANTIAGO_TZ),
    }

    result = parse_surgical_table_csv(content, existing_slots=[existing_slot])

    assert result.valid_rows == 1
    assert result.error_rows == 0

# ---------------------------------------------------------------------------
# Elegibilidad
# ---------------------------------------------------------------------------

SLOT_ID = UUID("33333333-3333-4333-8333-333333333302")
SLOT_START = datetime(2026, 12, 7, 10, 30, tzinfo=SANTIAGO_TZ)
EVALUATION_NOW = datetime(2026, 12, 7, 6, 50, tzinfo=SANTIAGO_TZ)
PREPARATION_VALID = datetime(2026, 12, 20, 23, 59, tzinfo=SANTIAGO_TZ)


def _requirements(**overrides: object) -> SlotRequirementsInput:
    values: dict[str, object] = {
        "requires_bed": True,
        "bed_type": "cama_basica",
        "bed_available": True,
        "required_supplies": ("suturas", "laparoscopio"),
        "supplies_available": True,
    }
    values.update(overrides)
    return SlotRequirementsInput(**values)


def _slot(**overrides: object) -> SlotEligibilityInput:
    values: dict[str, object] = {
        "id": SLOT_ID,
        "specialty": "general_surgery",
        "block_code": "PAB-3-M",
        "duration_minutes": 120,
        "scheduled_start_at": SLOT_START,
        "requirements": _requirements(),
    }
    values.update(overrides)
    return SlotEligibilityInput(**values)


def _candidate(**overrides: object) -> CandidateEligibilityInput:
    values: dict[str, object] = {
        "id": UUID(int=1),
        "specialty": "general_surgery",
        "compatible_blocks": ("PAB-3-M",),
        "estimated_duration_minutes": 120,
        "preparation_valid_until": PREPARATION_VALID,
        "required_notice_margin_minutes": 120,
        "requires_bed": False,
        "bed_type": None,
        "required_supplies": (),
        "priority": 1,
        "list_order": 1,
        "is_reserve": False,
        "status": CandidateStatus.AVAILABLE,
        "active_commitment_slot_id": None,
    }
    values.update(overrides)
    return CandidateEligibilityInput(**values)


def _fixture_candidates() -> list[CandidateEligibilityInput]:
    payload = json.loads(
        (JSON_FIXTURES_DIR / "slot_candidates_eligibility.json").read_text(
            encoding="utf-8"
        )
    )
    candidates: list[CandidateEligibilityInput] = []
    for item in (
        payload["eligible"] + payload["reserves"] + payload["discarded"]
    ):
        commitment = item["active_commitment_slot_id"]
        candidates.append(
            _candidate(
                id=UUID(item["candidate_id"]),
                specialty=item["specialty"],
                compatible_blocks=tuple(item["compatible_blocks"]),
                estimated_duration_minutes=item["estimated_duration_minutes"],
                preparation_valid_until=datetime.fromisoformat(
                    item["preparation_valid_until"]
                ),
                required_notice_margin_minutes=item[
                    "required_notice_margin_minutes"
                ],
                requires_bed=item["requires_bed"],
                bed_type=item["bed_type"],
                required_supplies=tuple(item["required_supplies"]),
                priority=item["priority"],
                list_order=item["list_order"],
                is_reserve=item["is_reserve"],
                status=CandidateStatus(item["status"]),
                active_commitment_slot_id=(
                    UUID(commitment) if commitment is not None else None
                ),
            )
        )
    return candidates


def test_eligibility_matches_fixture_classification_and_reasons() -> None:
    payload = json.loads(
        (JSON_FIXTURES_DIR / "slot_candidates_eligibility.json").read_text(
            encoding="utf-8"
        )
    )

    evaluation = evaluate_candidates_for_slot(
        _slot(),
        _fixture_candidates(),
        EVALUATION_NOW,
    )

    assert [result.candidate.id for result in evaluation.eligible] == [
        UUID(item["candidate_id"]) for item in payload["eligible"]
    ]
    assert [result.candidate.id for result in evaluation.reserves] == [
        UUID(item["candidate_id"]) for item in payload["reserves"]
    ]
    assert [result.candidate.id for result in evaluation.discarded] == [
        UUID(item["candidate_id"]) for item in payload["discarded"]
    ]
    assert all(result.discard_reasons == () for result in evaluation.eligible)
    assert all(result.discard_reasons == () for result in evaluation.reserves)

    expected_reasons = {
        UUID(item["candidate_id"]): tuple(
            DiscardReason(reason) for reason in item["discard_reasons"]
        )
        for item in payload["discarded"]
    }
    for result in evaluation.discarded:
        assert result.discard_reasons == expected_reasons[result.candidate.id]

    computed_reasons = {
        reason
        for result in evaluation.discarded
        for reason in result.discard_reasons
    }
    assert computed_reasons == set(DiscardReason)


def test_eligibility_sorts_eligible_and_reserves_by_priority_then_list_order() -> None:
    candidates = [
        _candidate(id=UUID(int=103), priority=2, list_order=1),
        _candidate(id=UUID(int=102), priority=1, list_order=9),
        _candidate(id=UUID(int=101), priority=1, list_order=2),
        _candidate(
            id=UUID(int=203),
            priority=3,
            list_order=1,
            is_reserve=True,
        ),
        _candidate(
            id=UUID(int=201),
            priority=1,
            list_order=5,
            is_reserve=True,
        ),
    ]

    evaluation = evaluate_candidates_for_slot(_slot(), candidates, EVALUATION_NOW)

    assert [result.candidate.id for result in evaluation.eligible] == [
        UUID(int=101),
        UUID(int=102),
        UUID(int=103),
    ]
    assert [result.candidate.id for result in evaluation.reserves] == [
        UUID(int=201),
        UUID(int=203),
    ]
    assert evaluation.discarded == []


def test_eligibility_empty_candidate_list() -> None:
    evaluation = evaluate_candidates_for_slot(_slot(), [], EVALUATION_NOW)

    assert evaluation.eligible == []
    assert evaluation.reserves == []
    assert evaluation.discarded == []


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        ({"specialty": "gynecology"}, DiscardReason.SPECIALTY_MISMATCH),
        ({"compatible_blocks": ("PAB-1-M",)}, DiscardReason.BLOCK_INCOMPATIBLE),
        (
            {"estimated_duration_minutes": 121},
            DiscardReason.DURATION_EXCEEDS_SLOT,
        ),
    ],
)
def test_eligibility_detects_compatibility_reasons(
    overrides: dict[str, object],
    reason: DiscardReason,
) -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(**overrides)],
        EVALUATION_NOW,
    )

    assert evaluation.eligible == []
    assert evaluation.discarded[0].discard_reasons == (reason,)


def test_eligibility_preparation_expires_at_now() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(preparation_valid_until=EVALUATION_NOW)],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.PREPARATION_EXPIRED,
    )


def test_eligibility_preparation_expires_before_slot_start() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(preparation_valid_until=SLOT_START - timedelta(seconds=1))],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.PREPARATION_EXPIRED,
    )


def test_eligibility_preparation_valid_until_slot_start_is_accepted() -> None:
    candidate = _candidate(
        preparation_valid_until=SLOT_START,
        required_notice_margin_minutes=0,
    )

    evaluation = evaluate_candidates_for_slot(_slot(), [candidate], EVALUATION_NOW)

    assert evaluation.eligible[0].candidate.id == candidate.id
    assert evaluation.discarded == []


def test_eligibility_expired_status_discards_even_with_future_preparation() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(status=CandidateStatus.EXPIRED)],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.PREPARATION_EXPIRED,
    )


def test_eligibility_notice_margin_boundary() -> None:
    assert (SLOT_START - EVALUATION_NOW) == timedelta(minutes=220)

    allowed = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(required_notice_margin_minutes=220)],
        EVALUATION_NOW,
    )
    discarded = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(required_notice_margin_minutes=221)],
        EVALUATION_NOW,
    )

    assert allowed.discarded == []
    assert discarded.discarded[0].discard_reasons == (
        DiscardReason.INSUFFICIENT_NOTICE_MARGIN,
    )


def test_eligibility_bed_unavailable_when_slot_has_no_bed() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(requirements=_requirements(bed_available=False)),
        [_candidate(requires_bed=True, bed_type="cama_basica")],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.BED_UNAVAILABLE,
    )


def test_eligibility_bed_type_must_match_slot() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(requires_bed=True, bed_type="cama_uti")],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.BED_UNAVAILABLE,
    )


def test_eligibility_without_bed_need_ignores_bed_availability() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(requirements=_requirements(bed_available=False)),
        [_candidate(requires_bed=False)],
        EVALUATION_NOW,
    )

    assert evaluation.discarded == []


def test_eligibility_supplies_must_be_covered_by_slot() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(required_supplies=("laser",))],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.SUPPLIES_UNAVAILABLE,
    )


def test_eligibility_supplies_unavailable_when_slot_flags_no_stock() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(requirements=_requirements(supplies_available=False)),
        [_candidate(required_supplies=("suturas",))],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.SUPPLIES_UNAVAILABLE,
    )


def test_eligibility_without_supply_need_ignores_slot_stock() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(requirements=_requirements(supplies_available=False)),
        [_candidate(required_supplies=())],
        EVALUATION_NOW,
    )

    assert evaluation.discarded == []


def test_eligibility_active_commitment_to_same_slot_is_not_a_conflict() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [
            _candidate(
                status=CandidateStatus.AVAILABLE,
                active_commitment_slot_id=SLOT_ID,
            )
        ],
        EVALUATION_NOW,
    )

    assert evaluation.discarded == []


def test_eligibility_active_commitment_to_other_slot_is_a_conflict() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [
            _candidate(
                status=CandidateStatus.AVAILABLE,
                active_commitment_slot_id=UUID(
                    "33333333-3333-4333-8333-333333333301"
                ),
            )
        ],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.ACTIVE_COMMITMENT_CONFLICT,
    )


@pytest.mark.parametrize(
    "status",
    [
        CandidateStatus.PROBING,
        CandidateStatus.COMMITTED,
        CandidateStatus.CITED,
        CandidateStatus.ASSIGNED,
    ],
)
def test_eligibility_committed_statuses_conflict(status: CandidateStatus) -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(status=status)],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.ACTIVE_COMMITMENT_CONFLICT,
    )


def test_eligibility_unavailable_candidate_is_discarded() -> None:
    evaluation = evaluate_candidates_for_slot(
        _slot(),
        [_candidate(status=CandidateStatus.UNAVAILABLE)],
        EVALUATION_NOW,
    )

    assert evaluation.discarded[0].discard_reasons == (
        DiscardReason.CANDIDATE_UNAVAILABLE,
    )


def test_eligibility_preserves_input_order_for_discarded() -> None:
    candidates = [
        _candidate(id=UUID(int=302), specialty="gynecology"),
        _candidate(id=UUID(int=301), compatible_blocks=("PAB-1-M",)),
    ]

    evaluation = evaluate_candidates_for_slot(_slot(), candidates, EVALUATION_NOW)

    assert [result.candidate.id for result in evaluation.discarded] == [
        UUID(int=302),
        UUID(int=301),
    ]


def test_parse_surgical_table_rejects_row_with_extra_columns() -> None:
    lines = _read_csv_fixture("tabla_quirurgica_valida.csv").decode("utf-8").splitlines()
    lines[1] = lines[1] + ",sobrante"
    content = "\n".join(lines) + "\n"

    result = parse_surgical_table_csv(content)

    assert result.total_rows == 4
    assert result.valid_rows == 3
    assert result.error_rows == 1
    assert _issue_codes(result.rows[0]) == [ImportIssueCode.INVALID_FORMAT]
    assert result.rows[0].issues[0].field is None


def test_parse_surgical_table_requires_iso_calendar_date() -> None:
    lines = _read_csv_fixture("tabla_quirurgica_valida.csv").decode("utf-8").splitlines()
    lines[1] = lines[1].replace("2026-12-07", "20261207", 1)
    content = "\n".join(lines) + "\n"

    result = parse_surgical_table_csv(content)

    assert result.total_rows == 4
    assert result.valid_rows == 3
    assert result.error_rows == 1
    assert _issue_codes(result.rows[0]) == [ImportIssueCode.INVALID_DATE]
