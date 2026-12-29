import { describe, expect, it } from "vitest";
import { SPRITES } from "../components/sprites";
import { renderMsg } from "../i18n";
import { addDays, dateKey, weekdayOf } from "./dates";
import { applyActionResponse, localResponse, rollover, simulateMissedDays, zeroEnergyLocal } from "./engine";
import { ghostKey } from "./gameMath";
import { parseLocalCommand } from "./localParser";
import { createSeedState } from "./seedData";
import { GameStore } from "./store";
import type { AiAction, AppState } from "./types";

const NOW = new Date(2026, 11, 29, 18, 30); // Tue 29 Dec 2026, local
const seed = () => createSeedState(NOW);
const run = (s: AppState, actions: AiAction[]) => applyActionResponse(s, localResponse(actions), NOW);

describe("seed demo state", () => {
  it("lands mid-week: 68% HP, 76% momentum, quest 2/4", () => {
    const s = seed();
    expect(s.boss.maxHp).toBe(9600);
    expect(Math.round((s.boss.currentHp / s.boss.maxHp) * 100)).toBe(68);
    expect(s.momentum.score).toBe(76);
    expect(s.session.activeExerciseIndex).toBe(1);
    expect(s.session.todayExercises[1].englishName).toBe("Incline Dumbbell Press");
    expect(s.boss.weakMuscles).toEqual(["glutes", "back"]);
    expect(s.boss.armoredMuscles).toEqual([]);
    expect(s.profile.freeDays).not.toContain(weekdayOf(dateKey(NOW)));
  });

  it("keeps receipt totals consistent with boss HP", () => {
    const s = seed();
    const since = Date.parse(s.boss.startedAt);
    const dealt = s.logs.sets.filter((l) => Date.parse(l.timestamp) >= since).reduce((a, l) => a + (l.hpApplied ?? 0), 0);
    expect(s.boss.maxHp - s.boss.currentHp).toBe(dealt);
  });
});

describe("LOG_SET / EDIT_LAST_SET", () => {
  it("scores a Ghost Rival PR crit with the neglect bounty, then edits it back exactly", () => {
    const s = seed();
    const hp0 = s.boss.currentHp;
    const r = run(s, [{ type: "LOG_SET", exercise: "Incline Dumbbell Press", sets: 3, value: 8, weightKg: 20, rpe: 9 }]);
    const log = r.state.logs.sets.at(-1)!;
    expect(log.wasPrCrit).toBe(true);
    expect(log.tag).toBe("NEGLECT_BOUNTY");
    const expected = Math.round(24 * Math.sqrt(20) * 2.5 * 1.24 * 1.5 * 2.14 * 1.5);
    expect(log.damageDealt).toBe(expected);
    expect(r.state.boss.currentHp).toBe(hp0 - expected);
    expect(r.state.momentum.score).toBe(80);
    expect(r.state.session.todayExercises[1].completedSets).toBe(3);
    expect(r.state.session.activeExerciseIndex).toBe(2);
    expect(r.state.boss.neglectedMuscles).not.toContain("chest");
    expect(r.state.logs.ghostRecords[ghostKey("Incline Dumbbell Press")].weightKg).toBe(20);
    expect(r.state.ui.restTimerEndTs).toBe(NOW.getTime() + 75_000);
    expect(r.state.ui.activeWidget?.type).toBe("AURA_TIMER");
    expect(r.fx.some((f) => f.kind === "damage" && f.crit)).toBe(true);

    // "Wait, that was 17.5kg not 20kg" -> no longer a PR, HP recalculated, ghost restored.
    const e = run(r.state, [{ type: "EDIT_LAST_SET", weightKg: 17.5 }]);
    const edited = e.state.logs.sets.at(-1)!;
    expect(edited.wasPrCrit).toBe(false);
    const expectedEdit = Math.round(24 * Math.sqrt(17.5) * 2.5 * 1.24 * 1.5 * 2.14);
    expect(edited.damageDealt).toBe(expectedEdit);
    expect(e.state.boss.currentHp).toBe(hp0 - expectedEdit);
    expect(e.state.logs.ghostRecords[ghostKey("Incline Dumbbell Press")].weightKg).toBe(17.5);
  });

  it("caps momentum gains per day so 1-rep spam cannot farm it", () => {
    let s = seed();
    for (let i = 0; i < 10; i++) s = run(s, [{ type: "LOG_SET", exercise: "Push-Up", sets: 1, value: 1 }]).state;
    expect(s.session.momentumGainedToday).toBe(20);
    expect(s.momentum.score).toBe(76 + 16); // seed had already gained 4 today
  });

  it("logs off-plan moves as bonus damage", () => {
    const r = run(seed(), [{ type: "LOG_SET", exercise: "Wrist Curls", sets: 3, value: 15, weightKg: 10, muscleGroup: "forearms" }]);
    const log = r.state.logs.sets.at(-1)!;
    expect(log.isBonus).toBe(true);
    expect(log.muscleGroup).toBe("arms");
    expect(log.damageDealt).toBeGreaterThan(0);
  });

  it("defeats the boss and prints the receipt", () => {
    const s = seed();
    s.boss.currentHp = 50;
    const r = run(s, [{ type: "LOG_SET", exercise: "Incline Dumbbell Press", sets: 3, value: 10, weightKg: 17.5 }]);
    expect(r.state.boss.currentHp).toBe(0);
    expect(r.state.boss.defeatedAt).not.toBeNull();
    expect(r.state.logs.sets.at(-1)!.hpApplied).toBe(50);
    expect(r.state.ui.activeWidget?.type).toBe("BATTLE_RECEIPT");
  });
});

