// Pure-frontend game math (spec Part 2 §6). Every number the player sees is
// computed here, locally and deterministically: instant and tamper-proof.
import type {
  AppState,
  DamageMultipliers,
  DamageTag,
  GhostRecord,
  MealLog,
  SetLog,
  UserProfile,
} from "./types";

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ---------------------------------------------------------------------------
// A. Fair weekly Boss HP scaling
// ---------------------------------------------------------------------------
// Balance note: the spec's 1200 HP/session was calibrated against *base*
// damage. Once Momentum (up to 2.5x), 2x Weakness and PR Crits stack, a 1200
// boss fell in ~1.3 sessions. 2400 keeps it a real weekly fight (~3 of the
// planned sessions) while busy users can still finish it.
export const BASE_HP_PER_SESSION = 2400;

export function calculateWeeklyBossHp(profile: Pick<UserProfile, "sessionMinutes" | "trainingDaysPerWeek">): number {
  const basePerSession = BASE_HP_PER_SESSION;
  const durationScale = profile.sessionMinutes / 45; // 25m -> 0.56x, 45m -> 1.0x, 60m -> 1.33x
  const days = clamp(Math.round(profile.trainingDaysPerWeek) || 1, 1, 7);
  return Math.round(basePerSession * days * durationScale);
}

// ---------------------------------------------------------------------------
// Momentum (anti-streak flywheel)
// ---------------------------------------------------------------------------
export const MOMENTUM_GAIN_PER_SET = 4;
export const MOMENTUM_DAILY_GAIN_CAP = 20; // "capped per session so users cannot spam 1-rep logs"
export const MOMENTUM_FLOOR = 15;
export const BOSS_REGEN_PCT = 0.08;

export function momentumMultiplier(score: number): number {
  return +(1.0 + (clamp(score, 0, 100) / 100) * 1.5).toFixed(2);
}

export function decayPenalty(profile: Pick<UserProfile, "experience">): number {
  return profile.experience === "returning" ? 8 : 12;
}

/**
 * Applies ONE missed scheduled training day to a mutable draft.
 * Freeze Shield charges absorb the day; otherwise gentle decay with a soft
 * floor at 15% (never resets to 0) and the Boss heals slightly.
 */
export function applyMissedDay(draft: AppState): { shielded: boolean; momentumLost: number; hpHealed: number } {
  if (draft.boss.freezeShieldActive && draft.boss.freezeShieldCharges > 0) {
    draft.boss.freezeShieldCharges -= 1;
    if (draft.boss.freezeShieldCharges <= 0) {
      draft.boss.freezeShieldActive = false;
      draft.boss.freezeShieldCharges = 0;
    }
    return { shielded: true, momentumLost: 0, hpHealed: 0 };
  }
  const before = draft.momentum.score;
  const after = before > MOMENTUM_FLOOR ? Math.max(MOMENTUM_FLOOR, before - decayPenalty(draft.profile)) : before;
  draft.momentum.score = after;
  draft.momentum.multiplier = momentumMultiplier(after);

  let hpHealed = 0;
  if (!draft.boss.defeatedAt) {
    const healed = Math.min(draft.boss.maxHp, draft.boss.currentHp + Math.round(draft.boss.maxHp * BOSS_REGEN_PCT));
    hpHealed = healed - draft.boss.currentHp;
    draft.boss.currentHp = healed;
  }
  return { shielded: false, momentumLost: before - after, hpHealed };
}

// ---------------------------------------------------------------------------
// B. Metric-aware Boss damage (lifts, holds & cardio burn)
// ---------------------------------------------------------------------------
export const RECOVERY_BUFF_MULT = 1.1; // compensates the -15% recovery load (~-8% dmg via sqrt)
export const COMBO_WINDOW_MS = 4 * 60 * 1000;

export function potionMultiplier(type: MealLog["potionType"] | null | undefined): number {
  if (!type) return 1.0;
  return type === "standard" ? 1.1 : 1.15;
}

export function staminaMultiplier(session: AppState["session"]): number {
  if (!session.staminaBuffActive) return 1.0;
  // Spec label says "Stamina Refill (+10%)" for standard meals; honour it.
  return potionMultiplier(session.staminaPotionType ?? "lean_stamina");
}

