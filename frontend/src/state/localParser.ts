// Offline command engine: when the Sarvam backend is unreachable (or the API
// key is missing), common gym-floor messages are still understood locally so
// every deterministic RPG mechanic stays playable. Output has the exact same
// shape as POST /api/action, so one reducer handles both paths.
import { findLibraryBySlang, gymAlternativeFor, LIB_BY_ID } from "./exerciseLibrary";
import { excludedLibraryIds, localResponse } from "./engine";
import { mentionsSwap, NEGATED, swapRequestTarget } from "./intent";
import { msg } from "./messages";
import { estimateMeal } from "./nutrition";
import { questFromLibrary } from "./planner";
import type { ActionResponse, AiAction, AppState } from "./types";

const NUM = String.raw`(\d+(?:\.\d+)?)`;

function rpeFromText(t: string): number | undefined {
  if (/\b(rough|tough|hard|brutal|heavy|grind|rpe ?9|mushkil|kashtam)\b/.test(t)) return 9;
  if (/\b(easy|light|smooth|asaan|easy ga)\b/.test(t)) return 6;
  const m = t.match(/rpe\s*(\d+(?:\.5)?)/);
  return m ? Number(m[1]) : undefined;
}

function kgFrom(t: string): number | undefined {
  const m = t.match(new RegExp(`${NUM}\\s*(?:kg|kgs|kilo|kilos|किलो|కిలో)`));
  return m ? Number(m[1]) : undefined;
}

function parseSet(clause: string, state: AppState): AiAction | null {
  const t = clause.toLowerCase();
  const active = state.session.todayExercises[state.session.activeExerciseIndex];
  // 3x8, 3 x 8, 3×8, 3*8, 3x30s, 3x45 sec
  const sx = t.match(new RegExp(`(\\d{1,2})\\s*[x×*]\\s*${NUM}\\s*(s|sec|secs|seconds|min|mins|minutes)?\\b`));
  // 12 min incline walk / 20 minutes bike
  const mins = t.match(new RegExp(`${NUM}\\s*(min|mins|minute|minutes)\\b`));
  // 45s plank / 60 sec hold
  const secs = t.match(new RegExp(`${NUM}\\s*(s|sec|secs|seconds)\\b(?!\\w)`));
  const lib = findLibraryBySlang(t);
  const name = lib?.englishName ?? (active && /\b(this|it|same|isko|idi)\b/.test(t) ? active.englishName : undefined);

  if (sx) {
    const unit = sx[3] ?? "";
    const metric = unit.startsWith("s") ? "seconds" : unit.startsWith("m") ? "minutes" : lib?.metric ?? active?.metric ?? "reps";
    return {
      type: "LOG_SET",
      exercise: name ?? active?.englishName ?? "Bonus Move",
      metric,
      sets: Number(sx[1]),
      value: Number(sx[2]),
      weightKg: metric === "reps" ? (kgFrom(t) ?? undefined) : null,
      rpe: rpeFromText(t),
    };
  }
  if (mins && (lib?.metric === "minutes" || /\b(walk|run|bike|cycle|row|cardio|jog|treadmill|stairs|skipping)\b/.test(t))) {
    return {
      type: "LOG_SET",
      exercise: lib?.metric === "minutes" ? lib.englishName : "Cardio Block",
      category: "cardio_burn",
      muscleGroup: "cardio",
      metric: "minutes",
      sets: 1,
      value: Number(mins[1]),
      weightKg: null,
      rpe: rpeFromText(t),
    };
  }
  if (secs && (lib?.metric === "seconds" || /\b(hold|plank|l sit|l-sit|hang)\b/.test(t))) {
    return {
      type: "LOG_SET",
      exercise: lib?.englishName ?? "Timed Hold",
      metric: "seconds",
      sets: 1,
      value: Number(secs[1]),
      weightKg: null,
      rpe: rpeFromText(t),
    };
  }
  return null;
}

