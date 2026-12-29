// Deterministic weekly planner. It is the offline fallback for
// POST /api/generate-plan and also hydrates AI plans (which reference library
// ids) with copy, rest timers and Gym/Room variants.
import { LIB_BY_ID, LIBRARY, roomAlternativeFor, type LibraryExercise, type Pattern } from "./exerciseLibrary";
import { restSecondsFor } from "./gameMath";
import type { Equipment, ExerciseQuest, ExerciseVariant, LocationMode, PlanDay, UserProfile, WeeklyPlan } from "./types";

const EXP_INDEX: Record<UserProfile["experience"], number> = { beginner: 0, returning: 1, intermediate: 2, experienced: 3 };

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function exercisesPerSession(profile: Pick<UserProfile, "sessionMinutes" | "constraints">): number {
  const base = profile.sessionMinutes <= 25 ? 3 : profile.sessionMinutes >= 60 ? 5 : 4;
  return profile.constraints.includes("short_time") ? Math.min(base, 3) : base;
}

export function gearEquipment(gear: UserProfile["gear"]): Equipment[] {
  switch (gear) {
    case "bodyweight":
      return ["bodyweight"];
    case "home_dumbbells":
      return ["bodyweight", "dumbbell", "bench"];
    default:
      return ["barbell", "dumbbell", "cable", "machine", "kettlebell", "bodyweight", "bench", "pullup_bar", "cardio_machine"];
  }
}

/**
 * Library equipment lists read as: "bench" is an add-on requirement (AND),
 * every other item is an alternative (OR) — e.g. ["dumbbell","kettlebell"]
 * means either works, ["dumbbell","bench"] means dumbbells plus a bench.
 */
export function usable(e: LibraryExercise, equipment: Equipment[], location: LocationMode): boolean {
  if (location === "room") return e.room;
  const needsBench = e.equipment.includes("bench");
  const core = e.equipment.filter((q) => q !== "bench");
  const coreOk = core.length === 0 || core.some((q) => equipment.includes(q));
  return coreOk && (!needsBench || equipment.includes("bench"));
}

/** Builds a quest card from a library entry with goal-tuned sets/reps/rest. */
export function questFromLibrary(
  lib: LibraryExercise,
  profile: UserProfile,
  opts: { sets?: number; value?: number; kg?: number | null; role?: "main" | "accessory" | "finisher" | "skill" } = {},
): ExerciseQuest {
  const goals = profile.goals;
  let category = lib.category;
  let sets = lib.sets;
  let value = lib.value;
  const strengthGoal = goals.includes("get_stronger");
  const beginnerish = profile.experience === "beginner" || profile.experience === "returning";

  if (lib.metric === "reps" && (lib.category === "strength" || lib.category === "hypertrophy")) {
    if (opts.role === "main" && strengthGoal) {
      category = "strength";
      sets = 3;
      value = beginnerish ? 8 : 5;
    } else if (goals.includes("stamina")) {
      category = "hypertrophy";
      value = Math.max(value, 15);
    } else if (goals.includes("lose_fat") && !strengthGoal) {
      category = "hypertrophy";
      value = Math.max(value, 12);
    } else if (goals.includes("build_muscle") || lib.category === "hypertrophy") {
      category = "hypertrophy";
      value = lib.category === "strength" ? 8 : Math.min(Math.max(value, 8), 15);
    }
  }
  if (lib.metric === "minutes" && opts.role === "finisher") {
    value = profile.constraints.includes("short_time") ? 8 : goals.includes("stamina") ? 12 : 10;
  }
  if (lib.metric === "seconds" && goals.includes("mobility_calisthenics") && lib.category === "mobility_skill") {
    value = Math.max(value, lib.pattern === "hold" ? 30 : value);
  }
  if (profile.constraints.includes("joint_friendly") || profile.experience === "returning") {
    sets = Math.min(sets, 3);
  }
  if (opts.sets) sets = opts.sets;
  if (opts.value) value = opts.value;

  let kg: number | undefined;
  if (opts.kg !== undefined && opts.kg !== null && opts.kg > 0) kg = +Math.min(500, opts.kg).toFixed(2); // user/AI loads are kept exact
  else if (lib.starterKg) {
    const raw = lib.starterKg[EXP_INDEX[profile.experience] ?? 0];
    kg = raw > 0 ? raw : undefined;
  }

  return {
    id: newId("q"),
    englishName: lib.englishName,
    name: lib.englishName,
    category,
    muscleGroup: lib.muscleGroup,
    metric: lib.metric,
    targetSets: sets,
    completedSets: 0,
    targetValue: value,
    targetWeightKg: kg,
    planWeightKg: kg,
    restSeconds: restSecondsFor(category, goals),
    starterAdvice: lib.advice,
    cues: { ...lib.cues },
    libraryId: lib.id,
    equipment: [...lib.equipment],
    jointFriendly: lib.jointFriendly,
    perHand: lib.perHand,
  };
}