/** Back-to-back sets build a Combo Multiplier for stamina-goal players (spec Part 1 table). */
export function comboFor(
  profile: Pick<UserProfile, "goals">,
  combo: { count: number; lastTs: number },
  ts: number,
): { mult: number; nextCount: number } {
  if (!profile.goals.includes("stamina")) return { mult: 1.0, nextCount: 0 };
  const chained = combo.lastTs > 0 && ts - combo.lastTs >= 0 && ts - combo.lastTs <= COMBO_WINDOW_MS;
  const nextCount = chained ? combo.count + 1 : 1;
  return { mult: +Math.min(1.3, 1 + 0.1 * (nextCount - 1)).toFixed(2), nextCount };
}

export function baseDamage(log: Pick<SetLog, "metric" | "sets" | "value" | "weightKg" | "rpe">): number {
  const effectiveLoad = log.weightKg && log.weightKg > 0 ? log.weightKg : 12;
  const effortFactor = log.rpe ? 0.7 + (log.rpe / 10) * 0.6 : 1.0; // ~0.7 to 1.3
  if (log.metric === "minutes") {
    // Cardio / incline walk -> BURN DMG. Multi-block cardio ("3x5 min") counts total minutes.
    return Math.max(1, log.sets) * log.value * 28 * effortFactor;
  }
  if (log.metric === "seconds") {
    return log.sets * log.value * 2.2 * effortFactor; // mobility / isometric holds
  }
  return log.sets * log.value * Math.sqrt(effectiveLoad) * 2.5 * effortFactor;
}

export function elementalFor(
  muscleGroup: string,
  boss: Pick<AppState["boss"], "armoredMuscles" | "weakMuscles" | "neglectedMuscles">,
  metric: SetLog["metric"],
): { mult: number; tag: DamageTag } {
  if (boss.armoredMuscles.includes(muscleGroup)) return { mult: 0.5, tag: "ARMOR_RESIST" };
  if (boss.weakMuscles.includes(muscleGroup)) return { mult: 2.0, tag: "SUPER_EFFECTIVE" };
  if (boss.neglectedMuscles.includes(muscleGroup)) return { mult: 1.5, tag: "NEGLECT_BOUNTY" };
  return { mult: 1.0, tag: metric === "minutes" ? "BURN_DMG" : "NORMAL" };
}

export function damageFromMultipliers(
  log: Pick<SetLog, "metric" | "sets" | "value" | "weightKg" | "rpe">,
  m: DamageMultipliers,
  isPrCrit: boolean,
): number {
  const prCritMult = isPrCrit ? 1.5 : 1.0; // Ghost Rival CRIT
  return Math.round(baseDamage(log) * m.elemental * m.momentum * prCritMult * m.stamina * m.combo * m.recovery);
}

export function calculateDamage(log: SetLog, state: AppState, isPrCrit: boolean) {
  const { mult: elemental, tag } = elementalFor(log.muscleGroup, state.boss, log.metric);
  const ts = Date.parse(log.timestamp) || Date.now();
  const combo = comboFor(state.profile, state.session.combo, ts);
  const multipliers: DamageMultipliers = {
    elemental,
    momentum: state.momentum.multiplier, // 1.0x .. 2.5x
    stamina: staminaMultiplier(state.session),
    combo: combo.mult,
    recovery: state.session.recoveryBuffActive ? RECOVERY_BUFF_MULT : 1.0,
  };
  return {
    damage: damageFromMultipliers(log, multipliers, isPrCrit),
    tag,
    isPrCrit,
    multipliers,
    comboCount: combo.nextCount,
  };
}

// ---------------------------------------------------------------------------
// C. Goal-aware Stamina Potion check (LOG_FOOD)
// ---------------------------------------------------------------------------
export function evaluateMealPotion(
  proteinG: number,
  calories: number,
  goals: UserProfile["goals"],
): { buffActive: boolean; potionType: MealLog["potionType"]; label: string } {
  const wantsFatLoss = goals.includes("lose_fat");
  const proteinPer100Kcal = calories > 0 ? (proteinG / calories) * 100 : 0;
  if (wantsFatLoss && proteinPer100Kcal >= 6.5) {
    return { buffActive: true, potionType: "lean_stamina", label: "Lean Stamina Potion (+15%)" };
  }
  if (!wantsFatLoss && proteinG >= 20) {
    return { buffActive: true, potionType: "power_stamina", label: "Power Stamina Potion (+15%)" };
  }
  return { buffActive: true, potionType: "standard", label: "Stamina Refill (+10%)" };
}

