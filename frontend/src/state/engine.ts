// The deterministic reducer. The AI (or the offline parser) only *describes*
// what happened as typed actions; every state change, HP delta and multiplier
// is computed here in one pass, so a single undo snapshot covers a whole turn.
import { addDays, dateKey, isoWeekKey, parseKey, startOfDayIso, weekdayOf } from "./dates";
import {
  findLibraryByName,
  gymAlternativeFor,
  jointFriendlyAlternativeFor,
  LIB_BY_ID,
  roomAlternativeFor,
  type LibraryExercise,
} from "./exerciseLibrary";
import {
  applyMissedDay,
  calculateDamage,
  calculateWeeklyBossHp,
  checkGhostPr,
  clamp,
  damageFromMultipliers,
  evaluateMealPotion,
  formatKg,
  ghostKey,
  MOMENTUM_DAILY_GAIN_CAP,
  MOMENTUM_GAIN_PER_SET,
  momentumMultiplier,
  nameSimilarity,
  potionMultiplier,
  restSecondsFor,
  roundLoad,
  staminaMultiplier,
  titleCase,
} from "./gameMath";
import { joinSummaries, msg } from "./messages";
import { estimateMeal } from "./nutrition";
import {
  applyLocation,
  buildMiniQuest,
  generateOfflinePlan,
  newId,
  questFromLibrary,
  sessionFromPlanDay,
  toVariant,
  trainingDays,
  withVariants,
} from "./planner";
import type {
  ActionResponse,
  AiAction,
  AiExercise,
  AppState,
  BossId,
  Category,
  ExerciseQuest,
  FxEvent,
  LocationMode,
  Metric,
  SetLog,
  UserProfile,
  WeeklyPlan,
  WidgetPayload,
  WidgetType,
} from "./types";
import {
  normalizeCategory,
  normalizeConstraints,
  normalizeGoals,
  normalizeLocation,
  normalizeMetric,
  normalizeMuscle,
  normalizeMuscleList,
  normalizeReadiness,
  normalizeSoreList,
  soreAffects,
} from "./vocab";

export interface EngineResult {
  state: AppState;
  fx: FxEvent[];
  summaries: string[];
  openSetup?: boolean;
}

export const BOSSES: Array<{ id: BossId; name: string }> = [
  { id: "burnout_golem", name: "Burnout Golem" },
  { id: "sedentary_dragon", name: "Sedentary Dragon" },
  { id: "doomscroll_wraith", name: "Doomscroll Wraith" },
];

const MAX_SET_LOGS = 400;
const MAX_MEAL_LOGS = 200;

const clone = <T,>(v: T): T => structuredClone(v);

export function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

function clampInt(v: number, lo: number, hi: number): number {
  return clamp(Math.round(v), lo, hi);
}

export function clampMetricValue(v: number, metric: Metric): number {
  if (metric === "seconds") return clampInt(v, 1, 600);
  if (metric === "minutes") return clamp(Math.round(v * 2) / 2, 0.5, 180);
  return clampInt(v, 1, 100);
}

function sanitizeKg(v: number | undefined): number | undefined {
  if (v === undefined || !(v > 0)) return undefined;
  return +Math.min(500, v).toFixed(2);
}

function sanitizeRpe(v: unknown): number | undefined {
  const n = num(v);
  if (n === undefined) return undefined;
  return clamp(Math.round(n * 2) / 2, 1, 10);
}

function defaultCategory(metric: Metric): Category {
  return metric === "seconds" ? "mobility_skill" : metric === "minutes" ? "cardio_burn" : "hypertrophy";
}

function todayOf(d: AppState): string {
  return d.session.date;
}

function activeQuest(d: AppState): ExerciseQuest | undefined {
  return d.session.todayExercises[d.session.activeExerciseIndex];
}

export function allQuestsDone(d: AppState): boolean {
  const list = d.session.todayExercises;
  return list.length > 0 && list.every((q) => q.completedSets >= q.targetSets);
}

function advanceActive(d: AppState): void {
  const list = d.session.todayExercises;
  const cur = d.session.activeExerciseIndex;
  for (let i = cur + 1; i < list.length; i++) if (list[i].completedSets < list[i].targetSets) return void (d.session.activeExerciseIndex = i);
  for (let i = 0; i < list.length; i++) if (list[i].completedSets < list[i].targetSets) return void (d.session.activeExerciseIndex = i);
  d.session.activeExerciseIndex = Math.max(0, Math.min(cur, list.length - 1));
}

/** Finds the card a logged exercise refers to (exact key first, then fuzzy; active card preferred). */
export function findExerciseIndex(list: ExerciseQuest[], name: string, preferred: number): number {
  const key = ghostKey(name);
  if (!key) return -1;
  const exact = list.map((q, i) => ({ q, i })).filter(({ q }) => ghostKey(q.englishName) === key);
  if (exact.length) {
    const open = exact.find(({ q, i }) => i === preferred && q.completedSets < q.targetSets) ??
      exact.find(({ q }) => q.completedSets < q.targetSets) ??
      exact[0];
    return open.i;
  }
  let best = -1;
  let bestScore = 0;
  list.forEach((q, i) => {
    let s = nameSimilarity(name, q.englishName);
    if (i === preferred) s += 0.05;
    if (q.completedSets < q.targetSets) s += 0.02;
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  });
  return bestScore >= 0.6 ? best : -1;
}

// ---------------------------------------------------------------------------
// Derived Boss elements (2x Weakness, 0.5x Recovery Armor, 1.5x Neglect Bounty)
// ---------------------------------------------------------------------------
const NON_MUSCLE = ["cardio", "mobility", "full_body"];

export function planMuscles(plan: WeeklyPlan): string[] {
  const set = new Set<string>();
  for (const day of plan.days) for (const q of day?.exercises ?? []) set.add(q.muscleGroup);
  return [...set].filter((m) => !NON_MUSCLE.includes(m));
}

