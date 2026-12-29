import { describe, expect, it } from "vitest";
import { renderMsg, renderSummary } from "../i18n";
import { applyActionResponse, completeSetup, localResponse } from "./engine";
import { findNamedQuest, swapRequestTarget } from "./intent";
import { parseLocalCommand } from "./localParser";
import { generateOfflinePlan } from "./planner";
import { createSeedState } from "./seedData";
import { GameStore } from "./store";
import type { AiAction, AppState } from "./types";

const NOW = new Date(2026, 11, 29, 18, 30);
const seed = () => createSeedState(NOW);
const run = (s: AppState, actions: AiAction[]) => applyActionResponse(s, localResponse(actions), NOW);
// Seed list: 0 Dumbbell Romanian Deadlift (done), 1 Incline Dumbbell Press (active), 2 Cable Seated Row, 3 Incline Treadmill Walk
const names = (s: AppState) => s.session.todayExercises.map((q) => q.englishName);

describe("which exercise the user means", () => {
  it("finds today's unfinished exercise by name, slang or a distinctive word", () => {
    const list = seed().session.todayExercises;
    expect(names(seed())).toEqual(["Dumbbell Romanian Deadlift", "Incline Dumbbell Press", "Cable Seated Row", "Incline Treadmill Walk"]);
    expect(findNamedQuest("I can't do cable rows today", list)).toBe(2);
    expect(findNamedQuest("replace cable row with lat pulldown", list)).toBe(2);
    expect(findNamedQuest("skip the treadmill", list)).toBe(3);
    expect(findNamedQuest("incline press is killing my shoulder", list)).toBe(1);
    expect(findNamedQuest("no more RDLs", list)).toBe(-1); // already finished
    expect(findNamedQuest("what's up coach", list)).toBe(-1);
  });

  it("recognises swap requests in English, Hinglish and Tenglish, and nothing else", () => {
    const s = seed();
    const at = (t: string) => swapRequestTarget(t, s.session.todayExercises, s.session.activeExerciseIndex);
    expect(at("i cant do this exercise")).toBe(1);
    expect(at("I can’t do this one")).toBe(1); // curly apostrophe from a phone keyboard
    expect(at("skip this exercise")).toBe(1);
    expect(at("yeh exercise nahi kar sakta")).toBe(1);
    expect(at("ee exercise naku raadu")).toBe(1);
    expect(at("switch this exercise, I don't like it")).toBe(1);
    expect(at("bench is taken")).toBe(1);
    expect(at("I can't do cable rows")).toBe(2);
    expect(at("I can't do 3x10 at 17.5kg, too heavy")).toBe(-1); // about load, not a swap
    expect(at("switch my rest day to sunday")).toBe(-1);
    expect(at("switch to room mode")).toBe(-1);
    expect(at("I can't wait to hit legs")).toBe(-1);
  });
});

describe("offline parser never logs what the user didn't do", () => {
  it("skips negated sets and meals that weren't eaten", () => {
    const s = seed();
    const types = (t: string) => parseLocalCommand(t, s).actions.map((a) => a.type);
    expect(types("I can't do 3x10 incline press")).not.toContain("LOG_SET");
    expect(types("I'm allergic to paneer")).not.toContain("LOG_FOOD");
    expect(types("should I eat roti tonight")).not.toContain("LOG_FOOD");
    expect(types("ate 200g paneer")).toEqual(["LOG_FOOD"]);
    expect(types("2 roti aur dal khaya")).toEqual(["LOG_FOOD", "LOG_FOOD"]);
    const mixed = parseLocalCommand("did 3x8 incline db 20kg, couldn't do the last set", s).actions;
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toMatchObject({ type: "LOG_SET", sets: 3, value: 8, weightKg: 20 });
  });

  it("swaps the exercise the user can't do, on the same muscle", () => {
    const s = seed();
    const rows = parseLocalCommand("I can't do cable rows", s);
    const swap = rows.actions.find((a) => a.type === "SWAP_ACTIVE_EXERCISE") as Extract<AiAction, { type: "SWAP_ACTIVE_EXERCISE" }>;
    expect(swap.target).toBe("Cable Seated Row");
    expect(swap.exercise.muscleGroup).toBe("back");
    const after = applyActionResponse(s, rows, NOW).state;
    expect(after.session.todayExercises[2].muscleGroup).toBe("back");
    expect(after.session.todayExercises[2].englishName).not.toBe("Cable Seated Row");
    expect(after.session.activeExerciseIndex).toBe(1); // still on Incline Dumbbell Press
    expect(after.logs.sets.length).toBe(s.logs.sets.length);
    const skip = applyActionResponse(s, parseLocalCommand("skip this exercise", s), NOW).state;
    expect(skip.session.todayExercises[1].englishName).not.toBe("Incline Dumbbell Press");
    expect(skip.session.todayExercises[1].muscleGroup).toBe("chest");
  });
});

