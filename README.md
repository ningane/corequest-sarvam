# CoreQuest — Gym RPG × Sarvam AI

**Track:** Resolution 02 — Hit the Gym (Sarvam AI Year-End Hackathon)

**▶ Live demo: https://corequest-sarvam.vercel.app** (no login; opens straight into a mid-week boss fight)

CoreQuest is a single-screen gym RPG with a multilingual AI coach (English, Hindi, Telugu): a calm, minimal dark UI, with pixel art saved for the game moments (the Boss, damage numbers, crits). Your real workouts deal damage to a weekly pixel Boss, meals refill your stamina, and one zero-dropdown command bar (text, plus optional voice and camera) runs the whole app. It adapts live to mixed goals, crowded gyms, sore joints and tired days, and it is powered end to end by Sarvam AI within a **≤1,000-token budget per turn**.

There is no login wall. The first load drops you into a pre-seeded mid-week battle: the Boss is at 68% HP, Momentum is at 76%, and Ghost Rival records are already set.

---

## What it does

- **Weekly pixel Boss.** Every set, timed hold or cardio finisher deals live damage. Damage is metric-aware (reps, seconds or minutes) and the HP bar is scaled fairly to your training days and session length. Hits show screen shake and floating `-DMG!`, `CRIT!` and `BURN!` numbers.
- **Personalised boss rules.**
  - **2x Weakness** on the muscles you prioritise.
  - **0.5x Recovery Armor** if you train the same muscle two days in a row.
  - **1.5x Neglect Bounty** on muscles in your plan that you haven't trained for 5+ days.
- **Ghost Rival.** Beat last week's you (+1 rep, more weight, +5 s on a hold, +1 min of cardio) for a 1.5x **CRITICAL HIT! NEW PR!**
- **Momentum Flywheel instead of streaks.** Momentum runs 0–100% and multiplies damage from 1.0x to 2.5x.
  - Planned free days are protected.
  - A missed scheduled day decays gently (it never resets to 0) and the Boss heals a little.
  - **Zero-Energy Shield Mode** shrinks the day to a 5-minute quest and raises a Freeze Shield.
  - **Settings → Simulate 2 missed days** demos all of this in 10 seconds.
- **Goal-aware Stamina Potions.** A Lean potion for protein-dense meals on fat-loss goals, a Power potion for 20 g+ of protein on muscle or strength goals.
- **Zero-dropdown AI control.**
  - Multi-action logging: "3x8 incline db 20kg tough, also ate 200g paneer".
  - Instant edits: "wait that was 17.5kg".
  - Gym-chaos swaps: "bench khali ledu bro, cables matrame unnay, shoulder tight ga undi".
  - Goal and schedule changes, plus on-demand widgets: Plate Math, Timed Hold, Schedule Editor, Battle Receipt.
  - Every turn applies instantly and comes with a **1-tap Undo** (10-step stack).
- **Beginner-friendly Quest Card.** Shows the target, Ghost Rival, starter weight advice, and 3 tiny cues (Setup, Move, Avoid). A **Watch form** button builds the YouTube Shorts search link from the canonical English name, so it never breaks.
- **1-tap Gym/Room toggle and a 2-second soreness check-in.** "Cooked" or a sore joint lowers loads by 15% (without compounding), swaps harsh joint angles, and grants a Recovery Buff.
- **Built for first-timers.** A 7-step spotlight tour (in English, Hindi or Telugu) runs on the first visit and can be replayed from the **?** button. Every underlined stat explains itself on hover or tap, and clickable example commands sit under the command bar until you send your first message.
- **Trilingual.** The static UI ships in en-IN, hi-IN and te-IN. Dynamic cards are translated live by Mayura and cached. Coach replies use native Devanagari or Telugu script with English gym words, which also gives Bulbul crisp TTS.
- **Live "Powered by Sarvam" telemetry pill.** Shows the models used, per-model latency, tokens, cached tokens and the fast-path flag for every turn.
- **Never crashes offline.** If the backend is down or `SARVAM_API_KEY` is missing, a deterministic local engine still understands common logs ("3x8 bench 40kg", "12 min walk", "200g paneer", "undo", "how do I load 65kg?"). Every RPG mechanic keeps working.

