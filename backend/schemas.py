"""Request models + defensive parsing/normalization of LLM output.

The LLM never touches game state directly: whatever it returns is parsed
(code fences stripped, truncated JSON repaired), validated against the action
registry and coerced to safe defaults, so the frontend always receives a
well-formed response.
"""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

LANGS = {"en-IN", "hi-IN", "te-IN"}
PERSONAS = {"gen_z", "anime_sensei", "science_bro"}

ACTION_TYPES = {
    "LOG_SET",
    "EDIT_LAST_SET",
    "LOG_FOOD",
    "SWAP_ACTIVE_EXERCISE",
    "ADD_CUSTOM_EXERCISE",
    "ACTIVATE_ZERO_ENERGY",
    "TOGGLE_LOCATION_MODE",
    "SET_SORENESS",
    "UPDATE_SCHEDULE_AND_FOCUS",
    "UPDATE_GOALS_AND_CONSTRAINTS",
    "UNDO",
    "ASK_COACH",
}
WIDGET_TYPES = {"NONE", "AURA_TIMER", "PLATE_MATH", "TIMED_HOLD", "SCHEDULE_EDITOR", "BEGINNER_SETUP", "BATTLE_RECEIPT"}
CATEGORIES = {"strength", "hypertrophy", "cardio_burn", "mobility_skill"}
METRICS = {"reps", "seconds", "minutes"}
MAX_ACTIONS = 6


# ---------------------------------------------------------------------------
# Requests
# ---------------------------------------------------------------------------
class ActiveEx(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = ""
    muscle: str = ""
    sets: int = 0
    val: float = 0
    metric: str = "reps"
    kg: float | None = None
    done: int | None = None


class LastSet(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = ""
    ex: str = ""
    kg: float | None = None
    val: float | None = None
    sets: int | None = None


class StateSummary(BaseModel):
    """Compact per-turn context. Unknown keys are dropped; bad values fall back to defaults."""

    model_config = ConfigDict(extra="ignore")
    lang: str = "en-IN"
    persona: str = "gen_z"
    goals: list[str] = Field(default_factory=list)
    exp: str = "beginner"
    mins: int = 45
    constraints: list[str] = Field(default_factory=list)
    mode: str = "gym"
    readiness: str = "mid"
    sore: list[str] = Field(default_factory=list)
    freeDays: list[int] = Field(default_factory=list)
    focus: list[str] = Field(default_factory=list)
    activeEx: ActiveEx | None = None
    lastSet: LastSet | None = None

    @field_validator("lang")
    @classmethod
    def _lang(cls, v: str) -> str:
        return v if v in LANGS else "en-IN"

    @field_validator("persona")
    @classmethod
    def _persona(cls, v: str) -> str:
        return v if v in PERSONAS else "gen_z"

    @field_validator("goals", "constraints", "sore", "focus")
    @classmethod
    def _short_list(cls, v: list[str]) -> list[str]:
        return [str(x)[:40] for x in v[:6]]

    @field_validator("freeDays")
    @classmethod
    def _days(cls, v: list[int]) -> list[int]:
        return sorted({int(d) for d in v if 0 <= int(d) <= 6})

    def compact(self) -> dict[str, Any]:
        """The exact keys sent to the LLM (empty values dropped to save tokens)."""
        data: dict[str, Any] = {
            "lang": self.lang,
            "persona": self.persona,
            "goals": self.goals,
            "exp": self.exp,
            "mins": self.mins,
            "constraints": self.constraints,
            "mode": self.mode,
            "readiness": self.readiness,
            "sore": self.sore,
            "freeDays": self.freeDays,
            "focus": self.focus,
        }
        if self.activeEx and self.activeEx.name:
            ex = {"name": self.activeEx.name[:60], "muscle": self.activeEx.muscle[:20], "sets": self.activeEx.sets,
                  "val": self.activeEx.val, "metric": self.activeEx.metric}
            if self.activeEx.kg:
                ex["kg"] = self.activeEx.kg
            data["activeEx"] = ex
        if self.lastSet and self.lastSet.ex:
            data["lastSet"] = {k: v for k, v in self.lastSet.model_dump().items() if v not in (None, "")}
        return {k: v for k, v in data.items() if v not in ([], None, "")}


class ActionRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: str = ""
    imageBase64: str | None = None
    stateSummary: StateSummary = Field(default_factory=StateSummary)
    audioEnabled: bool = False

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        return " ".join(v.split())[:600]


class CueIn(BaseModel):
    setup: str = ""
    move: str = ""
    avoid: str = ""


class CardIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    key: str = Field(min_length=1, max_length=160)
    displayName: str = Field(default="", max_length=80)
    starterAdvice: str = Field(default="", max_length=260)
    cues: CueIn = Field(default_factory=CueIn)


class TranslateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    targetLang: str
    cards: list[CardIn] = Field(min_length=1, max_length=8)

    @field_validator("targetLang")
    @classmethod
    def _target(cls, v: str) -> str:
        if v not in {"hi-IN", "te-IN"}:
            raise ValueError("targetLang must be hi-IN or te-IN")
        return v


class PlanProfile(BaseModel):
    model_config = ConfigDict(extra="ignore")
    language: str = "en-IN"
    goals: list[str] = Field(default_factory=list)
    priorityMuscles: list[str] = Field(default_factory=list)
    experience: str = "beginner"
    gear: str = "full_gym"
    sessionMinutes: int = 45
    constraints: list[str] = Field(default_factory=list)
    freeDays: list[int] = Field(default_factory=list)

    @field_validator("language")
    @classmethod
    def _lang(cls, v: str) -> str:
        return v if v in LANGS else "en-IN"

    @field_validator("freeDays")
    @classmethod
    def _days(cls, v: list[int]) -> list[int]:
        return sorted({int(d) for d in v if 0 <= int(d) <= 6})


class CatalogItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=60)
    muscle: str = Field(default="", max_length=20)
    pattern: str = Field(default="", max_length=20)
    metric: str = Field(default="reps", max_length=10)


class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    profile: PlanProfile
    catalog: list[CatalogItem] = Field(min_length=3, max_length=90)
    exercisesPerSession: int = Field(default=4, ge=2, le=6)


# ---------------------------------------------------------------------------
# LLM JSON parsing
# ---------------------------------------------------------------------------
_FENCE = re.compile(r"^\s*```[a-zA-Z0-9_-]*\s*|\s*```\s*$", re.MULTILINE)


def strip_code_fences(raw: str) -> str:
    """Removes accidental ```json ... ``` wrappers (and any <think> preamble)."""
    s = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.DOTALL)
    return _FENCE.sub("", s).strip()