export function computeWeakMuscles(profile: UserProfile, today: ExerciseQuest[]): string[] {
  if (profile.priorityMuscles.length) return [...profile.priorityMuscles];
  // No priority chosen: the Boss is weak to today's dominant muscle (spec: "plus today's scheduled split").
  const counts = new Map<string, number>();
  for (const q of today) if (!NON_MUSCLE.includes(q.muscleGroup)) counts.set(q.muscleGroup, (counts.get(q.muscleGroup) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? [top[0]] : ["full_body"];
}

export function refreshBossElements(d: AppState, today: string): void {
  const yesterday = addDays(today, -1);
  const trained = d.momentum.muscleLastTrained;
  d.boss.weakMuscles = computeWeakMuscles(d.profile, d.session.todayExercises);
  d.boss.armoredMuscles = Object.entries(trained)
    .filter(([m, day]) => day === yesterday && !NON_MUSCLE.includes(m))
    .map(([m]) => m);
  const planAgeDays = (parseKey(today).getTime() - parseKey(d.plan.generatedAt).getTime()) / 86_400_000;
  d.boss.neglectedMuscles = planMuscles(d.plan).filter((m) => {
    if (d.boss.weakMuscles.includes(m) || d.boss.armoredMuscles.includes(m)) return false;
    const last = trained[m];
    if (last) return (parseKey(today).getTime() - parseKey(last).getTime()) / 86_400_000 >= 5;
    return planAgeDays >= 5;
  });
}

function rescaleBossHp(d: AppState): void {
  const newMax = d.boss.isBonus ? Math.round(calculateWeeklyBossHp(d.profile) * 0.5) : calculateWeeklyBossHp(d.profile);
  if (newMax === d.boss.maxHp) return;
  const frac = d.boss.maxHp > 0 ? d.boss.currentHp / d.boss.maxHp : 1;
  d.boss.maxHp = newMax;
  d.boss.currentHp = d.boss.defeatedAt ? 0 : Math.max(1, Math.round(newMax * frac));
}

// ---------------------------------------------------------------------------
// Load scaling (2-second check-in): -15% when Cooked or a sore tag matches.
// Always computed from planWeightKg, so repeated taps never compound.
// ---------------------------------------------------------------------------
export function applyLoadScaling(q: ExerciseQuest, session: AppState["session"]): void {
  if (q.planWeightKg === undefined) {
    if (!q.targetWeightKg) return;
    q.planWeightKg = q.targetWeightKg;
  }
  const reduce = session.readiness === "cooked" || soreAffects(q.muscleGroup, session.soreMuscles);
  const scaled = reduce ? roundLoad(q.planWeightKg * 0.85) || q.planWeightKg : q.planWeightKg;
  q.targetWeightKg = scaled;
  q.loadReduced = reduce && scaled < q.planWeightKg;
}

// ---------------------------------------------------------------------------
// AI exercise -> quest card
// ---------------------------------------------------------------------------
const INDIC_SCRIPT = /[\u0900-\u097F\u0C00-\u0C7F]/;

const GENERIC_CUES = {
  setup: "Set up stable and brace your core.",
  move: "Move with control through a full range.",
  avoid: "Rushing reps or using momentum.",
};

export function sanitizeAiExercise(raw: AiExercise | undefined, profile: UserProfile, fallback?: ExerciseQuest): ExerciseQuest | null {
  if (!raw || typeof raw !== "object") return null;
  let englishName = str(raw.englishName, 60) || str(raw.name, 60);
  if (!englishName) return null;
  if (englishName === englishName.toLowerCase()) englishName = titleCase(englishName);
  const lib: LibraryExercise | null = INDIC_SCRIPT.test(englishName) ? null : findLibraryByName(englishName);
  // Library match: canonical name (stable Shorts link + Ghost Rival key) and curated copy.
  if (lib) englishName = lib.englishName;
  const metric = normalizeMetric(raw.metric) ?? lib?.metric ?? "reps";
  const category = normalizeCategory(raw.category) ?? lib?.category ?? defaultCategory(metric);
  const muscleGroup = normalizeMuscle(raw.muscleGroup) ?? lib?.muscleGroup ?? (fallback ? normalizeMuscle(fallback.muscleGroup) : null) ?? (metric === "minutes" ? "cardio" : "full_body");
  const targetSets = clampInt(num(raw.targetSets) ?? lib?.sets ?? fallback?.targetSets ?? 3, 1, 10);
  const targetValue = clampMetricValue(num(raw.targetValue) ?? lib?.value ?? (metric === "seconds" ? 30 : metric === "minutes" ? 10 : 10), metric);
  const kg = metric === "reps" ? sanitizeKg(num(raw.targetWeightKg)) : undefined;
  const restRaw = num(raw.restSeconds);
  const cuesRaw = raw.cues && typeof raw.cues === "object" ? raw.cues : {};
  const aiCues = { setup: str(cuesRaw.setup, 120), move: str(cuesRaw.move, 120), avoid: str(cuesRaw.avoid, 120) };
  const aiAdvice = str(raw.starterAdvice, 200);
  const aiIndic = [aiAdvice, aiCues.setup, aiCues.move, aiCues.avoid].some((x) => INDIC_SCRIPT.test(x));
  const englishOr = (ai: string, fb: string) => (ai && !INDIC_SCRIPT.test(ai) ? ai : fb);
  const cues = lib
    ? { ...lib.cues }
    : {
        setup: englishOr(aiCues.setup, GENERIC_CUES.setup),
        move: englishOr(aiCues.move, GENERIC_CUES.move),
        avoid: englishOr(aiCues.avoid, GENERIC_CUES.avoid),
      };
  const starterAdvice = lib ? lib.advice : englishOr(aiAdvice, "Start light, keep 2 reps in the tank, and add weight next set if it flies.");
  const quest: ExerciseQuest = {
    id: newId("q"),
    englishName,
    name: englishName,
    category,
    muscleGroup,
    metric,
    targetSets,
    completedSets: 0,
    targetValue,
    targetWeightKg: kg,
    planWeightKg: kg,
    restSeconds: restRaw !== undefined ? clampInt(restRaw, 15, 300) : restSecondsFor(category, profile.goals),
    starterAdvice,
    cues,
    libraryId: lib?.id,
    equipment: lib ? [...lib.equipment] : undefined,
    jointFriendly: lib?.jointFriendly,
    perHand: lib?.perHand,
  };
  // The model sometimes writes card copy straight in Hindi/Telugu: keep it as that language's
  // localized copy (shown instantly, no Mayura call) while the base copy stays English.
  const lang = profile.language;
  if (aiIndic && !lib && (lang === "hi-IN" || lang === "te-IN")) {
    quest.localized = {
      [lang]: {
        displayName: englishName,
        starterAdvice: aiAdvice || starterAdvice,
        cues: { setup: aiCues.setup || cues.setup, move: aiCues.move || cues.move, avoid: aiCues.avoid || cues.avoid },
      },
    };
  }
  return quest;
}

function aiExerciseFromLibrary(lib: LibraryExercise, profile: UserProfile, like?: ExerciseQuest): AiExercise {
  const q = questFromLibrary(lib, profile, { sets: like?.targetSets });
  return {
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
  };
}

// ---------------------------------------------------------------------------
// Action operations (mutate a draft; return a summary token)
// ---------------------------------------------------------------------------
interface TurnCtx {
  now: Date;
  fx: FxEvent[];
  pendingWidget: WidgetPayload | null;
  loggedSet: boolean;
  lastDamage: number;
  lastCrit: boolean;
  defeatedNow: boolean;
  /** Set when a swap the AI asked for broke the contract and the library pick replaced it. */
  swapFixedTo: string | null;
  /** A swap was asked for but nothing suitable was found. */
  swapFailed: boolean;
  /** Quest ids the soreness check-in already replaced this turn (a SWAP must not undo them). */
  replaced: string[];
}

function unitOf(metric: Metric): string {
  return metric === "seconds" ? "s" : metric === "minutes" ? "min" : "";
}

function logSetOp(d: AppState, a: Extract<AiAction, { type: "LOG_SET" }>, c: TurnCtx): string | null {
  const today = todayOf(d);
  const name = str(a.exercise, 60);
  const list = d.session.todayExercises;
  const idx = name ? findExerciseIndex(list, name, d.session.activeExerciseIndex) : list[d.session.activeExerciseIndex] ? d.session.activeExerciseIndex : -1;
  const quest = idx >= 0 ? list[idx] : undefined;
  const lib = quest?.libraryId ? LIB_BY_ID[quest.libraryId] : name ? findLibraryByName(name) : null;
  const metric = (quest?.metric ?? normalizeMetric(a.metric) ?? lib?.metric ?? "reps") as Metric;
  const category = quest?.category ?? normalizeCategory(a.category) ?? lib?.category ?? defaultCategory(metric);
  const muscleGroup =
    (quest ? normalizeMuscle(quest.muscleGroup) ?? quest.muscleGroup : null) ??
    normalizeMuscle(a.muscleGroup) ??
    lib?.muscleGroup ??
    (metric === "minutes" ? "cardio" : "full_body");
  const englishName = quest?.englishName ?? lib?.englishName ?? titleCase(name || "Bonus Move");
  const sets = clampInt(num(a.sets) ?? 1, 1, 10);
  const value = clampMetricValue(num(a.value) ?? quest?.targetValue ?? lib?.value ?? 10, metric);
  const weightKg =
    metric === "reps" ? (a.weightKg === undefined ? sanitizeKg(quest?.targetWeightKg) : sanitizeKg(num(a.weightKg))) : undefined;
  const rpe = sanitizeRpe(a.rpe);

  const key = ghostKey(englishName);
  const prev = d.logs.ghostRecords[key];
  const log: SetLog = {
    id: newId("set"),
    timestamp: c.now.toISOString(),
    exercise: englishName,
    category,
    muscleGroup,
    metric,
    sets,
    value,
    weightKg,
    rpe,
    damageDealt: 0,
    wasPrCrit: false,
    prevGhost: prev ?? null,
    questId: quest?.id,
    isBonus: !quest,
  };
  const isPr = checkGhostPr(log, prev);
  const dmg = calculateDamage(log, d, isPr);
  log.damageDealt = dmg.damage;
  log.wasPrCrit = isPr;
  log.tag = dmg.tag;
  log.multipliers = dmg.multipliers;

  const wasDefeated = !!d.boss.defeatedAt;
  const applied = wasDefeated ? 0 : Math.min(d.boss.currentHp, dmg.damage);
  log.hpApplied = applied;
  d.boss.currentHp -= applied;
  c.fx.push({ kind: "damage", amount: dmg.damage, tag: dmg.tag, crit: isPr, burn: metric === "minutes" });
  if (!wasDefeated && d.boss.currentHp <= 0) {
    d.boss.currentHp = 0;
    d.boss.defeatedAt = c.now.toISOString();
    c.defeatedNow = true;
    c.fx.push({ kind: "defeat" });
  }
  if (dmg.tag === "NEGLECT_BOUNTY") {
    d.boss.neglectedMuscles = d.boss.neglectedMuscles.filter((m) => m !== muscleGroup);
    c.fx.push({ kind: "bounty", muscle: muscleGroup });
  }
  if (isPr || !prev) d.logs.ghostRecords[key] = { metric, value, weightKg, date: today };

  const gain = Math.max(0, Math.min(MOMENTUM_GAIN_PER_SET, MOMENTUM_DAILY_GAIN_CAP - d.session.momentumGainedToday));
  if (gain > 0) {
    const from = d.momentum.score;
    d.momentum.score = Math.min(100, from + gain);
    d.momentum.multiplier = momentumMultiplier(d.momentum.score);
    d.session.momentumGainedToday += gain;
    if (d.momentum.score !== from) c.fx.push({ kind: "momentum", from, to: d.momentum.score });
  }
  d.momentum.lastWorkoutDate = today;
  d.momentum.muscleLastTrained[muscleGroup] = today;
  if (dmg.comboCount > 0) d.session.combo = { count: dmg.comboCount, lastTs: c.now.getTime() };

  if (quest) {
    quest.completedSets = Math.min(quest.targetSets, quest.completedSets + sets);
    if (quest.completedSets >= quest.targetSets) advanceActive(d);
  }
  if (!allQuestsDone(d)) {
    const rest = quest?.restSeconds ?? restSecondsFor(category, d.profile.goals);
    d.ui.restTimerEndTs = c.now.getTime() + rest * 1000;
    d.ui.restTimerTotalSec = rest;
  } else {
    d.ui.restTimerEndTs = null;
    d.ui.restTimerTotalSec = null;
  }
  d.logs.sets.push(log);
  if (d.logs.sets.length > MAX_SET_LOGS) d.logs.sets.splice(0, d.logs.sets.length - MAX_SET_LOGS);
  c.loggedSet = true;
  c.lastDamage = dmg.damage;
  c.lastCrit = c.lastCrit || isPr;
  return msg(isPr ? "sum.loggedCrit" : "sum.logged", {
    sets,
    value: formatKg(value),
    unit: unitOf(metric),
    kg: weightKg ? formatKg(weightKg) : undefined,
    dmg: dmg.damage,
    name: englishName,
  });
}

function editLastSetOp(d: AppState, a: Extract<AiAction, { type: "EDIT_LAST_SET" }>, c: TurnCtx): string | null {
  const index = d.logs.sets.length - 1;
  const last = d.logs.sets[index];
  if (!last || Date.parse(last.timestamp) < Date.parse(d.boss.startedAt)) return msg("sum.nothingToEdit");
  const patched: SetLog = { ...last };
  const kg = num(a.weightKg);
  const value = num(a.value);
  const sets = num(a.sets);
  if (kg !== undefined && last.metric === "reps") patched.weightKg = sanitizeKg(kg);
  if (value !== undefined) patched.value = clampMetricValue(value, last.metric);
  if (sets !== undefined) patched.sets = clampInt(sets, 1, 10);
  if (a.rpe !== undefined && a.rpe !== null) patched.rpe = sanitizeRpe(a.rpe);
  if (
    patched.weightKg === last.weightKg &&
    patched.value === last.value &&
    patched.sets === last.sets &&
    patched.rpe === last.rpe
  ) {
    return msg("sum.nothingToEdit");
  }

  // Reverse the old HP delta, then re-apply the recalculated damage.
  const oldApplied = last.hpApplied ?? last.damageDealt;
  d.boss.currentHp = Math.min(d.boss.maxHp, d.boss.currentHp + oldApplied);
  const isPr = checkGhostPr(patched, last.prevGhost ?? undefined);
  const mult = last.multipliers ?? calculateDamage(patched, d, isPr).multipliers;
  const dmg = damageFromMultipliers(patched, mult, isPr);
  const applied = Math.min(d.boss.currentHp, dmg);
  d.boss.currentHp -= applied;
  patched.damageDealt = dmg;
  patched.hpApplied = applied;
  patched.wasPrCrit = isPr;
  patched.multipliers = mult;

  if (d.boss.currentHp > 0 && d.boss.defeatedAt && Date.parse(d.boss.defeatedAt) >= Date.parse(last.timestamp)) {
    d.boss.defeatedAt = null;
  } else if (d.boss.currentHp <= 0 && !d.boss.defeatedAt) {
    d.boss.currentHp = 0;
    d.boss.defeatedAt = c.now.toISOString();
    c.defeatedNow = true;
    c.fx.push({ kind: "defeat" });
  }

  const key = ghostKey(last.exercise);
  if (isPr || !last.prevGhost) {
    d.logs.ghostRecords[key] = { metric: patched.metric, value: patched.value, weightKg: patched.weightKg, date: dateKey(new Date(last.timestamp)) };
  } else {
    d.logs.ghostRecords[key] = last.prevGhost;
  }

  if (patched.sets !== last.sets && last.questId) {
    const q = d.session.todayExercises.find((x) => x.id === last.questId);
    if (q) q.completedSets = clamp(q.completedSets + (patched.sets - last.sets), 0, q.targetSets);
  }
  d.logs.sets[index] = patched;
  const delta = dmg - last.damageDealt;
  if (delta > 0) c.fx.push({ kind: "damage", amount: delta, tag: patched.tag ?? "NORMAL", crit: isPr && !last.wasPrCrit, burn: patched.metric === "minutes" });
  else if (delta < 0) c.fx.push({ kind: "heal", amount: -delta });
  return msg("sum.edited", {
    sets: patched.sets,
    value: formatKg(patched.value),
    unit: unitOf(patched.metric),
    kg: patched.weightKg ? formatKg(patched.weightKg) : undefined,
    dmg,
  });
}

function logFoodOp(d: AppState, a: Extract<AiAction, { type: "LOG_FOOD" }>, c: TurnCtx): string | null {
  const item = str(a.item, 80);
  if (!item) return null;
  const gramsRaw = num(a.grams);
  const grams = gramsRaw !== undefined && gramsRaw > 0 ? Math.min(3000, Math.round(gramsRaw)) : undefined;
  const table = estimateMeal(item, grams);
  const protein = table?.proteinG ?? clamp(Math.round(num(a.estimatedProteinG) ?? 0), 0, 300);
  const calories = table?.calories ?? clamp(Math.round(num(a.estimatedCalories) ?? 0), 0, 5000);
  const potion = evaluateMealPotion(protein, calories, d.profile.goals);
  d.logs.meals.push({
    id: newId("meal"),
    timestamp: c.now.toISOString(),
    item,
    grams: grams ?? table?.grams,
    estimatedProteinG: protein,
    estimatedCalories: calories,
    potionType: potion.potionType,
  });
  if (d.logs.meals.length > MAX_MEAL_LOGS) d.logs.meals.splice(0, d.logs.meals.length - MAX_MEAL_LOGS);
  // Keep the best potion of the day (a later snack never downgrades a Lean/Power potion).
  if (potionMultiplier(potion.potionType) >= staminaMultiplier(d.session)) {
    d.session.staminaBuffActive = potion.buffActive;
    d.session.staminaPotionType = potion.potionType;
    d.session.staminaPotionLabel = potion.label;
  }
  c.fx.push({ kind: "potion", label: potion.potionType });
  return msg("sum.food", { item, potion: potion.potionType, p: protein, kcal: calories });
}

function placeQuest(d: AppState, quest: ExerciseQuest, mode: LocationMode, original?: ExerciseQuest): ExerciseQuest {
  const withVars = withVariants(quest, d.profile);
  if (mode === "room") {
    withVars.roomVariant = toVariant(quest);
    if (original?.gymVariant) withVars.gymVariant = original.gymVariant;
  }
  applyLoadScaling(withVars, d.session);
  return withVars;
}

/** Library ids a swap must not land on: today's exercises and anything swapped away today. */
export function excludedLibraryIds(state: AppState): string[] {
  const ids = state.session.todayExercises.map((q) => q.libraryId);
  for (const name of state.session.swappedOut ?? []) ids.push(findLibraryByName(name)?.id);
  return ids.filter((id): id is string => !!id);
}

function swapActiveOp(d: AppState, a: Extract<AiAction, { type: "SWAP_ACTIVE_EXERCISE" }>, c: TurnCtx): string | null {
  const list = d.session.todayExercises;
  const activeIdx = d.session.activeExerciseIndex;
  let idx = activeIdx;
  // "I can't do cable rows" while on incline press: replace the exercise that was named.
  const named = a.target ? findExerciseIndex(list, a.target, activeIdx) : -1;
  if (named >= 0 && list[named].completedSets < list[named].targetSets) idx = named;
  else if (!list[idx] || list[idx].completedSets >= list[idx].targetSets) idx = list.findIndex((q) => q.completedSets < q.targetSets);
  const old = idx >= 0 ? list[idx] : undefined;
  if (old && c.replaced.includes(old.id)) return null; // the check-in in this turn already swapped it
  let ex = sanitizeAiExercise(a.exercise, d.profile, old);
  if (!ex && !old) return null;
  // Contract backstop (the prompt says "a different exercise, same muscle as S.activeEx"): a swap
  // always changes the exercise, never moves to another muscle and never repeats one already on
  // today's list. Otherwise the library's same-muscle pick for the free equipment replaces it.
  if (old) {
    const pick = ex;
    const same = !!pick && ghostKey(pick.englishName) === ghostKey(old.englishName);
    if (same && a.keepIfSame) return null; // a photo of the gear this exercise already uses
    const wrongMuscle = !!pick && !NON_MUSCLE.includes(old.muscleGroup) && pick.muscleGroup !== old.muscleGroup;
    const gone = (d.session.swappedOut ?? []).map(ghostKey); // "I can't do X" earlier today
    const repeat =
      !!pick && (gone.includes(ghostKey(pick.englishName)) || list.some((q, i) => i !== idx && ghostKey(q.englishName) === ghostKey(pick.englishName)));
    if (!pick || same || wrongMuscle || repeat) {
      const joint = d.profile.constraints.includes("joint_friendly") || d.session.soreMuscles.length > 0 || !!a.jointFriendly;
      const lib = gymAlternativeFor(old, {
        room: d.session.locationMode === "room",
        jointFriendly: joint,
        noJumping: joint || d.profile.constraints.includes("no_jumping"),
        excludeIds: excludedLibraryIds(d),
      });
      const fixed = lib ? sanitizeAiExercise(aiExerciseFromLibrary(lib, d.profile, old), d.profile, old) : null;
      if (!fixed) {
        c.swapFailed = true;
        return null;
      }
      ex = fixed;
      c.swapFixedTo = fixed.englishName;
    }
  }
  if (!ex) return null;
  const placed = placeQuest(d, ex, d.session.locationMode, old);
  if (old && idx >= 0) {
    list[idx] = { ...placed, id: old.id, completedSets: Math.min(old.completedSets, placed.targetSets) };
    d.session.swappedOut = [...(d.session.swappedOut ?? []), old.englishName].slice(-20);
    // Stay on the exercise in progress when a later one is swapped.
    const cur = list[activeIdx];
    if (idx === activeIdx || !cur || cur.completedSets >= cur.targetSets) d.session.activeExerciseIndex = idx;
    return msg("sum.swappedFrom", { from: old.englishName, name: ex.englishName });
  }
  list.push(placed);
  d.session.activeExerciseIndex = list.length - 1;
  return msg("sum.swapped", { name: ex.englishName });
}

function addCustomOp(d: AppState, a: Extract<AiAction, { type: "ADD_CUSTOM_EXERCISE" }>, c: TurnCtx): string | null {
  const ex = sanitizeAiExercise(a.exercise, d.profile);
  if (!ex) return null;
  ex.isCustom = true;
  const wasAllDone = allQuestsDone(d) || d.session.todayExercises.length === 0;
  const placed = placeQuest(d, ex, d.session.locationMode);
  d.session.todayExercises.push(placed);
  if (wasAllDone) d.session.activeExerciseIndex = d.session.todayExercises.length - 1;
  if (a.saveToLibrary !== false) {
    const key = ghostKey(ex.englishName);
    const entry: ExerciseQuest = { ...toVariant(placed), id: newId("lib"), completedSets: 0, isCustom: true };
    const at = d.logs.customLibrary.findIndex((x) => ghostKey(x.englishName) === key);
    if (at >= 0) d.logs.customLibrary[at] = entry;
    else d.logs.customLibrary.push(entry);
    if (d.logs.customLibrary.length > 40) d.logs.customLibrary.shift();
  }
  if (ex.metric === "seconds") {
    c.pendingWidget = { type: "TIMED_HOLD", data: { questId: placed.id, name: ex.englishName, seconds: ex.targetValue, sets: ex.targetSets } };
  }
  return msg("sum.custom", { name: ex.englishName });
}

function zeroEnergyOp(d: AppState, a: Extract<AiAction, { type: "ACTIVATE_ZERO_ENERGY" }>, c: TurnCtx): string | null {
  const list = d.session.todayExercises;
  const done = list.filter((q) => q.completedSets >= q.targetSets);
  const remaining = list.filter((q) => q.completedSets < q.targetSets);
  const muscle = remaining.find((q) => !NON_MUSCLE.includes(q.muscleGroup))?.muscleGroup ?? d.boss.weakMuscles[0] ?? "legs";
  const fromAi = (a.miniQuestExercises ?? [])
    .slice(0, 3)
    .map((x) => sanitizeAiExercise(x, d.profile))
    .filter((x): x is ExerciseQuest => !!x)
    .map((x) => placeQuest(d, { ...x, targetSets: Math.min(x.targetSets, 2) }, d.session.locationMode));
  const mini = fromAi.length ? fromAi : buildMiniQuest(d.profile, muscle, d.session.locationMode);
  d.session.todayExercises = [...done, ...mini];
  d.session.activeExerciseIndex = done.length;
  d.session.zeroEnergyActive = true;
  d.boss.freezeShieldActive = true;
  d.boss.freezeShieldCharges = 2;
  c.fx.push({ kind: "shield", blockedDays: 0 });
  return msg("sum.zeroEnergy");
}

function toggleLocationOp(d: AppState, a: Extract<AiAction, { type: "TOGGLE_LOCATION_MODE" }>): string | null {
  const mode: LocationMode = normalizeLocation(a.mode) ?? (d.session.locationMode === "gym" ? "room" : "gym");
  const aiList = (a.swappedExercises ?? []).map((x) => sanitizeAiExercise(x, d.profile)).filter((x): x is ExerciseQuest => !!x);
  let aiIdx = 0;
  const joint = d.profile.constraints.includes("joint_friendly");
  const noJumping = joint || d.profile.constraints.includes("no_jumping");
  d.session.todayExercises = d.session.todayExercises.map((q) => {
    if (q.completedSets >= q.targetSets) return q;
    if (mode === "room") {
      if (q.roomVariant) return applyLocation(q, "room");
      const fromAi = aiList[aiIdx++];
      const lib = fromAi ? null : roomAlternativeFor(q, { jointFriendly: joint, noJumping });
      const alt = fromAi ?? (lib ? questFromLibrary(lib, d.profile, { sets: q.targetSets }) : null);
      if (!alt) return q;
      return { ...alt, id: q.id, completedSets: Math.min(q.completedSets, alt.targetSets), gymVariant: toVariant(q), roomVariant: toVariant(alt) };
    }
    return q.gymVariant ? applyLocation(q, "gym") : q;
  });
  d.session.locationMode = mode;
  for (const q of d.session.todayExercises) if (q.completedSets < q.targetSets) applyLoadScaling(q, d.session);
  return msg(mode === "room" ? "sum.room" : "sum.gym");
}

/** Joint-friendly swaps for today's sore spots, restored once a spot is fine. Returns swap summaries. */
function applySoreSwaps(d: AppState, c?: TurnCtx): string[] {
  const sore = d.session.soreMuscles;
  const room = d.session.locationMode === "room";
  const swaps: string[] = [];
  d.session.todayExercises = d.session.todayExercises.map((q) => {
    if (q.completedSets >= q.targetSets) return q;
    const affected = soreAffects(q.muscleGroup, sore);
    if (affected && q.jointFriendly === false && !q.preSoreSwap) {
      const lib = jointFriendlyAlternativeFor(q, room);
      if (lib) {
        const alt = questFromLibrary(lib, d.profile, { sets: q.targetSets });
        c?.replaced.push(q.id);
        d.session.swappedOut = [...(d.session.swappedOut ?? []), q.englishName].slice(-20);
        swaps.push(msg("sum.swappedFrom", { from: q.englishName, name: alt.englishName }));
        return { ...alt, id: q.id, completedSets: Math.min(q.completedSets, alt.targetSets), gymVariant: q.gymVariant, roomVariant: q.roomVariant, preSoreSwap: toVariant(q) };
      }
    }
    if (!affected && q.preSoreSwap) {
      const orig = q.preSoreSwap;
      return { ...toVariant(orig as ExerciseQuest), id: q.id, completedSets: Math.min(q.completedSets, orig.targetSets), gymVariant: q.gymVariant, roomVariant: q.roomVariant };
    }
    return q;
  });
  return swaps;
}

function setSorenessOp(d: AppState, a: Extract<AiAction, { type: "SET_SORENESS" }>, c: TurnCtx): string | null {
  const readiness = normalizeReadiness(a.readiness) ?? d.session.readiness;
  const sore = a.soreMuscles !== undefined ? normalizeSoreList(a.soreMuscles) : d.session.soreMuscles;
  d.session.readiness = readiness;
  d.session.soreMuscles = sore;
  d.session.checkedIn = true;
  const swaps = applySoreSwaps(d, c);
  for (const q of d.session.todayExercises) if (q.completedSets < q.targetSets) applyLoadScaling(q, d.session);
  d.session.recoveryBuffActive = readiness === "cooked" || sore.length > 0;
  const checkin = msg("sum.checkin", { readiness, sore: sore.join(",") });
  return joinSummaries([checkin, ...swaps]) ?? checkin;
}

function remapPlanDays(d: AppState): void {
  const contents = [1, 2, 3, 4, 5, 6, 0].map((w) => d.plan.days[w]).filter((x): x is NonNullable<typeof x> => !!x);
  const train = trainingDays(d.profile.freeDays);
  if (!contents.length) {
    d.plan = generateOfflinePlan(d.profile, todayOf(d));
    return;
  }
  const days: WeeklyPlan["days"] = [null, null, null, null, null, null, null];
  train.forEach((w, i) => (days[w] = clone(contents[i % contents.length])));
  d.plan = { ...d.plan, days };
}

function reloadTodayIfUntouched(d: AppState): void {
  const today = todayOf(d);
  const touched = d.session.zeroEnergyActive || d.logs.sets.some((s) => dateKey(new Date(s.timestamp)) === today && !!s.questId);
  if (touched) return;
  const planDay = d.plan.days[weekdayOf(today)];
  d.session.todayExercises = sessionFromPlanDay(planDay, d.session.locationMode);
  d.session.activeExerciseIndex = 0;
  for (const q of d.session.todayExercises) applyLoadScaling(q, d.session);
}

function updateScheduleOp(d: AppState, a: Extract<AiAction, { type: "UPDATE_SCHEDULE_AND_FOCUS" }>, c: TurnCtx): string | null {
  if (Array.isArray(a.freeDays)) {
    const fd = Array.from(new Set(a.freeDays.map((x) => num(x)).filter((x): x is number => x !== undefined && Number.isInteger(x) && x >= 0 && x <= 6))).sort((x, y) => x - y);
    const capped = fd.length >= 7 ? fd.slice(0, 6) : fd;
    if (capped.join() !== d.profile.freeDays.join()) {
      d.profile.freeDays = capped;
      d.profile.trainingDaysPerWeek = 7 - capped.length;
      remapPlanDays(d);
      rescaleBossHp(d);
      reloadTodayIfUntouched(d);
    }
  }
  if (Array.isArray(a.priorityMuscles)) d.profile.priorityMuscles = normalizeMuscleList(a.priorityMuscles);
  refreshBossElements(d, todayOf(d));
  c.pendingWidget = { type: "SCHEDULE_EDITOR", data: {} };
  return msg("sum.schedule", { weak: d.boss.weakMuscles.join(",") });
}

function snapMinutes(v: number): UserProfile["sessionMinutes"] {
  return v <= 35 ? 25 : v <= 52 ? 45 : 60;
}

function updateGoalsOp(d: AppState, a: Extract<AiAction, { type: "UPDATE_GOALS_AND_CONSTRAINTS" }>, c: TurnCtx): string | null {
  const goals = normalizeGoals(a.goals);
  if (goals.length) d.profile.goals = goals;
  const mins = num(a.sessionMinutes);
  if (mins !== undefined && mins > 0) d.profile.sessionMinutes = snapMinutes(mins);
  if (a.constraints !== undefined) d.profile.constraints = normalizeConstraints(a.constraints);
  d.plan = generateOfflinePlan(d.profile, todayOf(d));
  rescaleBossHp(d);
  const done = d.session.todayExercises.filter((q) => q.completedSets >= q.targetSets);
  const fromAi = (a.updatedTodayExercises ?? [])
    .slice(0, 6)
    .map((x) => sanitizeAiExercise(x, d.profile))
    .filter((x): x is ExerciseQuest => !!x)
    .map((x) => placeQuest(d, x, d.session.locationMode));
  const fresh = fromAi.length ? fromAi : sessionFromPlanDay(d.plan.days[weekdayOf(todayOf(d))], d.session.locationMode);
  for (const q of fresh) applyLoadScaling(q, d.session);
  d.session.todayExercises = [...done, ...fresh];
  d.session.activeExerciseIndex = done.length < d.session.todayExercises.length ? done.length : 0;
  refreshBossElements(d, todayOf(d));
  c.pendingWidget = { type: "SCHEDULE_EDITOR", data: {} };
  return msg("sum.goals", { goals: d.profile.goals.join(",") });
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------
const WIDGETS: WidgetType[] = ["NONE", "AURA_TIMER", "PLATE_MATH", "TIMED_HOLD", "SCHEDULE_EDITOR", "BEGINNER_SETUP", "BATTLE_RECEIPT"];

export function sanitizeWidget(raw: unknown, d: AppState): WidgetPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as { type?: unknown; data?: unknown };
  const type = typeof w.type === "string" ? (w.type.toUpperCase() as WidgetType) : "NONE";
  if (!WIDGETS.includes(type) || type === "NONE") return null;
  const data = w.data && typeof w.data === "object" ? (w.data as Record<string, unknown>) : {};
  const q = activeQuest(d);
  if (type === "PLATE_MATH") {
    const target = num(data.targetKg) ?? q?.targetWeightKg ?? 60;
    const bar = num(data.barKg);
    return { type, data: { targetKg: clamp(target, 0, 500), barKg: bar === 15 || bar === 10 ? bar : 20 } };
  }
  if (type === "TIMED_HOLD") {
    const hold = q?.metric === "seconds" ? q : undefined;
    return {
      type,
      data: {
        questId: typeof data.questId === "string" ? data.questId : hold?.id,
        name: str(data.exercise, 60) || str(data.name, 60) || hold?.englishName || "Timed Hold",
        seconds: clampInt(num(data.seconds) ?? hold?.targetValue ?? 30, 5, 600),
        sets: clampInt(num(data.sets) ?? hold?.targetSets ?? 3, 1, 10),
      },
    };
  }
  return { type, data: {} };
}

// ---------------------------------------------------------------------------
// Turn application
// ---------------------------------------------------------------------------
export function applyActionResponse(state: AppState, resp: ActionResponse, now: Date = new Date()): EngineResult {
  const d = clone(state);
  const c: TurnCtx = {
    now,
    fx: [],
    pendingWidget: null,
    loggedSet: false,
    lastDamage: 0,
    lastCrit: false,
    defeatedNow: false,
    swapFixedTo: null,
    swapFailed: false,
    replaced: [],
  };
  const summaries: string[] = [];
  const wasAllDone = allQuestsDone(d);
  const actions = Array.isArray(resp.actions) ? resp.actions.slice(0, 8) : [];
  let restartTimer = false;

  for (const raw of actions) {
    if (!raw || typeof raw !== "object" || typeof (raw as { type?: unknown }).type !== "string") continue;
    const a = raw as AiAction;
    let s: string | null = null;
    switch (a.type) {
      case "LOG_SET":
        s = logSetOp(d, a, c);
        break;
      case "EDIT_LAST_SET":
        s = editLastSetOp(d, a, c);
        break;
      case "LOG_FOOD":
        s = logFoodOp(d, a, c);
        break;
      case "SWAP_ACTIVE_EXERCISE":
        s = swapActiveOp(d, a, c);
        break;
      case "ADD_CUSTOM_EXERCISE":
        s = addCustomOp(d, a, c);
        break;
      case "ACTIVATE_ZERO_ENERGY":
        s = zeroEnergyOp(d, a, c);
        break;
      case "TOGGLE_LOCATION_MODE":
        s = toggleLocationOp(d, a);
        break;
      case "SET_SORENESS":
        s = setSorenessOp(d, a, c);
        break;
      case "UPDATE_SCHEDULE_AND_FOCUS":
        s = updateScheduleOp(d, a, c);
        break;
      case "UPDATE_GOALS_AND_CONSTRAINTS":
        s = updateGoalsOp(d, a, c);
        break;
      case "ASK_COACH":
      case "UNDO": // handled by the store before this pass
        break;
      default:
        break;
    }
    if (s) summaries.push(s);
  }

  const reply = str(resp.coachReply, 500);
  if (c.swapFixedTo) d.ui.coachMessage = msg("coach.swapped", { name: c.swapFixedTo }); // the AI's text named its own pick
  else if (c.swapFailed && !summaries.length) d.ui.coachMessage = msg("coach.swapNone");
  else if (reply) d.ui.coachMessage = reply;
  else if (c.defeatedNow) d.ui.coachMessage = msg("coach.defeated");
  else if (c.loggedSet) d.ui.coachMessage = c.lastCrit ? msg("coach.pr") : msg("coach.logged", { dmg: c.lastDamage });
  const taunt = str(resp.bossTaunt, 140);
  if (taunt) d.ui.bossTaunt = taunt;
  else if (c.lastCrit) d.ui.bossTaunt = msg("taunt.crit");

  const w = sanitizeWidget(resp.spawnWidget, d);
  let openSetup = false;
  if (w?.type === "BEGINNER_SETUP") openSetup = true;
  else if (w?.type === "AURA_TIMER") {
    restartTimer = !d.ui.restTimerEndTs;
    d.ui.activeWidget = w;
  } else if (w?.type === "TIMED_HOLD" && c.pendingWidget?.type === "TIMED_HOLD") {
    // The hold this turn just added is more specific (exercise name + quest id) than the AI's widget.
    d.ui.activeWidget = { type: "TIMED_HOLD", data: { ...w.data, ...c.pendingWidget.data } };
  } else if (w) d.ui.activeWidget = w;
  else if (c.defeatedNow || (!wasAllDone && allQuestsDone(d))) d.ui.activeWidget = { type: "BATTLE_RECEIPT", data: {} };
  else if (c.pendingWidget) d.ui.activeWidget = c.pendingWidget;
  else if (c.loggedSet && d.ui.restTimerEndTs) d.ui.activeWidget = { type: "AURA_TIMER", data: {} };
  if (restartTimer) {
    const q = activeQuest(d);
    const rest = q?.restSeconds ?? 75;
    d.ui.restTimerEndTs = now.getTime() + rest * 1000;
    d.ui.restTimerTotalSec = rest;
  }

  if (resp.telemetry) d.ui.lastTelemetry = resp.telemetry;
  // The green "what happened" line always describes this turn; a turn that changed nothing clears it.
  d.ui.lastActionSummary = joinSummaries(summaries) || null;
  return { state: d, fx: c.fx, summaries, openSetup };
}

/** Wraps local (non-AI) actions in the same response shape the backend returns. */
export function localResponse(actions: AiAction[], extra: Partial<ActionResponse> = {}): ActionResponse {
  return {
    coachReply: "",
    bossTaunt: null,
    actions,
    spawnWidget: { type: "NONE", data: {} },
    audioBase64: null,
    telemetry: { modelsUsed: [], latencyMs: 0, totalTokens: 0, fastPathUsed: false, source: "local" },
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Direct (1-tap) operations
// ---------------------------------------------------------------------------
export function logActiveSet(state: AppState, now: Date = new Date()): EngineResult | null {
  const q = activeQuest(state);
  if (!q || q.completedSets >= q.targetSets) return null;
  return applyActionResponse(
    state,
    localResponse([{ type: "LOG_SET", exercise: q.englishName, sets: 1, value: q.targetValue, weightKg: q.targetWeightKg ?? null }]),
    now,
  );
}

export function machineTakenLocal(state: AppState, now: Date = new Date()): EngineResult {
  const q = activeQuest(state);
  const room = state.session.locationMode === "room";
  const joint = state.profile.constraints.includes("joint_friendly") || state.session.soreMuscles.length > 0;
  const lib = q ? gymAlternativeFor(q, { room, jointFriendly: joint, noJumping: joint || state.profile.constraints.includes("no_jumping") }) : null;
  if (!q || !lib) {
    const d = clone(state);
    d.ui.coachMessage = msg("coach.noSwap");
    return { state: d, fx: [], summaries: [] };
  }
  const res = applyActionResponse(state, localResponse([{ type: "SWAP_ACTIVE_EXERCISE", exercise: aiExerciseFromLibrary(lib, state.profile, q) }]), now);
  res.state.ui.coachMessage = msg("coach.swapped", { name: lib.englishName });
  return res;
}

export function zeroEnergyLocal(state: AppState, now: Date = new Date()): EngineResult {
  const res = applyActionResponse(state, localResponse([{ type: "ACTIVATE_ZERO_ENERGY" }]), now);
  res.state.ui.coachMessage = msg("coach.zeroEnergy");
  res.state.ui.bossTaunt = msg("taunt.shield");
  return res;
}

export function simulateMissedDays(state: AppState, n = 2): EngineResult {
  const d = clone(state);
  const fx: FxEvent[] = [];
  const before = d.momentum.score;
  let shielded = 0;
  let healed = 0;
  for (let i = 0; i < n; i++) {
    const r = applyMissedDay(d);
    if (r.shielded) shielded++;
    else healed += r.hpHealed;
  }
  if (shielded) fx.push({ kind: "shield", blockedDays: shielded });
  if (d.momentum.score !== before) fx.push({ kind: "momentum", from: before, to: d.momentum.score });
  if (healed > 0) fx.push({ kind: "heal", amount: healed });
  if (shielded === n) {
    d.ui.coachMessage = msg("coach.shieldBlocked");
    d.ui.bossTaunt = msg("taunt.shield");
  } else {
    d.ui.coachMessage = msg("coach.simMiss", { m: d.momentum.score });
    d.ui.bossTaunt = msg("taunt.heal");
  }
  const summary = msg("sum.simMiss", { n, lost: before - d.momentum.score, healed, shielded });
  d.ui.lastActionSummary = summary;
  return { state: d, fx, summaries: [summary] };
}

export function spawnBoss(d: AppState, today: string, startedAt: string, bonus: boolean): void {
  const level = d.boss.level + 1;
  const def = BOSSES[(level - 1) % BOSSES.length];
  const weekly = calculateWeeklyBossHp(d.profile);
  const maxHp = bonus ? Math.round(weekly * 0.5) : weekly;
  d.boss = {
    ...d.boss,
    id: def.id,
    name: def.name,
    level,
    maxHp,
    currentHp: maxHp,
    weekKey: isoWeekKey(today),
    startedAt,
    defeatedAt: null,
    isBonus: bonus,
  };
}

export function nextBoss(state: AppState, now: Date = new Date()): EngineResult {
  const d = clone(state);
  spawnBoss(d, todayOf(d), now.toISOString(), true);
  refreshBossElements(d, todayOf(d));
  d.ui.activeWidget = null;
  d.ui.coachMessage = msg("coach.newBoss", { name: d.boss.name });
  d.ui.bossTaunt = msg("taunt.default");
  return { state: d, fx: [], summaries: [msg("sum.newBoss", { name: d.boss.name })] };
}

/** New calendar day: protected-free-day decay, weekly boss reset, fresh session. */
export function rollover(state: AppState, now: Date = new Date()): EngineResult & { changed: boolean } {
  const today = dateKey(now);
  if (state.session.date === today) return { state, fx: [], summaries: [], changed: false };
  const d = clone(state);
  const fx: FxEvent[] = [];
  const before = d.momentum.score;
  const lastWorkout = d.momentum.lastWorkoutDate;
  const checked = d.momentum.decayCheckedThrough;
  let cursor = addDays(lastWorkout > checked ? lastWorkout : checked, 1);
  let missed = 0;
  let shielded = 0;
  let healed = 0;
  for (let guard = 0; cursor < today && guard < 60; guard++, cursor = addDays(cursor, 1)) {
    if (d.profile.freeDays.includes(weekdayOf(cursor))) continue; // protected free day: 0 penalty
    const r = applyMissedDay(d);
    if (r.shielded) shielded++;
    else {
      missed++;
      healed += r.hpHealed;
    }
  }
  d.momentum.decayCheckedThrough = addDays(today, -1);
  if (shielded) fx.push({ kind: "shield", blockedDays: shielded });
  if (d.momentum.score !== before) fx.push({ kind: "momentum", from: before, to: d.momentum.score });
  if (healed > 0) fx.push({ kind: "heal", amount: healed });

  if (isoWeekKey(today) !== d.boss.weekKey) spawnBoss(d, today, startOfDayIso(today), false);

  const planDay = d.plan.days[weekdayOf(today)];
  const mode: LocationMode = planDay?.location ?? (d.profile.gear === "bodyweight" ? "room" : "gym");
  d.session = {
    date: today,
    locationMode: mode,
    readiness: "mid",
    soreMuscles: [],
    checkedIn: false,
    zeroEnergyActive: false,
    activeExerciseIndex: 0,
    staminaBuffActive: false,
    staminaPotionLabel: null,
    staminaPotionType: null,
    recoveryBuffActive: false,
    momentumGainedToday: 0,
    combo: { count: 0, lastTs: 0 },
    todayExercises: sessionFromPlanDay(planDay, mode),
  };
  refreshBossElements(d, today);
  d.ui.activeWidget = null;
  d.ui.restTimerEndTs = null;
  d.ui.restTimerTotalSec = null;
  d.ui.lastActionSummary = null;
  if (missed) {
    d.ui.coachMessage = msg("coach.decayed", { n: missed, m: d.momentum.score });
    d.ui.bossTaunt = msg("taunt.heal");
  } else if (shielded) {
    d.ui.coachMessage = msg("coach.shieldBlocked");
    d.ui.bossTaunt = msg("taunt.shield");
  } else {
    d.ui.coachMessage = planDay ? msg("coach.newDay") : msg("coach.freeDay");
    d.ui.bossTaunt = msg("taunt.default");
  }
  return { state: d, fx, summaries: [], changed: true };
}

/** Applies a finished Character Setup (plan from Sarvam or the offline planner). */
export function completeSetup(state: AppState, profile: UserProfile, plan: WeeklyPlan, coachIntro?: string | null): EngineResult {
  const d = clone(state);
  const fd = Array.from(new Set(profile.freeDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))).sort((a, b) => a - b).slice(0, 6);
  d.profile = { ...profile, freeDays: fd, trainingDaysPerWeek: 7 - fd.length, goals: profile.goals.slice(0, 2) };
  d.plan = plan;
  rescaleBossHp(d);
  const today = todayOf(d);
  const planDay = plan.days[weekdayOf(today)];
  d.session.locationMode = planDay?.location ?? (profile.gear === "bodyweight" ? "room" : "gym");
  d.session.todayExercises = sessionFromPlanDay(planDay, d.session.locationMode);
  d.session.activeExerciseIndex = 0;
  d.session.zeroEnergyActive = false;
  const swaps = applySoreSwaps(d); // a new plan still respects today's sore spots
  for (const q of d.session.todayExercises) applyLoadScaling(q, d.session);
  refreshBossElements(d, today);
  d.ui.coachMessage = str(coachIntro, 400) || (planDay ? msg("coach.planReady") : msg("coach.freeDay"));
  d.ui.activeWidget = { type: "SCHEDULE_EDITOR", data: {} };
  const summaries = [msg("sum.plan", { days: d.profile.trainingDaysPerWeek }), ...swaps];
  d.ui.lastActionSummary = joinSummaries(summaries);
  return { state: d, fx: [], summaries };
}

/** Optional bonus flow on a protected free day (does not consume the free-day protection). */
export function addBonusFlow(state: AppState, now: Date = new Date()): EngineResult {
  return applyActionResponse(
    state,
    localResponse([
      { type: "ADD_CUSTOM_EXERCISE", exercise: aiExerciseFromLibrary(LIB_BY_ID.worlds_greatest_stretch, state.profile), saveToLibrary: false },
      { type: "ADD_CUSTOM_EXERCISE", exercise: aiExerciseFromLibrary(LIB_BY_ID.cat_cow, state.profile), saveToLibrary: false },
    ]),
    now,
  );
}
