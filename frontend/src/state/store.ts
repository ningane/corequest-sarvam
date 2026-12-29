// Single serializable AppState + localStorage persistence + in-memory 10-step
// undo stack. Components read via useGameState(); every mutation goes through
// GameStore so each user turn is exactly one undo snapshot.
import { useSyncExternalStore } from "react";
import { dateKey, isValidKey } from "./dates";
import {
  addBonusFlow,
  applyActionResponse,
  completeSetup,
  logActiveSet,
  machineTakenLocal,
  nextBoss,
  rollover,
  simulateMissedDays,
  zeroEnergyLocal,
  type EngineResult,
} from "./engine";
import { msg } from "./messages";
import { createSeedState } from "./seedData";
import type {
  ActionResponse,
  AppState,
  FxEvent,
  IndicLang,
  LangCode,
  LocalizedExerciseCopy,
  Persona,
  SarvamTelemetry,
  UserProfile,
  WeeklyPlan,
  WidgetPayload,
} from "./types";

export const SAVE_KEY = "corequest.save.v1";
export const TCACHE_KEY = "corequest.tcache.v1";
export const UNDO_LIMIT = 10;

function isAppState(v: unknown): v is AppState {
  if (!v || typeof v !== "object") return false;
  const s = v as Partial<AppState>;
  return (
    s.version === 1 &&
    !!s.profile &&
    !!s.plan &&
    Array.isArray(s.plan.days) &&
    !!s.session &&
    Array.isArray(s.session.todayExercises) &&
    isValidKey(s.session.date) &&
    !!s.boss &&
    typeof s.boss.maxHp === "number" &&
    !!s.momentum &&
    !!s.logs &&
    Array.isArray(s.logs.sets) &&
    !!s.ui
  );
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadState(now: Date = new Date()): AppState {
  const ls = safeStorage();
  try {
    const raw = ls?.getItem(SAVE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isAppState(parsed)) return parsed;
    }
  } catch {
    /* corrupted save: fall through to a fresh demo */
  }
  return createSeedState(now);
}

type TranslationCache = Partial<Record<IndicLang, Record<string, LocalizedExerciseCopy>>>;

