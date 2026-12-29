// Canonical vocabularies + normalizers. Everything the AI (or a user) types is
// mapped onto these ids before it touches game state, so matching for Boss
// weakness / armor / bounty never depends on exact LLM wording.
import type { Constraint, Goal, LocationMode, MuscleGroup, Readiness } from "./types";

export const MUSCLE_GROUPS: MuscleGroup[] = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "glutes",
  "core",
  "full_body",
  "cardio",
  "mobility",
];

const MUSCLE_SYNONYMS: Record<string, MuscleGroup> = {
  chest: "chest",
  pecs: "chest",
  pec: "chest",
  "upper chest": "chest",
  "lower chest": "chest",
  back: "back",
  lats: "back",
  lat: "back",
  "upper back": "back",
  "lower back": "back",
  "mid back": "back",
  traps: "back",
  rhomboids: "back",
  posture: "back",
  shoulders: "shoulders",
  shoulder: "shoulders",
  delts: "shoulders",
  delt: "shoulders",
  deltoids: "shoulders",
  "rear delts": "shoulders",
  "side delts": "shoulders",
  arms: "arms",
  arm: "arms",
  biceps: "arms",
  bicep: "arms",
  triceps: "arms",
  tricep: "arms",
  forearms: "arms",
  forearm: "arms",
  legs: "legs",
  leg: "legs",
  quads: "legs",
  quad: "legs",
  quadriceps: "legs",
  hamstrings: "legs",
  hamstring: "legs",
  calves: "legs",
  calf: "legs",
  "lower body": "legs",
  glutes: "glutes",
  glute: "glutes",
  hips: "glutes",
  hip: "glutes",
  butt: "glutes",
  "glutes legs": "glutes",
  core: "core",
  abs: "core",
  ab: "core",
  obliques: "core",
  abdominals: "core",
  "core posture": "core",
  "full body": "full_body",
  fullbody: "full_body",
  "total body": "full_body",
  "whole body": "full_body",
  cardio: "cardio",
  conditioning: "cardio",
  heart: "cardio",
  endurance: "cardio",
  burn: "cardio",
  mobility: "mobility",
  flexibility: "mobility",
  stretching: "mobility",
  stretch: "mobility",
  skills: "mobility",
  skill: "mobility",
  calisthenics: "mobility",
  "flexibility skills": "mobility",
};

function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[_\-/&+]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeMuscle(raw: unknown): MuscleGroup | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const c = clean(raw);
  if (MUSCLE_SYNONYMS[c]) return MUSCLE_SYNONYMS[c];
  const words = c.split(" ");
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    if (MUSCLE_SYNONYMS[w]) return MUSCLE_SYNONYMS[w];
  }
  return null;
}

export function normalizeMuscleList(raw: unknown, max = 6): MuscleGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: MuscleGroup[] = [];
  for (const item of raw) {
    const m = normalizeMuscle(item);
    if (m && !out.includes(m)) out.push(m);
    if (out.length >= max) break;
  }
  return out;
}

// Setup "Focus Areas" chips -> canonical muscles (Boss 2x Weakness).
export const FOCUS_AREAS: Array<{ id: string; muscles: MuscleGroup[] }> = [
  { id: "full_body", muscles: ["full_body"] },
  { id: "glutes_legs", muscles: ["glutes", "legs"] },
  { id: "upper_body", muscles: ["chest", "back", "shoulders", "arms"] },
  { id: "core_posture", muscles: ["core", "back"] },
  { id: "flex_skills", muscles: ["mobility"] },
];

// 2-second check-in sore tags -> muscle groups whose loads get scaled / swapped.
export const SORE_TAGS: Array<{ id: string; affects: MuscleGroup[] }> = [
  { id: "shoulders", affects: ["shoulders", "chest", "arms"] },
  { id: "lower_back", affects: ["back", "legs", "glutes", "full_body"] },
  { id: "knees", affects: ["legs", "glutes", "cardio"] },
  { id: "elbows_wrists", affects: ["arms", "chest", "shoulders"] },
  { id: "hips", affects: ["glutes", "legs", "mobility"] },
  { id: "neck", affects: ["shoulders", "back"] },
  { id: "legs_doms", affects: ["legs", "glutes"] },
  { id: "chest", affects: ["chest"] },
  { id: "back", affects: ["back"] },
];

const SORE_SYNONYMS: Record<string, string> = {
  shoulder: "shoulders",
  shoulders: "shoulders",
  delts: "shoulders",
  "lower back": "lower_back",
  "lower_back": "lower_back",
  "low back": "lower_back",
  kamar: "lower_back",
  waist: "lower_back",
  knee: "knees",
  knees: "knees",
  elbow: "elbows_wrists",
  elbows: "elbows_wrists",
  wrist: "elbows_wrists",
  wrists: "elbows_wrists",
  "elbows wrists": "elbows_wrists",
  hip: "hips",
  hips: "hips",
  neck: "neck",
  traps: "neck",
  legs: "legs_doms",
  leg: "legs_doms",
  quads: "legs_doms",
  hamstrings: "legs_doms",
  calves: "legs_doms",
  "legs doms": "legs_doms",
  doms: "legs_doms",
  chest: "chest",
  pecs: "chest",
  back: "back",
  lats: "back",
  "upper back": "back",
};