// A meal is only logged when it was eaten ("ate", "khaya", "tinnanu") or comes with a quantity
// ("200g paneer", "2 roti"): "I'm allergic to paneer" or "is dal good?" is not a meal.
const EATEN =
  /\b(ate|eaten|had|have had|finished|drank|drunk|khaya|khaaya|kha liya|khayi|piya|pi liya|tinna|tinnanu|tinnaanu|thinnanu|tagina|tagaanu|taagaanu)\b|खाया|खा लिया|खाई|पिया|తిన్నా|తిన్నాను|తాగాను/i;
const QUANTITY = /^\s*\d+(\.\d+)?\s*(g|gm|gms|grams|ml|scoops?|cups?|bowls?|plates?|pieces?|pcs|slices?)?\s+\S|\d+(\.\d+)?\s*(g|gm|gms|grams|ml|scoops?)\b/i;

function parseFood(clause: string): AiAction | null {
  if (!EATEN.test(clause) && !QUANTITY.test(clause)) return null;
  const est = estimateMeal(clause);
  if (!est) return null;
  const grams = clause.match(new RegExp(`${NUM}\\s*(g|gm|gms|grams|ml)\\b`, "i"));
  return {
    type: "LOG_FOOD",
    item: clause.trim().slice(0, 80),
    grams: grams ? Number(grams[1]) : est.grams ?? null,
    estimatedProteinG: est.proteinG,
    estimatedCalories: est.calories,
  };
}

function parseEdit(t: string, state: AppState): AiAction | null {
  if (!/\b(make (that|it)|change (that|it)|wait|actually|not\b|was it|correction|fix)\b/.test(t)) return null;
  const last = state.logs.sets[state.logs.sets.length - 1];
  if (!last) return null;
  // "17.5kg not 20kg" / "not 20, it was 17.5kg": ignore numbers right after "not".
  const kgs = [...t.matchAll(new RegExp(`(not\\s+)?${NUM}\\s*(?:kg|kgs|kilo|kilos)`, "g"))].filter((m) => !m[1]).map((m) => Number(m[2]));
  const kg = kgs.length ? kgs[0] : undefined;
  const s = t.match(new RegExp(`${NUM}\\s*(s|sec|secs|seconds)\\b`));
  const m = t.match(new RegExp(`${NUM}\\s*(min|mins|minutes)\\b`));
  const reps = t.match(new RegExp(`${NUM}\\s*(reps?)\\b`));
  if (kg !== undefined) return { type: "EDIT_LAST_SET", weightKg: kg };
  if (s && last.metric === "seconds") return { type: "EDIT_LAST_SET", value: Number(s[1]) };
  if (m && last.metric === "minutes") return { type: "EDIT_LAST_SET", value: Number(m[1]) };
  if (reps) return { type: "EDIT_LAST_SET", value: Number(reps[1]) };
  return null;
}

const SPLIT = /,|;|\band also\b|\balso\b|\band\b|\baur\b|\bmariyu\b|\bthen\b|\+|और|మరియు/;

