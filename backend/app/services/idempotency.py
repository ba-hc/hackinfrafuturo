"""Idempotencia de escrituras con registro dentro de la misma transacción."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Awaitable, Callable
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import IdempotencyKeyReusedError
from app.db.engine import write_transaction
from app.db.models import IdempotencyRecordORM

SerializableBody = dict[str, Any] | list[Any]
IdempotentAction = Callable[
    [AsyncSession], Awaitable[tuple[int, BaseModel | SerializableBody | None]]
]


def compute_request_hash(payload: BaseModel | dict[str, Any] | None) -> str:
    """Calcula el SHA-256 del JSON canónico del contenido de la operación."""
    if payload is None:
        normalized: Any = None
    elif isinstance(payload, BaseModel):
        normalized = payload.model_dump(mode="json")
    else:
        normalized = payload

    canonical = json.dumps(
        normalized,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def serialize_body(
    body: BaseModel | SerializableBody | None,
) -> SerializableBody | None:
    """Convierte el cuerpo de respuesta a JSON serializable."""
    if body is None:
        return None
    if isinstance(body, BaseModel):
        return body.model_dump(mode="json")
    return body


async def run_idempotent(
    session: AsyncSession,
    *,
    operation: str,
    idempotency_key: str,
    payload: BaseModel | dict[str, Any] | None,
    action: IdempotentAction,
) -> tuple[int, SerializableBody | None]:
    """Ejecuta ``action`` una sola vez por ``(operation, idempotency_key)``.

    Si la clave ya existe con el mismo hash de contenido, devuelve la respuesta
    guardada sin repetir efectos. Si existe con otro contenido, lanza
    ``IdempotencyKeyReusedError``. El registro y los efectos se confirman en la
    misma transacción de escritura.
    """
    request_hash = compute_request_hash(payload)

    async with write_transaction(session) as transaction:
        record = await transaction.scalar(
            select(IdempotencyRecordORM).where(
                IdempotencyRecordORM.operation == operation,
                IdempotencyRecordORM.idempotency_key == idempotency_key,
            )
        )

        if record is not None:
            if record.request_hash != request_hash:
                raise IdempotencyKeyReusedError(
                    "La Idempotency-Key ya fue usada con otro contenido.",
                    details={"idempotency_key": idempotency_key},
                )
            return record.status_code, record.response_json

        status_code, body = await action(transaction)
        response_json = serialize_body(body)
        transaction.add(
            IdempotencyRecordORM(
                operation=operation,
                idempotency_key=idempotency_key,
                request_hash=request_hash,
                status_code=status_code,
                response_json=response_json,
            )
        )
        return status_code, response_json
