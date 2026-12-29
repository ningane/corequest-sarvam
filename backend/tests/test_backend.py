"""Offline tests: every Sarvam call is faked, so these run without a key or network."""

from __future__ import annotations

import json
import sys
from collections import defaultdict, deque
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main  # noqa: E402
import prompts  # noqa: E402
from sarvam_client import SarvamError, Step  # noqa: E402
from schemas import normalize_action, normalize_response, parse_llm_json  # noqa: E402

SUMMARY = {
    "lang": "en-IN",
    "persona": "gen_z",
    "goals": ["lose_fat", "get_stronger"],
    "exp": "returning",
    "mins": 45,
    "mode": "gym",
    "readiness": "mid",
    "freeDays": [3, 5, 0],
    "focus": ["glutes", "back"],
    "activeEx": {"name": "Incline Dumbbell Press", "muscle": "chest", "sets": 3, "val": 10, "metric": "reps", "kg": 17.5},
}


class Calls:
    def __init__(self) -> None:
        self.chat = 0
        self.route = 0
        self.tts = 0


@pytest.fixture()
def api(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    ns = SimpleNamespace(
        calls=Calls(),
        route_result=("FULL_AI", 0.99),
        chat_result=json.dumps({"coachReply": "ok", "bossTaunt": "", "actions": [{"type": "ASK_COACH"}], "spawnWidget": {"type": "NONE", "data": {}}}),
        chat_error={},
        tts_error=None,
        translate_fn=lambda text, target: text.upper(),
        last_chat={},
        last_tts={},
        last_stt={},
    )
    monkeypatch.setattr(main.client, "api_key", "test-key")
    monkeypatch.setattr(main.limiter, "hits", defaultdict(deque))

    async def route(text: str):
        ns.calls.route += 1
        return ns.route_result[0], ns.route_result[1], Step("sarvam-prism", 41, 160)

    async def chat(system: str, user: Any, **kw: Any):
        ns.calls.chat += 1
        model = kw.get("model", "sarvam-105b-conversations")
        ns.last_chat = {"system": system, "user": user, "model": model, **kw}
        if model in ns.chat_error:
            raise ns.chat_error[model]
        return ns.chat_result, Step(model, 420, 610, 300), "stop"

    async def tts(text: str, lang: str):
        ns.calls.tts += 1
        if ns.tts_error:
            raise ns.tts_error
        ns.last_tts = {"text": text, "lang": lang}
        return "QUJD", "audio/mpeg", Step("bulbul:v4-flash", 300)

    async def translate(text: str, target: str):
        return ns.translate_fn(text, target), Step("mayura:v1", 200)

    async def transcribe(audio: bytes, filename: str, content_type: str, language_code: str):
        ns.last_stt = {"filename": filename, "content_type": content_type, "language_code": language_code, "size": len(audio)}
        return "3x8 incline db 20kg", "en-IN", Step("saaras:v4", 650)

    monkeypatch.setattr(main.client, "route", route)
    monkeypatch.setattr(main.client, "chat", chat)
    monkeypatch.setattr(main.client, "tts", tts)
    monkeypatch.setattr(main.client, "translate", translate)
    monkeypatch.setattr(main.client, "transcribe", transcribe)
    ns.client = TestClient(main.app)
    return ns


def post_action(api, text: str, **extra: Any):
    body = {"text": text, "stateSummary": {**SUMMARY, **extra.pop("summary", {})}, "audioEnabled": extra.pop("audio", False), **extra}
    return api.client.post("/api/action", json=body)


def test_health_reports_key_without_leaking_it(api):
    r = api.client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["keyConfigured"] is True
    assert "test-key" not in r.text


def test_missing_key_returns_clean_503(api, monkeypatch):
    monkeypatch.setattr(main.client, "api_key", None)
    r = post_action(api, "3x8 bench 40kg")
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "NO_API_KEY"


def test_plate_math_fast_path_uses_zero_llm_tokens(api):
    api.route_result = ("PLATE_MATH", 0.97)
    r = post_action(api, "how do I load 65kg?")
    data = r.json()
    assert r.status_code == 200
    assert data["spawnWidget"] == {"type": "PLATE_MATH", "data": {"targetKg": 65.0, "barKg": 20}}
    assert data["telemetry"]["fastPathUsed"] is True
    assert data["telemetry"]["modelsUsed"] == ["sarvam-prism"]
    assert data["telemetry"]["llmTokens"] == 0
    assert api.calls.chat == 0


def test_fast_path_undo_and_setup(api):
    api.route_result = ("UNDO", 0.95)
    assert post_action(api, "undo that").json()["actions"] == [{"type": "UNDO"}]
    api.route_result = ("OPEN_SETUP", 0.92)
    assert post_action(api, "I'm a beginner, build my plan").json()["spawnWidget"]["type"] == "BEGINNER_SETUP"
    assert api.calls.chat == 0


def test_indic_threshold_is_lower(api):
    api.route_result = ("UNDO", 0.80)
    te = post_action(api, "last entry undo cheyyi", summary={"lang": "te-IN"}).json()
    assert te["telemetry"]["fastPathUsed"] is True
    en = post_action(api, "please undo the last thing").json()
    assert en["telemetry"]["fastPathUsed"] is False
    assert api.calls.chat == 1


def test_llm_path_sends_static_system_prompt_and_compact_state(api):
    api.chat_result = "```json\n" + json.dumps(
        {
            "coachReply": "Bench taken? Say less.",
            "bossTaunt": "Cables won't save you!",
            "actions": [
                {"type": "set_soreness", "readiness": "mid", "soreMuscles": ["shoulders"]},
                {"type": "SWAP_ACTIVE_EXERCISE", "exercise": {"englishName": "Low-to-High Cable Fly", "category": "hypertrophy",
                 "muscleGroup": "chest", "metric": "reps", "targetSets": "3", "targetValue": 12, "targetWeightKg": 10,
                 "starterAdvice": "Pin 2-3.", "cues": {"setup": "a", "move": "b", "avoid": "c"}}},
                {"type": "HACK_THE_PLANET"},
            ],
            "spawnWidget": {"type": "NONE", "data": {}},
        }
    ) + "\n```"
    r = post_action(api, "bench is taken, shoulder feels tight")
    data = r.json()
    assert r.status_code == 200
    assert [a["type"] for a in data["actions"]] == ["SET_SORENESS", "SWAP_ACTIVE_EXERCISE"]
    assert data["actions"][1]["exercise"]["targetSets"] == 3
    assert api.last_chat["system"] == prompts.SYSTEM_PROMPT
    assert api.last_chat["max_tokens"] == 350
    assert api.last_chat["user"].startswith("S={")
    assert "\nU=bench is taken" in api.last_chat["user"]
    assert data["telemetry"]["modelsUsed"] == ["sarvam-prism", "sarvam-105b-conversations"]
    assert data["telemetry"]["totalTokens"] == 160 + 610


def test_prism_failure_falls_through_to_llm(api, monkeypatch):
    async def broken(text: str):
        raise SarvamError("TIMEOUT", "prism timed out", 504, "sarvam-prism")

    monkeypatch.setattr(main.client, "route", broken)
    r = post_action(api, "what does RPE 8 mean?")
    assert r.status_code == 200
    assert r.json()["telemetry"]["modelsUsed"] == ["sarvam-105b-conversations"]


def test_unreadable_llm_output_is_a_clean_error(api):
    api.chat_result = "Sure! Let me think about that."
    r = post_action(api, "3x8 bench 40kg")
    assert r.status_code == 502
    assert r.json()["error"]["code"] == "BAD_JSON"


def test_tts_only_when_audio_enabled_and_never_en_us(api):
    r = post_action(api, "tip?", audio=True, summary={"lang": "te-IN"})
    data = r.json()
    assert data["audioBase64"] == "QUJD"
    assert data["audioMime"] == "audio/mpeg"
    assert api.last_tts["lang"] == "te-IN"
    assert "bulbul:v4-flash" in data["telemetry"]["modelsUsed"]
    post_action(api, "tip?", audio=False)
    assert api.calls.tts == 1


def test_tts_failure_degrades_to_notice(api):
    api.tts_error = SarvamError("UPSTREAM", "down", 502, "bulbul:v4-flash")
    data = post_action(api, "tip?", audio=True).json()
    assert data["audioBase64"] is None
    assert "Voice reply unavailable" in data["notice"]


def test_vision_falls_back_to_glm(api):
    api.chat_error = {"qwen38-27b": SarvamError("UPSTREAM", "busy", 502, "qwen38-27b")}
    api.chat_result = json.dumps({"coachReply": "Thali logged!", "actions": [{"type": "LOG_FOOD", "item": "dal rice", "estimatedProteinG": 18, "estimatedCalories": 520}]})
    img = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
    r = api.client.post("/api/action", json={"text": "", "imageBase64": img, "stateSummary": SUMMARY})
    data = r.json()
    assert r.status_code == 200
    assert data["actions"][0]["type"] == "LOG_FOOD"
    assert api.last_chat["model"] == "glm5.3-flash"
    assert api.last_chat["reasoning_off"] is True
    assert api.last_chat["user"][1]["image_url"]["url"] == img


def test_vision_rejects_remote_urls(api):
    r = api.client.post("/api/action", json={"text": "", "imageBase64": "https://example.com/a.jpg", "stateSummary": SUMMARY})
    assert r.status_code == 400


def test_translate_card_batches_and_falls_back(api):
    card = {"key": "k1", "displayName": "Plank", "starterAdvice": "Hold 30s.", "cues": {"setup": "a", "move": "b", "avoid": "c"}}
    r = api.client.post("/api/translate-card", json={"targetLang": "hi-IN", "cards": [card]})
    data = r.json()
    assert r.status_code == 200
    assert data["translations"][0]["copy"]["displayName"] == "PLANK"
    assert data["translations"][0]["copy"]["cues"]["avoid"] == "C"
    # separator mangled -> per-field fallback still returns 5 fields
    api.translate_fn = lambda text, target: text.replace("|||", "|") + "!"
    data = api.client.post("/api/translate-card", json={"targetLang": "te-IN", "cards": [card]}).json()
    assert data["translations"][0]["copy"]["starterAdvice"] == "Hold 30s.!"
    assert api.client.post("/api/translate-card", json={"targetLang": "en-US", "cards": [card]}).status_code == 422


def test_transcribe_uses_codemix_language_mapping(api):
    files = {"file": ("speech.webm", b"\x1aE\xdf\xa3fake", "audio/webm;codecs=opus")}
    r = api.client.post("/api/transcribe", files=files, data={"lang": "en-IN"})
    assert r.status_code == 200
    assert r.json()["transcript"] == "3x8 incline db 20kg"
    assert api.last_stt["language_code"] == "unknown"
    assert api.last_stt["content_type"] == "audio/webm"
    api.client.post("/api/transcribe", files=files, data={"lang": "te-IN"})
    assert api.last_stt["language_code"] == "te-IN"


def test_generate_plan_is_validated_against_catalog_and_free_days(api):
    api.chat_result = json.dumps(
        {
            "title": "Recomp Split",
            "coachIntro": "Let's go.",
            "days": [
                {"day": 1, "title": "Upper", "exercises": [{"id": "push_up", "sets": 3, "value": 10, "kg": None}, {"id": "made_up", "sets": 3, "value": 10}]},
                {"day": 0, "title": "Rest?!", "exercises": [{"id": "plank", "sets": 3, "value": 30}]},
            ],
        }
    )
    body = {
        "profile": {"language": "en-IN", "goals": ["build_muscle"], "freeDays": [0, 3, 6], "sessionMinutes": 45},
        "catalog": [{"id": "push_up", "muscle": "chest", "pattern": "push_h"}, {"id": "plank", "muscle": "core", "pattern": "hold", "metric": "seconds"}, {"id": "glute_bridge", "muscle": "glutes"}],
        "exercisesPerSession": 4,
    }
    r = api.client.post("/api/generate-plan", json=body)
    data = r.json()
    assert r.status_code == 200
    assert [d["day"] for d in data["plan"]["days"]] == [1]  # Sunday is a free day
    assert [e["id"] for e in data["plan"]["days"][0]["exercises"]] == ["push_up"]


def test_plate_target_extraction():
    assert main.extract_plate_target("how do I load 65kg?") == (65.0, 20)
    assert main.extract_plate_target("how do I load 35kg on the bar?") == (35.0, 20)
    assert main.extract_plate_target("load 100 on a 15kg bar") == (100.0, 15)
    assert main.extract_plate_target("65 kilo plates batao") == (65.0, 20)
    assert main.extract_plate_target("how do I load the bar") == (None, 20)


def test_normalizers_coerce_and_drop():
    assert normalize_action({"type": "log_set", "exercise": "Squat", "sets": "3", "value": "8 reps", "weightKg": "60kg"}) == {
        "type": "LOG_SET", "exercise": "Squat", "sets": 3, "value": 8.0, "weightKg": 60.0,
    }
    assert normalize_action({"type": "LOG_FOOD"}) is None
    assert normalize_action({"type": "UPDATE_SCHEDULE_AND_FOCUS", "freeDays": [3, "6", 9]}) == {"type": "UPDATE_SCHEDULE_AND_FOCUS", "freeDays": [3, 6]}
    resp = normalize_response({"coachReply": "x" * 900, "actions": {"type": "UNDO"}, "spawnWidget": "plate_math"})
    assert len(resp["coachReply"]) == 400
    assert resp["actions"] == [{"type": "UNDO"}]
    assert resp["spawnWidget"] == {"type": "PLATE_MATH", "data": {}}


def test_truncated_llm_json_drops_the_partial_action():
    raw = '{"coachReply":"Logged!","actions":[{"type":"LOG_SET","exercise":"Squat","sets":3,"value":5},{"type":"LOG_FOOD","item":"pan'
    obj = parse_llm_json(raw)
    assert obj == {"coachReply": "Logged!", "actions": [{"type": "LOG_SET", "exercise": "Squat", "sets": 3, "value": 5}]}


def test_system_prompt_is_static():
    assert isinstance(prompts.SYSTEM_PROMPT, str)
    assert "{" in prompts.SYSTEM_PROMPT  # schema braces are literal, not format fields
    assert len(prompts.SYSTEM_PROMPT) < 2200
    for banned in ("today", "date", "time"):
        assert f"{{{banned}}}" not in prompts.SYSTEM_PROMPT


def test_placeholder_key_counts_as_missing():
    from sarvam_client import SarvamClient

    assert SarvamClient("your_sarvam_api_key_here").configured is False
    assert SarvamClient(' "sk_test_123" ').api_key == "sk_test_123"
    assert SarvamClient(None).configured is False