---

## Sarvam AI products used (6 products, 1 key)

All six share a single `SARVAM_API_KEY`. It is only ever read from `backend/.env` on the server and is never sent to the browser.

| # | Product | Model ID | Endpoint / SDK call | Role in CoreQuest | Where it lives |
|---|---|---|---|---|---|
| 1 | **Sarvam Prism** | `sarvam-prism` | `POST /v2/systemone` · `sarvamai` `decisions.create` | ~44 ms intent router; a **0-LLM-token fast path** for Plate Math, Undo, Setup, Gym/Room and Zero-Energy (threshold ≥0.85 for English, ≥0.78 for Indic/code-mixed) | `backend/sarvam_client.py` → `route()` · `backend/main.py` → `fast_response()` · `backend/prompts.py` → `ROUTER_*` |
| 2 | **Sarvam 105B Conversations** | `sarvam-105b-conversations` | `POST /v2/chat/completions` · `openai` SDK (`base_url=https://api.sarvam.ai/v2`) | App controller returning strict JSON (`actions[]`, `spawnWidget`, `coachReply`, `bossTaunt`), plus 30-second weekly plan generation. Reasoning is always off on this variant. | `backend/sarvam_client.py` → `chat()` · `backend/main.py` → `llm_turn()`, `/api/generate-plan` · `backend/prompts.py` → `SYSTEM_PROMPT`, `PLAN_SYSTEM_PROMPT` |
| 3 | **Mayura** | `mayura:v1` | `POST /translate` · `sarvamai` `text.translate` (`mode="code-mixed"`, <1,000 chars per call) | Translates Quest Cards (name, starter advice, 3 cues) into hi-IN / te-IN, cached per exercise and language in `localStorage` | `backend/sarvam_client.py` → `translate()` · `backend/main.py` → `/api/translate-card` · `frontend/src/translation.ts` |
| 4 | **Saaras v4** | `saaras:v4` | `POST /speech-to-text` · `sarvamai` `speech_to_text.transcribe` (`mode="codemix"` + gym `keyterms`) | Optional mic: Hinglish/Tenglish speech becomes a transcript that feeds the same `/api/action` turn | `backend/sarvam_client.py` → `transcribe()` · `backend/main.py` → `/api/transcribe` · `backend/prompts.py` → `KEYTERMS` · `frontend/src/media.ts` |
| 5 | **Bulbul v4 Flash** | `bulbul:v4-flash` | `POST /text-to-speech` · `sarvamai` `text_to_speech.convert` (`language_code` en-IN/hi-IN/te-IN, speaker `shubh_enhi_ads`, `enable_preprocessing=True`, MP3) | Optional Voice ON: speaks the 2-sentence coach callout in your language | `backend/sarvam_client.py` → `tts()` · `backend/main.py` → `/api/action` · `frontend/src/audio.ts` |
| 6 | **Token Factory Vision** | `qwen38-27b` (fallback `glm5.3-flash`) | `POST /v2/chat/completions` with an inline `data:image/jpeg;base64,…` `image_url` block, JSON mode, and reasoning off (`"none"` for qwen, `"low"` for glm, which rejects `"none"`) | Optional camera: point at free gym equipment for a Chaos swap, or at a meal or thali for a Stamina Potion | `backend/main.py` → `vision_turn()` · `frontend/src/media.ts` → `compressImage()` (≤512 px JPEG) |