function loadTranslationCache(): TranslationCache {
  try {
    const raw = safeStorage()?.getItem(TCACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as TranslationCache) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export interface ApplyOutcome {
  openSetup: boolean;
  undone: boolean;
}

export class GameStore {
  private state: AppState;
  private history: AppState[] = [];
  private listeners = new Set<() => void>();
  private fxListeners = new Set<(e: FxEvent) => void>();
  private tcache: TranslationCache;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(initial?: AppState) {
    const loaded = initial ?? loadState();
    this.state = rollover(loaded).state;
    this.tcache = loadTranslationCache();
    this.persist(true);
  }

  getState = (): AppState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  onFx(l: (e: FxEvent) => void): () => void {
    this.fxListeners.add(l);
    return () => this.fxListeners.delete(l);
  }

  canUndo(): boolean {
    return this.history.length > 0;
  }

  undoDepth(): number {
    return this.history.length;
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private persist(immediate = false): void {
    const write = () => {
      this.saveTimer = null;
      try {
        safeStorage()?.setItem(SAVE_KEY, JSON.stringify(this.state));
      } catch {
        /* quota / private mode: the game keeps running in memory */
      }
    };
    if (immediate) return write();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(write, 150);
  }

  private commit(next: AppState, opts: { undoable: boolean; fx?: FxEvent[] }): void {
    if (opts.undoable) {
      this.history.push(this.state);
      if (this.history.length > UNDO_LIMIT) this.history.shift();
    }
    this.state = next;
    this.persist();
    this.emit();
    for (const e of opts.fx ?? []) for (const l of this.fxListeners) l(e);
  }

  private commitResult(r: EngineResult | null, undoable = true): EngineResult | null {
    if (!r) return null;
    this.commit(r.state, { undoable, fx: r.fx });
    return r;
  }

  /** Pops the previous snapshot (1-tap Undo pill and the UNDO action). */
  undo(): boolean {
    const prev = this.history.pop();
    if (!prev) {
      this.commit({ ...this.state, ui: { ...this.state.ui, coachMessage: msg("coach.nothingToUndo") } }, { undoable: false });
      return false;
    }
    const keepTelemetry = this.state.ui.lastTelemetry;
    this.state = {
      ...prev,
      // keep the latest localized copy on cards (translations are not game actions)
      session: { ...prev.session, todayExercises: this.mergeLocalized(prev.session.todayExercises) },
      ui: { ...prev.ui, coachMessage: msg("coach.undo"), lastActionSummary: null, lastTelemetry: keepTelemetry },
    };
    this.persist();
    this.emit();
    return true;
  }

  /** Applies one /api/action (or local parser) response as a single undoable turn. */
  applyResponse(resp: ActionResponse): ApplyOutcome {
    const actions = Array.isArray(resp.actions) ? resp.actions : [];
    const wantsUndo = actions.some((a) => a && a.type === "UNDO");
    let undone = false;
    if (wantsUndo) undone = this.undo();
    const rest = actions.filter((a) => a && a.type !== "UNDO");
    const hasWork = rest.length > 0 || (resp.spawnWidget && resp.spawnWidget.type !== "NONE");
    if (!hasWork) {
      // Pure undo or pure Q&A turn: just surface the coach reply / telemetry.
      const ui = { ...this.state.ui };
      if (!undone) ui.lastActionSummary = null; // nothing changed this turn (an undo shows the restored line)
      if (resp.coachReply?.trim()) ui.coachMessage = resp.coachReply.trim().slice(0, 500);
      if (resp.bossTaunt?.trim()) ui.bossTaunt = resp.bossTaunt.trim().slice(0, 140);
      if (resp.telemetry) ui.lastTelemetry = resp.telemetry;
      this.commit({ ...this.state, ui }, { undoable: false });
      return { openSetup: false, undone };
    }
    const r = applyActionResponse(this.state, { ...resp, actions: rest });
    this.commit(r.state, { undoable: true, fx: r.fx });
    return { openSetup: !!r.openSetup, undone };
  }

  logActiveSet(): void {
    this.commitResult(logActiveSet(this.state));
  }

  machineTaken(): void {
    this.commitResult(machineTakenLocal(this.state));
  }

  zeroEnergy(): void {
    this.commitResult(zeroEnergyLocal(this.state));
  }

  simulateMissDays(n = 2): void {
    this.commitResult(simulateMissedDays(this.state, n));
  }

  nextBoss(): void {
    this.commitResult(nextBoss(this.state));
  }

  addBonusFlow(): void {
    this.commitResult(addBonusFlow(this.state));
  }

  completeSetup(profile: UserProfile, plan: WeeklyPlan, coachIntro?: string | null): void {
    this.commitResult(completeSetup(this.state, profile, plan, coachIntro));
  }

  setActiveIndex(i: number): void {
    const list = this.state.session.todayExercises;
    if (i < 0 || i >= list.length || i === this.state.session.activeExerciseIndex) return;
    this.commit({ ...this.state, session: { ...this.state.session, activeExerciseIndex: i } }, { undoable: false });
  }

  setWidget(w: WidgetPayload | null): void {
    this.commit({ ...this.state, ui: { ...this.state.ui, activeWidget: w } }, { undoable: false });
  }

  addRest(seconds: number): void {
    const ui = this.state.ui;
    const now = Date.now();
    const base = ui.restTimerEndTs && ui.restTimerEndTs > now ? ui.restTimerEndTs : now;
    this.commit(
      { ...this.state, ui: { ...ui, restTimerEndTs: base + seconds * 1000, restTimerTotalSec: (ui.restTimerTotalSec ?? 0) + seconds } },
      { undoable: false },
    );
  }

  skipRest(): void {
    this.commit({ ...this.state, ui: { ...this.state.ui, restTimerEndTs: null, restTimerTotalSec: null } }, { undoable: false });
  }

  startRest(seconds: number): void {
    this.commit(
      { ...this.state, ui: { ...this.state.ui, restTimerEndTs: Date.now() + seconds * 1000, restTimerTotalSec: seconds, activeWidget: { type: "AURA_TIMER", data: {} } } },
      { undoable: false },
    );
  }

  // ---- settings (not game actions, so not undoable) ----
  setLanguage(language: LangCode): void {
    this.commit({ ...this.state, profile: { ...this.state.profile, language } }, { undoable: false });
  }

  setPersona(persona: Persona): void {
    this.commit({ ...this.state, profile: { ...this.state.profile, persona } }, { undoable: false });
  }

  toggleAudio(): void {
    this.commit({ ...this.state, profile: { ...this.state.profile, audioEnabled: !this.state.profile.audioEnabled } }, { undoable: false });
  }

  setTelemetry(t: SarvamTelemetry | null): void {
    this.commit({ ...this.state, ui: { ...this.state.ui, lastTelemetry: t } }, { undoable: false });
  }

  setCoachMessage(text: string): void {
    this.commit({ ...this.state, ui: { ...this.state.ui, coachMessage: text } }, { undoable: false });
  }

  /** Re-checks the calendar (tab left open past midnight, focus regained). */
  checkRollover(now: Date = new Date()): void {
    if (this.state.session.date === dateKey(now)) return;
    const r = rollover(this.state, now);
    if (!r.changed) return;
    this.history = []; // undoing into yesterday would be confusing
    this.commit(r.state, { undoable: false, fx: r.fx });
  }

  resetDemo(): void {
    this.history = [];
    this.commit(createSeedState(), { undoable: false });
  }

  // ---- Mayura translation cache (per exercise + language, persisted) ----
  getCachedTranslation(lang: IndicLang, key: string): LocalizedExerciseCopy | undefined {
    return this.tcache[lang]?.[key];
  }

  /** Stores translations and patches matching cards (not an undoable action). */
  saveTranslations(lang: IndicLang, entries: Array<{ key: string; questIds: string[]; copy: LocalizedExerciseCopy }>): void {
    const bucket = { ...(this.tcache[lang] ?? {}) };
    for (const e of entries) bucket[e.key] = e.copy;
    // keep the cache bounded
    const keys = Object.keys(bucket);
    if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete bucket[k];
    this.tcache = { ...this.tcache, [lang]: bucket };
    try {
      safeStorage()?.setItem(TCACHE_KEY, JSON.stringify(this.tcache));
    } catch {
      /* ignore quota errors */
    }
    const byId = new Map<string, LocalizedExerciseCopy>();
    for (const e of entries) for (const id of e.questIds) byId.set(id, e.copy);
    const todayExercises = this.state.session.todayExercises.map((q) =>
      byId.has(q.id) ? { ...q, localized: { ...(q.localized ?? {}), [lang]: byId.get(q.id)! } } : q,
    );
    this.commit({ ...this.state, session: { ...this.state.session, todayExercises } }, { undoable: false });
  }

  private mergeLocalized(list: AppState["session"]["todayExercises"]): AppState["session"]["todayExercises"] {
    const current = new Map(this.state.session.todayExercises.map((q) => [q.id, q.localized]));
    return list.map((q) => (current.get(q.id) ? { ...q, localized: { ...(q.localized ?? {}), ...current.get(q.id) } } : q));
  }
}

export const gameStore = new GameStore();

export function useGameState(): AppState {
  return useSyncExternalStore(gameStore.subscribe, gameStore.getState, gameStore.getState);
}
