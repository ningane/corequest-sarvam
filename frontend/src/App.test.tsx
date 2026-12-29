// @vitest-environment jsdom
// Full-app integration tests: real components + store, with the backend mocked
// at the fetch layer (so the frontend <-> API contract is exercised end to end).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { HINTS_KEY, TOUR_KEY } from "./onboarding";
import { gameStore } from "./state/store";

type Route = (body: Record<string, unknown> | null) => { status?: number; json: unknown };

function mockBackend(routes: Record<string, Route>, keyConfigured = true) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/health")) return new Response(JSON.stringify({ ok: true, keyConfigured }), { status: 200 });
    for (const [path, route] of Object.entries(routes)) {
      if (url.endsWith(path)) {
        const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
        const out = route(body);
        return new Response(JSON.stringify(out.json), { status: out.status ?? 200 });
      }
    }
    return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

const telemetry = (models: string[], fast = false) => ({
  modelsUsed: models,
  latencyMs: 480,
  totalTokens: fast ? 160 : 770,
  llmTokens: fast ? 0 : 610,
  fastPathUsed: fast,
  steps: models.map((m) => ({ model: m, ms: m === "sarvam-prism" ? 44 : 410, tokens: m === "sarvam-prism" ? 160 : 610 })),
});

function sendCommand(text: string) {
  fireEvent.change(screen.getByLabelText(/Type in English/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(TOUR_KEY, "1"); // the first-run tour has its own test below
  gameStore.resetDemo();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CoreQuest app", () => {
  it("opens straight into the seeded boss fight and stays playable offline", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    render(<App />);
    expect(screen.getByText("BURNOUT GOLEM")).toBeTruthy();
    expect(screen.getByText("2 of 4")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText(/Backend offline/)).toBeTruthy());

    sendCommand("3x8 incline db 20kg tough");
    await waitFor(() => expect(screen.getByText(/CRIT! 3×8 @ 20kg/)).toBeTruthy());
    expect(screen.getByText(/Local engine · 0 tokens/)).toBeTruthy();
    const hpAfter = gameStore.getState().boss.currentHp;

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(gameStore.getState().boss.currentHp).toBeGreaterThan(hpAfter);
  });

  it("Simulate 2 missed days decays momentum and Zero-Energy raises the shield", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: /Simulate 2 missed days/ }));
    expect(gameStore.getState().momentum.score).toBe(60);
    fireEvent.click(screen.getByRole("button", { name: "Zero-Energy" }));
    expect(gameStore.getState().boss.freezeShieldActive).toBe(true);
    expect(screen.getByText(/Freeze shield · blocks 2 missed day/)).toBeTruthy();
  });

  it("routes through /api/action and renders the Prism fast-path Plate Math widget + telemetry", async () => {
    const fetchMock = mockBackend({
      "/api/action": () => ({
        json: {
          coachReply: "Plate math ready.",
          bossTaunt: null,
          actions: [],
          spawnWidget: { type: "PLATE_MATH", data: { targetKg: 65, barKg: 20 } },
          audioBase64: null,
          telemetry: telemetry(["sarvam-prism"], true),
        },
      }),
    });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("how do I load 65kg?");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Plate math" })).toBeTruthy());
    expect(screen.getByText("20 + 2.5 kg")).toBeTruthy();
    expect(screen.getByText(/Prism 44ms/)).toBeTruthy();
    expect(screen.getByText(/fast path · 0 LLM tokens/)).toBeTruthy();

    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/api/action"))!;
    const body = JSON.parse(String(call[1]!.body));
    expect(body.text).toBe("how do I load 65kg?");
    expect(body.stateSummary).toMatchObject({ lang: "en-IN", persona: "gen_z", activeEx: { name: "Incline Dumbbell Press", metric: "reps" } });
    expect(body.audioEnabled).toBe(false);
  });

  it("applies a multi-action Sarvam-105B turn in one undoable step", async () => {
    mockBackend({
      "/api/action": () => ({
        json: {
          coachReply: "PR CRIT and protein loaded. Cooking!",
          bossTaunt: "Lucky rep!",
          actions: [
            { type: "LOG_SET", exercise: "Incline Dumbbell Press", category: "hypertrophy", muscleGroup: "chest", metric: "reps", sets: 3, value: 8, weightKg: 20, rpe: 9 },
            { type: "LOG_FOOD", item: "200g paneer", grams: 200, estimatedProteinG: 36, estimatedCalories: 600 },
          ],
          spawnWidget: { type: "NONE", data: {} },
          audioBase64: null,
          telemetry: telemetry(["sarvam-prism", "sarvam-105b-conversations"]),
        },
      }),
    });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    const before = gameStore.getState().boss.currentHp;
    sendCommand("3x8 incline db 20kg tough, also ate 200g paneer");
    await waitFor(() => expect(screen.getByText(/PR CRIT and protein loaded/)).toBeTruthy());
    const s = gameStore.getState();
    expect(s.boss.currentHp).toBeLessThan(before);
    expect(s.session.staminaPotionType).toBe("lean_stamina"); // deterministic table: 200 g paneer -> 6.9 g/100 kcal
    expect(screen.getByText(/Prism 44ms → 105B-Conv 410ms \| 610 tokens/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    expect(gameStore.getState().boss.currentHp).toBe(before);
    expect(gameStore.getState().session.staminaBuffActive).toBe(false);
  });

  it("falls back to the local engine with an inline notice when Sarvam fails", async () => {
    mockBackend({ "/api/action": () => ({ status: 502, json: { error: { code: "BAD_JSON", message: "x" } } }) });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("12 min incline walk");
    await waitFor(() => expect(screen.getByText(/Sarvam call failed \(BAD_JSON\)/)).toBeTruthy());
    expect(gameStore.getState().logs.sets.at(-1)).toMatchObject({ exercise: "Incline Treadmill Walk", metric: "minutes", value: 12 });
  });

  it("localizes quest cards with Mayura when switching to Hindi (cached per exercise)", async () => {
    const fetchMock = mockBackend({
      "/api/translate-card": (body) => ({
        json: {
          translations: (body!.cards as Array<{ key: string; displayName: string }>).map((c) => ({
            key: c.key,
            copy: { displayName: `हिंदी ${c.displayName}`, starterAdvice: "हल्के वज़न से शुरू करो।", cues: { setup: "सेटअप", move: "मूव", avoid: "बचें" } },
          })),
          failed: [],
          telemetry: telemetry(["mayura:v1"]),
        },
      }),
    });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "हि" }));
    await waitFor(() => expect(screen.getAllByText("हिंदी Incline Dumbbell Press").length).toBeGreaterThan(0));
    expect(screen.getByText("“हल्के वज़न से शुरू करो।”")).toBeTruthy();
    expect(screen.getByRole("link", { name: /फ़ॉर्म देखें/ }).getAttribute("href")).toContain("Incline%20Dumbbell%20Press");
    const translateCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/api/translate-card")).length;
    // back to English and to Hindi again: served from the cache, no new Mayura call
    fireEvent.click(screen.getByRole("button", { name: "EN" }));
    fireEvent.click(screen.getByRole("button", { name: "हि" }));
    await waitFor(() => expect(screen.getAllByText("हिंदी Incline Dumbbell Press").length).toBeGreaterThan(0));
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/api/translate-card")).length).toBe(translateCalls);
  });

  it("builds the week with Sarvam-105B from the 30-second setup", async () => {
    mockBackend({
      "/api/generate-plan": (body) => {
        const free = (body!.profile as { freeDays: number[] }).freeDays;
        const ids = (body!.catalog as Array<{ id: string }>).map((c) => c.id);
        const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => !free.includes(d)).map((d) => ({ day: d, title: `AI Day ${d}`, exercises: ids.slice(0, 3).map((id) => ({ id, sets: 3, value: 10, kg: null })) }));
        return { json: { plan: { title: "AI Split", coachIntro: "Sarvam built your week!", days }, telemetry: telemetry(["sarvam-105b-conversations"]) } };
      },
    });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Lose Fat \+ Get Stronger/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Start quest/ }));
    await waitFor(() => expect(screen.getByText(/Sarvam built your week!/)).toBeTruthy());
    const s = gameStore.getState();
    expect(s.plan.source).toBe("sarvam");
    expect(s.plan.title).toBe("AI Split");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("AI + deterministic backstop", () => {
  it("adds the meal the model skipped, but never invents logs for questions", async () => {
    const reply = (actions: unknown[], coachReply: string) => ({
      json: { coachReply, bossTaunt: null, actions, spawnWidget: { type: "NONE", data: {} }, audioBase64: null, telemetry: telemetry(["sarvam-prism", "sarvam-105b-conversations"]) },
    });
    let next: unknown[] = [{ type: "LOG_SET", exercise: "Incline Dumbbell Press", metric: "reps", sets: 3, value: 8, weightKg: 20, rpe: 9 }];
    let nextReply = "logged it";
    mockBackend({ "/api/action": () => reply(next, nextReply) });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("Did 3x8 incline db 20kg, last rep was rough, also ate 200g paneer");
    await waitFor(() => expect(gameStore.getState().logs.meals.length).toBe(1));
    expect(gameStore.getState().session.staminaPotionType).toBe("lean_stamina");
    expect(gameStore.getState().logs.sets.filter((x) => x.exercise === "Incline Dumbbell Press" && x.weightKg === 20).length).toBe(1);

    next = [{ type: "ASK_COACH" }];
    nextReply = "3x10 is plenty for growth";
    const before = gameStore.getState().logs.sets.length;
    sendCommand("is 3x10 enough for growth?");
    await waitFor(() => expect(gameStore.getState().ui.coachMessage).toBe("3x10 is plenty for growth"));
    expect(gameStore.getState().logs.sets.length).toBe(before);
  });
});

