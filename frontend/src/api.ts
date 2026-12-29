// Thin client for the CoreQuest FastAPI backend. Every call has a timeout and
// throws a typed ApiError, so callers can fall back to the local engine.
import { dateKey } from "./state/dates";
import type { ActionResponse, AiAction, AppState, LocalizedExerciseCopy, SarvamTelemetry, WidgetPayload } from "./state/types";

const RAW_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";
export const API_BASE = RAW_BASE.replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      const obj = (body && typeof body === "object" ? body : {}) as { error?: { code?: string; message?: string }; detail?: unknown };
      const detail = typeof obj.detail === "string" ? obj.detail : Array.isArray(obj.detail) ? "Invalid request" : res.statusText;
      const code = obj.error?.code ?? (res.status === 429 ? "RATE_LIMIT" : `HTTP_${res.status}`);
      throw new ApiError(res.status, code, obj.error?.message ?? detail ?? "Request failed");
    }
    return body as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new ApiError(0, "TIMEOUT", "Request timed out");
    throw new ApiError(0, "NETWORK", "Backend unreachable");
  } finally {
    window.clearTimeout(timer);
  }
}

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export interface HealthResponse {
  ok: boolean;
  keyConfigured: boolean;
}

export interface PlanEntry {
  id: string;
  sets?: number;
  value?: number;
  kg?: number | null;
}
export interface PlanResponse {
  plan: { title: string; coachIntro: string; days: Array<{ day: number; title: string; exercises: PlanEntry[] }> };
  telemetry: SarvamTelemetry;
}

export interface TranslateResponse {
  translations: Array<{ key: string; copy: LocalizedExerciseCopy }>;
  failed: string[];
  telemetry: SarvamTelemetry;
}

export interface TranscribeResponse {
  transcript: string;
  languageCode: string | null;
  telemetry: SarvamTelemetry;
}

/** Compact per-turn context (~220 tokens): never full logs or history. */
export function buildStateSummary(s: AppState) {
  const active = s.session.todayExercises[s.session.activeExerciseIndex];
  const last = s.logs.sets[s.logs.sets.length - 1];
  const lastToday = last && dateKey(new Date(last.timestamp)) === s.session.date ? last : undefined;
  return {
    lang: s.profile.language,
    persona: s.profile.persona,
    goals: s.profile.goals,
    exp: s.profile.experience,
    mins: s.profile.sessionMinutes,
    constraints: s.profile.constraints,
    mode: s.session.locationMode,
    readiness: s.session.readiness,
    sore: s.session.soreMuscles,
    freeDays: s.profile.freeDays,
    focus: s.profile.priorityMuscles,
    activeEx:
      active && active.completedSets < active.targetSets
        ? {
            name: active.englishName,
            muscle: active.muscleGroup,
            sets: active.targetSets,
            val: active.targetValue,
            metric: active.metric,
            kg: active.targetWeightKg ?? null,
          }
        : undefined,
    lastSet: lastToday ? { id: lastToday.id, ex: lastToday.exercise, kg: lastToday.weightKg ?? null, val: lastToday.value, sets: lastToday.sets } : undefined,
  };
}

/** Defensive shape check: the reducer re-validates every field anyway. */
export function sanitizeActionResponse(raw: unknown): ActionResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ActionResponse>;
  const widget = (r.spawnWidget && typeof r.spawnWidget === "object" ? r.spawnWidget : { type: "NONE", data: {} }) as WidgetPayload;
  const tl = (r.telemetry && typeof r.telemetry === "object" ? r.telemetry : null) as SarvamTelemetry | null;
  return {
    coachReply: typeof r.coachReply === "string" ? r.coachReply : "",
    bossTaunt: typeof r.bossTaunt === "string" ? r.bossTaunt : null,
    actions: Array.isArray(r.actions) ? (r.actions.filter((a) => a && typeof a === "object") as AiAction[]) : [],
    spawnWidget: { type: typeof widget.type === "string" ? widget.type : "NONE", data: widget.data && typeof widget.data === "object" ? widget.data : {} },
    audioBase64: typeof r.audioBase64 === "string" && r.audioBase64 ? r.audioBase64 : null,
    audioMime: typeof r.audioMime === "string" ? r.audioMime : null,
    telemetry: tl
      ? {
          modelsUsed: Array.isArray(tl.modelsUsed) ? tl.modelsUsed : [],
          latencyMs: Number(tl.latencyMs) || 0,
          totalTokens: Number(tl.totalTokens) || 0,
          fastPathUsed: !!tl.fastPathUsed,
          llmTokens: Number(tl.llmTokens) || 0,
          cachedTokens: Number(tl.cachedTokens) || 0,
          steps: Array.isArray(tl.steps) ? tl.steps : [],
          source: "sarvam",
        }
      : { modelsUsed: [], latencyMs: 0, totalTokens: 0, fastPathUsed: false, source: "sarvam" },
    notice: typeof r.notice === "string" ? r.notice : null,
  };
}

export const api = {
  health: () => request<HealthResponse>("/api/health", { method: "GET" }, 4000),
  action: (body: { text: string; imageBase64?: string | null; stateSummary: ReturnType<typeof buildStateSummary>; audioEnabled: boolean }) =>
    request<unknown>("/api/action", postJson(body), 45_000).then(sanitizeActionResponse),
  generatePlan: (body: unknown) => request<PlanResponse>("/api/generate-plan", postJson(body), 75_000),
  translateCards: (body: unknown) => request<TranslateResponse>("/api/translate-card", postJson(body), 30_000),
  transcribe: (audio: Blob, lang: string) => {
    const fd = new FormData();
    const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
    fd.append("file", audio, `speech.${ext}`);
    fd.append("lang", lang);
    return request<TranscribeResponse>("/api/transcribe", { method: "POST", body: fd }, 40_000);
  },
};