def _balanced_object(s: str) -> str | None:
    """Returns the first complete top-level {...} object, honouring strings."""
    start = s.find("{")
    if start < 0:
        return None
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(s)):
        ch = s[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
            if depth == 0:
                return s[start : i + 1]
    return None


def _scan(s: str) -> tuple[list[tuple[str, int]], bool, int]:
    """Open-container stack [(closer, start_index)], whether we end inside a string, and that string's start."""
    stack: list[tuple[str, int]] = []
    in_str = False
    esc = False
    str_start = -1
    for i, ch in enumerate(s):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
            str_start = i
        elif ch in "{[":
            stack.append(("}" if ch == "{" else "]", i))
        elif ch in "}]" and stack:
            stack.pop()
    return stack, in_str, str_start


def _close(head: str) -> str | None:
    head = head.rstrip()
    while head.endswith(","):
        head = head[:-1].rstrip()
    if head.endswith(":"):  # dangling key -> drop it
        cut = max(head.rfind(",", 0, len(head) - 1), head.rfind("{", 0, len(head) - 1))
        if cut < 0:
            return None
        head = head[: cut + 1] if head[cut] == "{" else head[:cut]
    stack, in_str, _ = _scan(head)
    if in_str:
        return None
    return head + "".join(closer for closer, _ in reversed(stack))


def repair_truncated_json(s: str) -> str | None:
    """Closes a JSON object cut off by max_tokens.

    A partially written array element (e.g. the action being emitted when the
    token budget ran out) is dropped entirely rather than half-applied; a
    partially written top-level string (e.g. coachReply) is kept and closed.
    """
    start = s.find("{")
    if start < 0:
        return None
    s = s[start:]
    stack, in_str, str_start = _scan(s)
    if not stack and not in_str:
        return s
    # 1) Inside an element of some array? Drop that whole element.
    for depth in range(1, len(stack)):
        if stack[depth - 1][0] == "]":
            return _close(s[: stack[depth][1]])
    if in_str and stack and stack[-1][0] == "]":
        # partial scalar string inside an array of strings: drop it
        return _close(s[:str_start])
    # 2) Ends inside a value string of an object: keep the text, close the string.
    if in_str:
        before = s[:str_start].rstrip()
        if before.endswith(":"):
            return _close(s + '"')
        return _close(before)  # partial key
    # 3) Ends after a partial scalar/number: cut back to the last complete member.
    inner_start = stack[-1][1]
    depth = 0
    in_s = False
    esc = False
    last_comma = -1
    for i in range(inner_start + 1, len(s)):
        ch = s[i]
        if in_s:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_s = False
            continue
        if ch == '"':
            in_s = True
        elif ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
        elif ch == "," and depth == 0:
            last_comma = i
    tail = s[(last_comma + 1) if last_comma >= 0 else inner_start + 1 :].strip()
    # A trailing true/false/null is complete; a trailing number may be cut ("6" of "65"), so drop it.
    if re.fullmatch(r'"[^"]*"\s*:\s*(true|false|null)', tail):
        return _close(s)
    return _close(s[:last_comma] if last_comma >= 0 else s[: inner_start + 1])


def parse_llm_json(raw: str) -> dict[str, Any] | None:
    s = strip_code_fences(raw)
    for candidate in (s, _balanced_object(s), repair_truncated_json(s)):
        if not candidate:
            continue
        try:
            obj = json.loads(candidate)
        except (json.JSONDecodeError, TypeError, ValueError):
            continue
        if isinstance(obj, dict):
            return obj
    return None


# ---------------------------------------------------------------------------
# Normalization
# ---------------------------------------------------------------------------
def _num(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if v == v and abs(v) != float("inf") else None
    if isinstance(v, str):
        m = re.search(r"-?\d+(?:\.\d+)?", v)
        return float(m.group()) if m else None
    return None


def _int(v: Any, lo: int, hi: int, default: int | None = None) -> int | None:
    n = _num(v)
    if n is None:
        return default
    return int(max(lo, min(hi, round(n))))


def _float(v: Any, lo: float, hi: float) -> float | None:
    n = _num(v)
    if n is None:
        return None
    return round(max(lo, min(hi, n)), 2)


def _str(v: Any, limit: int) -> str:
    return " ".join(str(v).split())[:limit] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def _str_list(v: Any, limit: int = 6) -> list[str]:
    if isinstance(v, str):
        v = [p for p in re.split(r"[,/]", v) if p.strip()]
    if not isinstance(v, list):
        return []
    return [_str(x, 40) for x in v[:limit] if _str(x, 40)]


def _choice(v: Any, allowed: set[str]) -> str | None:
    s = _str(v, 30).lower().replace("-", "_").replace(" ", "_")
    return s if s in allowed else None


def _split_top(body: str) -> list[str]:
    """Splits on commas that are not inside quotes, [] or {}."""
    parts: list[str] = []
    depth = 0
    quote = ""
    cur: list[str] = []
    for ch in body:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = ""
            continue
        if ch in "\"'":
            quote = ch
        elif ch in "[{":
            depth += 1
        elif ch in "]}":
            depth -= 1
        elif ch == "," and depth == 0:
            parts.append("".join(cur))
            cur = []
            continue
        cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur))
    return parts


