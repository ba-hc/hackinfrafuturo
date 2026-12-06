"""Máquinas de estado e invariantes de dominio de la coordinación quirúrgica."""

from __future__ import annotations

from collections.abc import Iterable
from uuid import UUID

from app.core.errors import InvalidStateTransitionError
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
    OfferAllowedAction,
    OfferStatus,
    SlotAllowedAction,
    SlotStatus,
    TableAllowedAction,
    TableStatus,
)

_TABLE_ACTIONS: dict[TableStatus, tuple[TableAllowedAction, ...]] = {
    TableStatus.DRAFT: (
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.REVIEW,
        TableAllowedAction.VIEW_HISTORY,
    ),
    TableStatus.REVIEWED: (
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.REVIEW,
        TableAllowedAction.CONTACT_BATCH,
        TableAllowedAction.CLOSE,
        TableAllowedAction.VIEW_HISTORY,
    ),
    TableStatus.ACTIVE: (
        TableAllowedAction.ADD_SLOT,
        TableAllowedAction.EDIT,
        TableAllowedAction.CONTACT_BATCH,
        TableAllowedAction.CLOSE,
        TableAllowedAction.VIEW_HISTORY,
    ),
    TableStatus.CLOSED: (TableAllowedAction.VIEW_HISTORY,),
}

_SLOT_ACTION_ORDER: dict[SlotAllowedAction, int] = {
    SlotAllowedAction.EDIT: 0,
    SlotAllowedAction.DELETE: 1,
    SlotAllowedAction.CONTACT: 2,
    SlotAllowedAction.MANUAL_OUTCOME: 3,
    SlotAllowedAction.CLOSE: 4,
    SlotAllowedAction.VIEW_CANDIDATES: 5,
    SlotAllowedAction.PROBE_CANDIDATES: 6,
    SlotAllowedAction.APPROVE_REPLACEMENT: 7,
    SlotAllowedAction.VIEW_OFFERS: 8,
    SlotAllowedAction.NOTIFY_CHANGE: 9,
    SlotAllowedAction.REVERT_POSTPONEMENT: 10,
}

_SLOT_EDITABLE_STATUSES = {
    SlotStatus.SCHEDULED,
    SlotStatus.CONFIRMED,
    SlotStatus.AT_RISK,
}
_SLOT_CONTACTABLE_STATUSES = {
    SlotStatus.SCHEDULED,
    SlotStatus.CONFIRMED,
    SlotStatus.AT_RISK,
    SlotStatus.REASSIGNMENT_PENDING,
    SlotStatus.REASSIGNED,
}
_SLOT_TERMINAL_STATUSES = {SlotStatus.COMPLETED, SlotStatus.SUSPENDED}
_SLOT_REASSIGNED_STATUSES = {SlotStatus.REASSIGNMENT_PENDING, SlotStatus.REASSIGNED}

_CASE_ACTION_ORDER: dict[CaseAllowedAction, int] = {
    CaseAllowedAction.CONTACT: 0,
    CaseAllowedAction.MANUAL_OUTCOME: 1,
    CaseAllowedAction.NOTIFY_CHANGE: 2,
    CaseAllowedAction.REVERT_POSTPONEMENT: 3,
    CaseAllowedAction.RESOLVE_ALERT: 4,
    CaseAllowedAction.VIEW_HISTORY: 5,
}

_CASE_TERMINAL_STATUSES = {
    CaseStatus.COMPLETED,
    CaseStatus.SUSPENDED,
    CaseStatus.CANCELLED,
}

_CANDIDATE_ACTION_ORDER: dict[CandidateAllowedAction, int] = {
    CandidateAllowedAction.EDIT: 0,
    CandidateAllowedAction.PROBE: 1,
    CandidateAllowedAction.APPROVE: 2,
    CandidateAllowedAction.VIEW_HISTORY: 3,
}

