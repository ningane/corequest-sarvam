"""Unified wrappers for the six Sarvam AI products CoreQuest uses.

| Product               | Model id                   | Call                                          |
|-----------------------|----------------------------|-----------------------------------------------|
| Sarvam Prism          | sarvam-prism               | sarvamai  decisions.create  (POST /v2/systemone) |
| Sarvam 105B Conv.     | sarvam-105b-conversations  | openai    chat.completions  (POST /v2/chat/completions) |
| Mayura                | mayura:v1                  | sarvamai  text.translate    (POST /translate)   |
| Saaras v4             | saaras:v4                  | sarvamai  speech_to_text.transcribe (POST /speech-to-text) |
| Bulbul v4 Flash       | bulbul:v4-flash            | sarvamai  text_to_speech.convert (POST /text-to-speech) |
| Token Factory Vision  | qwen38-27b / glm5.3-flash  | openai    chat.completions  (POST /v2/chat/completions) |

All six share one SARVAM_API_KEY. The key is only ever read from the
environment and never logged or returned to the browser.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any

import httpx
import openai
from openai import AsyncOpenAI
from sarvamai import AsyncSarvamAI
from sarvamai.core.api_error import ApiError

from prompts import KEYTERMS, ROUTER_CRITERIA, ROUTER_INSTRUCTIONS

log = logging.getLogger("corequest.sarvam")

SARVAM_BASE_URL = "https://api.sarvam.ai"
MODEL_PRISM = "sarvam-prism"
MODEL_CHAT = "sarvam-105b-conversations"  # reasoning is always off on this variant
MODEL_TRANSLATE = "mayura:v1"
MODEL_STT = "saaras:v4"
MODEL_TTS = "bulbul:v4-flash"
MODEL_VISION = "qwen38-27b"
MODEL_VISION_FALLBACK = "glm5.3-flash"
DEFAULT_SPEAKER = "shubh_enhi_ads"  # v4 persona id (never the v3 short name "shubh")
TTS_LANGS = {"en-IN", "hi-IN", "te-IN"}  # en-US is rejected by Bulbul v4 Flash
PLACEHOLDER_KEY = "your_sarvam_api_key_here"


class SarvamError(Exception):
    """Normalized upstream failure with an HTTP status for our own API."""

    def __init__(self, code: str, message: str, status: int = 502, model: str | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.model = model


@dataclass
class Step:
    model: str
    ms: int
    tokens: int = 0
    cached: int = 0
    extra: dict[str, Any] = field(default_factory=dict)

    def public(self) -> dict[str, Any]:
        return {"model": self.model, "ms": self.ms, "tokens": self.tokens}


def _ms(t0: float) -> int:
    return int(round((time.perf_counter() - t0) * 1000))


def _map_status(status: int | None, model: str, body: Any = None) -> SarvamError:
    detail = ""
    if isinstance(body, dict):
        err = body.get("error") if isinstance(body.get("error"), dict) else body
        detail = str(err.get("message") or err.get("detail") or "")[:200]
    if status in (401, 403):
        return SarvamError("AUTH", "Sarvam rejected the API key (check SARVAM_API_KEY).", 502, model)
    if status == 402:
        return SarvamError("QUOTA", "Sarvam credits exhausted.", 502, model)
    if status == 429:
        return SarvamError("RATE_LIMIT", "Sarvam rate limit hit — try again in a moment.", 429, model)
    if status in (400, 404, 413, 422):
        return SarvamError("BAD_REQUEST", f"Sarvam refused the request ({status}). {detail}".strip(), 502, model)
    return SarvamError("UPSTREAM", f"Sarvam is unavailable ({status or 'network'}). {detail}".strip(), 502, model)


def _wrap(exc: Exception, model: str) -> SarvamError:
    if isinstance(exc, SarvamError):
        return exc
    if isinstance(exc, (httpx.TimeoutException, asyncio.TimeoutError, openai.APITimeoutError)):
        return SarvamError("TIMEOUT", f"{model} timed out.", 504, model)
    if isinstance(exc, ApiError):
        return _map_status(exc.status_code, model, exc.body)
    if isinstance(exc, openai.APIStatusError):
        body: Any = None
        try:
            body = exc.response.json()
        except Exception:  # noqa: BLE001 - body is optional detail
            body = None
        return _map_status(exc.status_code, model, body)
    if isinstance(exc, (openai.APIConnectionError, httpx.HTTPError)):
        return SarvamError("NETWORK", f"Could not reach Sarvam ({model}).", 502, model)
    return SarvamError("UPSTREAM", f"{model} failed: {type(exc).__name__}", 502, model)


class SarvamClient:
    def __init__(self, api_key: str | None, speaker: str = DEFAULT_SPEAKER):
        key = (api_key or "").strip().strip('"').strip("'")
        # The .env.example placeholder counts as "no key" (clean offline mode, not 403s).
        self.api_key = key if key and key != PLACEHOLDER_KEY else None
        self.speaker = (speaker or DEFAULT_SPEAKER).strip()
        self._sdk: AsyncSarvamAI | None = None
        self._oai: AsyncOpenAI | None = None

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def require(self) -> None:
        if not self.api_key:
            raise SarvamError("NO_API_KEY", "SARVAM_API_KEY is not set on the server.", 503)

    def sdk(self) -> AsyncSarvamAI:
        self.require()
        if self._sdk is None:
            # Pass the key explicitly: the SDK's env default is read at import time.
            self._sdk = AsyncSarvamAI(api_subscription_key=self.api_key, timeout=30)
        return self._sdk

    def oai(self) -> AsyncOpenAI:
        self.require()
        if self._oai is None:
            self._oai = AsyncOpenAI(api_key=self.api_key, base_url=f"{SARVAM_BASE_URL}/v2", timeout=30, max_retries=1)
        return self._oai

    async def aclose(self) -> None:
        if self._oai is not None:
            await self._oai.close()

    # ------------------------------------------------------------------ Prism
    async def route(self, text: str) -> tuple[str, float, Step]:
        """sarvam-prism decision: text/JSON only. Never send images, temperature or max_tokens."""
        t0 = time.perf_counter()
        try:
            resp = await self.sdk().decisions.create(
                model=MODEL_PRISM,
                state=f"Message from a gym RPG app user: {text}",
                questions={
                    "route": {
                        "type": "choice",
                        "instructions": ROUTER_INSTRUCTIONS,
                        "criteria": ROUTER_CRITERIA,
                    }
                },
                request_options={"timeout_in_seconds": 8, "max_retries": 0},
            )
        except Exception as exc:  # noqa: BLE001
            raise _wrap(exc, MODEL_PRISM) from exc
        answer = resp.answers.get("route")
        choice = str(getattr(answer, "choice", "FULL_AI") or "FULL_AI")
        probs = getattr(answer, "probabilities", {}) or {}
        prob = float(probs.get(choice, 0.0))
        tokens = int(getattr(resp.usage, "input_tokens", 0) or 0)
        return choice, prob, Step(MODEL_PRISM, _ms(t0), tokens, extra={"choice": choice, "p": round(prob, 3)})

    # ------------------------------------------------------- Chat / Vision
    async def chat(
        self,
        system: str,
        user: str | list[dict[str, Any]],
        *,
        model: str = MODEL_CHAT,
        max_tokens: int = 350,
        temperature: float = 0.5,
        json_mode: bool = True,
        reasoning_effort: str | None = None,
        timeout: float = 25,
    ) -> tuple[str, Step, str | None]:
        """OpenAI-compatible /v2/chat/completions call. Returns (content, step, finish_reason)."""
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "max_tokens": max_tokens,
            "temperature": temperature,
            "timeout": timeout,
        }
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if reasoning_effort:
            # Open-weight reasoning models default to thinking, and reasoning tokens count against
            # max_tokens (empty replies). Allowed values differ: qwen38-27b takes "none",
            # glm5.3-flash only low|high|max. sarvam-105b-conversations never needs it.
            kwargs["reasoning_effort"] = reasoning_effort
        t0 = time.perf_counter()
        try:
            resp = await self.oai().chat.completions.create(**kwargs)
        except Exception as exc:  # noqa: BLE001
            raise _wrap(exc, model) from exc
        choice = resp.choices[0] if resp.choices else None
        content = (choice.message.content if choice and choice.message else None) or ""
        usage = resp.usage
        total = int(getattr(usage, "total_tokens", 0) or 0)
        details = getattr(usage, "prompt_tokens_details", None)
        cached = int(getattr(details, "cached_tokens", 0) or 0) if details else 0
        step = Step(
            model,
            _ms(t0),
            total,
            cached,
            extra={
                "prompt": int(getattr(usage, "prompt_tokens", 0) or 0),
                "completion": int(getattr(usage, "completion_tokens", 0) or 0),
            },
        )
        return content, step, (choice.finish_reason if choice else None)

    # ------------------------------------------------------------- Mayura
    async def translate(self, text: str, target: str, source: str = "en-IN") -> tuple[str, Step]:
        if len(text) > 1000:  # mayura:v1 limit is 1000 characters per request
            raise SarvamError("TOO_LONG", "Translation input over 1000 characters.", 400, MODEL_TRANSLATE)
        t0 = time.perf_counter()
        try:
            resp = await self.sdk().text.translate(
                input=text,
                source_language_code=source,
                target_language_code=target,
                # code-mixed keeps gym words in English for hi-IN/te-IN; English output uses formal.
                mode="formal" if target == "en-IN" else "code-mixed",
                model=MODEL_TRANSLATE,
                numerals_format="international",
                request_options={"timeout_in_seconds": 12, "max_retries": 1},
            )
        except Exception as exc:  # noqa: BLE001
            raise _wrap(exc, MODEL_TRANSLATE) from exc
        return resp.translated_text, Step(MODEL_TRANSLATE, _ms(t0))

    # ------------------------------------------------------------- Saaras
    async def transcribe(self, audio: bytes, filename: str, content_type: str, language_code: str) -> tuple[str, str | None, Step]:
        t0 = time.perf_counter()
        try:
            resp = await self.sdk().speech_to_text.transcribe(
                file=(filename, audio, content_type),
                model=MODEL_STT,
                mode="codemix",
                language_code=language_code,
                keyterms=KEYTERMS,
                request_options={"timeout_in_seconds": 25, "max_retries": 0},
            )
        except Exception as exc:  # noqa: BLE001
            raise _wrap(exc, MODEL_STT) from exc
        return (resp.transcript or "").strip(), resp.language_code, Step(MODEL_STT, _ms(t0))

    # ------------------------------------------------------------- Bulbul
    async def tts(self, text: str, lang: str) -> tuple[str, str, Step]:
        language_code = lang if lang in TTS_LANGS else "en-IN"
        t0 = time.perf_counter()
        try:
            resp = await self.sdk().text_to_speech.convert(
                text=text[:1500],
                language_code=language_code,
                model=MODEL_TTS,
                speaker=self.speaker,
                enable_preprocessing=True,
                output_audio_codec="mp3",
                request_options={"timeout_in_seconds": 15, "max_retries": 0},
            )
        except Exception as exc:  # noqa: BLE001
            raise _wrap(exc, MODEL_TTS) from exc
        audios = list(resp.audios or [])
        if not audios or not audios[0]:
            raise SarvamError("EMPTY_AUDIO", "Bulbul returned no audio.", 502, MODEL_TTS)
        # One input text -> one clip (separately padded base64 strings must not be concatenated).
        return audios[0], "audio/mpeg", Step(MODEL_TTS, _ms(t0))