export function toVariant(q: ExerciseQuest): ExerciseVariant {
  const { gymVariant: _g, roomVariant: _r, preSoreSwap: _p, ...rest } = q;
  return { ...rest, cues: { ...rest.cues } };
}

/** Attaches gym/room variants so the 1-tap toggle is instant and reversible. */
export function withVariants(gymQuest: ExerciseQuest, profile: UserProfile): ExerciseQuest {
  const jointFriendly = profile.constraints.includes("joint_friendly");
  const noJumping = jointFriendly || profile.constraints.includes("no_jumping");
  const roomLib = roomAlternativeFor(gymQuest, { jointFriendly, noJumping });
  const gymVariant = toVariant(gymQuest);
  let roomVariant: ExerciseVariant | undefined;
  if (roomLib) {
    const sameAsGym = roomLib.id === gymQuest.libraryId;
    const room = sameAsGym ? gymQuest : questFromLibrary(roomLib, profile, { sets: gymQuest.targetSets });
    roomVariant = toVariant({ ...room, id: sameAsGym ? gymQuest.id : room.id });
  }
  return { ...gymQuest, gymVariant, roomVariant };
}

type Slot = Pattern | "finisher" | "skill" | "posture";

const DAY_TEMPLATES: Record<string, { title: string; slots: Slot[] }> = {
  full_a: { title: "Full Body A", slots: ["squat", "push_h", "pull_v", "hinge", "core_anti"] },
  full_b: { title: "Full Body B", slots: ["hinge", "push_incline", "pull_h", "lunge", "hold"] },
  full_c: { title: "Full Body C", slots: ["lunge", "push_v", "pull_h", "glute", "core_anti"] },
  upper_a: { title: "Upper Power", slots: ["push_h", "pull_v", "push_v", "pull_h", "curl"] },
  upper_b: { title: "Upper Volume", slots: ["push_incline", "pull_h", "lateral", "pull_v", "extension"] },
  lower_a: { title: "Lower Power", slots: ["squat", "hinge", "lunge", "leg_iso", "core_anti"] },
  lower_b: { title: "Lower + Glutes", slots: ["hinge", "glute", "squat", "lunge", "hold"] },
  push: { title: "Push", slots: ["push_h", "push_v", "push_incline", "lateral", "extension"] },
  pull: { title: "Pull", slots: ["pull_v", "pull_h", "rear_delt", "curl", "core_flex"] },
  legs: { title: "Legs", slots: ["squat", "hinge", "lunge", "glute", "hold"] },
  recovery: { title: "Mobility + Burn", slots: ["mob_hip", "mob_spine", "finisher", "mob_upper"] },
};

function templatesFor(days: number): string[] {
  switch (days) {
    case 1:
      return ["full_a"];
    case 2:
      return ["full_a", "full_b"];
    case 3:
      return ["full_a", "full_b", "full_c"];
    case 4:
      return ["upper_a", "lower_a", "upper_b", "lower_b"];
    case 5:
      return ["upper_a", "lower_a", "push", "pull", "legs"];
    case 6:
      return ["push", "pull", "legs", "push", "pull", "legs"];
    default:
      return ["push", "pull", "legs", "recovery", "push", "pull", "legs"];
  }
}

