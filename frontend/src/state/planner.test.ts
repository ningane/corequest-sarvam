import { describe, expect, it } from "vitest";
import { LIB_BY_ID } from "./exerciseLibrary";
import { exercisesPerSession, generateOfflinePlan, planCatalog, planFromAi, trainingDays } from "./planner";
import type { UserProfile } from "./types";

const base: UserProfile = {
  language: "en-IN",
  goals: ["lose_fat", "get_stronger"],
  priorityMuscles: ["glutes", "legs"],
  experience: "beginner",
  gear: "full_gym",
  sessionMinutes: 25,
  constraints: ["short_time"],
  trainingDaysPerWeek: 3,
  freeDays: [0, 2, 4, 6],
  persona: "gen_z",
  audioEnabled: false,
};

describe("offline planner", () => {
  it("builds one quest per training day with the right session size", () => {
    const plan = generateOfflinePlan(base, "2026-12-29");
    const days = trainingDays(base.freeDays);
    expect(days).toEqual([1, 3, 5]);
    for (const d of [0, 2, 4, 6]) expect(plan.days[d]).toBeNull();
    for (const d of days) {
      const day = plan.days[d]!;
      expect(day.exercises).toHaveLength(exercisesPerSession(base)); // 25 min -> 3
      // Recomp: heavy compounds first, conditioning finisher last
      expect(day.exercises.at(-1)!.category).toBe("cardio_burn");
      expect(day.exercises[0].category).toBe("strength");
      expect(day.exercises.every((x) => x.roomVariant && x.gymVariant)).toBe(true);
    }
  });

  it("respects joint-friendly and bodyweight-only setups", () => {
    const joint = generateOfflinePlan({ ...base, constraints: ["joint_friendly"], sessionMinutes: 45 }, "2026-12-29");
    for (const day of joint.days) for (const q of day?.exercises ?? []) expect(LIB_BY_ID[q.libraryId!].jointFriendly).toBe(true);
    const bw = generateOfflinePlan({ ...base, gear: "bodyweight" }, "2026-12-29");
    for (const day of bw.days) {
      if (!day) continue;
      expect(day.location).toBe("room");
      for (const q of day.exercises) expect(LIB_BY_ID[q.libraryId!].room).toBe(true);
    }
  });

  it("gives priority muscles a slot", () => {
    const plan = generateOfflinePlan({ ...base, sessionMinutes: 45, constraints: [], priorityMuscles: ["glutes"] }, "2026-12-29");
    const muscles = plan.days.flatMap((d) => d?.exercises.map((x) => x.muscleGroup) ?? []);
    expect(muscles.filter((m) => m === "glutes").length).toBeGreaterThanOrEqual(2);
  });
});

describe("Sarvam plan hydration", () => {
  it("hydrates library ids, keeps AI sets/reps and fills skipped days offline", () => {
    const plan = planFromAi(
      {
        title: "Recomp Rush",
        coachIntro: "Let's cook.",
        days: [
          { day: 1, title: "Heavy Legs", exercises: [{ id: "barbell_back_squat", sets: 3, value: 6, kg: 30 }, { id: "hip_thrust", sets: 3, value: 10 }, { id: "incline_treadmill_walk", sets: 1, value: 10 }] },
          { day: 3, title: "Bad", exercises: [{ id: "not_real", sets: 3, value: 10 }] },
        ],
      },
      base,
      "2026-12-29",
    )!;
    expect(plan.source).toBe("sarvam");
    expect(plan.days[1]!.title).toBe("Heavy Legs");
    expect(plan.days[1]!.exercises.map((x) => x.englishName)).toEqual(["Barbell Back Squat", "Barbell Hip Thrust", "Incline Treadmill Walk"]);
    expect(plan.days[1]!.exercises[0]).toMatchObject({ targetSets: 3, targetValue: 6, targetWeightKg: 30 });
    expect(plan.days[3]!.exercises.length).toBeGreaterThanOrEqual(2); // offline fill
    expect(plan.days[5]).not.toBeNull();
  });

  it("returns null when nothing usable came back", () => {
    expect(planFromAi({ days: [{ day: 1, exercises: [{ id: "nope" }] }] }, base, "2026-12-29")).toBeNull();
  });

  it("only offers catalog moves the user can actually do", () => {
    const ids = planCatalog({ ...base, gear: "home_dumbbells", constraints: ["no_jumping"] }).map((c) => c.id);
    expect(ids).toContain("goblet_squat");
    expect(ids).not.toContain("lat_pulldown");
    expect(ids).not.toContain("burpee");
  });
});
