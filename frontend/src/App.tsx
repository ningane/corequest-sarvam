import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, buildStateSummary } from "./api";
import { playBase64Audio } from "./audio";
import ActiveQuestCard from "./components/ActiveQuestCard";
import AddCustomModal from "./components/AddCustomModal";
import BossArena from "./components/BossArena";
import CommandBar, { type BusyState, type Chip, type Notice } from "./components/CommandBar";
import SetupModal from "./components/SetupModal";
import TopBar, { type AiStatus } from "./components/TopBar";
import Tour from "./components/Tour";
import WidgetSlot from "./components/WidgetSlot";
import { t } from "./i18n";
import { compressImage, MediaUnsupportedError, useRecorder } from "./media";
import { HINTS_KEY, readFlag, TOUR_KEY, writeFlag } from "./onboarding";
import { nameSimilarity } from "./state/gameMath";
import { findNamedQuest } from "./state/intent";
import { parseLocalCommand } from "./state/localParser";
import { exercisesPerSession, generateOfflinePlan, planCatalog, planFromAi } from "./state/planner";
import { msg } from "./state/messages";
import { gameStore, useGameState } from "./state/store";
import type { ActionResponse, AiAction, AppState, TelemetryStep, UserProfile, WeeklyPlan } from "./state/types";
import { useCardTranslations } from "./translation";

const QUESTION = /\?|^\s*(what|how|why|when|which|should|kya|kaise|kyun|kyon|ela|enti|endhuku)\b|^\s*(can|could|do|does|did|is|are)\s+(i|you|we|u|it|this|that)\b/i;
const AI_TASKS = new Set<AiAction["type"]>([
  "SWAP_ACTIVE_EXERCISE",
  "ADD_CUSTOM_EXERCISE",
  "EDIT_LAST_SET",
  "ACTIVATE_ZERO_ENERGY",
  "TOGGLE_LOCATION_MODE",
  "UPDATE_SCHEDULE_AND_FOCUS",
  "UPDATE_GOALS_AND_CONSTRAINTS",
]);

/**
 * Deterministic backstops on a Sarvam turn. Only when the model did nothing of the kind itself:
 * an obvious set or meal it skipped is added ("3x8 incline db 20kg", "ate 200g paneer"), and so is
 * a clear swap request ("I can't do cable rows", "bench is taken"). Swaps land on the exercise the
 * user named. Questions and negated clauses ("I can't do 3x10") never turn into logs.
 */
function withBackstops(resp: ActionResponse, text: string, s: AppState): AiAction[] {
  let actions = [...resp.actions];
  const has = (type: AiAction["type"]) => actions.some((a) => a.type === type);
  const isQuestion = QUESTION.test(text);
  const aiTask = actions.some((a) => AI_TASKS.has(a.type));
  const local = parseLocalCommand(text, s).actions;
  // The user's own numbers win: "3x8 incline db 20kg" logs exactly 3×8 @ 20 kg even if the model
  // dropped them (live, it once logged that sentence as 1×10 with no weight).
  const typed = local.filter((x) => x.type === "LOG_SET");
  const aiSets = actions.filter((x) => x.type === "LOG_SET");
  if (typed.length && aiSets.length) {
    actions = actions.map((a) => {
      if (a.type !== "LOG_SET") return a;
      const m = typed.find((l) => nameSimilarity(l.exercise, a.exercise) >= 0.5) ?? (typed.length === 1 && aiSets.length === 1 ? typed[0] : undefined);
      return m ? { ...a, metric: m.metric ?? a.metric, sets: m.sets ?? a.sets, value: m.value ?? a.value, weightKg: m.weightKg ?? a.weightKg } : a;
    });
  }
  // "My shoulder hurts": record the sore spot first, so loads drop and the swap below is joint-friendly.
  const sore = !has("SET_SORENESS") ? local.find((x) => x.type === "SET_SORENESS") : undefined;
  if (sore) actions.unshift(sore);
  if (!isQuestion) {
    if (!has("ASK_COACH")) {
      if (!has("LOG_SET") && !aiTask) actions.push(...local.filter((x) => x.type === "LOG_SET"));
      if (!has("LOG_FOOD")) actions.push(...local.filter((x) => x.type === "LOG_FOOD"));
    }
    const swap = !aiTask ? local.find((x) => x.type === "SWAP_ACTIVE_EXERCISE") : undefined;
    if (swap) {
      actions.push(swap);
      resp.coachReply = msg("coach.swapped", { name: swap.exercise.englishName });
    }
  }
  const list = s.session.todayExercises;
  const named = findNamedQuest(text, list);
  const target = named >= 0 && named !== s.session.activeExerciseIndex ? list[named].englishName : undefined;
  const pain = local.some((a) => a.type === "SET_SORENESS"); // "my shoulder hurts"
  return actions.map((a) =>
    a.type === "SWAP_ACTIVE_EXERCISE" ? { ...a, target: a.target ?? target, jointFriendly: a.jointFriendly || pain || undefined } : a,
  );
}

