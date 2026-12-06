"""Adaptadores externos del backend y sus puertos hexagonales."""

from .elevenlabs import ElevenLabsAdapter
from .mistral import (
    EXTRACTED_PAYLOAD_JSON_SCHEMA,
    EXTRACTION_JSON_SCHEMA,
    REPORTED_PREPARATION_JSON_SCHEMA,
    ExtractionValidationError,
    MistralExtractorAdapter,
)
from .mock_providers import (
    MockTelephonyLookupAdapter,
    MockTranscriptExtractorAdapter,
    MockVoiceCallAdapter,
)
from .protocols import (
    ConversationDetail,
    OutboundCallRequest,
    OutboundCallResult,
    TelephonyLookupPort,
    TranscriptExtractionResult,
    TranscriptExtractorPort,
    TwilioCallStatus,
    VoiceCallPort,
)
from .twilio import TwilioAdapter

__all__ = [
    "EXTRACTED_PAYLOAD_JSON_SCHEMA",
    "EXTRACTION_JSON_SCHEMA",
    "REPORTED_PREPARATION_JSON_SCHEMA",
    "ConversationDetail",
    "ElevenLabsAdapter",
    "ExtractionValidationError",
    "MistralExtractorAdapter",
    "MockTelephonyLookupAdapter",
    "MockTranscriptExtractorAdapter",
    "MockVoiceCallAdapter",
    "OutboundCallRequest",
    "OutboundCallResult",
    "TelephonyLookupPort",
    "TranscriptExtractionResult",
    "TranscriptExtractorPort",
    "TwilioAdapter",
    "TwilioCallStatus",
    "VoiceCallPort",
]
