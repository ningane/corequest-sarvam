"""CoreQuest API — thin, stateless FastAPI layer over Sarvam AI.

Endpoints
  GET  /api/health          key status + model ids (never the key itself)
  POST /api/action          Prism fast-path router -> Sarvam-105B (or Token Factory vision) -> optional Bulbul TTS
  POST /api/generate-plan   30-second setup -> Sarvam-105B weekly split JSON
  POST /api/translate-card  Mayura code-mixed Quest Card translation (hi-IN / te-IN)
  POST /api/transcribe      Saaras v4 codemix speech-to-text for the mic button

All game state lives in the browser; this server only talks to Sarvam.
"""

from __future__ import annotations

import asyncio
import logging
import math
import os
import re
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

import prompts  # noqa: E402  (after load_dotenv on purpose)
from sarvam_client import (  # noqa: E402
    DEFAULT_SPEAKER,
    MODEL_CHAT,
    MODEL_PRISM,
    MODEL_STT,
    MODEL_TRANSLATE,
    MODEL_TTS,
    MODEL_VISION,
    MODEL_VISION_FALLBACK,
    SarvamClient,
    SarvamError,
    Step,
)
from schemas import (  # noqa: E402
    ActionRequest,
    CardIn,
    PlanRequest,
    StateSummary,
    TranslateRequest,
    normalize_plan,
    normalize_response,
    parse_llm_json,
)

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("corequest")

ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()
]
RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "60"))
MAX_IMAGE_CHARS = 1_400_000  # ~1 MB JPEG after base64; the frontend sends <=512px (~60 KB)
MAX_AUDIO_BYTES = 4 * 1024 * 1024
TURN_TOKEN_BUDGET = 1000
LLM_MODELS = {MODEL_CHAT, MODEL_VISION, MODEL_VISION_FALLBACK}

client = SarvamClient(os.getenv("SARVAM_API_KEY"), speaker=os.getenv("BULBUL_SPEAKER", DEFAULT_SPEAKER))


# ---------------------------------------------------------------------------
# Plumbing
# ---------------------------------------------------------------------------
def _ms(t0: float) -> int:
    return int(round((time.perf_counter() - t0) * 1000))


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class RateLimiter:
    """Tiny in-memory sliding window per client IP (protects your Sarvam credits on a public demo)."""

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, request: Request, bucket: str, per_min: int | None = None) -> None:
        limit = RATE_LIMIT_PER_MIN if per_min is None else min(per_min, RATE_LIMIT_PER_MIN)
        if limit <= 0:
            return
        key = f"{bucket}:{client_ip(request)}"
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=429, detail="Too many requests — slow down for a minute.")
        q.append(now)
        if len(self.hits) > 5000:
            for k in [k for k, v in self.hits.items() if not v]:
                del self.hits[k]


limiter = RateLimiter()


@asynccontextmanager
async def lifespan(_: FastAPI):
    log.info("CoreQuest API ready — SARVAM_API_KEY %s", "configured" if client.configured else "MISSING (offline mode)")
    yield
    await client.aclose()


app = FastAPI(title="CoreQuest API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    allow_credentials=False,
)


@app.exception_handler(SarvamError)
async def _sarvam_error(_: Request, exc: SarvamError) -> JSONResponse:
    return JSONResponse(status_code=exc.status, content={"error": {"code": exc.code, "message": exc.message, "model": exc.model}})


def telemetry(steps: list[Step], t0: float, fast_path: bool) -> dict[str, Any]:
    return {
        "modelsUsed": [s.model for s in steps],
        "latencyMs": _ms(t0),
        "totalTokens": sum(s.tokens for s in steps),
        "llmTokens": sum(s.tokens for s in steps if s.model in LLM_MODELS),
        "cachedTokens": sum(s.cached for s in steps),
        "fastPathUsed": fast_path,
        "steps": [s.public() for s in steps],
        "source": "sarvam",
    }