### ≤1,000-token turn budget (measured live)
- **Static, prefix-cacheable system prompt.** `prompts.SYSTEM_PROMPT` is byte-for-byte identical on every call: no timestamps and no user state. It measures about **530 tokens** on Sarvam's tokenizer (with the chat template), and after the first call Sarvam serves 510–700 prompt tokens from cache (₹0.25 per 1M tokens instead of ₹10).
- **Compact wire format.** The model speaks the spec's "compact JSON schema with short keys": short action names (`LOG`, `SWAP`, `SORE`, …) and value keys that carry the metric (`reps` / `secs` / `mins`). `backend/schemas.py` expands them back into the full action registry, so the frontend only ever sees canonical actions.
- **Compact `stateSummary` + user text + one language line** (~180 tokens). It holds only lang, persona, goals, readiness, sore, mode, `activeEx` and `lastSet`; logs and history are never sent. The per-turn `L=` line sits in the user message, so it never breaks the cache.
- **`max_tokens` is sized per request** (at most 350, typically about 300), so prompt plus completion stays ≤1,000. Measured 105B turns run **720–830 tokens**. Truncated JSON is repaired safely: a half-written action is dropped, never half-applied.
- **The Prism fast path costs 0 LLM tokens.** It takes about 60 ms when warm and ~1 s on a cold first call. Prism bills input tokens only (₹4 per 1M, output ₹0).
- **Lazy multimodal.** Saaras, Bulbul, vision and Mayura only fire on an explicit user action: tapping the mic, turning Voice ON, sending a photo, or switching language on an uncached card.

---

## Run it locally (Windows Command Prompt)

**Prerequisites:** Python 3.11+ and Node.js 20.19+ (or 22.12+), plus a Sarvam API key from https://dashboard.sarvam.ai. Every verified account gets free credits.

### 1. Get the code
```bat
git clone https://github.com/<your-username>/corequest-sarvam.git
cd corequest-sarvam
```