export function parseLocalCommand(text: string, state: AppState): ActionResponse {
  const t = text.trim().toLowerCase();
  const active = state.session.todayExercises[state.session.activeExerciseIndex];

  if (/^(undo|undo that|revert|cancel that|go back|wapas|back)\b/.test(t)) return localResponse([{ type: "UNDO" }]);

  if (/\b(load|plates?|plate math)\b/.test(t)) {
    const nums = [...t.matchAll(new RegExp(`${NUM}\\s*(?:kg|kgs|kilo)?`, "g"))].map((m) => Number(m[1])).filter((n) => n >= 10 && n <= 500);
    const bar = t.match(new RegExp(`${NUM}\\s*(?:kg)?\\s*bar\\b`));
    const barKg = bar && [10, 15, 20].includes(Number(bar[1])) ? Number(bar[1]) : 20;
    const target = nums.find((n) => !(bar && n === Number(bar[1])));
    if (target !== undefined) {
      return localResponse([], { coachReply: msg("coach.plate"), spawnWidget: { type: "PLATE_MATH", data: { targetKg: target, barKg } } });
    }
  }

  if (/\b(setup|set up|build (me )?(a |my )?plan|new plan|beginner|plan banao)\b/.test(t)) {
    return localResponse([], { coachReply: msg("coach.setup"), spawnWidget: { type: "BEGINNER_SETUP", data: {} } });
  }

  if (/\b(zero energy|zero-energy|exhausted|no energy|so tired|too tired|wiped|thak gaya|thak gayi|thaka|alasipoya|energy ledu)\b/.test(t)) {
    return localResponse([{ type: "ACTIVATE_ZERO_ENERGY" }], { coachReply: msg("coach.zeroEnergy"), bossTaunt: msg("taunt.shield") });
  }

  if (/\b(room|home|ghar|intlo|hotel|hostel)\b/.test(t) && /\b(mode|today|workout|only|training|switch|aaj|ivala)\b/.test(t)) {
    return localResponse([{ type: "TOGGLE_LOCATION_MODE", mode: "room" }], { coachReply: msg("coach.room") });
  }
  if (/\b(back (at|to|in) (the )?gym|gym mode|at the gym)\b/.test(t)) {
    return localResponse([{ type: "TOGGLE_LOCATION_MODE", mode: "gym" }], { coachReply: msg("coach.gym") });
  }

  const actions: AiAction[] = [];
  const edit = parseEdit(t, state);
  if (edit) actions.push(edit);
  else {
    for (const clause of t.split(SPLIT).map((c) => c.trim()).filter(Boolean)) {
      // "I can't do 3x10", "skipped breakfast", "swap the 3x10 incline": not logs.
      if (NEGATED.test(clause) || mentionsSwap(clause)) continue;
      const set = parseSet(clause, state);
      if (set) {
        actions.push(set);
        continue;
      }
      const food = parseFood(clause);
      if (food) actions.push(food);
    }
  }

  const list = state.session.todayExercises;
  const swapIdx = edit ? -1 : swapRequestTarget(t, list, state.session.activeExerciseIndex);
  const sore = t.match(/\b(shoulder|knee|lower back|back|elbow|wrist|hip|neck)s?\b.*\b(tight|sore|pain|hurt|hurts|dard|noppi)\b|\b(tight|sore|pain|dard|noppi)\b.*\b(shoulder|knee|lower back|back|elbow|wrist|hip|neck)s?\b/);
  // "my shoulder doesn't hurt anymore" is the opposite of a sore spot.
  const healed = /\b(doesn['’]?t|does not|isn['’]?t|is not|no longer|not (sore|tight|hurting)|any ?more|better now|feels? (fine|good|better))\b/.test(t);
  if (sore && !healed) {
    const part = (sore[1] ?? sore[4] ?? "").trim();
    actions.push({ type: "SET_SORENESS", readiness: state.session.readiness, soreMuscles: [...state.session.soreMuscles, part] });
  }
  // "Bench is taken", "I can't do cable rows", "swap this": a same-muscle exercise on free gear.
  if (swapIdx >= 0) {
    const target = list[swapIdx];
    const room = state.session.locationMode === "room";
    const lib = gymAlternativeFor(target, {
      room,
      jointFriendly: !!sore || state.profile.constraints.includes("joint_friendly"),
      excludeIds: excludedLibraryIds(state),
    });
    if (lib) {
      const q = questFromLibrary(lib, state.profile, { sets: target.targetSets });
      actions.push({
        type: "SWAP_ACTIVE_EXERCISE",
        target: target.englishName,
        exercise: {
          englishName: q.englishName,
          category: q.category,
          muscleGroup: q.muscleGroup,
          metric: q.metric,
          targetSets: q.targetSets,
          targetValue: q.targetValue,
          targetWeightKg: q.targetWeightKg ?? null,
          restSeconds: q.restSeconds,
          starterAdvice: q.starterAdvice,
          cues: q.cues,
        },
      });
      return localResponse(actions, { coachReply: msg("coach.swapped", { name: q.englishName }) });
    }
  }

  if (actions.length) return localResponse(actions);

  // Questions / anything else: answer from the active card's own cues.
  if (active) {
    const lib = active.libraryId ? LIB_BY_ID[active.libraryId] : undefined;
    const cues = lib?.cues ?? active.cues;
    return localResponse([{ type: "ASK_COACH" }], { coachReply: msg("coach.offlineTip", { setup: cues.setup, avoid: cues.avoid }) });
  }
  return localResponse([{ type: "ASK_COACH" }], { coachReply: msg("coach.offlineUnknown") });
}