_CANDIDATE_LOCKED_STATUSES = {
    CandidateStatus.PROBING,
    CandidateStatus.COMMITTED,
    CandidateStatus.CITED,
    CandidateStatus.ASSIGNED,
}
_CANDIDATE_EDITABLE_STATUSES = {
    CandidateStatus.AVAILABLE,
    CandidateStatus.UNAVAILABLE,
    CandidateStatus.EXPIRED,
}

_ATTEMPT_RETRYABLE_STATUSES = {
    AttemptTechnicalStatus.SCHEDULED,
    AttemptTechnicalStatus.BUSY,
    AttemptTechnicalStatus.NO_ANSWER,
    AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
    AttemptTechnicalStatus.CALL_DROPPED,
    AttemptTechnicalStatus.PROVIDER_FAILED,
}
_ATTEMPT_CANCELLABLE_WITH_RETRY_STATUSES = {
    AttemptTechnicalStatus.BUSY,
    AttemptTechnicalStatus.NO_ANSWER,
    AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION,
    AttemptTechnicalStatus.CALL_DROPPED,
    AttemptTechnicalStatus.PROVIDER_FAILED,
}

_OFFER_MANUAL_OUTCOME_STATUSES = {
    OfferStatus.PROBE_PENDING,
    OfferStatus.PROBE_IN_PROGRESS,
    OfferStatus.PROBE_AVAILABLE,
    OfferStatus.APPROVED_QUEUED_BACKUP,
    OfferStatus.CITATION_IN_PROGRESS,
}

_ALERT_OPEN_STATUSES = {AlertStatus.OPEN}
_ALERT_REVIEWABLE_STATUSES = {AlertStatus.OPEN, AlertStatus.IN_REVIEW}
_ALERT_DISMISSABLE_STATUSES = {AlertStatus.OPEN}

_CONFIRMING_ANSWERED_BY = {
    AnsweredByType.PATIENT,
    AnsweredByType.AUTHORIZED_REPRESENTATIVE,
}


def _ordered_actions[ActionT](
    actions: Iterable[ActionT],
    order: dict[ActionT, int],
) -> list[ActionT]:
    return sorted(set(actions), key=order.__getitem__)


def table_allowed_actions(status: TableStatus) -> list[TableAllowedAction]:
    """Acciones disponibles para una tabla quirúrgica."""
    return list(_TABLE_ACTIONS[status])


def slot_allowed_actions(
    status: SlotStatus,
    *,
    has_active_approval: bool,
    has_open_offers: bool,
    is_reassigned_or_pending: bool,
) -> list[SlotAllowedAction]:
    """Acciones disponibles para un cupo quirúrgico.

    ``revert_postponement`` solo se habilita con el cupo ``at_risk``, sin una
    aprobación de reemplazo vigente y sin un reemplazo ya en curso.
    """
    actions: set[SlotAllowedAction] = set()
    reassigned_or_pending = (
        is_reassigned_or_pending or status in _SLOT_REASSIGNED_STATUSES
    )

    if status in _SLOT_EDITABLE_STATUSES:
        actions.add(SlotAllowedAction.EDIT)

    if status is SlotStatus.SCHEDULED:
        actions.add(SlotAllowedAction.DELETE)

    if status in _SLOT_CONTACTABLE_STATUSES:
        actions.update(
            {
                SlotAllowedAction.CONTACT,
                SlotAllowedAction.MANUAL_OUTCOME,
                SlotAllowedAction.CLOSE,
            }
        )

    if status is SlotStatus.AT_RISK and not reassigned_or_pending:
        actions.update(
            {
                SlotAllowedAction.VIEW_CANDIDATES,
                SlotAllowedAction.VIEW_OFFERS,
            }
        )
        if not has_active_approval:
            actions.update(
                {
                    SlotAllowedAction.PROBE_CANDIDATES,
                    SlotAllowedAction.APPROVE_REPLACEMENT,
                    SlotAllowedAction.REVERT_POSTPONEMENT,
                }
            )
    elif status is SlotStatus.REASSIGNMENT_PENDING or (
        status is SlotStatus.AT_RISK and reassigned_or_pending
    ):
        actions.update(
            {
                SlotAllowedAction.VIEW_CANDIDATES,
                SlotAllowedAction.VIEW_OFFERS,
                SlotAllowedAction.NOTIFY_CHANGE,
            }
        )
    elif status is SlotStatus.REASSIGNED:
        actions.add(SlotAllowedAction.NOTIFY_CHANGE)

    if (
        has_open_offers
        and status in _SLOT_CONTACTABLE_STATUSES
        and SlotAllowedAction.VIEW_OFFERS not in actions
    ):
        actions.add(SlotAllowedAction.VIEW_OFFERS)

    return _ordered_actions(actions, _SLOT_ACTION_ORDER)


