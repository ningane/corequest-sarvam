// Zero-login demo entry: a rich mid-week save (Boss at 68% HP, Momentum 76%,
// Ghost Rival records for today's lifts) so judges land inside a live battle.
// Everything is generated relative to "now", so the demo is always mid-fight
// and today is always a training day.
import { addDays, dateKey, isoWeekKey, startOfDayIso, weekdayOf } from "./dates";
import { LIB_BY_ID } from "./exerciseLibrary";
import { calculateWeeklyBossHp, damageFromMultipliers, ghostKey, momentumMultiplier } from "./gameMath";
import { msg } from "./messages";
import { newId, questFromLibrary, withVariants } from "./planner";
import type { AppState, ExerciseQuest, GhostRecord, PlanDay, SetLog, UserProfile } from "./types";

type Entry = { id: string; sets?: number; value?: number; kg?: number; role?: "main" | "accessory" | "finisher" | "skill" };

function build(profile: UserProfile, entries: Entry[]): ExerciseQuest[] {
  return entries.map((e) =>
    withVariants(
      questFromLibrary(LIB_BY_ID[e.id], profile, { sets: e.sets, value: e.value, kg: e.kg, role: e.role ?? "accessory" }),
      profile,
    ),
  );
}

function day(title: string, focus: string[], exercises: ExerciseQuest[]): PlanDay {
  return { title, focus, location: "gym", exercises };
}