### 2. Backend (FastAPI on http://127.0.0.1:8000)
```bat
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
notepad .env
```
In Notepad, replace `your_sarvam_api_key_here` with your key so the line reads `SARVAM_API_KEY=sk_...`. Save and close. Then start the server:
```bat
.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

### 3. Frontend (Vite on http://localhost:5173), in a second cmd window
```bat
cd corequest-sarvam\frontend
npm install
npm run dev
```
Open **http://localhost:5173**. The dev server proxies `/api/*` to the backend, so no CORS setup is needed.

### 4. 60-second live smoke test, in a third cmd window, with the backend running
```bat
cd corequest-sarvam
backend\.venv\Scripts\python backend\smoke_test.py
```
The script exercises all six Sarvam products:
1. Prism fast path
2. 105B multi-action turn under the 1,000-token budget
3. Telugu and Hindi script replies
4. Mayura translation
5. Bulbul TTS
6. Saaras transcription of Bulbul's own audio
7. A vision turn
8. Plan generation

It prints the latency and tokens for each step and exits with code 1 if any check fails.

**Manual 60-second demo in the browser:**
1. Type `3x8 incline db 20kg tough, also ate 200g paneer`. You should see a PR crit, a Lean Stamina Potion, the Aura timer, and the telemetry pill showing Prism → 105B-Conv.
2. Type `how do I load 65kg?`. Plate Math appears with **fast path · 0 LLM tokens**.
3. Tap **हि** or **తె**. Mayura localizes the card.
4. Tap **Machine taken**. You get a live swap and the Watch form link updates.
5. Open **Settings** (the sliders icon) → **Simulate 2 missed days**, then tap **Zero-Energy**, then simulate again. The shield blocks the decay.
6. Turn on **Settings → Voice replies** and ask a question to hear Bulbul.

### Tests
```bat
cd corequest-sarvam\frontend
npm test
cd ..\backend
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q tests
```
- **Frontend:** 71 tests. Game math, the engine, the offline parser, the planner, and full-app jsdom integration tests against a mocked backend (including the first-run tour, tooltips and example commands).
- **Backend:** 31 tests, all Sarvam calls faked, so no key or network is needed.
- **Live:** `backend/smoke_test.py` passes 12/12 against the real Sarvam API, both locally and against the Vercel deployment.

---

## Deploy (HTTPS live link) on Vercel

The repo ships a `vercel.json` that uses **Vercel Services**, so one project serves both halves from one HTTPS origin. No CORS is needed, and the browser allows the mic and camera.

| Service | Root | What Vercel builds |
|---|---|---|
| `frontend` | `frontend/` | Vite: `npm run build` → static SPA on the CDN |
| `backend` | `backend/` | FastAPI (`main:app`): one Python 3.12 function serving `/api/*` |

Rewrites send `/api/*` to the backend (paths arrive unchanged, e.g. `/api/action`) and everything else to the frontend. Functions run in **Mumbai (`bom1`)**, next to Sarvam's API.

1. Sign in at https://vercel.com with GitHub, then choose **Add New… → Project → Import** `corequest-sarvam`.
2. Leave **Root Directory** at the repo root. Vercel reads `vercel.json` and lists the two services.
3. Under **Environment Variables**, add `SARVAM_API_KEY` with your key, then click **Deploy**.
4. Open the `https://<project>.vercel.app` URL. No login is required.
5. Run the live smoke test against it: `backend\.venv\Scripts\python backend\smoke_test.py https://<project>.vercel.app`

Every push to `main` redeploys automatically.

**Optional env vars:**
- `RATE_LIMIT_PER_MIN`: per-IP limit that protects your credits. Default 60.
- `BULBUL_SPEAKER`: default `shubh_enhi_ads`.

**Alternative (not test-built here): one Docker service on Render.** `Dockerfile` + `render.yaml` build the SPA and serve it from FastAPI. Use **New → Blueprint** on Render and set `SARVAM_API_KEY`.

---

## Architecture

```
React 19 + Vite 8 + TS 7 + Tailwind 4 SPA  (all game state in localStorage + 10-step undo)
  │  pure game math (gameMath.ts) · deterministic reducer (engine.ts) · offline parser (localParser.ts)
  │  60-exercise library + offline weekly planner (Gym/Room variants, joint-friendly swaps)
  │
  ├── POST /api/action          Prism router ─┬─> 0-LLM fast path (Plate Math / Undo / Setup / Gym-Room / Zero-Energy)
  │                                           └─> Sarvam-105B-Conversations JSON  (photo: qwen38-27b → glm5.3-flash)
  │                                               └─> optional Bulbul v4 Flash TTS
  ├── POST /api/generate-plan   Sarvam-105B picks library ids → client hydrates full quest cards
  ├── POST /api/translate-card  Mayura code-mixed (hi-IN / te-IN), cached per exercise
  └── POST /api/transcribe      Saaras v4 codemix + gym keyterms → feeds /api/action
```

The AI never mutates state directly. It returns typed actions (`LOG_SET`, `EDIT_LAST_SET`, `LOG_FOOD`, `SWAP_ACTIVE_EXERCISE`, `ADD_CUSTOM_EXERCISE`, `ACTIVATE_ZERO_ENERGY`, `TOGGLE_LOCATION_MODE`, `SET_SORENESS`, `UPDATE_SCHEDULE_AND_FOCUS`, `UPDATE_GOALS_AND_CONSTRAINTS`, `UNDO`, `ASK_COACH`). The frontend validates them and applies them in one deterministic reducer pass, as one undo snapshot per turn. Every number the player sees is computed locally.

```
corequest-sarvam/
├── backend/            FastAPI: main.py · sarvam_client.py · prompts.py · schemas.py · smoke_test.py · tests/
├── frontend/src/       App.tsx · api.ts · i18n.ts · translation.ts · media.ts · audio.ts · components/ · state/
├── vercel.json         Vercel Services: Vite frontend + FastAPI backend (bom1)
├── Dockerfile          alternative single-service build (SPA + API)
└── render.yaml         alternative Render blueprint
```

---

## Decisions where the spec was ambiguous or contradicted itself

- **`sarvamai>=0.1.53` → `>=0.1.52,<0.2`.** As of Dec 2026, 0.1.53 exists only as a pre-release (`0.1.53a1`), so `>=0.1.53` silently installs an alpha SDK. The REST fields used (`language_code`, JSON-array `keyterms`, Prism `criteria`) were checked against both the docs and SDK 0.1.52.
- **Plate Math plates.** The spec's code listed a 15 kg plate, but its own example, blueprint and copy all say "50 kg = 10 + 5 per side". The default set is therefore `[20, 10, 5, 2.5, 1.25]`, and a custom list can be passed in.
- **Boss HP 1,200 → 2,400 per session (`BASE_HP_PER_SESSION`).** With Momentum (up to 2.5x), weakness and crits stacked on the spec's 1,200, a weekly boss fell in about 1.3 sessions. At 2,400 it takes roughly 3 of the planned sessions. It's a one-line constant if you prefer the original.
- **Prompt ~530 tokens instead of ~380.** In a live 14-case EN/HI/TE eval, shorter variants scored 6–10/14 because the model described actions without emitting them, while this prompt scored 13–14/14 (it later grew by one clause that makes swaps always pick a different exercise for the muscle the user names). The strict ≤1,000-token turn budget is kept by sizing `max_tokens` per request rather than by starving the prompt.
- **Language is enforced, not hoped for.**
  - A per-turn `L=` line names the reply script.
  - The server checks the script of every reply; a wrong one (e.g. Marathi for an English UI, or romanized Telugu) is re-rendered by Mayura.
  - A wrong-language boss taunt is dropped.
- **Schedules and plans use day names** ("Wed", "Sun"), because live outputs mixed Sun=0 and Mon=0 numbering.
- **Deterministic backstops on the AI's actions.** Seen live and now enforced in code:
  - `EDIT_LAST_SET` needs a real correction cue (the model sometimes read "last rep was rough" as an edit).
  - A set is only logged when the user reports one (numbers or a done-word: "did", "kiya", "chesa"), and a meal only when it was eaten ("ate", "khaya", "tinnanu", a quantity, or a meal time). Live, "skip this exercise" came back with an invented set and a protein question with an invented meal. The numbers the user typed always win (live, the model once logged "3x8 incline db 20kg" as 1×10 with no weight). Negated clauses ("I can't do 3x10", "I'm allergic to paneer") never become logs, and a soreness check-in needs the user to say how they feel (live, "I can't do the treadmill walk today" came back with an invented "legs (DOMS)" check-in).
  - An obvious set or meal the model skipped ("3x8 incline db 20kg", "ate 200g paneer") is added by the offline parser, but only when the model did nothing else with the message.
  - A swap always changes the exercise, on the muscle of the exercise the user named ("I can't do cable rows" replaces the rows, not the exercise in progress), never repeats one already on today's list or one swapped away earlier that day, and is joint-friendly when the user mentions pain. Live, the model often "swapped" to the exercise already in progress, and once swapped back rows for an already-finished chest press; the library's same-muscle pick on free equipment replaces such picks. When the model only talks about a swap, the app makes it, and when it misses a sore spot ("my shoulder hurts"), the app records the check-in first so loads drop and the swap is joint-friendly.
  - Prism's instant answers need a matching word too: live, "skip this exercise" was routed to Undo with high confidence. Room mode is only switched on when the user says where they train ("I don't have dumbbells" is a swap).
- **Small rule fixes:**
  - Standard meals give the +10% their label promises; the spec's formula gave +15%.
  - Cardio damage counts sets × minutes.
  - Momentum gain is capped at +20 per day, per the spec's "capped per session".
  - A Freeze Shield absorbs the next 2 missed scheduled days.
- **Recovery Buff (+10%).** The spec names this buff but doesn't define it. +10% offsets the ~8% damage you lose from the −15% load (damage scales with √load).
- **Cards stay canonical English.** Sarvam-105B writes exercise cards in English, and Mayura localizes them (cached). The coach reply and boss taunt come back directly in Devanagari or Telugu script.
- **Additions the spec's features needed to work across days:**
  - A stored weekly plan, a daily rollover, and protected free-day decay that never double-penalizes.
  - Undo-safe `EDIT_LAST_SET` bookkeeping.
  - A deterministic macro table for common Indian foods, so "200g paneer" reliably earns its Lean potion.
  - An offline command parser.

## Security & privacy
- No keys in the repo. `.env` is git-ignored and only `.env.example` (a placeholder) is committed.
- The browser never sees the key. All Sarvam calls are server-side.
- The CORS allowlist, per-IP rate limiting and request-size limits are set in `backend/main.py`.
- All workout data stays in your browser's `localStorage`.