def case_allowed_actions(
    case_status: CaseStatus,
    role: CaseRole,
    slot_status: SlotStatus,
    *,
    has_active_approval: bool,
) -> list[CaseAllowedAction]:
    """Acciones disponibles para un caso quirúrgico."""
    actions: set[CaseAllowedAction] = {CaseAllowedAction.VIEW_HISTORY}

    if case_status in _CASE_TERMINAL_STATUSES:
        return _ordered_actions(actions, _CASE_ACTION_ORDER)

    if case_status is CaseStatus.PENDING_CONTACT:
        actions.update(
            {
                CaseAllowedAction.CONTACT,
                CaseAllowedAction.MANUAL_OUTCOME,
            }
        )
    elif case_status in {
        CaseStatus.CONTACT_IN_PROGRESS,
        CaseStatus.UNCONFIRMED,
    }:
        actions.add(CaseAllowedAction.MANUAL_OUTCOME)
    elif case_status is CaseStatus.POSTPONED:
        if (
            role is CaseRole.ORIGINAL
            and slot_status is SlotStatus.AT_RISK
            and not has_active_approval
        ):
            actions.add(CaseAllowedAction.REVERT_POSTPONEMENT)
    elif case_status is CaseStatus.PENDING_RESCHEDULE:
        if role is CaseRole.ORIGINAL:
            actions.add(CaseAllowedAction.NOTIFY_CHANGE)
    elif case_status in {CaseStatus.REJECTED, CaseStatus.ALERT_REVIEW}:
        actions.add(CaseAllowedAction.RESOLVE_ALERT)
    elif case_status is CaseStatus.CONFIRMED:
        # Una asignación confirmada solo se consulta; los cambios pasan por
        # decisiones o por el flujo de reagendamiento.
        pass

    return _ordered_actions(actions, _CASE_ACTION_ORDER)


def candidate_allowed_actions(
    status: CandidateStatus,
    *,
    has_active_commitment: bool,
) -> list[CandidateAllowedAction]:
    """Acciones disponibles para un candidato preparado."""
    actions: set[CandidateAllowedAction] = {CandidateAllowedAction.VIEW_HISTORY}

    if status in _CANDIDATE_LOCKED_STATUSES:
        return _ordered_actions(actions, _CANDIDATE_ACTION_ORDER)

    if status in _CANDIDATE_EDITABLE_STATUSES:
        actions.add(CandidateAllowedAction.EDIT)

    if status is CandidateStatus.AVAILABLE and not has_active_commitment:
        actions.update(
            {
                CandidateAllowedAction.PROBE,
                CandidateAllowedAction.APPROVE,
            }
        )

    return _ordered_actions(actions, _CANDIDATE_ACTION_ORDER)


def attempt_allowed_actions(
    technical_status: AttemptTechnicalStatus,
    *,
    has_transcript: bool,
) -> list[AttemptAllowedAction]:
    """Acciones disponibles para un intento de contacto."""
    if technical_status is AttemptTechnicalStatus.DISPATCH_UNCERTAIN:
        actions = [
            AttemptAllowedAction.RESOLVE_UNCERTAIN,
            AttemptAllowedAction.CANCEL,
        ]
    elif technical_status is AttemptTechnicalStatus.SCHEDULED:
        actions = [
            AttemptAllowedAction.RETRY_NOW,
            AttemptAllowedAction.CANCEL,
        ]
    elif technical_status is AttemptTechnicalStatus.DISPATCHING:
        actions = [AttemptAllowedAction.CANCEL]
    elif technical_status in _ATTEMPT_RETRYABLE_STATUSES:
        actions = [AttemptAllowedAction.RETRY_NOW]
        if technical_status in _ATTEMPT_CANCELLABLE_WITH_RETRY_STATUSES:
            actions.append(AttemptAllowedAction.CANCEL)
    else:
        actions = []

    if has_transcript:
        actions.append(AttemptAllowedAction.VIEW_TRANSCRIPT)

    return actions