def _pseudo_value(v: str) -> Any:
    v = v.strip()
    if v.startswith("{") and v.endswith("}"):
        return _pseudo_object(v[1:-1])
    if v.startswith("[") and v.endswith("]"):
        return [_pseudo_value(x) for x in _split_top(v[1:-1])]
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    if re.fullmatch(r"-?\d+(?:\.\d+)?", v):
        return float(v) if "." in v else int(v)
    if v.lower() in ("true", "false"):
        return v.lower() == "true"
    if v.lower() in ("null", "none"):
        return None
    return v


def _pseudo_object(body: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for part in _split_top(body):
        if ":" not in part:
            continue
        k, v = part.split(":", 1)
        out[k.strip().strip("\"'")] = _pseudo_value(v)
    return out


def parse_pseudo_action(raw: str) -> dict[str, Any] | None:
    """Accepts 'LOG_SET{exercise:Squat,sets:3}' (a model echoing a schema shorthand) as an action object."""
    m = re.fullmatch(r"\s*([A-Za-z_]+)\s*\{(.*)\}\s*", raw or "", flags=re.DOTALL)
    if not m:
        m2 = re.fullmatch(r"\s*([A-Za-z_]+)\s*", raw or "")
        return {"type": m2.group(1)} if m2 else None
    body = m.group(2).strip()
    if body.startswith("{") and body.endswith("}"):
        try:
            obj = json.loads(body)
            if isinstance(obj, dict):
                return {"type": m.group(1), **obj}
        except json.JSONDecodeError:
            pass
    return {"type": m.group(1), **_pseudo_object(body)}


# Short action names used on the LLM wire -> canonical action registry types.
_TYPE_ALIASES = {
    "LOG": "LOG_SET",
    "EDIT": "EDIT_LAST_SET",
    "FOOD": "LOG_FOOD",
    "MEAL": "LOG_FOOD",
    "SWAP": "SWAP_ACTIVE_EXERCISE",
    "ADD": "ADD_CUSTOM_EXERCISE",
    "SORE": "SET_SORENESS",
    "SORENESS": "SET_SORENESS",
    "MODE": "TOGGLE_LOCATION_MODE",
    "SCHEDULE": "UPDATE_SCHEDULE_AND_FOCUS",
    "GOALS": "UPDATE_GOALS_AND_CONSTRAINTS",
    "ZERO": "ACTIVATE_ZERO_ENERGY",
    "ZERO_ENERGY": "ACTIVATE_ZERO_ENERGY",
    "ASK": "ASK_COACH",
}
_VALUE_KEYS = (("reps", "reps"), ("secs", "seconds"), ("seconds", "seconds"), ("mins", "minutes"), ("minutes", "minutes"))


def _unit_metric(v: Any) -> str | None:
    if not isinstance(v, str):
        return None
    t = v.strip().lower()
    if re.search(r"\d\s*(s|sec|secs|second|seconds)\b", t):
        return "seconds"
    if re.search(r"\d\s*(m|min|mins|minute|minutes)\b", t):
        return "minutes"
    return None


def _value_key(raw: dict[str, Any], value_field: str) -> dict[str, Any]:
    """{"reps": 10} -> {"metric": "reps", value_field: 10} (metric implied by the key).

    Ignores empty/zero placeholders ("reps": "" or 0 next to "secs": 45) and the literal
    template key "reps|secs|mins": "45s" (unit read from the suffix).
    """
    out = dict(raw)
    literal = next((k for k in out if "|" in k and "reps" in k), None)
    if literal is not None:
        v = out.pop(literal)
        n = _num(v)
        if n and n > 0 and not (_num(out.get(value_field)) or 0) > 0:
            out[value_field] = n
            out.setdefault("metric", _unit_metric(v) or "reps")
    current = _num(out.get(value_field))
    if current is not None and current > 0:
        return out
    for key, metric in _VALUE_KEYS:
        n = _num(out.get(key)) if key in out else None
        if n is not None and n > 0:
            out[value_field] = out[key]
            out["metric"] = metric if "metric" not in out or out.get("metric") in (None, "") else out["metric"]
            break
    for key, _ in _VALUE_KEYS:  # drop the remaining placeholders
        if key != value_field:
            out.pop(key, None)
    return out


# Compact LLM keys (spec: "compact JSON schema with short keys") -> canonical action fields.
_ALIASES: dict[str, dict[str, str]] = {
    "LOG_SET": {"ex": "exercise", "m": "metric", "s": "sets", "v": "value", "kg": "weightKg", "mg": "muscleGroup", "muscle": "muscleGroup", "cat": "category"},
    "EDIT_LAST_SET": {"kg": "weightKg", "v": "value", "s": "sets"},
    "LOG_FOOD": {"g": "grams", "p": "estimatedProteinG", "protein": "estimatedProteinG", "kcal": "estimatedCalories", "calories": "estimatedCalories"},
    "SWAP_ACTIVE_EXERCISE": {"x": "exercise"},
    "ADD_CUSTOM_EXERCISE": {"x": "exercise", "save": "saveToLibrary"},
    "ACTIVATE_ZERO_ENERGY": {"mini": "miniQuestExercises"},
    "TOGGLE_LOCATION_MODE": {"swapped": "swappedExercises"},
    "SET_SORENESS": {"sore": "soreMuscles", "parts": "soreMuscles"},
    "UPDATE_SCHEDULE_AND_FOCUS": {"focus": "priorityMuscles"},
    "UPDATE_GOALS_AND_CONSTRAINTS": {"session": "sessionMinutes", "mins": "sessionMinutes", "today": "updatedTodayExercises"},
}
_EX_ALIASES = {
    "mg": "muscleGroup", "muscle": "muscleGroup", "m": "metric", "s": "targetSets", "sets": "targetSets",
    "v": "targetValue", "kg": "targetWeightKg", "tip": "starterAdvice", "cat": "category",
}


def _expand(raw: dict[str, Any], aliases: dict[str, str]) -> dict[str, Any]:
    out = dict(raw)
    for short, full in aliases.items():
        if short in out and full not in out:
            out[full] = out.pop(short)
    return out


def normalize_exercise(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, str):
        raw = {"englishName": raw}
    if not isinstance(raw, dict):
        return None
    raw = _expand(_value_key(raw, "targetValue"), _EX_ALIASES)
    name = _str(raw.get("englishName") or raw.get("name") or raw.get("exercise"), 60)
    if not name:
        return None
    metric = _choice(raw.get("metric"), METRICS) or "reps"
    ex: dict[str, Any] = {"englishName": name, "metric": metric}
    cat = _choice(raw.get("category"), CATEGORIES)
    if cat:
        ex["category"] = cat
    muscle = _str(raw.get("muscleGroup") or raw.get("muscle"), 30)
    if muscle:
        ex["muscleGroup"] = muscle
    sets = _int(raw.get("targetSets", raw.get("sets")), 1, 10)
    if sets:
        ex["targetSets"] = sets
    value = _float(raw.get("targetValue", raw.get("value")), 1, 600)
    if value:
        ex["targetValue"] = value
    kg = _float(raw.get("targetWeightKg", raw.get("weightKg")), 0, 500)
    if kg:
        ex["targetWeightKg"] = kg
    rest = _int(raw.get("restSeconds"), 15, 300)
    if rest:
        ex["restSeconds"] = rest
    advice = _str(raw.get("starterAdvice"), 200)
    if advice:
        ex["starterAdvice"] = advice
    cues = raw.get("cues")
    parsed: dict[str, str] = {}
    if isinstance(cues, dict):
        parsed = {k: _str(cues.get(k), 120) for k in ("setup", "move", "avoid")}
    elif isinstance(cues, list) and len(cues) >= 3:
        parsed = {k: _str(c, 120) for k, c in zip(("setup", "move", "avoid"), cues)}
    # Drop schema placeholders echoed back ("setup", "move cue", ...): the client fills real cues.
    parsed = {k: v for k, v in parsed.items() if len(v) > 3 and v.lower().rstrip(" .") not in (k, f"{k} cue", "<" + k + ">")}
    if parsed:
        ex["cues"] = parsed
    return ex


_DAY_NAMES = {
    "sun": 0, "sunday": 0, "mon": 1, "monday": 1, "tue": 2, "tues": 2, "tuesday": 2, "wed": 3, "wednesday": 3,
    "thu": 4, "thur": 4, "thurs": 4, "thursday": 4, "fri": 5, "friday": 5, "sat": 6, "saturday": 6,
}


def _weekday(v: Any) -> int | None:
    """Day name ("Wed") -> 3. Numbers are read as 0=Sun..6=Sat."""
    if isinstance(v, str):
        key = v.strip().lower().rstrip(".")
        if key in _DAY_NAMES:
            return _DAY_NAMES[key]
    return _int(v, 0, 6)


def normalize_action(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, str):
        raw = parse_pseudo_action(raw)
    if not isinstance(raw, dict):
        return None
    t = _str(raw.get("type") or raw.get("action"), 40).upper().replace(" ", "_")
    t = _TYPE_ALIASES.get(t, t)
    if t not in ACTION_TYPES:
        return None
    if t in ("LOG_SET", "EDIT_LAST_SET"):
        raw = _value_key(raw, "value")
    raw = _expand(raw, _ALIASES.get(t, {}))
    a: dict[str, Any] = {"type": t}
    if t == "LOG_SET":
        name = _str(raw.get("exercise") or raw.get("englishName") or raw.get("name"), 60)
        a["exercise"] = name
        for key, val in (("category", _choice(raw.get("category"), CATEGORIES)), ("metric", _choice(raw.get("metric"), METRICS))):
            if val:
                a[key] = val
        muscle = _str(raw.get("muscleGroup") or raw.get("muscle"), 30)
        if muscle:
            a["muscleGroup"] = muscle
        a["sets"] = _int(raw.get("sets"), 1, 10, 1)
        value = _float(raw.get("value", raw.get("reps")), 0.5, 600)
        if value:
            a["value"] = value
        if "weightKg" in raw or "kg" in raw:
            kg = _float(raw.get("weightKg", raw.get("kg")), 0, 500)
            a["weightKg"] = kg if kg else None
        rpe = _float(raw.get("rpe"), 1, 10)
        if rpe:
            a["rpe"] = rpe
    elif t == "EDIT_LAST_SET":
        for key, lo, hi in (("weightKg", 0, 500), ("value", 0.5, 600), ("sets", 1, 10), ("rpe", 1, 10)):
            if key in raw:
                v = _float(raw.get(key), lo, hi)
                if v is not None:
                    a[key] = v
    elif t == "LOG_FOOD":
        item = _str(raw.get("item") or raw.get("food"), 80)
        if not item:
            return None
        a["item"] = item
        grams = _float(raw.get("grams"), 1, 3000)
        if grams:
            a["grams"] = grams
        a["estimatedProteinG"] = _float(raw.get("estimatedProteinG", raw.get("protein")), 0, 300) or 0
        a["estimatedCalories"] = _float(raw.get("estimatedCalories", raw.get("calories")), 0, 5000) or 0
    elif t in ("SWAP_ACTIVE_EXERCISE", "ADD_CUSTOM_EXERCISE"):
        ex = normalize_exercise(raw.get("exercise"))
        if not ex or (isinstance(raw.get("exercise"), str) and any(k in raw for k in ("ex", "name", "sets", "reps", "secs", "mins"))):
            # Exercise fields written straight on the action: {"type":"ADD","ex":"L-Sit","sets":3,"secs":45}
            flat = {k: v for k, v in raw.items() if k not in ("type", "action", "exercise", "saveToLibrary")}
            if isinstance(raw.get("exercise"), str):
                flat.setdefault("name", raw["exercise"])
            flat_ex = normalize_exercise({"name": flat.pop("ex", None) or flat.get("name"), **flat})
            ex = flat_ex or ex
        if not ex:
            return None
        a["exercise"] = ex
        if t == "ADD_CUSTOM_EXERCISE":
            a["saveToLibrary"] = raw.get("saveToLibrary") is not False
    elif t == "ACTIVATE_ZERO_ENERGY":
        mini = [e for e in (normalize_exercise(x) for x in (raw.get("miniQuestExercises") or [])[:3]) if e]
        if mini:
            a["miniQuestExercises"] = mini
    elif t == "TOGGLE_LOCATION_MODE":
        mode = _str(raw.get("mode"), 10).lower()
        a["mode"] = "room" if mode in {"room", "home"} else "gym"
        swapped = [e for e in (normalize_exercise(x) for x in (raw.get("swappedExercises") or [])[:6]) if e]
        if swapped:
            a["swappedExercises"] = swapped
    elif t == "SET_SORENESS":
        r = _choice(raw.get("readiness"), {"cooked", "mid", "locked_in"})
        if r:
            a["readiness"] = r
        if "soreMuscles" in raw:
            a["soreMuscles"] = _str_list(raw.get("soreMuscles"), 5)
    elif t == "UPDATE_SCHEDULE_AND_FOCUS":
        if "freeDays" in raw and isinstance(raw.get("freeDays"), list):
            days = sorted({d for d in (_weekday(x) for x in raw["freeDays"]) if d is not None})
            a["freeDays"] = days[:6]
        if "priorityMuscles" in raw:
            a["priorityMuscles"] = _str_list(raw.get("priorityMuscles"), 4)
        if len(a) == 1:
            return None
    elif t == "UPDATE_GOALS_AND_CONSTRAINTS":
        goals = _str_list(raw.get("goals"), 2)
        if goals:
            a["goals"] = goals
        mins = _int(raw.get("sessionMinutes"), 15, 120)
        if mins:
            a["sessionMinutes"] = mins
        if "constraints" in raw:
            a["constraints"] = _str_list(raw.get("constraints"), 5)
        updated = [e for e in (normalize_exercise(x) for x in (raw.get("updatedTodayExercises") or [])[:6]) if e]
        if updated:
            a["updatedTodayExercises"] = updated
        if len(a) == 1:
            return None
    return a


def normalize_widget(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        raw = {"type": raw}
    if not isinstance(raw, dict):
        return {"type": "NONE", "data": {}}
    t = _str(raw.get("type"), 30).upper()
    if t not in WIDGET_TYPES:
        return {"type": "NONE", "data": {}}
    data = dict(raw.get("data")) if isinstance(raw.get("data"), dict) else {}
    for k, v in raw.items():  # fields written beside "type" instead of inside "data"
        if k not in ("type", "data"):
            data.setdefault(k, v)
    out: dict[str, Any] = {}
    if t == "PLATE_MATH":
        kg = _float(data.get("targetKg", raw.get("targetKg")), 0, 500)
        if kg:
            out["targetKg"] = kg
        bar = _int(data.get("barKg"), 10, 20)
        if bar in (10, 15, 20):
            out["barKg"] = bar
    elif t == "TIMED_HOLD":
        secs = _int(data.get("seconds"), 5, 600)
        sets = _int(data.get("sets"), 1, 10)
        name = _str(data.get("exercise") or data.get("name"), 60)
        if secs:
            out["seconds"] = secs
        if sets:
            out["sets"] = sets
        if name:
            out["name"] = name
    return {"type": t, "data": out}


def normalize_response(obj: dict[str, Any]) -> dict[str, Any]:
    actions_raw = obj.get("actions")
    if isinstance(actions_raw, dict):
        actions_raw = [actions_raw]
    # A stray top-level "x" (exercise object placed beside actions) belongs to the swap/add action.
    stray = obj.get("x") if isinstance(obj.get("x"), dict) else None
    if stray and isinstance(actions_raw, list):
        for a in actions_raw:
            if isinstance(a, dict) and _TYPE_ALIASES.get(str(a.get("type", "")).upper(), str(a.get("type", "")).upper()) in (
                "SWAP_ACTIVE_EXERCISE",
                "ADD_CUSTOM_EXERCISE",
            ) and not isinstance(a.get("x") or a.get("exercise"), dict):
                a["x"] = stray
                break
    actions = [a for a in (normalize_action(x) for x in (actions_raw or [])[:MAX_ACTIONS]) if a]
    taunt = _str(obj.get("bossTaunt"), 120)
    return {
        "coachReply": _str(obj.get("coachReply") or obj.get("reply"), 400),
        "bossTaunt": taunt or None,
        "actions": actions,
        "spawnWidget": normalize_widget(obj.get("spawnWidget") or obj.get("widget")),
    }


def normalize_plan(obj: dict[str, Any], catalog_ids: set[str], free_days: set[int], per_session: int) -> dict[str, Any]:
    days_out: list[dict[str, Any]] = []
    seen_days: set[int] = set()
    for d in (obj.get("days") or [])[:7]:
        if not isinstance(d, dict):
            continue
        day = _weekday(d.get("day"))
        if day is None or day in free_days or day in seen_days:
            continue
        exercises: list[dict[str, Any]] = []
        for e in (d.get("exercises") or [])[: per_session + 2]:
            if not isinstance(e, dict):
                continue
            eid = _str(e.get("id"), 60)
            if eid not in catalog_ids or any(x["id"] == eid for x in exercises):
                continue
            entry: dict[str, Any] = {"id": eid}
            sets = _int(e.get("sets"), 1, 8)
            value = _float(e.get("value"), 1, 600)
            kg = _float(e.get("kg"), 0, 500)
            if sets:
                entry["sets"] = sets
            if value:
                entry["value"] = value
            entry["kg"] = kg if kg else None
            exercises.append(entry)
            if len(exercises) >= per_session:
                break
        if exercises:
            seen_days.add(day)
            days_out.append({"day": day, "title": _str(d.get("title"), 40), "exercises": exercises})
    return {
        "title": _str(obj.get("title"), 60),
        "coachIntro": _str(obj.get("coachIntro"), 300),
        "days": days_out,
    }
