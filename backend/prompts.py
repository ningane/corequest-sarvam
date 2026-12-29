"""Static prompts for CoreQuest.

SYSTEM_PROMPT and PLAN_SYSTEM_PROMPT are module-level constants and are sent
byte-for-byte identical on every call (no timestamps, no user state), so
Sarvam's prefix cache can serve them at the cached-input rate. All dynamic
context goes in the user message (see build_user_message).
"""

from __future__ import annotations

import json
from typing import Any

# Controller prompt for sarvam-105b-conversations (POST /v2/chat/completions).
# Wire format = the spec's "compact JSON schema with short keys": short action names and
# self-describing value keys (reps|secs|mins). schemas.py maps them back onto the full
# action registry, so the frontend only ever sees canonical actions.
SYSTEM_PROMPT = (
    "You are CoreQuest, controller of a pixel gym RPG. Input: S (state JSON), U (user text), L (reply language).\n"
    "Output ONLY one minified JSON object like:\n"
    '{"coachReply":"..","bossTaunt":"..","actions":[{"type":"LOG","ex":"Goblet Squat","sets":3,"reps":10,"kg":16,"rpe":9,"muscle":"legs"}],"spawnWidget":{"type":"NONE","data":{}}}\n'
    "actions: objects for only what U did or asked. Types and keys:\n"
    "LOG ex,sets,reps|secs|mins,kg,rpe,muscle (sets U did)\n"
    "EDIT changed kg|reps|secs|mins|sets|rpe (only when U corrects a log)\n"
    "FOOD item,g,protein,kcal\n"
    "SWAP x (gear busy, pain, can't or won't do it, or U asks; a different exercise, same muscle as the move U names, else S.activeEx; at most one)\n"
    "ADD x (U asks to add a move)\n"
    "SORE readiness(cooked|mid|locked_in),parts[] (pain, tight or sore body part)\n"
    "MODE mode(gym|room) (home or no equipment = room)\n"
    'SCHEDULE freeDays["Wed","Sun"],focus[muscles]\n'
    "GOALS goals[],session(25|45|60),constraints[]\n"
    "ZERO (tired or exhausted, wants an easy minimum day), UNDO, ASK (questions): no keys\n"
    'x={"name","muscle","sets","reps|secs|mins","kg","tip","cues":["setup tip","move tip","avoid tip"]}, English only, max 10 words each.\n'
    "ex/name = full English exercise name. rpe: rough=9, easy=6. "
    'muscle: chest|back|shoulders|arms|legs|glutes|core|full_body|cardio|mobility. "it/this" = S.activeEx.\n'
    "spawnWidget types: PLATE_MATH{targetKg}, TIMED_HOLD{seconds,sets}, SCHEDULE_EDITOR, BATTLE_RECEIPT.\n"
    "coachReply: max 2 short sentences, under 25 words, in S.persona voice "
    "(gen_z hype slang, anime_sensei dramatic, science_bro calm science). bossTaunt: max 8 words. Write both as L says."
)

# Per-turn language line (dynamic, so it lives in the user message and never breaks the prefix cache).
LANGUAGE_LINES = {
    "en-IN": "L=Reply in English only.",
    "hi-IN": "L=Reply in Hindi written in Devanagari (हिंदी), gym words in English. No romanized Hindi.",
    "te-IN": "L=Reply in Telugu written in Telugu script (తెలుగు), gym words in English. No romanized Telugu.",
}

# Appended (statically) to the user turn when a photo is attached (Token Factory vision).
VISION_HINT = (
    "IMG attached. Free gym equipment: SWAP to an exercise for S.activeEx's muscle using that equipment. "
    "Food or a thali: FOOD with item, g, protein and kcal estimates. Otherwise ASK."
)

DEFAULT_PHOTO_TEXT = "What should I do with this photo?"

# Weekly split generator (POST /api/generate-plan). Picks only from the client's exercise catalog.
PLAN_SYSTEM_PROMPT = (
    "You design weekly gym splits for CoreQuest. Use ONLY exercise ids from catalog C. Reply with ONE minified JSON object:\n"
    '{"title":"","coachIntro":"","days":[{"day":"Mon","title":"","exercises":[{"id":"","sets":3,"value":10,"kg":null}]}]}\n'
    "Rules:\n"
    "- One entry for every day in P.trainingDays (day = that 3-letter name). Exactly N exercises per day.\n"
    "- Heavy compounds first. value = reps, or seconds for holds, or minutes for cardio.\n"
    "- Blend both goals. lose_fat+get_stronger: 3x5-8 heavy compounds then an 8-10 min cardio finisher. "
    "build_muscle: 8-15 reps. stamina: 12-15 reps, short rests, cardio finisher. mobility_calisthenics: include timed holds.\n"
    "- Train P.priorityMuscles at least twice a week. joint_friendly: low-impact only. short_time: compounds only. "
    "desk_posture: add upper-back/rear-delt work.\n"
    "- kg = conservative starting load for P.experience (dumbbells per hand); null for bodyweight, holds and cardio.\n"
    "- Vary exercises across days. title: max 6 words, English. coachIntro: 2 short sentences in the language that L asks for."
)

