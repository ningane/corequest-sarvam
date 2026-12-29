import { describe, expect, it } from "vitest";
import {
  applyMissedDay,
  baseDamage,
  calculatePlatesPerSide,
  calculateWeeklyBossHp,
  checkGhostPr,
  evaluateMealPotion,
  getShortsUrl,
  ghostKey,
  loadedTotal,
  momentumMultiplier,
  nameSimilarity,
  roundLoad,
} from "./gameMath";
import { estimateMeal } from "./nutrition";
import { createSeedState } from "./seedData";

describe("weekly boss HP", () => {
  it("scales with training days and session length", () => {
    expect(calculateWeeklyBossHp({ sessionMinutes: 45, trainingDaysPerWeek: 4 })).toBe(9600);
    expect(calculateWeeklyBossHp({ sessionMinutes: 25, trainingDaysPerWeek: 3 })).toBe(4000);
    expect(calculateWeeklyBossHp({ sessionMinutes: 60, trainingDaysPerWeek: 5 })).toBe(16000);
  });
});

describe("momentum", () => {
  it("maps 0..100% onto 1.0x..2.5x", () => {
    expect(momentumMultiplier(0)).toBe(1);
    expect(momentumMultiplier(76)).toBe(2.14);
    expect(momentumMultiplier(100)).toBe(2.5);
    expect(momentumMultiplier(140)).toBe(2.5);
  });

  it("decays gently, never below the 15% floor, and heals the boss 8%", () => {
    const s = createSeedState(new Date(2026, 11, 29, 10));
    s.momentum.score = 20;
    s.profile.experience = "intermediate";
    const hp = s.boss.currentHp;
    const r = applyMissedDay(s);
    expect(s.momentum.score).toBe(15);
    expect(r.hpHealed).toBe(Math.round(s.boss.maxHp * 0.08));
    expect(s.boss.currentHp).toBe(hp + r.hpHealed);
    applyMissedDay(s);
    expect(s.momentum.score).toBe(15);
  });

  it("is gentler for returning lifters and fully blocked by the freeze shield", () => {
    const s = createSeedState(new Date(2026, 11, 29, 10));
    applyMissedDay(s);
    expect(s.momentum.score).toBe(68);
    s.boss.freezeShieldActive = true;
    s.boss.freezeShieldCharges = 1;
    const r = applyMissedDay(s);
    expect(r.shielded).toBe(true);
    expect(s.momentum.score).toBe(68);
    expect(s.boss.freezeShieldActive).toBe(false);
  });
});

describe("damage formula", () => {
  it("is metric-aware for reps, holds and cardio", () => {
    expect(baseDamage({ metric: "reps", sets: 3, value: 8, weightKg: 20, rpe: 9 })).toBeCloseTo(24 * Math.sqrt(20) * 2.5 * 1.24, 6);
    expect(baseDamage({ metric: "reps", sets: 3, value: 10 })).toBeCloseTo(30 * Math.sqrt(12) * 2.5, 6); // bodyweight -> 12 kg
    expect(baseDamage({ metric: "seconds", sets: 3, value: 30 })).toBeCloseTo(198, 6);
    expect(baseDamage({ metric: "minutes", sets: 1, value: 10 })).toBeCloseTo(280, 6);
  });
});