describe("meals, soreness, location", () => {
  it("activates a Lean Stamina Potion and never downgrades it the same day", () => {
    let s = run(seed(), [{ type: "LOG_FOOD", item: "200g paneer", grams: 200, estimatedProteinG: 0, estimatedCalories: 0 }]).state;
    expect(s.session.staminaPotionType).toBe("lean_stamina");
    s = run(s, [{ type: "LOG_FOOD", item: "samosa", estimatedProteinG: 4, estimatedCalories: 260 }]).state;
    expect(s.session.staminaPotionType).toBe("lean_stamina");
  });

  it("scales loads -15% once (idempotent) and restores them", () => {
    let s = run(seed(), [{ type: "SET_SORENESS", readiness: "cooked", soreMuscles: [] }]).state;
    const incline = () => s.session.todayExercises[1];
    expect(incline().targetWeightKg).toBe(15);
    expect(s.session.recoveryBuffActive).toBe(true);
    s = run(s, [{ type: "SET_SORENESS", readiness: "cooked", soreMuscles: [] }]).state;
    expect(incline().targetWeightKg).toBe(15);
    s = run(s, [{ type: "SET_SORENESS", readiness: "locked_in", soreMuscles: [] }]).state;
    expect(incline().targetWeightKg).toBe(17.5);
    expect(s.session.recoveryBuffActive).toBe(false);
  });

  it("swaps harsh joint angles for a sore shoulder and restores them later", () => {
    let s = run(seed(), [{ type: "SET_SORENESS", readiness: "mid", soreMuscles: ["shoulder"] }]).state;
    expect(s.session.todayExercises[1].englishName).toBe("Low-to-High Cable Fly");
    expect(s.session.todayExercises[1].loadReduced).toBe(true);
    s = run(s, [{ type: "SET_SORENESS", readiness: "mid", soreMuscles: [] }]).state;
    expect(s.session.todayExercises[1].englishName).toBe("Incline Dumbbell Press");
  });

  it("converts uncompleted quests to zero-equipment room variants and back", () => {
    let s = run(seed(), [{ type: "TOGGLE_LOCATION_MODE", mode: "room" }]).state;
    const names = s.session.todayExercises.map((x) => x.englishName);
    expect(names[0]).toBe("Dumbbell Romanian Deadlift"); // already completed: untouched
    expect(names[1]).toBe("Feet-Elevated Push-Up");
    expect(names[2]).toBe("Prone Y-T-W Raise");
    expect(names[3]).toBe("High-Knee March");
    s = run(s, [{ type: "TOGGLE_LOCATION_MODE", mode: "gym" }]).state;
    expect(s.session.todayExercises.map((x) => x.englishName)).toEqual([
      "Dumbbell Romanian Deadlift",
      "Incline Dumbbell Press",
      "Cable Seated Row",
      "Incline Treadmill Walk",
    ]);
  });
});

