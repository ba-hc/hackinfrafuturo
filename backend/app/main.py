"""Punto de entrada de la API local de coordinación quirúrgica."""

from __future__ import annotations

import inspect
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.adapters.elevenlabs import ElevenLabsAdapter
from app.adapters.mistral import MistralExtractorAdapter
from app.adapters.mock_providers import (
    MockTelephonyLookupAdapter,
    MockTranscriptExtractorAdapter,
    MockVoiceCallAdapter,
)
from app.adapters.protocols import (
    TelephonyLookupPort,
    TranscriptExtractorPort,
    VoiceCallPort,
)
from app.adapters.twilio import TwilioAdapter
from app.api.router import api_router
from app.api.routes import demo
from app.core.config import Settings
from app.core.errors import AppError
from app.db.engine import create_session_factory, create_sqlite_engine, init_db
from app.services.scheduler import CoordinatorScheduler

logger = logging.getLogger(__name__)


def _build_provider_adapters(
    settings: Settings,
) -> tuple[VoiceCallPort, TelephonyLookupPort, TranscriptExtractorPort]:
    """Construye los adaptadores por defecto según el modo de voz local."""
    if settings.voice_provider_mode == "live":
        return (
            ElevenLabsAdapter(
                settings.elevenlabs_api_key,
                settings.elevenlabs_agent_id,
                settings.elevenlabs_phone_number_id,
                base_url=settings.elevenlabs_base_url,
            ),
            TwilioAdapter(
                settings.twilio_account_sid,
                settings.twilio_auth_token,
            ),
            MistralExtractorAdapter(
                settings.mistral_api_key,
                base_url=settings.mistral_base_url,
                model=settings.mistral_model,
            ),
        )
    return (
        MockVoiceCallAdapter(),
        MockTelephonyLookupAdapter(),
        MockTranscriptExtractorAdapter(),
    )


CORS_ORIGIN_REGEX = r"^http://(127\.0\.0\.1|localhost)(:\d+)?$"


def _contract_operation_id(route: Any) -> str:
    """Conserva en el OpenAPI servido los operationId fijados por el contrato."""
    return route.name


def _error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, Any] | list[Any] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"code": code, "message": message, "details": details},
    )


@asynccontextmanager
async def _lifespan(app: FastAPI, *, enable_scheduler: bool) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    engine = create_sqlite_engine(settings.database_url)
    app.state.engine = engine
    app.state.session_factory = create_session_factory(engine)
    await init_db(engine)

    scheduler = getattr(app.state, "scheduler", None)
    if scheduler is None:
        scheduler = CoordinatorScheduler()
        app.state.scheduler = scheduler
    if isinstance(scheduler, CoordinatorScheduler):
        scheduler.configure(
            session_factory=app.state.session_factory,
            settings=settings,
            voice_call=app.state.voice_call,
            telephony_lookup=app.state.telephony_lookup,
            transcript_extractor=app.state.transcript_extractor,
        )

    scheduler_started = False
    try:
        if enable_scheduler and scheduler is not None:
            start = getattr(scheduler, "start", None)
            if callable(start):
                result = start()
                if inspect.isawaitable(result):
                    await result
                scheduler_started = True
        yield
    finally:
        if scheduler_started and scheduler is not None:
            stop = getattr(scheduler, "stop", None)
            if callable(stop):
                result = stop()
                if inspect.isawaitable(result):
                    await result
        await engine.dispose()


def _register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.exception_handler(RequestValidationError)
    async def _handle_request_validation(
        _: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = [
            {
                "field": ".".join(str(part) for part in error.get("loc", ())),
                "issue": error.get("msg", "Valor inválido."),
                "type": error.get("type", "value_error"),
            }
            for error in exc.errors()
        ]
        return _error_response(
            status_code=422,
            code="VALIDATION_ERROR",
            message="La solicitud no cumple el esquema.",
            details=details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _handle_http_exception(
        _: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        if exc.status_code == 404:
            return _error_response(
                status_code=404,
                code="NOT_FOUND",
                message="No existe el recurso solicitado.",
                details=None,
            )
        if exc.status_code >= 500:
            return _error_response(
                status_code=500,
                code="UNKNOWN_ERROR",
                message="Ocurrió un error interno al procesar la solicitud.",
                details=None,
            )
        return _error_response(
            status_code=400,
            code="VALIDATION_ERROR",
            message="La solicitud no es válida para esta operación.",
            details=None,
        )

    @app.exception_handler(Exception)
    async def _handle_unexpected(_: Request, _exc: Exception) -> JSONResponse:
        logger.exception("Error no controlado en la API")
        return _error_response(
            status_code=500,
            code="UNKNOWN_ERROR",
            message="Ocurrió un error interno al procesar la solicitud.",
            details=None,
        )


def create_app(
    settings: Settings | None = None,
    *,
    enable_scheduler: bool = True,
) -> FastAPI:
    """Crea la aplicación FastAPI con SQLite local y manejadores uniformes."""
    resolved_settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with _lifespan(app, enable_scheduler=enable_scheduler):
            yield

    app = FastAPI(
        title="Coordinación Quirúrgica API",
        version="1.1.0",
        lifespan=lifespan,
        generate_unique_id_function=_contract_operation_id,
    )
    voice_call, telephony_lookup, transcript_extractor = _build_provider_adapters(
        resolved_settings
    )
    app.state.settings = resolved_settings
    app.state.voice_call = voice_call
    app.state.telephony_lookup = telephony_lookup
    app.state.transcript_extractor = transcript_extractor
    app.state.scheduler = CoordinatorScheduler(
        settings=resolved_settings,
        voice_call=voice_call,
        telephony_lookup=telephony_lookup,
        transcript_extractor=transcript_extractor,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=CORS_ORIGIN_REGEX,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    _register_exception_handlers(app)
    app.include_router(api_router, prefix="/api/v1")
    app.include_router(demo.router, include_in_schema=False)
    return app


app = create_app()
