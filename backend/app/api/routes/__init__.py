"""Rutas de la API de la Unidad 3."""

from __future__ import annotations

from typing import Any

from fastapi.responses import JSONResponse


def json_response(result: tuple[int, Any]) -> JSONResponse:
    status_code, body = result
    return JSONResponse(status_code=status_code, content=body)