describe("engine swap contract", () => {
  it("never ignores a swap to the same exercise: the library picks a real alternative", () => {
    const r = run(seed(), [{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press", muscleGroup: "chest" } }]);
    const q = r.state.session.todayExercises[1];
    expect(q.englishName).not.toBe("Incline Dumbbell Press");
    expect(q.muscleGroup).toBe("chest");
    expect(renderMsg("en-IN", r.state.ui.coachMessage)).toBe(`Swapped to ${q.englishName}. Same muscle, same mission.`);
    expect(renderMsg("en-IN", r.state.ui.lastActionSummary)).toBe(`Swapped Incline Dumbbell Press → ${q.englishName}`);
  });

  it("replaces the named exercise and keeps the one in progress active", () => {
    const r = run(seed(), [{ type: "SWAP_ACTIVE_EXERCISE", target: "Cable Seated Row", exercise: { englishName: "Lat Pulldown", muscleGroup: "back" } }]);
    expect(names(r.state)).toEqual(["Dumbbell Romanian Deadlift", "Incline Dumbbell Press", "Lat Pulldown", "Incline Treadmill Walk"]);
    expect(r.state.session.activeExerciseIndex).toBe(1);
  });

  it("never offers back an exercise you swapped away today", () => {
    const first = run(seed(), [{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Low-to-High Cable Fly", muscleGroup: "chest" } }]).state;
    expect(first.session.todayExercises[1].englishName).toBe("Low-to-High Cable Fly");
    // the model offers the original back; so does the library fallback unless it remembers
    const back = run(first, [{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press", muscleGroup: "chest" } }]).state;
    const q = back.session.todayExercises[1];
    expect(q.muscleGroup).toBe("chest");
    expect(["Incline Dumbbell Press", "Low-to-High Cable Fly"]).not.toContain(q.englishName);
    expect(back.session.swappedOut).toEqual(["Incline Dumbbell Press", "Low-to-High Cable Fly"]);
    const offline = applyActionResponse(back, parseLocalCommand("I can't do this one either", back), NOW).state.session.todayExercises[1];
    expect(["Incline Dumbbell Press", "Low-to-High Cable Fly", q.englishName]).not.toContain(offline.englishName);
  });

  it("a sore-spot check-in and a swap in one message swap only once", () => {
    const r = run(seed(), [
      { type: "SET_SORENESS", readiness: "mid", soreMuscles: ["shoulder"] },
      { type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press", muscleGroup: "chest" } },
    ]);
    const q = r.state.session.todayExercises[1];
    expect(r.state.session.soreMuscles).toEqual(["shoulders"]);
    expect(q.englishName).not.toBe("Incline Dumbbell Press");
    expect(q.jointFriendly).toBe(true);
    expect(q.preSoreSwap?.englishName).toBe("Incline Dumbbell Press"); // restored once the shoulder is fine
    // one swap (the check-in's); the model's SWAP in the same turn is skipped
    expect(renderSummary("en-IN", r.state.ui.lastActionSummary)).toBe(`Check-in: Mid · Shoulders | Swapped Incline Dumbbell Press → ${q.englishName}`);
  });

  it("a new plan still respects today's sore spots", () => {
    const sore = run(seed(), [{ type: "SET_SORENESS", readiness: "mid", soreMuscles: ["shoulders"] }]).state;
    const plan = generateOfflinePlan({ ...sore.profile, goals: ["build_muscle"], priorityMuscles: ["shoulders", "chest"] }, sore.session.date);
    const after = completeSetup(sore, { ...sore.profile, goals: ["build_muscle"], priorityMuscles: ["shoulders", "chest"] }, plan).state;
    const open = after.session.todayExercises.filter((q) => q.completedSets < q.targetSets);
    const upper = open.filter((q) => ["shoulders", "chest", "arms"].includes(q.muscleGroup));
    expect(upper.length).toBeGreaterThan(0); // today's plan day really has shoulder-loading work
    for (const q of upper) expect(q.jointFriendly).not.toBe(false);
    expect(open.some((q) => q.preSoreSwap)).toBe(true); // ...and at least one was swapped for the sore shoulder
  });

  it("keeps the exercise when a photo shows the gear it already uses", () => {
    const r = run(seed(), [{ type: "SWAP_ACTIVE_EXERCISE", keepIfSame: true, exercise: { englishName: "Incline Dumbbell Press" } }]);
    expect(r.state.session.todayExercises[1].englishName).toBe("Incline Dumbbell Press");
  });

  it("clears the 'what happened' line on a turn that changed nothing", () => {
    const store = new GameStore(seed());
    store.applyResponse(localResponse([{ type: "LOG_SET", exercise: "Incline Dumbbell Press", sets: 1, value: 10, weightKg: 17.5 }]));
    expect(store.getState().ui.lastActionSummary).toBeTruthy();
    store.applyResponse(localResponse([{ type: "ASK_COACH" }], { coachReply: "Keep your elbows at 45 degrees." }));
    expect(store.getState().ui.lastActionSummary).toBeNull();
    expect(store.getState().ui.coachMessage).toBe("Keep your elbows at 45 degrees.");
  });
});