# ---------------------------------------------------------------------------
# Prism 0-LLM-token fast path
# ---------------------------------------------------------------------------
_HINGLISH = re.compile(
    r"\b(hai|hain|nahi|nahin|kya|kaise|kaisa|bhai|yaar|karo|kar|mera|mujhe|aaj|abhi|thoda|bahut|kitna|batao|"
    r"ledu|undi|unnay|unnai|cheyyi|chey|cheyali|enti|ela|naku|nenu|ga|cheppu|entha)\b",
    re.IGNORECASE,
)
_KG = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|किलो|కిలో|కేజీ)?", re.IGNORECASE)
_BAR = re.compile(r"(\d+(?:\.\d+)?)\s*(?:kg|kgs)?\s*(?:bar|barbell|rod)\b", re.IGNORECASE)


def is_indic(text: str, lang: str) -> bool:
    """Indic / code-mixed turns use Prism's lower 0.78 confidence threshold (0.85 for English)."""
    return lang != "en-IN" or any(ord(ch) >= 0x0900 for ch in text) or bool(_HINGLISH.search(text))


def extract_plate_target(text: str) -> tuple[float | None, int]:
    bar_kg = 20
    bar = _BAR.search(text)
    if bar and float(bar.group(1)) in (10.0, 15.0, 20.0):
        bar_kg = int(float(bar.group(1)))
    candidates: list[tuple[bool, float]] = []
    for m in _KG.finditer(text):
        if bar and m.start() == bar.start():
            continue
        n = float(m.group(1))
        if 10 <= n <= 500:
            candidates.append((bool(m.group(2)), n))
    with_unit = [n for has_unit, n in candidates if has_unit]
    target = with_unit[0] if with_unit else (candidates[0][1] if candidates else None)
    return target, bar_kg


# A fast path must also be visible in the words themselves, so a confident but wrong Prism
# route cannot fire it: live, "skip this exercise" came back as UNDO (0.9+) and deleted a log.
_FAST_CUES: dict[str, re.Pattern[str]] = {
    "UNDO": re.compile(
        r"\b(undo|revert|cancel|delete|remove|go back|take (?:that|it) back|wapas|vapas|hatao|hata do|mita do|venakki|teeseyi|teesey)\b"
        r"|वापस|हटा|मिटा|रद्द|అన్‌డూ|వెనక్కి|తీసేయ్|రద్దు",
        re.IGNORECASE,
    ),
    "ROOM_MODE": re.compile(
        r"\b(room|home|house|hostel|hotel|ghar|intlo|illu|no gym|gym (?:is )?closed|gym band|no equipment|without (?:equipment|gear|weights)|bodyweight)\b"
        r"|घर|कमरे|రూమ్|ఇంట్లో|ఇంటి",
        re.IGNORECASE,
    ),
    "GYM_MODE": re.compile(r"\bgym\b|जिम|జిమ్", re.IGNORECASE),
    "ZERO_ENERGY": re.compile(
        r"\b(tired|exhausted|no energy|zero energy|low energy|drained|wiped|sleepy|burn(?:ed|t) out|thak|thaka|thaki|thakan|alasi|alasipoya|alasata|energy ledu|energy nahi)\b"
        r"|थक|नींद|అలసి|అలసట|ఎనర్జీ లేదు",
        re.IGNORECASE,
    ),
    "OPEN_SETUP": re.compile(r"\b(plan|setup|set up|routine|split|program|programme|beginner|start over)\b|प्लान|ప్లాన్", re.IGNORECASE),
}


def fast_cue_ok(choice: str, text: str) -> bool:
    cue = _FAST_CUES.get(choice)
    return cue is None or bool(cue.search(text))


