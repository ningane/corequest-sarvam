"""Live 60-second smoke test for a running CoreQuest backend (uses your SARVAM_API_KEY via the server).

Usage (Windows cmd, from the repo root, with the backend running):
    backend\\.venv\\Scripts\\python backend\\smoke_test.py
    backend\\.venv\\Scripts\\python backend\\smoke_test.py http://127.0.0.1:8000

Exercises all six Sarvam products: Prism, Sarvam-105B Conversations, Mayura,
Bulbul v4 Flash, Saaras v4 (fed with Bulbul's own audio) and Token Factory
vision. Stdlib only. Exit code 1 if any check fails.
"""

from __future__ import annotations

import base64
import json
import struct
import sys
import time
import urllib.error
import urllib.request
import uuid
import zlib
from typing import Any

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
SUMMARY: dict[str, Any] = {
    "lang": "en-IN",
    "persona": "gen_z",
    "goals": ["lose_fat", "get_stronger"],
    "exp": "returning",
    "mins": 45,
    "mode": "gym",
    "readiness": "mid",
    "freeDays": [0, 3, 6],
    "focus": ["glutes", "back"],
    "activeEx": {"name": "Incline Dumbbell Press", "muscle": "chest", "sets": 3, "val": 10, "metric": "reps", "kg": 17.5},
    "lastSet": {"id": "set_1", "ex": "Dumbbell Romanian Deadlift", "kg": 15, "val": 8, "sets": 3},
}
results: list[tuple[str, bool, str]] = []


