"""Errores de aplicación alineados con ``ErrorResponse.code`` del contrato."""

from typing import Any

Details = dict[str, Any] | list[Any] | None


class AppError(Exception):
    """Error base del backend con el código y estado HTTP del contrato."""

    code = "UNKNOWN_ERROR"
    status_code = 500

    def __init__(self, message: str, details: Details = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "message": self.message,
            "details": self.details,
        }


class ValidationError(AppError):
    code = "VALIDATION_ERROR"
    status_code = 400


class NotFoundError(AppError):
    code = "NOT_FOUND"
    status_code = 404


class VersionConflictError(AppError):
    code = "VERSION_CONFLICT"
    status_code = 409


class IdempotencyKeyReusedError(AppError):
    code = "IDEMPOTENCY_KEY_REUSED"
    status_code = 409


class InvalidStateTransitionError(AppError):
    code = "INVALID_STATE_TRANSITION"
    status_code = 409


class CandidateNotEligibleError(AppError):
    code = "CANDIDATE_NOT_ELIGIBLE"
    status_code = 409


class SlotAlreadyAssignedError(AppError):
    code = "SLOT_ALREADY_ASSIGNED"
    status_code = 409


class CandidateCommitmentConflictError(AppError):
    code = "CANDIDATE_COMMITMENT_CONFLICT"
    status_code = 409


class ImportValidationError(AppError):
    code = "IMPORT_VALIDATION_ERROR"
    status_code = 422


class ProviderUnavailableError(AppError):
    code = "PROVIDER_UNAVAILABLE"
    status_code = 500


class OverlappingSlotError(AppError):
    code = "OVERLAPPING_SLOT"
    status_code = 409


class SyntheticPhoneNotCallableError(AppError):
    code = "SYNTHETIC_PHONE_NOT_CALLABLE"
    status_code = 422