def fast_response(choice: str, text: str, summary: StateSummary) -> dict[str, Any] | None:
    reply = prompts.FAST_REPLIES.get(summary.lang, prompts.FAST_REPLIES["en-IN"]).get(choice, "")
    base: dict[str, Any] = {"coachReply": reply, "bossTaunt": None, "actions": [], "spawnWidget": {"type": "NONE", "data": {}}}
    if choice == "PLATE_MATH":
        target, bar = extract_plate_target(text)
        if target is None:
            return None  # let the LLM ask for the weight
        base["spawnWidget"] = {"type": "PLATE_MATH", "data": {"targetKg": target, "barKg": bar}}
    elif choice == "UNDO":
        base["actions"] = [{"type": "UNDO"}]
    elif choice == "OPEN_SETUP":
        base["spawnWidget"] = {"type": "BEGINNER_SETUP", "data": {}}
    elif choice == "ROOM_MODE":
        base["actions"] = [{"type": "TOGGLE_LOCATION_MODE", "mode": "room", "swappedExercises": []}]
    elif choice == "GYM_MODE":
        base["actions"] = [{"type": "TOGGLE_LOCATION_MODE", "mode": "gym", "swappedExercises": []}]
    elif choice == "ZERO_ENERGY":
        base["actions"] = [{"type": "ACTIVATE_ZERO_ENERGY", "miniQuestExercises": []}]
    else:
        return None
    return base


_SCRIPT_RANGES = {"hi-IN": (0x0900, 0x097F), "te-IN": (0x0C00, 0x0C7F)}


def script_ok(text: str, lang: str) -> bool:
    """en-IN must contain no Indic script; hi-IN needs Devanagari, te-IN needs Telugu script."""
    if not text:
        return True
    indic = [ch for ch in text if 0x0900 <= ord(ch) <= 0x0DFF]
    if lang == "en-IN":
        return not indic
    lo, hi = _SCRIPT_RANGES.get(lang, (0, 0))
    return bool(indic) and all(lo <= ord(ch) <= hi for ch in indic)


async def enforce_language(result: dict[str, Any], lang: str, steps: list[Step]) -> None:
    """Safety net: a reply in the wrong script (e.g. Marathi for en-IN, romanized Telugu) is
    re-rendered by Mayura so the UI and Bulbul TTS always get the user's language."""
    reply = result.get("coachReply") or ""
    if reply and not script_ok(reply, lang):
        try:
            fixed, step = await client.translate(reply[:1000], lang, source="auto")
            steps.append(step)
            if script_ok(fixed, lang):
                result["coachReply"] = " ".join(fixed.split())[:400]
        except SarvamError as exc:
            log.info("language guard skipped (%s)", exc.code)
    taunt = result.get("bossTaunt") or ""
    if taunt and not script_ok(taunt, lang):
        result["bossTaunt"] = None


_CORRECTION = re.compile(
    r"\b(wait|actually|make (?:that|it)|change (?:that|it)|fix|correct|correction|typo|mistake|wrong|meant|sorry|edit|"
    r"update (?:that|it)|should be|it was|not\s+\d|galat|galti|nahi|nahin|asal|tappu|kaadu|kadu)\b|गलत|नहीं|తప్పు|కాదు",
    re.IGNORECASE,
)


_LOCATION = re.compile(
    r"\b(room|home|house|hostel|hotel|ghar|intlo|illu|gym|travel(?:ling|ing)?|trip|outdoors?|park|no equipment|without (?:equipment|gear|weights)|bodyweight)\b"
    r"|घर|जिम|రూమ్|ఇంట్లో|జిమ్",
    re.IGNORECASE,
)