export default function App() {
  const state = useGameState();
  const lang = state.profile.language;
  const [setupOpen, setSetupOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<BusyState>("idle");
  const [status, setStatus] = useState<AiStatus>("checking");
  const [planBusy, setPlanBusy] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [hintsSeen, setHintsSeen] = useState(() => readFlag(HINTS_KEY));
  const composerRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<AiStatus>("checking");
  statusRef.current = status;
  const { translating, failed: translationFailed } = useCardTranslations(state, status === "online");

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // First visit: a short guided tour (replayable from ? and the settings menu).
  useEffect(() => {
    if (readFlag(TOUR_KEY)) return;
    const id = window.setTimeout(() => setTourOpen(true), 700);
    return () => window.clearTimeout(id);
  }, []);
  const closeTour = useCallback(() => {
    writeFlag(TOUR_KEY);
    setTourOpen(false);
  }, []);

  // Phones: the coach panel is pinned to the bottom; keep the page clear of it.
  useEffect(() => {
    const el = composerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--composer-h", `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // New calendar day while the tab stays open (or when the user comes back).
  useEffect(() => {
    const check = () => gameStore.checkRollover();
    const id = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  // Backend + key status (the UI stays fully playable either way).
  const checkHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setStatus(h.keyConfigured ? "online" : "nokey");
    } catch {
      setStatus("offline");
    }
  }, []);
  useEffect(() => {
    void checkHealth();
    const id = window.setInterval(() => {
      if (statusRef.current !== "online") void checkHealth();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [checkHealth]);

  const runLocal = useCallback((text: string) => {
    const out = gameStore.applyResponse(parseLocalCommand(text, gameStore.getState()));
    if (out.openSetup) setSetupOpen(true);
  }, []);

  /** One user turn: Sarvam when online, deterministic local engine otherwise. */
  const send = useCallback(
    async (text: string, opts: { imageBase64?: string; extraSteps?: TelemetryStep[] } = {}) => {
      const s = gameStore.getState();
      if (statusRef.current !== "online") {
        if (opts.imageBase64) {
          setNotice({ kind: "warn", text: t(s.profile.language, "status.needOnline") });
          return;
        }
        runLocal(text);
        setNotice({ kind: "info", text: t(s.profile.language, statusRef.current === "nokey" ? "status.nokey" : "status.offline") });
        return;
      }
      setBusy(opts.imageBase64 ? "scanning" : "thinking");
      try {
        const resp = await api.action({
          text,
          imageBase64: opts.imageBase64 ?? null,
          stateSummary: buildStateSummary(s),
          audioEnabled: s.profile.audioEnabled,
        });
        if (opts.imageBase64) {
          // A photo of the gear the current exercise already uses means "keep going", not "swap".
          resp.actions = resp.actions.map((a) => (a.type === "SWAP_ACTIVE_EXERCISE" ? { ...a, keepIfSame: true } : a));
        } else {
          resp.actions = withBackstops(resp, text, s);
        }
        if (opts.extraSteps?.length) {
          resp.telemetry.steps = [...opts.extraSteps, ...(resp.telemetry.steps ?? [])];
          resp.telemetry.modelsUsed = [...opts.extraSteps.map((x) => x.model), ...resp.telemetry.modelsUsed];
          resp.telemetry.latencyMs += opts.extraSteps.reduce((a, x) => a + x.ms, 0);
        }
        const out = gameStore.applyResponse(resp);
        if (out.openSetup) setSetupOpen(true);
        setNotice(resp.notice ? { kind: "warn", text: resp.notice } : null);
        if (resp.audioBase64) {
          const ok = await playBase64Audio(resp.audioBase64, resp.audioMime ?? "audio/mpeg");
          if (!ok) setNotice({ kind: "warn", text: t(gameStore.getState().profile.language, "status.audioFailed") });
        }
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, "UNKNOWN", String(e));
        const l = gameStore.getState().profile.language;
        if (err.code === "NO_API_KEY") setStatus("nokey");
        else if (err.code === "NETWORK") setStatus("offline");
        if (opts.imageBase64) {
          setNotice({ kind: "error", text: t(l, "status.aiError", { reason: err.code }) });
        } else {
          runLocal(text);
          setNotice({ kind: "warn", text: t(l, "status.aiError", { reason: err.code }) });
        }
      } finally {
        setBusy("idle");
      }
    },
    [runLocal],
  );

  // Optional mic: Saaras v4 (codemix + gym keyterms) -> transcript -> same /api/action turn.
  const recorder = useRecorder((audio) => {
    if (!audio) return;
    const l = gameStore.getState().profile.language;
    setBusy("transcribing");
    api
      .transcribe(audio, l)
      .then(async (res) => {
        setBusy("idle");
        const text = res.transcript.trim();
        if (!text) {
          setNotice({ kind: "warn", text: "🎤 …" });
          return;
        }
        setNotice({ kind: "info", text: `🎤 “${text}”` });
        await send(text, { extraSteps: res.telemetry?.steps ?? [{ model: "saaras:v4", ms: res.telemetry?.latencyMs ?? 0 }] });
      })
      .catch((e: unknown) => {
        setBusy("idle");
        setNotice({ kind: "error", text: t(l, "status.aiError", { reason: e instanceof ApiError ? e.code : "ERROR" }) });
      });
  });

  const onMicToggle = async () => {
    const l = gameStore.getState().profile.language;
    if (recorder.recording) {
      recorder.stop();
      return;
    }
    if (statusRef.current !== "online") {
      setNotice({ kind: "warn", text: t(l, "status.needOnline") });
      return;
    }
    try {
      await recorder.start();
      setNotice(null);
    } catch (e) {
      setNotice({ kind: "error", text: t(l, e instanceof MediaUnsupportedError ? "status.micUnsupported" : "status.micDenied") });
    }
  };

  // Optional camera: compress to a <=512px JPEG data URI, then a vision turn (qwen38-27b -> glm5.3-flash).
  const onPhoto = async (file: File) => {
    const l = gameStore.getState().profile.language;
    if (statusRef.current !== "online") {
      setNotice({ kind: "warn", text: t(l, "status.needOnline") });
      return;
    }
    try {
      setBusy("scanning");
      const dataUri = await compressImage(file, 512, 0.8);
      await send(t("en-IN", "cmd.photoPrompt"), { imageBase64: dataUri });
    } catch {
      setBusy("idle");
      setNotice({ kind: "error", text: t(l, "status.photoFailed") });
    }
  };

  const onChip = (chip: Chip) => {
    const s = gameStore.getState();
    const active = s.session.todayExercises[s.session.activeExerciseIndex];
    const online = statusRef.current === "online";
    if (chip === "zeroEnergy") gameStore.zeroEnergy();
    else if (chip === "machineTaken") {
      if (online && active) void send(t("en-IN", "cmd.machineTakenPrompt", { name: active.englishName }));
      else gameStore.machineTaken();
    } else if (active) {
      if (online) void send(t("en-IN", "cmd.askCoachPrompt", { name: active.englishName }));
      else runLocal("form tip");
    }
  };

  /** 30-second setup -> Sarvam-105B weekly split (offline planner if the AI is unavailable). */
  const submitSetup = async (profile: UserProfile) => {
    const today = gameStore.getState().session.date;
    let plan: WeeklyPlan | null = null;
    let intro: string | null = null;
    let telemetry = null;
    if (statusRef.current === "online") {
      setPlanBusy(true);
      try {
        const res = await api.generatePlan({
          profile: {
            language: profile.language,
            goals: profile.goals,
            priorityMuscles: profile.priorityMuscles,
            experience: profile.experience,
            gear: profile.gear,
            sessionMinutes: profile.sessionMinutes,
            constraints: profile.constraints,
            freeDays: profile.freeDays,
          },
          catalog: planCatalog(profile),
          exercisesPerSession: exercisesPerSession(profile),
        });
        plan = planFromAi(res.plan, profile, today);
        intro = res.plan.coachIntro || null;
        telemetry = res.telemetry;
      } catch (e) {
        setNotice({ kind: "warn", text: `${t(profile.language, "setup.offlinePlan")} (${e instanceof ApiError ? e.code : "ERROR"})` });
      } finally {
        setPlanBusy(false);
      }
    }
    if (!plan) {
      plan = generateOfflinePlan(profile, today);
      if (statusRef.current !== "online") setNotice({ kind: "info", text: t(profile.language, "setup.offlinePlan") });
    }
    gameStore.completeSetup(profile, plan, intro);
    if (telemetry) gameStore.setTelemetry({ ...telemetry, source: "sarvam" });
    setSetupOpen(false);
  };

  const onSend = (text: string) => {
    if (!hintsSeen) {
      writeFlag(HINTS_KEY);
      setHintsSeen(true);
    }
    void send(text);
  };

  return (
    <div className="min-h-dvh">
      <TopBar
        state={state}
        status={status}
        onOpenPlan={() => setSetupOpen(true)}
        onOpenTour={() => setTourOpen(true)}
        onRetryStatus={() => void checkHealth()}
      />
      <main className="app-main mx-auto grid max-w-6xl gap-4 px-3 pt-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-5 lg:pb-10 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="flex min-w-0 flex-col gap-4">
          <BossArena state={state} />
          <ActiveQuestCard state={state} translating={translating} translationFailed={translationFailed} onAddCustom={() => setCustomOpen(true)} />
        </div>
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[4.5rem]">
          <div aria-live="polite" className="empty:hidden">
            <WidgetSlot state={state} />
          </div>
          <div
            ref={composerRef}
            className="fixed inset-x-0 bottom-0 z-40 border-t border-arcade-line/50 bg-arcade-bg/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:px-5 lg:static lg:rounded-2xl lg:border lg:border-arcade-line/60 lg:bg-arcade-panel/80 lg:p-5 lg:backdrop-blur-none"
          >
            <div className="mx-auto max-w-2xl lg:max-w-none">
              <CommandBar
                state={state}
                status={status}
                busy={busy}
                recordingSeconds={recorder.seconds}
                notice={notice}
                canUndo={gameStore.canUndo()}
                showExamples={!hintsSeen}
                onSend={onSend}
                onChip={onChip}
                onPhoto={(f) => void onPhoto(f)}
                onMicToggle={() => void onMicToggle()}
                onUndo={() => gameStore.undo()}
                onDismissNotice={() => setNotice(null)}
              />
            </div>
          </div>
        </aside>
      </main>

      {setupOpen && (
        <SetupModal profile={state.profile} busy={planBusy} error={null} onSubmit={(p) => void submitSetup(p)} onClose={() => setSetupOpen(false)} />
      )}
      {customOpen && <AddCustomModal state={state} onClose={() => setCustomOpen(false)} />}
      {tourOpen && !setupOpen && !customOpen && <Tour lang={lang} onClose={closeTour} />}
    </div>
  );
}