describe("first-run help", () => {
  const offline = () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
  };

  it("walks first-time visitors through a guided tour, remembers it, and replays it from ?", async () => {
    localStorage.removeItem(TOUR_KEY);
    offline();
    render(<App />);
    const welcome = await screen.findByRole("dialog", {}, { timeout: 2000 });
    expect(within(welcome).getByText("Welcome to CoreQuest")).toBeTruthy();
    fireEvent.click(within(welcome).getByRole("button", { name: /Show me around/ }));
    expect(screen.getByText("This week's boss")).toBeTruthy();
    for (let i = 0; i < 10 && !screen.queryByRole("button", { name: "Let's go" }); i++) {
      fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    }
    expect(screen.getByText("Make it yours")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Let's go" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Tour & help" }));
    expect(within(screen.getByRole("dialog")).getByText("Welcome to CoreQuest")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains a stat when its label is tapped, and closes on an outside tap", () => {
    offline();
    render(<App />);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Momentum" }));
    expect(screen.getByRole("tooltip").textContent).toMatch(/consistency/);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("suggests example commands until the first message is sent", () => {
    offline();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "How do I load 65kg?" }));
    expect((screen.getByLabelText(/Type in English/) as HTMLInputElement).value).toBe("How do I load 65kg?");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("heading", { name: "Plate math" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "How do I load 65kg?" })).toBeNull();
    expect(localStorage.getItem(HINTS_KEY)).toBe("1");
  });
});