_FOOD_WORDS = re.compile(
    r"\b(paneer|panir|roti|rotis|chapati|chapatis|phulka|dal|daal|pappu|rice|chawal|annam|eggs?|anda|ande|guddu|gudlu|"
    r"chicken|kodi|whey|protein shake|scoop|curd|dahi|perugu|yogh?urt|milk|doodh|paalu|oats|banana|kela|apple|idli|idly|"
    r"dosa|upma|poha|biryani|biriyani|samosa|soya|tofu|fish|machli|chepa|mutton|sprouts|bread|toast|peanut butter|almonds?|"
    r"badam|rajma|chana|chole)\b|पनीर|रोटी|दाल|चावल|अंडा|दही|दूध|పనీర్|పప్పు|అన్నం|గుడ్డు|పెరుగు|పాలు|చపాతీ",
    re.IGNORECASE,
)
_SET_PATTERN = re.compile(r"\d+\s*[x×*]\s*\d+")
_CLAUSE_SPLIT = re.compile(r",|;|\band also\b|\balso\b|\band\b|\baur\b|\bmariyu\b|\+|और|మరియు", re.IGNORECASE)
_EAT_PREFIX = re.compile(r"^\s*(i\s+)?(just\s+)?(ate|had|eaten|finished|khaya|khaaya|kha liya|tinna|tinnanu|tinnaanu)\s+", re.IGNORECASE)
_EATEN = re.compile(
    r"\b(ate|eaten|had|have had|finished|drank|drunk|khaya|khaaya|kha liya|khayi|piya|pi liya|tinna|tinnanu|tinnaanu|thinnanu|tagina|tagaanu|taagaanu)\b"
    r"|खाया|खा लिया|खाई|पिया|తిన్నా|తిన్నాను|తాగాను",
    re.IGNORECASE,
)
_QUANTITY = re.compile(
    r"^\s*\d+(?:\.\d+)?\s*(?:g|gm|gms|grams|ml|scoops?|cups?|bowls?|plates?|pieces?|pcs|slices?)?\s+\S|\d+(?:\.\d+)?\s*(?:g|gm|gms|grams|ml|scoops?)\b",
    re.IGNORECASE,
)
_NEGATED = re.compile(
    r"\b(can['’]?t|cannot|can not|couldn['’]?t|could not|unable|not able|won['’]?t|will not|don['’]?t|do not|didn['’]?t|did not|never|skip|skipping|skipped|avoid|allergic|"
    r"nahi|nahin|nai|ledu|leka|kaadu|kadu|raadu|vaddu|kudaradu)\b|नहीं|नही|లేదు|కాదు|రాదు|వద్దు",
    re.IGNORECASE,
)
# U reports sets with numbers ("3x8", "12 min") or a done-word; anything else is not a log.
_DID = re.compile(
    r"\b(did|done|finished|completed|logged|hit|crushed|smashed|knocked out|managed|kiya|kar liya|kar li|ho gaya|ho gya|chesa|chesanu|chesaanu|chesina|aipoyindi|ayyindi)\b"
    r"|किया|किए|कर लिया|हो गया|చేశా|చేశాను|అయిపోయింది",
    re.IGNORECASE,
)
_MEAL_TIME = re.compile(
    r"\b(breakfast|lunch|dinner|snack|post[- ]?workout|pre[- ]?workout|nashta|khana|bhojanam|tiffin)\b|नाश्ता|खाना|భోజనం|టిఫిన్",
    re.IGNORECASE,
)


# Soreness / readiness only when U says how they feel: live, "I can't do the treadmill walk today"
# came back with an invented "legs (DOMS)" check-in, which would have lowered every load.
_BODY_CUE = re.compile(
    r"\b(sore|soreness|pain|painful|hurts?|hurting|ache|aching|tight|stiff|injur\w*|strain\w*|pulled|twinge|doms|cramp\w*|"
    r"cooked|tired|exhausted|fresh|locked in|mid|energ\w*|dard|noppi|nopi|thak\w*|alasi\w*)\b|दर्द|थक|నొప్పి|అలసి",
    re.IGNORECASE,
)


def reports_sets(text: str) -> bool:
    has_digit = bool(re.search(r"\d", text))
    if _NEGATED.search(text) and not has_digit:
        return False  # "skip this exercise", "I can't do this one"
    return has_digit or bool(_DID.search(text))


def reports_meal(text: str) -> bool:
    for clause in _CLAUSE_SPLIT.split(text):
        c = clause.strip()
        if not c or _NEGATED.search(c):
            continue
        if _EATEN.search(c) or _MEAL_TIME.search(c) or (_QUANTITY.search(c) and _FOOD_WORDS.search(c)):
            return True
    return False