const COMPOUND: Pattern[] = ["squat", "hinge", "push_h", "push_incline", "push_v", "pull_h", "pull_v", "lunge"];

function patternFits(e: LibraryExercise, slot: Slot): boolean {
  if (slot === "finisher") return e.category === "cardio_burn" && e.metric === "minutes";
  if (slot === "skill") return e.metric === "seconds" && (e.pattern === "hold" || e.muscleGroup === "mobility");
  if (slot === "posture") return e.pattern === "rear_delt" || e.id === "doorway_pec_stretch" || e.id === "open_book";
  return e.pattern === slot;
}

/** Monday-first ordering of the training days. */
export function trainingDays(freeDays: number[]): number[] {
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => !freeDays.includes(d));
}

export function generateOfflinePlan(profile: UserProfile, todayKey: string): WeeklyPlan {
  const days = trainingDays(profile.freeDays);
  const templates = templatesFor(Math.max(1, days.length));
  const perSession = exercisesPerSession(profile);
  const equipment = gearEquipment(profile.gear);
  const jointFriendly = profile.constraints.includes("joint_friendly");
  const noJumping = jointFriendly || profile.constraints.includes("no_jumping");
  const fatOrStamina = profile.goals.includes("lose_fat") || profile.goals.includes("stamina");
  const wantsSkill = profile.goals.includes("mobility_calisthenics");
  const desk = profile.constraints.includes("desk_posture");
  const mixed = profile.gear === "mixed" || profile.constraints.includes("mixed_days");
  const priority = profile.priorityMuscles;
  const usedThisWeek = new Map<string, number>();

  const planDays: Array<PlanDay | null> = [null, null, null, null, null, null, null];

  days.forEach((weekday, i) => {
    const templateKey = templates[i % templates.length];
    const tpl = DAY_TEMPLATES[templateKey];
    const isRecovery = templateKey === "recovery";
    const location: LocationMode = profile.gear === "bodyweight" ? "room" : mixed && i % 2 === 1 ? "room" : "gym";
    let slots: Slot[] = tpl.slots.slice(0, perSession);

    if (!isRecovery && wantsSkill && slots.length >= 3 && !slots.includes("hold")) slots[slots.length - 1] = "skill";
    if (!isRecovery && desk && !slots.some((s) => s === "rear_delt" || s === "posture")) {
      const idx = slots.findIndex((s) => s === "curl" || s === "extension" || s === "lateral" || s === "core_flex");
      slots[idx >= 0 ? idx : Math.max(1, slots.length - 1)] = "posture";
    }
    if (fatOrStamina && !isRecovery) {
      // Spec: heavy compounds first, then an 8–10 min conditioning / incline-walk finisher.
      slots = [...slots.slice(0, Math.max(1, perSession - 1)), "finisher"];
    }

    const chosenIds: string[] = [];
    const exercises: ExerciseQuest[] = [];
    slots.forEach((slot, slotIndex) => {
      const candidates = LIBRARY.filter(
        (e) =>
          patternFits(e, slot) &&
          usable(e, equipment, location) &&
          !chosenIds.includes(e.id) &&
          !(noJumping && e.highImpact) &&
          (!jointFriendly || e.jointFriendly),
      );
      const pool = candidates.length
        ? candidates
        : LIBRARY.filter((e) => patternFits(e, slot) && usable(e, equipment, location) && !chosenIds.includes(e.id));
      if (!pool.length) return;
      const scored = pool
        .map((e, order) => {
          let score = 0;
          if (priority.includes(e.muscleGroup)) score += 3;
          if (jointFriendly && e.jointFriendly) score += 1;
          score -= (usedThisWeek.get(e.id) ?? 0) * 2; // variety across the week
          if (COMPOUND.includes(e.pattern) && slotIndex < 2 && profile.goals.includes("get_stronger") && e.category === "strength") score += 2;
          if (profile.experience === "beginner" && e.category === "strength" && e.equipment.includes("barbell")) score -= 1;
          return { e, score, order };
        })
        .sort((a, b) => b.score - a.score || a.order - b.order);
      const pick = scored[0].e;
      chosenIds.push(pick.id);
      usedThisWeek.set(pick.id, (usedThisWeek.get(pick.id) ?? 0) + 1);
      const role = slot === "finisher" ? "finisher" : slot === "skill" ? "skill" : slotIndex < 2 && COMPOUND.includes(pick.pattern) ? "main" : "accessory";
      exercises.push(withVariants(questFromLibrary(pick, profile, { role }), profile));
    });

    // Priority muscles get at least one dedicated slot when the day has room for it.
    for (const muscle of priority) {
      if (muscle === "full_body" || exercises.some((x) => x.muscleGroup === muscle)) continue;
      const replaceIdx = exercises.findIndex((x, idx) => idx > 0 && x.category !== "cardio_burn" && !priority.includes(x.muscleGroup));
      if (replaceIdx < 0) continue;
      const lib = LIBRARY.find(
        (e) =>
          e.muscleGroup === muscle &&
          usable(e, equipment, location) &&
          !chosenIds.includes(e.id) &&
          !(noJumping && e.highImpact) &&
          (!jointFriendly || e.jointFriendly),
      );
      if (!lib) continue;
      chosenIds.push(lib.id);
      exercises[replaceIdx] = withVariants(questFromLibrary(lib, profile, { role: "accessory" }), profile);
    }

    const focus = Array.from(new Set(exercises.map((x) => x.muscleGroup))).filter((m) => m !== "cardio" && m !== "mobility");
    const flavor = fatOrStamina ? " + Burn" : wantsSkill ? " + Skills" : "";
    planDays[weekday] = {
      title: `${tpl.title}${isRecovery ? "" : flavor}`,
      focus,
      location,
      exercises: location === "room" ? exercises.map((x) => applyLocation(x, "room")) : exercises,
    };
  });

  const goalTitle = profile.goals.length ? profile.goals.join(" + ") : "custom";
  return {
    title: `${days.length}-day split · ${goalTitle}`,
    source: "offline",
    generatedAt: todayKey,
    days: planDays,
  };
}