describe("Ghost Rival PR check", () => {
  const prev = { metric: "reps" as const, value: 8, weightKg: 17.5, date: "2026-12-20" };
  it("crits on more weight, or same weight and more reps", () => {
    expect(checkGhostPr({ metric: "reps", value: 8, weightKg: 20 }, prev)).toBe(true);
    expect(checkGhostPr({ metric: "reps", value: 9, weightKg: 17.5 }, prev)).toBe(true);
    expect(checkGhostPr({ metric: "reps", value: 8, weightKg: 17.5 }, prev)).toBe(false);
    expect(checkGhostPr({ metric: "reps", value: 12, weightKg: 15 }, prev)).toBe(false);
    expect(checkGhostPr({ metric: "reps", value: 8, weightKg: 20 }, undefined)).toBe(false);
  });
  it("needs +5s on holds and +1 min on cardio", () => {
    const hold = { metric: "seconds" as const, value: 30, date: "x" };
    expect(checkGhostPr({ metric: "seconds", value: 35 }, hold)).toBe(true);
    expect(checkGhostPr({ metric: "seconds", value: 34 }, hold)).toBe(false);
    const cardio = { metric: "minutes" as const, value: 10, date: "x" };
    expect(checkGhostPr({ metric: "minutes", value: 11 }, cardio)).toBe(true);
    expect(checkGhostPr({ metric: "minutes", value: 10.5 }, cardio)).toBe(false);
  });
});

describe("plate math", () => {
  it("loads exact plates per side", () => {
    expect(calculatePlatesPerSide(50)).toEqual([10, 5]);
    expect(calculatePlatesPerSide(65)).toEqual([20, 2.5]);
    expect(calculatePlatesPerSide(35)).toEqual([5, 2.5]);
    expect(calculatePlatesPerSide(20)).toEqual([]);
    expect(calculatePlatesPerSide(15)).toEqual([]);
    expect(calculatePlatesPerSide(100, 15)).toEqual([20, 20, 2.5]);
    expect(calculatePlatesPerSide(50, 20, [20, 15, 10, 5, 2.5, 1.25])).toEqual([15]);
  });
  it("reports the closest loadable total when a target is not exact", () => {
    const plates = calculatePlatesPerSide(63);
    expect(plates).toEqual([20, 1.25]);
    expect(loadedTotal(plates, 20)).toBe(62.5);
  });
});

describe("helpers", () => {
  it("builds Shorts search URLs from the canonical English name", () => {
    expect(getShortsUrl("Low-to-High Cable Fly")).toBe(
      "https://www.youtube.com/results?search_query=Low-to-High%20Cable%20Fly%20proper%20form%20shorts",
    );
  });
  it("normalizes ghost keys across abbreviations and plurals", () => {
    expect(ghostKey("Incline DB Press")).toBe(ghostKey("incline dumbbell press"));
    expect(ghostKey("Push-Ups")).toBe(ghostKey("push up"));
    expect(ghostKey("L-sit")).toBe(ghostKey("lsit"));
    expect(ghostKey("Low-to-High Cable Fly")).not.toBe(ghostKey("High-to-Low Cable Fly"));
    expect(nameSimilarity("Incline Dumbbell Bench Press", "Incline Dumbbell Press")).toBeGreaterThanOrEqual(0.6);
  });
  it("rounds scaled loads to loadable increments", () => {
    expect(roundLoad(17.5 * 0.85)).toBe(15);
    expect(roundLoad(25 * 0.85)).toBe(22.5);
    expect(roundLoad(0)).toBe(0);
  });
});

describe("stamina potions", () => {
  it("grants a Lean potion for protein-dense meals on fat-loss goals", () => {
    const paneer = estimateMeal("200g paneer");
    expect(paneer).not.toBeNull();
    expect(evaluateMealPotion(paneer!.proteinG, paneer!.calories, ["lose_fat", "get_stronger"]).potionType).toBe("lean_stamina");
  });
  it("grants a Power potion for 20g+ protein on muscle/strength goals", () => {
    expect(evaluateMealPotion(30, 700, ["build_muscle"]).potionType).toBe("power_stamina");
  });
  it("falls back to a standard refill", () => {
    expect(evaluateMealPotion(5, 400, ["lose_fat"]).potionType).toBe("standard");
  });
  it("sums multi-part meals and refuses unknown foods", () => {
    const meal = estimateMeal("200g paneer and 2 rotis");
    expect(meal?.proteinG).toBe(44);
    expect(estimateMeal("mystery stew")).toBeNull();
  });
});