def intent_guards(result: dict[str, Any], text: str) -> None:
    """Deterministic checks on the model's actions.

    EDIT_LAST_SET is only honoured when U actually corrects something ("wait, 17.5kg",
    "make that 30s", "galat hai"). The model sometimes reads "last rep was rough" as an
    edit of the last log; then the edit is dropped and its RPE moves onto the new set.
    """
    acts = result.get("actions") or []
    # MODE only when U says where they train: "I don't have dumbbells" is a swap, not room mode.
    if not _LOCATION.search(text):
        acts = [a for a in acts if a.get("type") != "TOGGLE_LOCATION_MODE"]
    # Logs only for what U reports doing or eating. Live, "skip this exercise" came back with an
    # invented 3x10 set, and "allergic to paneer, what should I eat?" with an invented meal.
    if not reports_sets(text):
        acts = [a for a in acts if a.get("type") != "LOG_SET"]
    if not reports_meal(text):
        acts = [a for a in acts if a.get("type") != "LOG_FOOD"]
    if not _BODY_CUE.search(text):
        acts = [a for a in acts if a.get("type") != "SET_SORENESS"]
    result["actions"] = acts
    edits = [a for a in acts if a.get("type") == "EDIT_LAST_SET"]
    if not edits:
        return
    short_number_fix = len(text.split()) <= 4 and bool(re.search(r"\d", text))
    if _CORRECTION.search(text) or short_number_fix:
        return
    logs = [a for a in acts if a.get("type") == "LOG_SET"]
    for e in edits:
        if logs and e.get("rpe") and not logs[-1].get("rpe"):
            logs[-1]["rpe"] = e["rpe"]
    result["actions"] = [a for a in acts if a.get("type") != "EDIT_LAST_SET"]


_EAT_SUFFIX = re.compile(r"\s+(ate|had|khaya|khaaya|kha liya|khaya hai|tinna|tinnanu|tinnaanu|tinnanu bro)\s*$", re.IGNORECASE)


def food_backstop(result: dict[str, Any], text: str) -> None:
    """If U clearly mentions a meal ("also ate 200g paneer") but the model logged none, add it.
    Macros are left at 0 on purpose: the client's deterministic nutrition table computes them."""
    acts = result.get("actions") or []
    if any(a.get("type") == "LOG_FOOD" for a in acts) or "?" in text:
        return
    for clause in _CLAUSE_SPLIT.split(text):
        c = clause.strip()
        if not c or _SET_PATTERN.search(c) or not _FOOD_WORDS.search(c) or _NEGATED.search(c):
            continue
        if not (_EATEN.search(c) or _QUANTITY.search(c)):  # "is dal good?", "allergic to paneer"
            continue
        item = _EAT_SUFFIX.sub("", _EAT_PREFIX.sub("", c)).strip(" .!")[:80]
        grams = re.search(r"(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams|ml)\b", item, re.IGNORECASE)
        food: dict[str, Any] = {"type": "LOG_FOOD", "item": item, "estimatedProteinG": 0, "estimatedCalories": 0}
        if grams:
            food["grams"] = float(grams.group(1))
        acts.append(food)
    result["actions"] = acts


_TTS_STRIP = re.compile(r"[\U0001F000-\U0001FAFF☀-➿️‍*_#`~|<>\[\]{}]")


# Live: a plan intro came back as "L says focus on heavy compounds. L says finish with cardio."
# (the model quoted its own "as L says" instruction). Strip that echo from coach-facing text.
_L_ECHO = re.compile(r"(^|[.!?।]\s+)(?:as\s+)?L\s+(?:says|asks)[:,]?\s+(\S)", re.IGNORECASE)


def strip_prompt_echo(text: str) -> str:
    return _L_ECHO.sub(lambda m: m.group(1) + m.group(2).upper(), text or "")


def clean_for_tts(text: str) -> str:
    """Bulbul reads emoji/markdown literally; keep words, numbers and punctuation only."""
    t = _TTS_STRIP.sub("", text).replace("—", ", ").replace("–", ", ")
    return " ".join(t.split())[:500]