describe("coach tasks: swaps really happen", () => {
  const reply = (actions: unknown[], coachReply = "On it.") => ({
    json: { coachReply, bossTaunt: null, actions, spawnWidget: { type: "NONE", data: {} }, audioBase64: null, telemetry: telemetry(["sarvam-prism", "sarvam-105b-conversations"]) },
  });
  const active = () => gameStore.getState().session.todayExercises[gameStore.getState().session.activeExerciseIndex];

  it("swaps even when the model 'swaps' to the exercise you are already on", async () => {
    mockBackend({ "/api/action": () => reply([{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press", metric: "reps" } }], "Swap it out, no cap.") });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    const sets = gameStore.getState().logs.sets.length;
    sendCommand("i cant do this exercise");
    await waitFor(() => expect(active().englishName).not.toBe("Incline Dumbbell Press"));
    expect(active().muscleGroup).toBe("chest");
    expect(screen.getByText(new RegExp(`Swapped to ${active().englishName}`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`Swapped Incline Dumbbell Press → ${active().englishName}`))).toBeTruthy();
    expect(gameStore.getState().logs.sets.length).toBe(sets);
  });

  it("replaces the exercise you named, not the one in progress, and logs nothing", async () => {
    mockBackend({ "/api/action": () => reply([{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Floor Press", muscleGroup: "chest" } }]) });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    const sets = gameStore.getState().logs.sets.length;
    sendCommand("I can't do cable rows today, my grip is gone");
    await waitFor(() => expect(gameStore.getState().session.todayExercises[2].englishName).not.toBe("Cable Seated Row"));
    const s = gameStore.getState();
    expect(s.session.todayExercises[2].muscleGroup).toBe("back");
    expect(active().englishName).toBe("Incline Dumbbell Press");
    expect(s.logs.sets.length).toBe(sets);
  });

  it("makes the swap itself when the model only talks about it", async () => {
    mockBackend({ "/api/action": () => reply([{ type: "ASK_COACH" }], "Try something gentler today.") });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("yeh exercise nahi kar sakta");
    await waitFor(() => expect(active().englishName).not.toBe("Incline Dumbbell Press"));
    expect(screen.getByText(new RegExp(`Swapped to ${active().englishName}`))).toBeTruthy();
  });

  it("records the sore spot the model skipped, then swaps to a joint-friendly move", async () => {
    mockBackend({ "/api/action": () => reply([{ type: "SWAP_ACTIVE_EXERCISE", exercise: { englishName: "Incline Dumbbell Press" } }], "Switch it up, shoulder pain is real.") });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("my shoulder hurts, I can't do this one");
    await waitFor(() => expect(gameStore.getState().session.soreMuscles).toEqual(["shoulders"]));
    const q = active();
    expect(q.englishName).not.toBe("Incline Dumbbell Press");
    expect(q.muscleGroup).toBe("chest");
    expect(q.jointFriendly).toBe(true);
    expect(gameStore.getState().session.recoveryBuffActive).toBe(true);
    expect(screen.getByText(/Check-in: Mid · Shoulders/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`Swapped Incline Dumbbell Press → ${q.englishName}`))).toBeTruthy();
  });

  it("logs the numbers you typed even when the model drops them", async () => {
    mockBackend({
      "/api/action": () =>
        reply([
          { type: "LOG_SET", exercise: "Incline Dumbbell Press", metric: "reps", rpe: 9 },
          { type: "LOG_FOOD", item: "200g paneer", grams: 200 },
        ]),
    });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("Did 3x8 incline db 20kg, last rep was rough, also ate 200g paneer");
    await waitFor(() => expect(gameStore.getState().logs.meals.length).toBe(1));
    expect(gameStore.getState().logs.sets.at(-1)).toMatchObject({ exercise: "Incline Dumbbell Press", sets: 3, value: 8, weightKg: 20 });
    expect(screen.getByText(/CRIT! 3×8 @ 20kg/)).toBeTruthy();
  });

  it("never logs a set from 'I can't do 3x10' and clears the old 'logged' line", async () => {
    let next: unknown[] = [{ type: "LOG_SET", exercise: "Incline Dumbbell Press", metric: "reps", sets: 1, value: 10, weightKg: 17.5 }];
    mockBackend({ "/api/action": () => reply(next, "Noted.") });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText("AI online")).toBeTruthy());
    sendCommand("did 1x10 incline db 17.5kg");
    await waitFor(() => expect(screen.getByText(/1×10 @ 17\.5kg/)).toBeTruthy()); // a CRIT: 10 reps beats the 17.5 kg × 8 Ghost
    const sets = gameStore.getState().logs.sets.length;
    next = [{ type: "ASK_COACH" }];
    sendCommand("I can't do 3x10 at 17.5kg, it's too heavy");
    await waitFor(() => expect(gameStore.getState().ui.coachMessage).toBe("Noted."));
    expect(gameStore.getState().logs.sets.length).toBe(sets);
    expect(screen.queryByText(/1×10 @ 17\.5kg/)).toBeNull();
    expect(screen.getByRole("button", { name: /Undo/ })).toBeTruthy();
  });
});