def offer_allowed_actions(status: OfferStatus) -> list[OfferAllowedAction]:
    """Acciones disponibles para una oferta de reemplazo."""
    actions = [OfferAllowedAction.VIEW_ATTEMPTS]
    if status in _OFFER_MANUAL_OUTCOME_STATUSES:
        actions.insert(0, OfferAllowedAction.MANUAL_OUTCOME)
    return actions


def alert_allowed_actions(
    status: AlertStatus,
    case_id: UUID | None,
) -> list[AlertAllowedAction]:
    """Acciones disponibles para una alerta.

    ``open_case`` solo aparece cuando la alerta tiene un caso asociado.
    """
    actions: set[AlertAllowedAction] = {
        AlertAllowedAction.VIEW_EVIDENCE,
        AlertAllowedAction.OPEN_SLOT,
    }

    if status in _ALERT_REVIEWABLE_STATUSES:
        actions.add(AlertAllowedAction.RESOLVE)
    if status in _ALERT_DISMISSABLE_STATUSES:
        actions.add(AlertAllowedAction.DISMISS)
    if case_id is not None:
        actions.add(AlertAllowedAction.OPEN_CASE)

    order = {
        AlertAllowedAction.RESOLVE: 0,
        AlertAllowedAction.DISMISS: 1,
        AlertAllowedAction.VIEW_EVIDENCE: 2,
        AlertAllowedAction.OPEN_SLOT: 3,
        AlertAllowedAction.OPEN_CASE: 4,
    }
    return _ordered_actions(actions, order)


def validate_slot_close(status: SlotStatus) -> None:
    """Rechaza cerrar un cupo que ya está realizado o suspendido."""
    if status in _SLOT_TERMINAL_STATUSES:
        raise InvalidStateTransitionError(
            "La acción no está permitida para el estado actual del cupo.",
            details={
                "current_status": status.value,
                "attempted_action": "close_slot",
            },
        )


def validate_conversational_invariants(
    *,
    technical_status: AttemptTechnicalStatus,
    conversational_outcome: ConversationalOutcome | None,
    identity_verified: bool | None,
    is_ambiguous: bool,
    answered_by_type: AnsweredByType | None,
) -> ConversationalOutcome | None:
    """Normaliza el resultado conversacional antes de persistirlo.

    - Un buzón o una llamada sin conversación nunca confirman.
    - ``confirmed`` exige positivamente identidad verificada, resultado no
      ambiguo y respuesta del paciente o de su representante autorizado.
    - ``critical_risk`` se conserva y señala el corte de reintentos y la alerta
      crítica al orquestador; nunca se transforma en confirmación.
    """
    if conversational_outcome is ConversationalOutcome.CRITICAL_RISK:
        return ConversationalOutcome.CRITICAL_RISK

    if technical_status is AttemptTechnicalStatus.VOICEMAIL_OR_NO_CONVERSATION:
        if conversational_outcome is ConversationalOutcome.CONFIRMED:
            return ConversationalOutcome.NO_CONTACT
        return conversational_outcome

    if conversational_outcome is not ConversationalOutcome.CONFIRMED:
        return conversational_outcome

    confirms_positively = (
        identity_verified is True
        and is_ambiguous is False
        and answered_by_type in _CONFIRMING_ANSWERED_BY
    )
    if confirms_positively:
        return ConversationalOutcome.CONFIRMED

    return ConversationalOutcome.ALERT