# ---------------------------------------------------------------------------
# LLM turns
# ---------------------------------------------------------------------------
# Measured live (Dec 2026): SYSTEM_PROMPT plus the chat template is 531 prompt tokens on Sarvam's
# tokenizer (534 with a 1-word user turn; 512 of them served from the prefix cache).
SYSTEM_PROMPT_TOKENS = 535
MAX_OUTPUT_TOKENS = 350


def estimate_tokens(text: str) -> int:
    """Conservative estimate (calibrated on live usage): ~3 chars/token for Latin JSON, ~1.4 for Indic script."""
    ascii_chars = sum(1 for ch in text if ord(ch) < 128)
    return math.ceil(ascii_chars / 3.0 + (len(text) - ascii_chars) / 1.4)


def output_budget(user_msg: str) -> int:
    """max_tokens so prompt + completion stays within the strict 1,000-token turn budget."""
    room = TURN_TOKEN_BUDGET - SYSTEM_PROMPT_TOKENS - estimate_tokens(user_msg) - 10
    return max(200, min(MAX_OUTPUT_TOKENS, room))


async def llm_turn(text: str, summary: StateSummary, steps: list[Step]) -> dict[str, Any]:
    user_msg = prompts.build_user_message(summary.compact(), text)
    raw, step, finish = await client.chat(prompts.SYSTEM_PROMPT, user_msg, max_tokens=output_budget(user_msg))
    steps.append(step)
    if step.tokens > TURN_TOKEN_BUDGET:
        log.warning("turn used %d tokens (budget %d)", step.tokens, TURN_TOKEN_BUDGET)
    obj = parse_llm_json(raw)
    if obj is None:
        log.warning("%s returned unparseable output (finish=%s): %r", MODEL_CHAT, finish, raw[:160])
        raise SarvamError("BAD_JSON", "Sarvam-105B returned an unreadable reply.", 502, MODEL_CHAT)
    return normalize_response(obj)


# Token Factory vision: (model, reasoning_effort, max_tokens). Verified live: without
# reasoning_effort="none" qwen38-27b spends the whole budget thinking and returns nothing.
VISION_CHAIN = ((MODEL_VISION, "none", 450), (MODEL_VISION_FALLBACK, "low", 900))

_DATA_URI = re.compile(r"^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$")


async def vision_turn(text: str, image: str, summary: StateSummary, steps: list[Step]) -> dict[str, Any]:
    if len(image) > MAX_IMAGE_CHARS:
        raise HTTPException(status_code=413, detail="Image too large — compress to <=512px JPEG first.")
    if not _DATA_URI.match(image):
        raise HTTPException(status_code=400, detail="imageBase64 must be an inline data:image/...;base64 URI.")
    user_text = prompts.build_user_message(summary.compact(), text or prompts.DEFAULT_PHOTO_TEXT) + "\n" + prompts.VISION_HINT
    content = [{"type": "text", "text": user_text}, {"type": "image_url", "image_url": {"url": image}}]
    last: SarvamError | None = None
    for model, effort, max_tokens in VISION_CHAIN:
        try:
            raw, step, finish = await client.chat(
                prompts.SYSTEM_PROMPT, content, model=model, max_tokens=max_tokens, temperature=0.3,
                json_mode=True, reasoning_effort=effort, timeout=40,
            )
            steps.append(step)
            obj = parse_llm_json(raw)
            if obj is not None:
                return normalize_response(obj)
            log.warning("%s returned unparseable output (finish=%s): %r", model, finish, raw[:160])
            last = SarvamError("BAD_JSON", f"{model} returned an unreadable reply.", 502, model)
        except SarvamError as exc:
            if exc.code in ("NO_API_KEY", "AUTH", "QUOTA"):
                raise
            log.warning("vision model %s failed: %s", model, exc.code)
            last = exc
    raise last or SarvamError("VISION_FAILED", "Vision models unavailable.", 502)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/api/health")