/**
 * Returns the quest as its gym or room variant, keeping both variants attached.
 * The card id and set progress are preserved so a toggle never loses work.
 */
export function applyLocation(q: ExerciseQuest, mode: LocationMode): ExerciseQuest {
  const target = mode === "room" ? q.roomVariant : q.gymVariant;
  if (!target) return q;
  return {
    ...toVariant(target as ExerciseQuest),
    id: q.id,
    completedSets: Math.min(q.completedSets, target.targetSets),
    gymVariant: q.gymVariant,
    roomVariant: q.roomVariant,
  };
}

/** Fresh copies (new ids, zero progress) of a plan day's exercises for today's session. */
export function sessionFromPlanDay(day: PlanDay | null, mode: LocationMode): ExerciseQuest[] {
  if (!day) return [];
  return day.exercises.map((x) => {
    const fresh: ExerciseQuest = JSON.parse(JSON.stringify(x));
    fresh.id = newId("q");
    fresh.completedSets = 0;
    fresh.loadReduced = false;
    if (fresh.planWeightKg !== undefined) fresh.targetWeightKg = fresh.planWeightKg;
    delete fresh.preSoreSwap;
    return applyLocation(fresh, mode);
  });
}

/** Hydrates an AI plan day entry ({id, sets, value, kg}) into a full quest. */
export function questFromPlanEntry(
  entry: { id: string; sets?: number; value?: number; kg?: number | null },
  profile: UserProfile,
  role: "main" | "accessory" | "finisher" | "skill",
): ExerciseQuest | null {
  const lib = LIB_BY_ID[entry.id];
  if (!lib) return null;
  return withVariants(questFromLibrary(lib, profile, { role, sets: entry.sets, value: entry.value, kg: entry.kg }), profile);
}