// ---------------------------------------------------------------------------
// E. Ghost Rival PR check, YouTube Shorts URL builder & Plate Math
// ---------------------------------------------------------------------------
export function checkGhostPr(log: Pick<SetLog, "metric" | "value" | "weightKg">, prev?: GhostRecord | null): boolean {
  if (!prev) return false;
  if (log.metric === "seconds") return log.value >= prev.value + 5;
  if (log.metric === "minutes") return log.value >= prev.value + 1;
  const currentWeight = log.weightKg ?? 0;
  const prevWeight = prev.weightKg ?? 0;
  return currentWeight > prevWeight || (currentWeight === prevWeight && log.value > prev.value);
}

export const getShortsUrl = (englishExerciseName: string): string =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${englishExerciseName} proper form shorts`)}`;

// The spec's code listed a 15 kg plate, but its own example, blueprint and
// copy all say "50 kg = 10 + 5 per side". 15s are rare in typical gyms, so the
// default set omits them; pass a custom list if your gym has them.
export const PLATE_SIZES = [20, 10, 5, 2.5, 1.25];

export function calculatePlatesPerSide(targetKg: number, barKg = 20, available: number[] = PLATE_SIZES): number[] {
  let perSide = Math.max(0, (targetKg - barKg) / 2);
  const plates: number[] = [];
  for (const plate of available) {
    while (perSide >= plate - 0.01) {
      plates.push(plate);
      perSide = +(perSide - plate).toFixed(2);
    }
  }
  return plates; // e.g., 50kg -> [10, 5] per side
}

export function loadedTotal(platesPerSide: number[], barKg: number): number {
  return +(barKg + 2 * platesPerSide.reduce((a, b) => a + b, 0)).toFixed(2);
}

// ---------------------------------------------------------------------------
// Helpers shared by the engine
// ---------------------------------------------------------------------------
export function restSecondsFor(category: SetLog["category"], goals: UserProfile["goals"]): number {
  const stamina = goals.includes("stamina");
  const fatLoss = goals.includes("lose_fat");
  switch (category) {
    case "strength":
      return 120;
    case "cardio_burn":
      return 45;
    case "mobility_skill":
      return stamina ? 45 : 60;
    default:
      return stamina ? 45 : fatLoss && !goals.includes("get_stronger") ? 60 : 75; // hypertrophy
  }
}

/** Rounds a working load to a loadable increment (1.25 kg steps, 2.5 kg above 20 kg). */
export function roundLoad(kg: number): number {
  if (!(kg > 0)) return 0;
  const step = kg >= 20 ? 2.5 : 1.25;
  return +(Math.round(kg / step) * step).toFixed(2);
}

export function formatKg(n: number | undefined | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

const ABBREVIATIONS: Record<string, string[]> = {
  db: ["dumbbell"],
  dbs: ["dumbbell"],
  dumbell: ["dumbbell"],
  bb: ["barbell"],
  kb: ["kettlebell"],
  rdl: ["romanian", "deadlift"],
  rdls: ["romanian", "deadlift"],
  ohp: ["overhead", "press"],
  bw: ["bodyweight"],
  pullup: ["pull", "up"],
  pushup: ["push", "up"],
  chinup: ["chin", "up"],
  situp: ["sit", "up"],
  stepup: ["step", "up"],
  lsit: ["l", "sit"],
  flies: ["fly"],
  flyes: ["fly"],
  flys: ["fly"],
  treadmil: ["treadmill"],
};

function singular(w: string): string {
  if (w === "ups") return "up"; // push-ups, sit-ups, step-ups
  if (w.length <= 3) return w;
  if (/(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("ss")) return w;
  if (w.endsWith("s")) return w.slice(0, -1);
  return w;
}

export function nameTokens(name: string): string[] {
  const raw = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const r of raw) {
    const w = singular(r);
    const expanded = ABBREVIATIONS[r] ?? ABBREVIATIONS[w] ?? [w];
    out.push(...expanded);
  }
  return out;
}

const STOPWORDS = new Set(["with", "the", "a", "an", "on", "of", "and", "set", "x", "my"]);

/** Normalized Ghost Rival key: "Incline DB Press" === "incline dumbbell press". */
export function ghostKey(name: string): string {
  return nameTokens(name)
    .filter((t) => !STOPWORDS.has(t))
    .join(" ");
}

export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(nameTokens(a).filter((t) => !STOPWORDS.has(t)));
  const tb = new Set(nameTokens(b).filter((t) => !STOPWORDS.has(t)));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  const jaccard = inter / union;
  const subset = inter === Math.min(ta.size, tb.size) && inter >= 2 ? 0.8 : 0;
  return Math.max(jaccard, subset);
}

export function titleCase(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w.length <= 2 && w.toUpperCase() === w ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}