async def api_health() -> dict[str, Any]:
    return {
        "ok": True,
        "keyConfigured": client.configured,
        "version": (os.getenv("VERCEL_GIT_COMMIT_SHA") or "local")[:7],
        "models": {
            "router": MODEL_PRISM,
            "chat": MODEL_CHAT,
            "translate": MODEL_TRANSLATE,
            "stt": MODEL_STT,
            "tts": MODEL_TTS,
            "vision": [MODEL_VISION, MODEL_VISION_FALLBACK],
        },
        "budget": {"maxTokensPerTurn": TURN_TOKEN_BUDGET, "maxOutputTokens": MAX_OUTPUT_TOKENS},
    }


@app.post("/api/action")
async def api_action(req: ActionRequest, request: Request) -> dict[str, Any]:
    limiter.check(request, "action")
    client.require()
    t0 = time.perf_counter()
    steps: list[Step] = []
    summary = req.stateSummary
    text = req.text
    fast = False
    notice: str | None = None
    result: dict[str, Any] | None = None

    if req.imageBase64:
        result = await vision_turn(text, req.imageBase64, summary, steps)
    else:
        if not text:
            raise HTTPException(status_code=400, detail="text is required")
        try:
            choice, prob, step = await client.route(text)
            steps.append(step)
            threshold = 0.78 if is_indic(text, summary.lang) else 0.85
            if choice != "FULL_AI" and prob >= threshold and fast_cue_ok(choice, text):
                result = fast_response(choice, text, summary)
                fast = result is not None
        except SarvamError as exc:
            if exc.code in ("NO_API_KEY", "AUTH", "QUOTA"):
                raise
            log.warning("Prism router unavailable (%s); falling through to %s", exc.code, MODEL_CHAT)
        if result is None:
            result = await llm_turn(text, summary, steps)
            result["coachReply"] = strip_prompt_echo(result.get("coachReply", ""))
            intent_guards(result, text)
            food_backstop(result, text)

    if not fast:
        await enforce_language(result, summary.lang, steps)

    audio_b64: str | None = None
    audio_mime: str | None = None
    if req.audioEnabled and result.get("coachReply"):
        try:
            audio_b64, audio_mime, step = await client.tts(clean_for_tts(result["coachReply"]), summary.lang)
            steps.append(step)
        except SarvamError as exc:
            notice = f"Voice reply unavailable ({exc.code})."
    return {**result, "audioBase64": audio_b64, "audioMime": audio_mime, "telemetry": telemetry(steps, t0, fast), "notice": notice}


@app.post("/api/generate-plan")
async def api_generate_plan(req: PlanRequest, request: Request) -> dict[str, Any]:
    limiter.check(request, "plan", per_min=10)
    client.require()
    t0 = time.perf_counter()
    free = set(req.profile.freeDays)
    if len(free) >= 7:
        raise HTTPException(status_code=400, detail="At least one training day is required.")
    catalog_ids = {c.id for c in req.catalog}
    catalog_lines = [f"{c.id}:{c.muscle}:{c.pattern}:{c.metric}" for c in req.catalog]
    message = prompts.build_plan_message(req.profile.model_dump(), req.exercisesPerSession, catalog_lines)
    training_days = 7 - len(free)
    # Not part of the per-turn budget (one call per setup); sized so a full week never truncates.
    max_tokens = min(3000, 400 + training_days * req.exercisesPerSession * 60)
    raw, step, finish = await client.chat(prompts.PLAN_SYSTEM_PROMPT, message, max_tokens=max_tokens, temperature=0.4, timeout=60)
    obj = parse_llm_json(raw)
    if obj is None:
        log.warning("plan: unparseable output (finish=%s): %r", finish, raw[:160])
        raise SarvamError("BAD_JSON", "Sarvam-105B returned an unreadable plan.", 502, MODEL_CHAT)
    plan = normalize_plan(obj, catalog_ids, free, req.exercisesPerSession)
    plan["coachIntro"] = strip_prompt_echo(plan.get("coachIntro", ""))
    if not script_ok(plan["coachIntro"], req.profile.language):
        plan["coachIntro"] = ""  # the client shows its own localized "plan ready" line instead
    if not plan["days"]:
        raise SarvamError("EMPTY_PLAN", "Sarvam-105B returned no usable training days.", 502, MODEL_CHAT)
    return {"plan": plan, "telemetry": telemetry([step], t0, False)}


