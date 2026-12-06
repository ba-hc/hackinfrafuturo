"""Configuración del backend cargada desde el entorno local."""

from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"


def _default_database_url() -> str:
    return f"sqlite+aiosqlite:///{BACKEND_DIR / 'pabellon.db'}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_host: str = "127.0.0.1"
    app_port: int = 8000
    database_url: str = _default_database_url()
    timezone: str = "America/Santiago"
    voice_provider_mode: Literal["mock", "live"] = "mock"
    tls_verify: bool = True
    synthetic_phone_prefix: str = "+56900000"

    twilio_account_sid: SecretStr | None = None
    twilio_auth_token: SecretStr | None = None

    mistral_api_key: SecretStr | None = None
    mistral_model: str = "deepseek-v4-1-flash-1017"
    mistral_base_url: str = "https://api.mistral.ai/openai/v1"

    elevenlabs_api_key: SecretStr | None = None
    elevenlabs_agent_id: str | None = None
    elevenlabs_phone_number_id: str | None = None
    elevenlabs_base_url: str = "https://api.elevenlabs.io"

    scheduler_poll_interval_seconds: float = 2.0
    import_preview_ttl_minutes: int = 30
    poll_after_seconds: int = 2

    @field_validator("tls_verify", mode="before")
    @classmethod
    def _enforce_tls_verification(cls, value: object) -> bool:
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"1", "true", "yes", "on"}:
                return True
            raise ValueError("tls_verify no puede deshabilitarse")
        if value is not True:
            raise ValueError("tls_verify no puede deshabilitarse")
        return True

    @field_validator(
        "twilio_account_sid",
        "twilio_auth_token",
        "mistral_api_key",
        "elevenlabs_api_key",
        "elevenlabs_agent_id",
        "elevenlabs_phone_number_id",
        mode="before",
    )
    @classmethod
    def _empty_string_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value