/** 5-minute minimum quest: a short mobility flow + two easy sets for today's main muscle. */
export function buildMiniQuest(profile: UserProfile, todayMuscle: string, mode: LocationMode): ExerciseQuest[] {
  const flow = questFromLibrary(LIB_BY_ID.cat_cow, profile, { sets: 1, value: 60 });
  const quickId =
    todayMuscle === "chest" || todayMuscle === "arms" || todayMuscle === "shoulders"
      ? "push_up"
      : todayMuscle === "back"
        ? "prone_ytw"
        : todayMuscle === "core"
          ? "dead_bug"
          : "bodyweight_squat";
  const quick = questFromLibrary(LIB_BY_ID[quickId], profile, { sets: 2, value: 8 });
  return [flow, quick].map((q) => {
    const v = withVariants(q, profile);
    return mode === "room" ? applyLocation(v, "room") : v;
  });
}

// ---------------------------------------------------------------------------
// Sarvam plan hydration (POST /api/generate-plan returns library ids only)
// ---------------------------------------------------------------------------
export interface AiPlanDay {
  day: number;
  title?: string;
  exercises: Array<{ id: string; sets?: number; value?: number; kg?: number | null }>;
}
export interface AiPlan {
  title?: string;
  coachIntro?: string;
  days: AiPlanDay[];
}

/** Catalog the planner LLM may choose from: usable with the user's gear and constraints. */
export function planCatalog(profile: UserProfile): Array<{ id: string; muscle: string; pattern: string; metric: string }> {
  const equipment = gearEquipment(profile.gear);
  const joint = profile.constraints.includes("joint_friendly");
  const noJumping = joint || profile.constraints.includes("no_jumping");
  return LIBRARY.filter((e) => (usable(e, equipment, "gym") || e.room) && !(noJumping && e.highImpact) && (!joint || e.jointFriendly)).map(
    (e) => ({ id: e.id, muscle: e.muscleGroup, pattern: e.pattern, metric: e.metric }),
  );
}

/**
 * Turns the AI's compact weekly split into full quest cards. Any training day
 * the AI skipped (or filled with < 2 valid moves) comes from the offline
 * planner, so the week is always complete.
 */
export function planFromAi(ai: AiPlan, profile: UserProfile, todayKey: string): WeeklyPlan | null {
  const offline = generateOfflinePlan(profile, todayKey);
  const perSession = exercisesPerSession(profile);
  const days: Array<PlanDay | null> = [null, null, null, null, null, null, null];
  let usedAi = 0;
  for (const weekday of trainingDays(profile.freeDays)) {
    const fallback = offline.days[weekday];
    const aiDay = ai.days.find((d) => d.day === weekday);
    const quests = (aiDay?.exercises ?? [])
      .slice(0, perSession)
      .map((e, i) => {
        const lib = LIB_BY_ID[e.id];
        if (!lib) return null;
        const role = lib.metric === "minutes" ? "finisher" : lib.metric === "seconds" ? "skill" : i < 2 ? "main" : "accessory";
        return questFromPlanEntry(e, profile, role);
      })
      .filter((q): q is ExerciseQuest => !!q);
    if (aiDay && quests.length >= 2) {
      usedAi++;
      const location = fallback?.location ?? (profile.gear === "bodyweight" ? "room" : "gym");
      days[weekday] = {
        title: aiDay.title?.trim() || fallback?.title || "Quest",
        focus: Array.from(new Set(quests.map((q) => q.muscleGroup))).filter((m) => m !== "cardio" && m !== "mobility"),
        location,
        exercises: location === "room" ? quests.map((q) => applyLocation(q, "room")) : quests,
      };
    } else {
      days[weekday] = fallback;
    }
  }
  if (!usedAi) return null;
  return {
    title: ai.title?.trim() || offline.title,
    source: "sarvam",
    generatedAt: todayKey,
    days,
    coachIntro: ai.coachIntro?.trim() || undefined,
  };
}
