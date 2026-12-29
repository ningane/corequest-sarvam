// Deterministic intent helpers shared by the offline parser and the AI backstops: which of
// today's exercises the user named, whether they are asking to swap one ("I can't do rows",
// "bench is taken", "skip this"), and whether a clause is negated, so "I can't do 3x10" or
// "I'm allergic to paneer" is never logged as a set or a meal.
import { SLANG } from "./exerciseLibrary";
import { ghostKey } from "./gameMath";
import type { ExerciseQuest } from "./types";

const APOS = "['’]?";

/** "can't / didn't / skip / nahi / ledu ..." anywhere in a clause. */
export const NEGATED = new RegExp(
  String.raw`\b(can${APOS}t|cannot|can not|couldn${APOS}t|could not|unable|not able|won${APOS}t|will not|don${APOS}t|do not|didn${APOS}t|did not|never|skip|skipping|skipped|avoid|allergic|nahi|nahin|nai|ledu|leka|kaadu|kadu|raadu|vaddu|kudaradu)\b|नहीं|नही|లేదు|కాదు|రాదు|వద్దు`,
  "i",
);

/** Saying they can't or won't do an exercise, or asking for a different one. */
const INABILITY = new RegExp(
  String.raw`\b(can${APOS}t(?!\s+(wait|believe|stop|complain|lie))|cannot|can not|couldn${APOS}t|unable|not able|don${APOS}t (like|want)|do not (like|want)|hate|skip|nahi (ho|kar|hota|hoga|chahiye)|ledu|cheyalenu|cheyyalenu|cheyaleka|cheyyaleka|raadu|vaddu)\b|नहीं (हो|कर)|చేయలేను|చేయలేక|రాదు|వద్దు`,
  "i",
);
const SWAP_WORD =
  /\b(swap|switch|replace|substitute|alternative|instead|something else|another exercise|different exercise|other exercise|badlo|badal do|badal de|maarchu|marchu)\b|बदल|బదులు|మార్చు/i;

/** Asks for a different exercise ("swap", "replace", "instead"): such a clause is never a log. */
export function mentionsSwap(text: string): boolean {
  return SWAP_WORD.test(text);
}

/** Busy equipment ("bench is taken", "khali nahi"). */
export const BUSY = /\b(taken|busy|occupied|in use|not free|khali nahi|khaali nahi|khali ledu|full|crowded)\b/i;

/** About the plan, schedule or settings rather than an exercise ("switch my rest day", "room mode"). */
const NOT_ABOUT_EXERCISE =
  /\b(rest days?|free days?|days? off|off days?|schedule|goals?|plan|language|voice|coach style|persona|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|mode)\b/i;

/** Points at the current exercise without naming it. */
const DEICTIC = /\b(this|it|that one|this one|exercise|move|machine|bench|equipment|gear|isko|isse|ye|yeh|idi|ee|deeni)\b/i;

// Generic words that do not identify an exercise on their own ("incline", "dumbbell").
const GENERIC = new Set(["dumbbell", "barbell", "cable", "machine", "seated", "standing", "incline", "decline", "flat", "one", "arm", "single", "leg", "bodyweight", "weighted"]);

/** Index of an unfinished exercise from today's list that the text names, or -1. */
export function findNamedQuest(text: string, list: ExerciseQuest[]): number {
  const hay = ` ${ghostKey(text)} `;
  if (!hay.trim()) return -1;
  const open = list.map((q, i) => ({ q, i })).filter(({ q }) => q.completedSets < q.targetSets);
  if (!open.length) return -1;
  // 1) the full English name
  for (const { q, i } of open) {
    const k = ghostKey(q.englishName);
    if (k && hay.includes(` ${k} `)) return i;
  }
  // 2) gym slang for a library exercise ("cable rows", "rdl", "incline press"); longest phrase wins
  let best = { i: -1, len: 0 };
  for (const [phrase, id] of SLANG) {
    const p = ` ${ghostKey(phrase)} `;
    if (p.trim().length < 3 || p.length <= best.len || !hay.includes(p)) continue;
    const hit = open.find(({ q }) => q.libraryId === id);
    if (hit) best = { i: hit.i, len: p.length };
  }
  if (best.i >= 0) return best.i;
  // 3) one distinctive word of the name ("rows", "deadlift", "plank"); a tie means it's ambiguous
  let top = { i: -1, score: 0 };
  for (const { q, i } of open) {
    const words = ghostKey(q.englishName)
      .split(" ")
      .filter((w) => w.length >= 3 && !GENERIC.has(w));
    const score = words.filter((w) => hay.includes(` ${w} `)).length;
    if (score > top.score) top = { i, score };
    else if (score > 0 && score === top.score) top = { i: -1, score };
  }
  return top.i;
}

/**
 * Which exercise a swap request is about, or -1 when the text is not a swap request.
 * "Swap / switch / replace / instead" and busy equipment always count. "I can't do X" counts
 * when it names an exercise (or says "this") and has no numbers: "I can't do 3x10" is about
 * reps or load, which the coach answers instead.
 */
export function swapRequestTarget(text: string, list: ExerciseQuest[], activeIdx: number): number {
  const busy = BUSY.test(text);
  const explicit = SWAP_WORD.test(text) || busy;
  const unable = INABILITY.test(text) && !/\d/.test(text);
  if ((!explicit && !unable) || NOT_ABOUT_EXERCISE.test(text)) return -1;
  const named = findNamedQuest(text, list);
  if (named >= 0) return named;
  const active = list[activeIdx];
  const current = active && active.completedSets < active.targetSets ? activeIdx : list.findIndex((q) => q.completedSets < q.targetSets);
  if (current < 0) return -1;
  return busy || DEICTIC.test(text) ? current : -1;
}