# --- Sarvam Prism (sarvam-prism, POST /v2/systemone) fast-path router -------------------
ROUTER_INSTRUCTIONS = (
    "Which single route fully handles this gym-app message? "
    "Pick FULL_AI if it logs anything, asks a question, mentions busy equipment or pain, or mixes several requests."
)

ROUTER_CRITERIA = {
    "PLATE_MATH": "Only asks how to load a barbell or which plates make a weight.",
    "UNDO": "Only asks to undo, revert or cancel the last entry.",
    "OPEN_SETUP": "Only asks to build or redo a training plan or character setup.",
    "ROOM_MODE": "Only says they train at home or in a room today, or the gym is closed.",
    "GYM_MODE": "Only says they are back at the gym and want gym exercises.",
    "ZERO_ENERGY": "Only says they are exhausted or have no energy and want the minimum workout.",
    "FULL_AI": "Anything else: logging sets or meals, swaps, soreness, questions, edits, goals, schedules, or several requests.",
}

# 0-LLM-token fast-path replies (spoken by Bulbul when Voice is ON).
FAST_REPLIES: dict[str, dict[str, str]] = {
    "en-IN": {
        "PLATE_MATH": "Plate math ready. Load it per side and lock in.",
        "UNDO": "Rewound. Last entry undone.",
        "OPEN_SETUP": "Let's build your character. Pick your goals.",
        "ROOM_MODE": "Room mode on. Zero equipment, same boss fight.",
        "GYM_MODE": "Gym mode on. Full arsenal unlocked.",
        "ZERO_ENERGY": "Shield mode on. Five minutes is all we need today.",
    },
    "hi-IN": {
        "PLATE_MATH": "प्लेट मैथ तैयार है। हर साइड ऐसे load करो।",
        "UNDO": "हो गया, पिछली entry वापस ले ली।",
        "OPEN_SETUP": "चलो आपका character बनाते हैं। अपने goals चुनो।",
        "ROOM_MODE": "रूम मोड ऑन। कोई equipment नहीं, वही boss fight।",
        "GYM_MODE": "जिम मोड ऑन। पूरा arsenal अनलॉक।",
        "ZERO_ENERGY": "शील्ड मोड ऑन। आज बस पाँच मिनट काफ़ी हैं।",
    },
    "te-IN": {
        "PLATE_MATH": "ప్లేట్ మ్యాథ్ రెడీ. ప్రతి సైడ్ ఇలా load చేయి.",
        "UNDO": "అయిపోయింది, చివరి entry వెనక్కి తీసుకున్నాం.",
        "OPEN_SETUP": "నీ character తయారు చేద్దాం. నీ goals ఎంచుకో.",
        "ROOM_MODE": "రూమ్ మోడ్ ఆన్. equipment లేదు, అదే boss fight.",
        "GYM_MODE": "జిమ్ మోడ్ ఆన్. ఫుల్ arsenal అన్‌లాక్.",
        "ZERO_ENERGY": "షీల్డ్ మోడ్ ఆన్. ఈరోజు ఐదు నిమిషాలు చాలు.",
    },
}

# Saaras v4 keyterm prompting (max 50 terms, 64 chars each).
KEYTERMS = [
    "CoreQuest",
    "RPE",
    "dumbbell",
    "incline",
    "cable",
    "paneer",
    "L-sit",
    "barbell",
    "kettlebell",
    "deadlift",
    "Romanian deadlift",
    "squat",
    "goblet squat",
    "bench press",
    "lat pulldown",
    "seated row",
    "cable fly",
    "plank",
    "hip thrust",
    "lunges",
    "reps",
    "sets",
    "kg",
    "treadmill",
    "incline walk",
    "Zero-Energy",
    "Plate Math",
    "roti",
    "dal",
    "whey",
]


def _compact(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def build_user_message(summary: dict[str, Any], text: str) -> str:
    """Dynamic per-turn context (~220 tokens): compact state summary + user text + reply language."""
    lang_line = LANGUAGE_LINES.get(str(summary.get("lang", "en-IN")), LANGUAGE_LINES["en-IN"])
    return f"S={_compact(summary)}\nU={text}\n{lang_line}"


DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def build_plan_message(profile: dict[str, Any], per_session: int, catalog: list[str]) -> str:
    """Days go out as names, not numbers: the model mixes Sun=0 and Mon=0 conventions."""
    free = {int(d) for d in profile.get("freeDays", [])}
    p = {k: v for k, v in profile.items() if k != "freeDays"}
    p["trainingDays"] = [DAY_NAMES[d] for d in (1, 2, 3, 4, 5, 6, 0) if d not in free]
    p["freeDays"] = [DAY_NAMES[d] for d in sorted(free)]
    lang_line = LANGUAGE_LINES.get(str(profile.get("language", "en-IN")), LANGUAGE_LINES["en-IN"])
    return f"P={_compact(p)}\nN={per_session}\nC={'|'.join(catalog)}\n{lang_line}"
