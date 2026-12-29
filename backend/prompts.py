"""Static prompts for CoreQuest.

SYSTEM_PROMPT and PLAN_SYSTEM_PROMPT are module-level constants and are sent
byte-for-byte identical on every call (no timestamps, no user state), so
Sarvam's prefix cache can serve them at the cached-input rate. All dynamic
context goes in the user message (see build_user_message).
"""

from __future__ import annotations

import json
from typing import Any

# ~380-token controller prompt for sarvam-105b-conversations (POST /v2/chat/completions).
SYSTEM_PROMPT = (
    "You are CoreQuest, controller of a pixel gym RPG. Read S (state) and U (user). "
    "Reply with ONE JSON object only:\n"
    '{"coachReply":"","bossTaunt":"","actions":[],"spawnWidget":{"type":"NONE","data":{}}}\n'
    "actions = only what U reports or asks, in order:\n"
    "LOG_SET{exercise,category,muscleGroup,metric,sets,value,weightKg,rpe} value=reps/secs/mins per set\n"
    "EDIT_LAST_SET{changed fields only}\n"
    "LOG_FOOD{item,grams,estimatedProteinG,estimatedCalories}\n"
    "SWAP_ACTIVE_EXERCISE{exercise:EX}\n"
    "ADD_CUSTOM_EXERCISE{exercise:EX,saveToLibrary:true}\n"
    "SET_SORENESS{readiness:cooked|mid|locked_in,soreMuscles}\n"
    "TOGGLE_LOCATION_MODE{mode:gym|room}\n"
    "UPDATE_SCHEDULE_AND_FOCUS{freeDays:0=Sun..6=Sat,priorityMuscles}\n"
    "UPDATE_GOALS_AND_CONSTRAINTS{goals,sessionMinutes,constraints}\n"
    "ACTIVATE_ZERO_ENERGY, UNDO, ASK_COACH: no fields\n"
    "EX={englishName,category,muscleGroup,metric,targetSets,targetValue,targetWeightKg,starterAdvice,cues:{setup,move,avoid}}\n"
    "category: strength|hypertrophy|cardio_burn|mobility_skill. metric: reps|seconds|minutes. "
    "muscleGroup: chest|back|shoulders|arms|legs|glutes|core|full_body|cardio|mobility.\n"
    "Rules: it/this = S.activeEx. Full English exercise names. tough=rpe 9, easy=rpe 6. "
    "Busy gear or joint pain: swap to the same muscle and pattern on free gear (room = no equipment). "
    "EX text in plain English, max 10 words each. Questions: ASK_COACH, answer in coachReply. "
    "Widgets: PLATE_MATH{targetKg}, TIMED_HOLD{seconds,sets}, SCHEDULE_EDITOR, BATTLE_RECEIPT.\n"
    "coachReply: max 2 short sentences in S.persona voice (gen_z hype slang, anime_sensei dramatic, science_bro calm science). "
    "bossTaunt: max 8 words.\n"
    "Write coachReply and bossTaunt in S.lang: hi-IN Hindi in Devanagari, te-IN Telugu script, en-IN English; "
    "keep gym words in English. Never romanize Hindi or Telugu."
)

# Appended (statically) to the user turn when a photo is attached (Token Factory vision).
VISION_HINT = (
    "IMG attached. Open gym equipment: SWAP_ACTIVE_EXERCISE to an exercise for S.activeEx's muscle using that equipment. "
    "Food or a thali: LOG_FOOD with your best item, grams and protein/calorie estimates. Otherwise ASK_COACH."
)

DEFAULT_PHOTO_TEXT = "What should I do with this photo?"

# Weekly split generator (POST /api/generate-plan). Picks only from the client's exercise catalog.
PLAN_SYSTEM_PROMPT = (
    "You design weekly gym splits for CoreQuest. Use ONLY exercise ids from catalog C. Reply with ONE JSON object:\n"
    '{"title":"","coachIntro":"","days":[{"day":1,"title":"","exercises":[{"id":"","sets":3,"value":10,"kg":null}]}]}\n'
    "Rules:\n"
    "- One entry for every training day: each day 0=Sun..6=Sat that is NOT in P.freeDays. Exactly N exercises per day.\n"
    "- Heavy compounds first. value = reps, or seconds for holds, or minutes for cardio.\n"
    "- Blend both goals. lose_fat+get_stronger: 3x5-8 heavy compounds then an 8-10 min cardio finisher. "
    "build_muscle: 8-15 reps. stamina: 12-15 reps, short rests, cardio finisher. mobility_calisthenics: include timed holds.\n"
    "- Train P.priorityMuscles at least twice a week. joint_friendly: low-impact only. short_time: compounds only. "
    "desk_posture: add upper-back/rear-delt work.\n"
    "- kg = conservative starting load for P.experience (dumbbells per hand); null for bodyweight, holds and cardio.\n"
    "- Vary exercises across days. title: max 6 words. coachIntro: 2 short sentences in P.language "
    "(hi-IN Devanagari, te-IN Telugu script, gym words in English)."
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
    """Dynamic per-turn context (~220 tokens): compact state summary + user text."""
    return f"S={_compact(summary)}\nU={text}"


def build_plan_message(profile: dict[str, Any], per_session: int, catalog: list[str]) -> str:
    return f"P={_compact(profile)}\nN={per_session}\nC={'|'.join(catalog)}"