describe("anti-streak flywheel", () => {
  it("Sim: Miss 2 Days decays gently and heals the boss", () => {
    const s = seed();
    const r = simulateMissedDays(s, 2);
    expect(r.state.momentum.score).toBe(60); // returning lifter: -8 per day
    expect(r.state.boss.currentHp).toBe(Math.min(s.boss.maxHp, s.boss.currentHp + 2 * Math.round(s.boss.maxHp * 0.08)));
  });

  it("Zero-Energy shield stops the bleed", () => {
    const z = zeroEnergyLocal(seed(), NOW);
    expect(z.state.boss.freezeShieldActive).toBe(true);
    expect(z.state.session.zeroEnergyActive).toBe(true);
    expect(z.state.session.todayExercises.length).toBe(3); // 1 done + 2-move mini quest
    const r = simulateMissedDays(z.state, 2);
    expect(r.state.momentum.score).toBe(76);
    expect(r.state.boss.freezeShieldActive).toBe(false);
    expect(simulateMissedDays(r.state, 1).state.momentum.score).toBe(68);
  });

  it("rollover skips protected free days and loads the next plan day", () => {
    const s = seed();
    const later = new Date(NOW.getTime() + 3 * 86_400_000);
    const r = rollover(s, later);
    expect(r.changed).toBe(true);
    // Days after the last workout: +1 (training -> penalty), +2 (free -> protected)
    expect(r.state.momentum.score).toBe(68);
    expect(r.state.session.date).toBe(dateKey(later));
    expect(r.state.momentum.decayCheckedThrough).toBe(addDays(dateKey(later), -1));
    expect(r.state.session.todayExercises.map((x) => x.englishName)[0]).toBe("Goblet Squat");
    expect(rollover(r.state, later).changed).toBe(false);
  });
});

