"""Evaluación determinista de elegibilidad de candidatos para un cupo."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from uuid import UUID

from app.schemas.common import CandidateStatus, DiscardReason

_COMMITTED_CANDIDATE_STATUSES = {
    CandidateStatus.PROBING,
    CandidateStatus.COMMITTED,
    CandidateStatus.CITED,
    CandidateStatus.ASSIGNED,
}


@dataclass(frozen=True, slots=True)
class SlotRequirementsInput:
    """Requisitos sintéticos del cupo relevantes para elegibilidad."""

    requires_bed: bool
    bed_type: str | None
    bed_available: bool
    required_supplies: Sequence[str]
    supplies_available: bool


@dataclass(frozen=True, slots=True)
class SlotEligibilityInput:
    """Datos del cupo necesarios para evaluar candidatos."""

    id: UUID
    specialty: str
    block_code: str
    duration_minutes: int
    scheduled_start_at: datetime
    requirements: SlotRequirementsInput


@dataclass(frozen=True, slots=True)
class CandidateEligibilityInput:
    """Datos del candidato necesarios para evaluar elegibilidad."""

    id: UUID
    specialty: str
    compatible_blocks: Sequence[str]
    estimated_duration_minutes: int
    preparation_valid_until: datetime
    required_notice_margin_minutes: int
    requires_bed: bool
    bed_type: str | None
    required_supplies: Sequence[str]
    priority: int
    list_order: int
    is_reserve: bool
    status: CandidateStatus
    active_commitment_slot_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class CandidateEligibilityResult:
    """Resultado de elegibilidad de un candidato."""

    candidate: CandidateEligibilityInput
    discard_reasons: tuple[DiscardReason, ...] = field(default_factory=tuple)


@dataclass(frozen=True, slots=True)
class EligibilityEvaluation:
    """Candidatos separados para el tablero."""

    eligible: list[CandidateEligibilityResult]
    reserves: list[CandidateEligibilityResult]
    discarded: list[CandidateEligibilityResult]


def evaluate_candidates_for_slot(
    slot: SlotEligibilityInput,
    candidates: list[CandidateEligibilityInput],
    now: datetime,
) -> EligibilityEvaluation:
    """Separa candidatos elegibles, reservas y descartados.

    Los descartes se evalúan en el orden del contrato y se informa el primer
    motivo que impide la elegibilidad, de modo que cada candidato conserva un
    motivo estable y legible para el tablero.

    Los elegibles y las reservas se ordenan por ``(priority, list_order)``. Los
    descartados conservan el orden de entrada.
    """
    eligible: list[CandidateEligibilityResult] = []
    reserves: list[CandidateEligibilityResult] = []
    discarded: list[CandidateEligibilityResult] = []

    for candidate in candidates:
        reason = _first_discard_reason(slot, candidate, now)
        if reason is not None:
            discarded.append(
                CandidateEligibilityResult(
                    candidate=candidate,
                    discard_reasons=(reason,),
                )
            )
        elif candidate.is_reserve:
            reserves.append(CandidateEligibilityResult(candidate=candidate))
        else:
            eligible.append(CandidateEligibilityResult(candidate=candidate))

    def sort_key(result: CandidateEligibilityResult) -> tuple[int, int]:
        return (result.candidate.priority, result.candidate.list_order)

    eligible.sort(key=sort_key)
    reserves.sort(key=sort_key)

    return EligibilityEvaluation(
        eligible=eligible,
        reserves=reserves,
        discarded=discarded,
    )


def _first_discard_reason(
    slot: SlotEligibilityInput,
    candidate: CandidateEligibilityInput,
    now: datetime,
) -> DiscardReason | None:
    if candidate.specialty != slot.specialty:
        return DiscardReason.SPECIALTY_MISMATCH

    if slot.block_code not in candidate.compatible_blocks:
        return DiscardReason.BLOCK_INCOMPATIBLE

    if candidate.estimated_duration_minutes > slot.duration_minutes:
        return DiscardReason.DURATION_EXCEEDS_SLOT

    if (
        candidate.status is CandidateStatus.EXPIRED
        or candidate.preparation_valid_until <= now
        or candidate.preparation_valid_until < slot.scheduled_start_at
    ):
        return DiscardReason.PREPARATION_EXPIRED

    if slot.scheduled_start_at - now < timedelta(
        minutes=candidate.required_notice_margin_minutes
    ):
        return DiscardReason.INSUFFICIENT_NOTICE_MARGIN

    if candidate.requires_bed and not _bed_is_available(slot, candidate):
        return DiscardReason.BED_UNAVAILABLE

    if candidate.required_supplies and not _supplies_are_available(
        slot, candidate
    ):
        return DiscardReason.SUPPLIES_UNAVAILABLE

    if (
        candidate.active_commitment_slot_id is not None
        and candidate.active_commitment_slot_id != slot.id
    ) or candidate.status in _COMMITTED_CANDIDATE_STATUSES:
        return DiscardReason.ACTIVE_COMMITMENT_CONFLICT

    if candidate.status is CandidateStatus.UNAVAILABLE:
        return DiscardReason.CANDIDATE_UNAVAILABLE

    return None


def _bed_is_available(
    slot: SlotEligibilityInput,
    candidate: CandidateEligibilityInput,
) -> bool:
    requirements = slot.requirements
    if not requirements.bed_available:
        return False
    return not (
        candidate.bed_type is not None
        and requirements.bed_type is not None
        and candidate.bed_type != requirements.bed_type
    )


def _supplies_are_available(
    slot: SlotEligibilityInput,
    candidate: CandidateEligibilityInput,
) -> bool:
    requirements = slot.requirements
    if not requirements.supplies_available:
        return False
    available = set(requirements.required_supplies)
    return set(candidate.required_supplies).issubset(available)