export function normalizeSoreTag(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const c = clean(raw);
  if (SORE_SYNONYMS[c]) return SORE_SYNONYMS[c];
  if (SORE_TAGS.some((t) => t.id === c.replace(/ /g, "_"))) return c.replace(/ /g, "_");
  const words = c.split(" ");
  for (const w of words) if (SORE_SYNONYMS[w]) return SORE_SYNONYMS[w];
  return null;
}

export function normalizeSoreList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const tag = normalizeSoreTag(item);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, 5);
}

export function soreAffects(muscleGroup: string, soreTags: string[]): boolean {
  const m = normalizeMuscle(muscleGroup) ?? muscleGroup;
  return soreTags.some((tag) => {
    const def = SORE_TAGS.find((t) => t.id === tag);
    return def ? def.affects.includes(m as MuscleGroup) : tag === m;
  });
}

export const GOALS: Goal[] = ["get_stronger", "build_muscle", "lose_fat", "stamina", "mobility_calisthenics"];

const GOAL_SYNONYMS: Array<[Goal, string[]]> = [
  ["get_stronger", ["get stronger", "stronger", "strength", "strong", "powerlifting", "heavy"]],
  ["build_muscle", ["build muscle", "muscle", "hypertrophy", "bulk", "size", "gain muscle", "mass"]],
  ["lose_fat", ["lose fat", "fat loss", "fat", "cut", "cutting", "weight loss", "lose weight", "shred", "lean"]],
  ["stamina", ["stamina", "conditioning", "cardio", "endurance", "fitness"]],
  ["mobility_calisthenics", ["mobility", "calisthenics", "flexibility", "skills", "skill", "stretch"]],
];

export function normalizeGoal(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const c = clean(raw);
  const direct = GOALS.find((g) => clean(g) === c);
  if (direct) return direct;
  for (const [goal, words] of GOAL_SYNONYMS) {
    if (words.some((w) => c === w || c.includes(w))) return goal;
  }
  // Spec allows custom free-text goals.
  return raw.trim().slice(0, 40);
}

export function normalizeGoals(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const g of raw) {
    const n = normalizeGoal(g);
    if (n && !out.includes(n)) out.push(n);
    if (out.length >= 2) break;
  }
  return out;
}

export const CONSTRAINTS: Constraint[] = ["short_time", "joint_friendly", "desk_posture", "mixed_days", "no_jumping"];

const CONSTRAINT_SYNONYMS: Array<[Constraint, string[]]> = [
  ["short_time", ["short time", "short on time", "short", "busy", "quick", "express", "30 min", "time"]],
  ["joint_friendly", ["joint friendly", "joint", "low impact", "joints", "gentle", "knee friendly"]],
  ["desk_posture", ["desk posture", "desk", "posture", "office", "laptop"]],
  ["mixed_days", ["mixed days", "mixed gym home", "mixed", "home days"]],
  ["no_jumping", ["no jumping", "no jumps", "jumping", "no jump"]],
];

export function normalizeConstraints(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const c = clean(item);
    const hit = CONSTRAINTS.find((k) => clean(k) === c) ??
      CONSTRAINT_SYNONYMS.find(([, words]) => words.some((w) => c === w || c.includes(w)))?.[0];
    const value = hit ?? item.trim().slice(0, 40);
    if (value && !out.includes(value)) out.push(value);
  }
  return out.slice(0, 5);
}

export function normalizeReadiness(raw: unknown): Readiness | null {
  if (typeof raw !== "string") return null;
  const c = clean(raw);
  if (["cooked", "tired", "exhausted", "low", "bad", "dead", "drained", "wiped"].some((w) => c.includes(w))) return "cooked";
  if (["locked in", "lockedin", "locked", "great", "fresh", "high", "good", "strong", "pumped"].some((w) => c.includes(w)))
    return "locked_in";
  if (["mid", "ok", "okay", "average", "medium", "fine", "normal"].some((w) => c.includes(w))) return "mid";
  return null;
}

export function normalizeLocation(raw: unknown): LocationMode | null {
  if (typeof raw !== "string") return null;
  const c = clean(raw);
  if (["room", "home", "house", "ghar", "intlo", "hostel", "hotel", "bodyweight", "no equipment"].some((w) => c.includes(w)))
    return "room";
  if (c.includes("gym")) return "gym";
  return null;
}

export function normalizeCategory(raw: unknown): "strength" | "hypertrophy" | "cardio_burn" | "mobility_skill" | null {
  if (typeof raw !== "string") return null;
  const c = clean(raw);
  if (c.includes("strength") || c.includes("power") || c.includes("heavy")) return "strength";
  if (c.includes("hypertrophy") || c.includes("muscle") || c.includes("accessory")) return "hypertrophy";
  if (c.includes("cardio") || c.includes("burn") || c.includes("condition")) return "cardio_burn";
  if (c.includes("mobility") || c.includes("skill") || c.includes("hold") || c.includes("stretch")) return "mobility_skill";
  return null;
}

export function normalizeMetric(raw: unknown): "reps" | "seconds" | "minutes" | null {
  if (typeof raw !== "string") return null;
  const c = clean(raw);
  if (c.startsWith("rep")) return "reps";
  if (c.startsWith("sec") || c === "s" || c.includes("hold")) return "seconds";
  if (c.startsWith("min") || c === "m") return "minutes";
  return null;
}