def _request(method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None, timeout: float = 90) -> tuple[int, Any]:
    req = urllib.request.Request(BASE + path, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, raw
    except urllib.error.URLError as e:
        return 0, str(e.reason)


def post_json(path: str, payload: dict[str, Any]) -> tuple[int, Any]:
    return _request("POST", path, json.dumps(payload).encode("utf-8"), {"Content-Type": "application/json"})


def post_file(path: str, field: str, filename: str, content: bytes, content_type: str, form: dict[str, str]) -> tuple[int, Any]:
    boundary = uuid.uuid4().hex
    parts: list[bytes] = []
    for k, v in form.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{filename}"\r\nContent-Type: {content_type}\r\n\r\n'.encode()
        + content
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    return _request("POST", path, b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={boundary}"})


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
    return ok


def tele(data: Any) -> str:
    t = (data or {}).get("telemetry") or {}
    steps = " -> ".join(f"{s.get('model')} {s.get('ms')}ms" for s in t.get("steps", []))
    return f"{steps} | total {t.get('totalTokens')} tok (LLM {t.get('llmTokens')}, cached {t.get('cachedTokens')})"


def has_script(text: str, lo: int, hi: int) -> bool:
    return any(lo <= ord(ch) <= hi for ch in text or "")


def tiny_png(w: int = 96, h: int = 64) -> bytes:
    """A small synthetic image (pure stdlib) to exercise the vision pipeline."""
    rows = []
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            bar = 20 <= y <= 44 and (8 <= x <= 20 or 76 <= x <= 88)
            handle = 29 <= y <= 35 and 20 < x < 76
            c = (40, 40, 48) if (bar or handle) else (230, 230, 235)
            row += bytes(c)
        rows.append(bytes(row))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")


def main() -> int:
    t0 = time.perf_counter()
    print(f"CoreQuest smoke test against {BASE}\n")

    status, data = _request("GET", "/api/health")
    if not check("backend reachable + key configured", status == 200 and bool(data.get("keyConfigured")), str(data)[:160]):
        print("\nStart the backend and set SARVAM_API_KEY in backend\\.env first.")
        return 1

    # 1) Sarvam Prism 0-LLM-token fast path
    status, data = post_json("/api/action", {"text": "how do I load 65kg?", "stateSummary": SUMMARY, "audioEnabled": False})
    widget = (data or {}).get("spawnWidget", {}) if status == 200 else {}
    check(
        "Prism fast path -> PLATE_MATH (0 LLM tokens)",
        status == 200 and widget.get("type") == "PLATE_MATH" and data["telemetry"]["llmTokens"] == 0,
        tele(data) if status == 200 else str(data)[:200],
    )

    # 2) Sarvam-105B Conversations multi-action turn under the 1,000-token budget
    status, data = post_json("/api/action", {"text": "Did 3x8 incline db 20kg, last rep was rough, also ate 200g paneer", "stateSummary": SUMMARY, "audioEnabled": False})
    types = [a.get("type") for a in (data or {}).get("actions", [])] if status == 200 else []
    llm = (data or {}).get("telemetry", {}).get("llmTokens", 0) if status == 200 else 0
    check("105B multi-action: LOG_SET + LOG_FOOD", status == 200 and "LOG_SET" in types and "LOG_FOOD" in types, f"{types} | {tele(data) if status == 200 else str(data)[:200]}")
    check("105B turn <= 1,000 tokens", status == 200 and 0 < llm <= 1000, f"{llm} tokens")

    # 3) Telugu (te-IN) Tenglish gym chaos -> swap + Telugu-script coach reply
    te = {**SUMMARY, "lang": "te-IN"}
    status, data = post_json("/api/action", {"text": "bench khali ledu bro, cables matrame unnay, shoulder tight ga undi", "stateSummary": te, "audioEnabled": False})
    types = [a.get("type") for a in (data or {}).get("actions", [])] if status == 200 else []
    reply = (data or {}).get("coachReply", "") if status == 200 else ""
    check("Tenglish chaos -> SWAP_ACTIVE_EXERCISE", status == 200 and "SWAP_ACTIVE_EXERCISE" in types, f"{types}")
    check("te-IN coach reply in Telugu script", has_script(reply, 0x0C00, 0x0C7F), reply[:120])

    # 4) Hindi (hi-IN) -> Devanagari coach reply
    hi = {**SUMMARY, "lang": "hi-IN"}
    status, data = post_json("/api/action", {"text": "bench busy hai, sirf cables free hain", "stateSummary": hi, "audioEnabled": False})
    reply = (data or {}).get("coachReply", "") if status == 200 else ""
    check("hi-IN coach reply in Devanagari", status == 200 and has_script(reply, 0x0900, 0x097F), reply[:120])

    # 5) Mayura code-mixed card translation
    card = {
        "key": "smoke#1",
        "displayName": "Incline Dumbbell Press",
        "starterAdvice": "Start 5-7.5 kg per hand. If rep 10 feels easy, bump up next set.",
        "cues": {"setup": "Bench at 30 degrees, feet planted.", "move": "Slow lower to the upper chest.", "avoid": "Flared elbows."},
    }
    status, data = post_json("/api/translate-card", {"targetLang": "hi-IN", "cards": [card]})
    copy = ((data or {}).get("translations") or [{}])[0].get("copy", {}) if status == 200 else {}
    check("Mayura hi-IN card translation", bool(copy) and has_script(json.dumps(copy, ensure_ascii=False), 0x0900, 0x097F), json.dumps(copy, ensure_ascii=False)[:140])

    # 6) Bulbul v4 Flash TTS (te-IN, shubh_enhi_ads)
    status, data = post_json("/api/action", {"text": "What does RPE 8 mean?", "stateSummary": te, "audioEnabled": True})
    audio_b64 = (data or {}).get("audioBase64") if status == 200 else None
    check("Bulbul v4 Flash voice reply", bool(audio_b64), f"{len(audio_b64 or '')} b64 chars | {tele(data) if status == 200 else str(data)[:160]}")

    # 7) Saaras v4 speech-to-text (round trip on Bulbul's own audio)
    if audio_b64:
        status, data = post_file("/api/transcribe", "file", "speech.mp3", base64.b64decode(audio_b64), "audio/mpeg", {"lang": "te-IN"})
        check("Saaras v4 codemix transcription", status == 200 and bool((data or {}).get("transcript")), str((data or {}).get("transcript", data))[:140])
    else:
        check("Saaras v4 codemix transcription", False, "skipped: no audio from Bulbul")

    # 8) Token Factory vision (qwen38-27b, fallback glm5.3-flash)
    img = "data:image/png;base64," + base64.b64encode(tiny_png()).decode()
    status, data = post_json("/api/action", {"text": "Which free equipment is this? Swap my exercise.", "imageBase64": img, "stateSummary": SUMMARY, "audioEnabled": False})
    check("Token Factory vision turn", status == 200 and isinstance((data or {}).get("actions"), list), tele(data) if status == 200 else str(data)[:200])

    # 9) 30-second setup -> weekly split
    plan_body = {
        "profile": {"language": "en-IN", "goals": ["lose_fat", "get_stronger"], "priorityMuscles": ["glutes"], "experience": "beginner", "gear": "full_gym", "sessionMinutes": 25, "constraints": ["short_time"], "freeDays": [0, 2, 4, 6]},
        "catalog": [
            {"id": "barbell_back_squat", "muscle": "legs", "pattern": "squat", "metric": "reps"},
            {"id": "hip_thrust", "muscle": "glutes", "pattern": "glute", "metric": "reps"},
            {"id": "barbell_bench_press", "muscle": "chest", "pattern": "push_h", "metric": "reps"},
            {"id": "lat_pulldown", "muscle": "back", "pattern": "pull_v", "metric": "reps"},
            {"id": "db_romanian_deadlift", "muscle": "glutes", "pattern": "hinge", "metric": "reps"},
            {"id": "incline_treadmill_walk", "muscle": "cardio", "pattern": "cardio", "metric": "minutes"},
        ],
        "exercisesPerSession": 3,
    }
    status, data = post_json("/api/generate-plan", plan_body)
    days = ((data or {}).get("plan") or {}).get("days", []) if status == 200 else []
    check("105B weekly split generation", status == 200 and len(days) >= 1, f"{len(days)} days | {tele(data) if status == 200 else str(data)[:200]}")

    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n{passed}/{len(results)} checks passed in {time.perf_counter() - t0:.1f}s")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