SEP = " ||| "


async def _translate_card(card: CardIn, target: str, sem: asyncio.Semaphore, steps: list[Step]) -> dict[str, Any] | None:
    fields = [card.displayName, card.starterAdvice, card.cues.setup, card.cues.move, card.cues.avoid]
    fields = [" ".join(f.split()) for f in fields]
    joined = SEP.join(fields)
    if len(joined) <= 1000:
        try:
            async with sem:
                out, step = await client.translate(joined, target)
            steps.append(step)
            pieces = [p.strip() for p in out.split("|||")]
            if len(pieces) == len(fields) and all(pieces[i] or not fields[i] for i in range(len(fields))):
                return _copy(pieces)
            log.info("mayura changed the separator for %s; translating fields one by one", card.key)
        except SarvamError as exc:
            if exc.code in ("NO_API_KEY", "AUTH", "QUOTA"):
                raise
            log.warning("mayura batch failed for %s: %s", card.key, exc.code)

    async def one(text: str) -> str | None:
        if not text:
            return ""
        try:
            async with sem:
                out, step = await client.translate(text[:1000], target)
            steps.append(step)
            return out.strip()
        except SarvamError:
            return None

    results = await asyncio.gather(*(one(f) for f in fields))
    if all(r is None for r in results if r != ""):
        return None
    return _copy([r if r is not None else f for r, f in zip(results, fields)])


def _copy(p: list[str]) -> dict[str, Any]:
    return {"displayName": p[0], "starterAdvice": p[1], "cues": {"setup": p[2], "move": p[3], "avoid": p[4]}}


@app.post("/api/translate-card")
async def api_translate_card(req: TranslateRequest, request: Request) -> dict[str, Any]:
    limiter.check(request, "translate", per_min=40)
    client.require()
    t0 = time.perf_counter()
    steps: list[Step] = []
    sem = asyncio.Semaphore(4)
    results = await asyncio.gather(*(_translate_card(c, req.targetLang, sem, steps) for c in req.cards))
    translations = [{"key": c.key, "copy": r} for c, r in zip(req.cards, results) if r]
    failed = [c.key for c, r in zip(req.cards, results) if not r]
    tl = telemetry(steps, t0, False)
    tl["steps"] = [{"model": MODEL_TRANSLATE, "ms": tl["latencyMs"], "tokens": 0, "calls": len(steps)}] if steps else []
    tl["modelsUsed"] = [MODEL_TRANSLATE] if steps else []
    return {"translations": translations, "failed": failed, "telemetry": tl}


@app.post("/api/transcribe")
async def api_transcribe(request: Request, file: UploadFile = File(...), lang: str = Form("en-IN")) -> dict[str, Any]:
    limiter.check(request, "transcribe", per_min=20)
    client.require()
    t0 = time.perf_counter()
    data = await file.read(MAX_AUDIO_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="Empty audio upload.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio too long — keep clips under 30 seconds.")
    content_type = (file.content_type or "audio/webm").split(";")[0].strip() or "audio/webm"
    # en-IN UI: auto-detect, because Indian English speakers often code-mix.
    language_code = lang if lang in ("hi-IN", "te-IN") else "unknown"
    transcript, detected, step = await client.transcribe(data, file.filename or "speech.webm", content_type, language_code)
    return {"transcript": transcript, "languageCode": detected, "telemetry": telemetry([step], t0, False)}


# Optional single-service deploy (Docker/Render): serve the built SPA from the same origin.
# On Vercel the "frontend" service serves the SPA, so the mount is skipped there.
_dist = Path(os.getenv("FRONTEND_DIST", str(BASE_DIR.parent / "frontend" / "dist")))
if not os.getenv("VERCEL") and _dist.is_dir() and (_dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="spa")