function at(key: string, hour: number, minute = 0): string {
  const d = new Date(startOfDayIso(key));
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function createSeedState(now: Date = new Date()): AppState {
  const today = dateKey(now);
  const d = weekdayOf(today);
  // Training days: today, +1, +3, +5. Free days: +2, +4, +6 (so yesterday was a protected rest day).
  const freeDays = [(d + 2) % 7, (d + 4) % 7, (d + 6) % 7].sort((a, b) => a - b);

  const profile: UserProfile = {
    language: "en-IN",
    goals: ["lose_fat", "get_stronger"],
    priorityMuscles: ["glutes", "back"],
    experience: "returning",
    gear: "full_gym",
    sessionMinutes: 45,
    constraints: [],
    trainingDaysPerWeek: 4,
    freeDays,
    persona: "gen_z",
    audioEnabled: false,
  };

  const days: Array<PlanDay | null> = [null, null, null, null, null, null, null];
  days[d] = day("Lower + Push Recomp", ["glutes", "chest", "back"], build(profile, [
    { id: "db_romanian_deadlift", sets: 3, value: 8, kg: 15, role: "main" },
    { id: "incline_db_press", sets: 3, value: 10, kg: 17.5 },
    { id: "cable_seated_row", sets: 3, value: 12, kg: 25 },
    { id: "incline_treadmill_walk", sets: 1, value: 10, role: "finisher" },
  ]));
  days[(d + 1) % 7] = day("Upper Power + Burn", ["chest", "back", "shoulders"], build(profile, [
    { id: "barbell_bench_press", sets: 3, value: 6, kg: 40, role: "main" },
    { id: "lat_pulldown", sets: 3, value: 10, kg: 30, role: "main" },
    { id: "db_shoulder_press", sets: 3, value: 10, kg: 10 },
    { id: "stationary_bike", sets: 1, value: 10, role: "finisher" },
  ]));
  days[(d + 3) % 7] = day("Lower + Glutes + Burn", ["legs", "glutes", "core"], build(profile, [
    { id: "goblet_squat", sets: 3, value: 10, kg: 14, role: "main" },
    { id: "hip_thrust", sets: 3, value: 10, kg: 40 },
    { id: "plank", sets: 3, value: 45 },
    { id: "incline_treadmill_walk", sets: 1, value: 10, role: "finisher" },
  ]));
  days[(d + 5) % 7] = day("Full Body + Skills", ["glutes", "back", "core"], build(profile, [
    { id: "bulgarian_split_squat", sets: 3, value: 8, kg: 7.5 },
    { id: "one_arm_db_row", sets: 3, value: 10, kg: 16 },
    { id: "l_sit_hold", sets: 3, value: 20 },
    { id: "rowing_machine", sets: 1, value: 10, role: "finisher" },
  ]));

  const todayExercises: ExerciseQuest[] = JSON.parse(JSON.stringify(days[d]!.exercises));
  todayExercises.forEach((x) => (x.id = newId("q")));
  todayExercises[0].completedSets = todayExercises[0].targetSets; // RDL already cleared → QUEST 2/4

  const maxHp = calculateWeeklyBossHp(profile); // 2400 * 4 * 1.0 = 9600
  const targetHp = Math.round(maxHp * 0.68);

  // Today's RDL is the most recent log, so it is formula-exact (EDIT_LAST_SET can recompute it).
  const rdlMultipliers = { elemental: 2.0, momentum: momentumMultiplier(72), stamina: 1, combo: 1, recovery: 1 };
  const rdlDamage = damageFromMultipliers({ metric: "reps", sets: 3, value: 8, weightKg: 15 }, rdlMultipliers, false);
  const priorThisBoss = maxHp - targetHp - rdlDamage; // split across the session two days ago

  const mk = (
    key: string,
    time: [number, number],
    exercise: string,
    category: SetLog["category"],
    muscleGroup: string,
    metric: SetLog["metric"],
    sets: number,
    value: number,
    weightKg: number | undefined,
    damage: number,
    tag: SetLog["tag"],
  ): SetLog => ({
    id: newId("set"),
    timestamp: at(key, time[0], time[1]),
    exercise,
    category,
    muscleGroup,
    metric,
    sets,
    value,
    weightKg,
    damageDealt: damage,
    hpApplied: damage,
    wasPrCrit: false,
    tag,
    prevGhost: null,
  });

  const t6 = addDays(today, -6);
  const t4 = addDays(today, -4);
  const t2 = addDays(today, -2);
  const goblet = Math.round(priorThisBoss * 0.22);
  const walk = Math.round(priorThisBoss * 0.21);
  const pulldown = priorThisBoss - goblet - walk;

  const sets: SetLog[] = [
    mk(t6, [18, 5], "Incline Dumbbell Press", "hypertrophy", "chest", "reps", 3, 8, 17.5, 610, "NORMAL"),
    mk(t6, [18, 20], "Cable Seated Row", "hypertrophy", "back", "reps", 3, 12, 22.5, 1140, "SUPER_EFFECTIVE"),
    mk(t6, [18, 34], "Plank", "mobility_skill", "core", "seconds", 3, 45, undefined, 410, "NORMAL"),
    mk(t6, [18, 42], "L-Sit Hold", "mobility_skill", "core", "seconds", 3, 30, undefined, 275, "NORMAL"),
    mk(t4, [7, 10], "Dumbbell Romanian Deadlift", "strength", "glutes", "reps", 3, 8, 15, 880, "SUPER_EFFECTIVE"),
    mk(t4, [7, 26], "Seated Dumbbell Shoulder Press", "hypertrophy", "shoulders", "reps", 3, 10, 10, 455, "NORMAL"),
    mk(t4, [7, 40], "Incline Treadmill Walk", "cardio_burn", "cardio", "minutes", 1, 10, undefined, 430, "BURN_DMG"),
    mk(t2, [19, 0], "Goblet Squat", "strength", "legs", "reps", 3, 10, 14, goblet, "NORMAL"),
    mk(t2, [19, 18], "Lat Pulldown", "strength", "back", "reps", 3, 10, 30, pulldown, "SUPER_EFFECTIVE"),
    mk(t2, [19, 36], "Incline Treadmill Walk", "cardio_burn", "cardio", "minutes", 1, 10, undefined, walk, "BURN_DMG"),
  ];

  const ghost = (metric: GhostRecord["metric"], value: number, weightKg: number | undefined, date: string): GhostRecord => ({
    metric,
    value,
    weightKg,
    date,
  });
  const ghostRecords: Record<string, GhostRecord> = {
    [ghostKey("Incline Dumbbell Press")]: ghost("reps", 8, 17.5, t6),
    [ghostKey("Cable Seated Row")]: ghost("reps", 12, 22.5, t6),
    [ghostKey("Plank")]: ghost("seconds", 45, undefined, t6),
    [ghostKey("L-Sit Hold")]: ghost("seconds", 30, undefined, t6),
    [ghostKey("Dumbbell Romanian Deadlift")]: ghost("reps", 8, 15, t4),
    [ghostKey("Seated Dumbbell Shoulder Press")]: ghost("reps", 10, 10, t4),
    [ghostKey("Incline Treadmill Walk")]: ghost("minutes", 10, undefined, t4),
    [ghostKey("Goblet Squat")]: ghost("reps", 10, 14, t2),
    [ghostKey("Lat Pulldown")]: ghost("reps", 10, 30, t2),
  };

  // Today's RDL (35 min ago) matched last week's ghost exactly: no crit.
  const rdlLog: SetLog = {
    ...mk(today, [now.getHours(), now.getMinutes()], "Dumbbell Romanian Deadlift", "strength", "glutes", "reps", 3, 8, 15, rdlDamage, "SUPER_EFFECTIVE"),
    timestamp: new Date(now.getTime() - 35 * 60_000).toISOString(),
    multipliers: rdlMultipliers,
    prevGhost: ghostRecords[ghostKey("Dumbbell Romanian Deadlift")],
    questId: todayExercises[0].id,
  };
  sets.push(rdlLog);

  const score = 76;
  return {
    version: 1,
    profile,
    plan: {
      title: "Recomp 4-day split · Glutes/Back focus",
      source: "seed",
      generatedAt: addDays(today, -13),
      days,
    },
    session: {
      date: today,
      locationMode: "gym",
      readiness: "mid",
      soreMuscles: [],
      checkedIn: false,
      zeroEnergyActive: false,
      activeExerciseIndex: 1,
      staminaBuffActive: false,
      staminaPotionLabel: null,
      staminaPotionType: null,
      recoveryBuffActive: false,
      momentumGainedToday: 4,
      combo: { count: 0, lastTs: 0 },
      todayExercises,
    },
    boss: {
      id: "burnout_golem",
      name: "Burnout Golem",
      level: 1,
      maxHp,
      currentHp: targetHp,
      weakMuscles: ["glutes", "back"],
      armoredMuscles: [], // yesterday was a free day: "None (Rested!)"
      neglectedMuscles: ["chest", "core"], // last trained 6 days ago -> 1.5x bounty
      freezeShieldActive: false,
      freezeShieldCharges: 0,
      weekKey: isoWeekKey(today),
      startedAt: startOfDayIso(addDays(today, -3)),
      defeatedAt: null,
      isBonus: false,
    },
    momentum: {
      score,
      multiplier: momentumMultiplier(score),
      lastWorkoutDate: today,
      decayCheckedThrough: addDays(today, -1),
      muscleLastTrained: {
        chest: t6,
        core: t6,
        shoulders: t4,
        legs: t2,
        back: t2,
        cardio: t2,
        glutes: today,
      },
    },
    logs: { sets, meals: [], ghostRecords, customLibrary: [] },
    ui: {
      coachMessage: msg("coach.welcome"),
      bossTaunt: msg("taunt.default"),
      activeWidget: null,
      lastActionSummary: null,
      restTimerEndTs: null,
      restTimerTotalSec: null,
      lastTelemetry: null,
    },
  };
}