describe("offline command parser", () => {
  it("parses multi-action logs", () => {
    const r = parseLocalCommand("3x8 incline db 20kg tough, ate 200g paneer", seed());
    expect(r.actions[0]).toMatchObject({ type: "LOG_SET", exercise: "Incline Dumbbell Press", sets: 3, value: 8, weightKg: 20, rpe: 9 });
    expect(r.actions[1]).toMatchObject({ type: "LOG_FOOD", grams: 200 });
  });
  it("routes plate math, undo and setup", () => {
    expect(parseLocalCommand("how do I load 65kg?", seed()).spawnWidget).toEqual({ type: "PLATE_MATH", data: { targetKg: 65, barKg: 20 } });
    expect(parseLocalCommand("how do I load 35kg on the bar?", seed()).spawnWidget.data.targetKg).toBe(35);
    expect(parseLocalCommand("undo", seed()).actions).toEqual([{ type: "UNDO" }]);
    expect(parseLocalCommand("I'm a beginner, build my plan", seed()).spawnWidget.type).toBe("BEGINNER_SETUP");
  });
  it("handles Tenglish gym chaos + soreness", () => {
    const r = parseLocalCommand("bench khali ledu bro, cables matrame unnay, shoulder tight ga undi", seed());
    expect(r.actions.find((a) => a.type === "SET_SORENESS")).toMatchObject({ soreMuscles: ["shoulder"] });
    const swap = r.actions.find((a) => a.type === "SWAP_ACTIVE_EXERCISE") as Extract<AiAction, { type: "SWAP_ACTIVE_EXERCISE" }>;
    expect(swap.exercise.englishName).toBe("Low-to-High Cable Fly");
  });
  it("keeps an AI swap on the active muscle and off exercises already done today", () => {
    const s = seed();
    const row = { ...s, session: { ...s.session, activeExerciseIndex: 2 } }; // Cable Seated Row (back)
    expect(row.session.todayExercises[2].englishName).toBe("Cable Seated Row");
    const r = run(row, [{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press", muscleGroup: "chest" } }]);
    const swapped = r.state.session.todayExercises[2];
    expect(swapped.muscleGroup).toBe("back");
    expect(swapped.englishName).not.toBe("Incline Dumbbell Press");
    expect(swapped.equipment ?? []).not.toContain("cable");
    expect(renderMsg("en-IN", r.state.ui.coachMessage)).toBe(`Swapped to ${swapped.englishName}. Same muscle, same mission.`);
    // a sensible AI pick passes through untouched
    const ok = run(row, [{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Lat Pulldown", muscleGroup: "back" } }]);
    expect(ok.state.session.todayExercises[2].englishName).toBe("Lat Pulldown");
  });

  it("handles holds, cardio and corrections (scenario 5)", () => {
    const r = parseLocalCommand("did 3x35s L-sit hold and 200g paneer", seed());
    expect(r.actions[0]).toMatchObject({ type: "LOG_SET", exercise: "L-Sit Hold", metric: "seconds", sets: 3, value: 35 });
    const after = applyActionResponse(seed(), r, NOW).state;
    expect(after.logs.sets.at(-1)!.wasPrCrit).toBe(true);
    const fix = parseLocalCommand("make that 30s", after);
    expect(fix.actions).toEqual([{ type: "EDIT_LAST_SET", value: 30 }]);
    const fixed = applyActionResponse(after, fix, NOW).state;
    expect(fixed.logs.sets.at(-1)!.wasPrCrit).toBe(false);
    expect(fixed.logs.ghostRecords[ghostKey("L-Sit Hold")].value).toBe(30);
    expect(parseLocalCommand("12 min incline walk", seed()).actions[0]).toMatchObject({ metric: "minutes", value: 12, exercise: "Incline Treadmill Walk" });
    expect(parseLocalCommand("wait that was 17.5kg not 20kg", after).actions).toEqual([{ type: "EDIT_LAST_SET", weightKg: 17.5 }]);
  });
});

describe("store undo stack", () => {
  it("rolls back a whole turn and keeps at most 10 snapshots", () => {
    const store = new GameStore(createSeedState());
    const before = store.getState().boss.currentHp;
    store.applyResponse(localResponse([{ type: "LOG_SET", exercise: "Incline Dumbbell Press", sets: 3, value: 8, weightKg: 20 }]));
    expect(store.getState().boss.currentHp).toBeLessThan(before);
    expect(store.undo()).toBe(true);
    expect(store.getState().boss.currentHp).toBe(before);
    for (let i = 0; i < 14; i++) store.logActiveSet();
    expect(store.undoDepth()).toBeLessThanOrEqual(10);
  });
  it("treats an AI UNDO action as a pop", () => {
    const store = new GameStore(createSeedState());
    const before = store.getState().momentum.score;
    store.logActiveSet();
    store.applyResponse(localResponse([{ type: "UNDO" }]));
    expect(store.getState().momentum.score).toBe(before);
  });
});

describe("pixel sprites", () => {
  it("are all 24x24 grids", () => {
    for (const sprite of Object.values(SPRITES)) {
      expect(sprite.rows).toHaveLength(24);
      for (const row of sprite.rows) expect(row).toHaveLength(24);
    }
  });
});
