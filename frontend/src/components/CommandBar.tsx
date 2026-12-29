import { useRef, useState } from "react";
import { renderSummary, t } from "../i18n";
import type { AppState, SarvamTelemetry } from "../state/types";
import type { AiStatus } from "./TopBar";

export type Chip = "logSet" | "machineTaken" | "zeroEnergy" | "askCoach";
export type BusyState = "idle" | "thinking" | "transcribing" | "scanning";
export interface Notice {
  kind: "info" | "warn" | "error";
  text: string;
}

const SHORT: Record<string, string> = {
  "sarvam-prism": "Prism",
  "sarvam-105b-conversations": "105B-Conv",
  "sarvam-105b": "105B",
  "mayura:v1": "Mayura",
  "saaras:v4": "Saaras v4",
  "bulbul:v4-flash": "Bulbul v4 Flash",
  "qwen38-27b": "Qwen3.8-27B Vision",
  "glm5.3-flash": "GLM-5.3 Flash Vision",
};

function telemetryText(tl: SarvamTelemetry | null, lang: AppState["profile"]["language"]): string {
  if (!tl) return t(lang, "tele.idle");
  if (tl.source === "local") return t(lang, "tele.local");
  const steps = tl.steps?.length ? tl.steps : tl.modelsUsed.map((m) => ({ model: m, ms: 0, tokens: undefined }));
  const chain = steps.map((s) => `${SHORT[s.model] ?? s.model}${s.ms ? ` ${s.ms}ms` : ""}`).join(" → ");
  if (tl.fastPathUsed) return `${chain} | ${t(lang, "tele.fastPath")}`;
  // The 1,000-token budget is about the LLM call; Prism input tokens are billed separately (output ₹0).
  const llm = tl.llmTokens ?? tl.totalTokens;
  if (!llm) return chain; // e.g. a Mayura-only translation call
  return `${chain} | ${llm} ${t(lang, "tele.tokens")}${tl.cachedTokens ? ` (${tl.cachedTokens} cached)` : ""}`;
}

interface Props {
  state: AppState;
  status: AiStatus;
  busy: BusyState;
  recordingSeconds: number | null;
  notice: Notice | null;
  canUndo: boolean;
  onSend: (text: string) => void;
  onChip: (chip: Chip) => void;
  onPhoto: (file: File) => void;
  onMicToggle: () => void;
  onUndo: () => void;
  onDismissNotice: () => void;
}

export default function CommandBar(props: Props) {
  const { state, status, busy, recordingSeconds, notice, canUndo } = props;
  const lang = state.profile.language;
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const summary = renderSummary(lang, state.ui.lastActionSummary);
  const recording = recordingSeconds !== null;
  const online = status === "online";
  const working = busy !== "idle";

  const submit = () => {
    const v = text.trim();
    if (!v || working) return;
    props.onSend(v);
    setText("");
  };

  const busyText =
    busy === "thinking" ? t(lang, "cmd.thinking") : busy === "transcribing" ? t(lang, "cmd.transcribing") : busy === "scanning" ? t(lang, "cmd.scanning") : "";

  return (
    <section className="pixel-box space-y-2 p-3" data-edge="purple" aria-label="Command bar">
      {(summary || canUndo) && (
        <div className="flex items-center gap-2 bg-black/50 px-2 py-1">
          <p className="min-w-0 flex-1 truncate text-[12px] text-neon-lime" title={summary} lang={lang}>
            {summary || "…"}
          </p>
          <button type="button" className="pixel-btn" data-tone="yellow" onClick={props.onUndo} disabled={!canUndo}>
            ↶ {t(lang, "cmd.undo")}
          </button>
        </div>
      )}

      <div className="flex flex-wrap">
        <button type="button" className="pixel-btn" data-tone="lime" onClick={() => props.onChip("logSet")} disabled={working}>
          {t(lang, "chip.logSet")}
        </button>
        <button type="button" className="pixel-btn" data-tone="red" onClick={() => props.onChip("machineTaken")} disabled={working}>
          {t(lang, "chip.machineTaken")}
        </button>
        <button type="button" className="pixel-btn" data-tone="cyan" onClick={() => props.onChip("zeroEnergy")} disabled={working}>
          {t(lang, "chip.zeroEnergy")}
        </button>
        <button type="button" className="pixel-btn" data-tone="purple" onClick={() => props.onChip("askCoach")} disabled={working}>
          {t(lang, "chip.askCoach")}
        </button>
      </div>

      <form
        className="flex items-stretch gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="sr-only" htmlFor="cq-command">
          {t(lang, "cmd.placeholder")}
        </label>
        <input
          id="cq-command"
          className="pixel-input min-w-0 flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={recording ? t(lang, "cmd.listening", { s: recordingSeconds ?? 0 }) : t(lang, "cmd.placeholder")}
          maxLength={500}
          autoComplete="off"
          enterKeyHint="send"
          lang={lang}
          disabled={recording}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) props.onPhoto(f);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="pixel-btn"
          data-tone="yellow"
          onClick={() => fileRef.current?.click()}
          disabled={working || recording || !online}
          title={online ? t(lang, "cmd.cam") : t(lang, "status.needOnline")}
          aria-label={t(lang, "cmd.cam")}
        >
          📷 <span className="hidden sm:inline">{t(lang, "cmd.cam")}</span>
        </button>
        <button
          type="button"
          className={`pixel-btn ${recording ? "blink" : ""}`}
          data-tone={recording ? "red" : "pink"}
          aria-pressed={recording}
          onClick={props.onMicToggle}
          disabled={(working && !recording) || !online}
          title={online ? t(lang, "cmd.mic") : t(lang, "status.needOnline")}
          aria-label={t(lang, "cmd.mic")}
        >
          🎤 <span className="hidden sm:inline">{recording ? `${recordingSeconds}s` : t(lang, "cmd.mic")}</span>
        </button>
        <button type="submit" className="pixel-btn" data-tone="lime" disabled={working || recording || !text.trim()}>
          {t(lang, "cmd.send")}
        </button>
      </form>

      {(busyText || notice) && (
        <div className="flex items-center gap-2 text-[12px]" role="status">
          {busyText && <span className="blink text-neon-cyan">{busyText}</span>}
          {notice && (
            <span className={`${notice.kind === "error" ? "text-neon-red" : notice.kind === "warn" ? "text-neon-orange" : "text-arcade-dim"}`}>
              {notice.text}{" "}
              <button type="button" className="underline hover:text-arcade-ink" onClick={props.onDismissNotice}>
                ✕
              </button>
            </span>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t-2 border-dashed border-arcade-line pt-2 text-[11px]">
        <span className="chip text-neon-cyan">{t(lang, "tele.powered")}</span>
        <span className="min-w-0 flex-1 truncate tabular-nums text-arcade-dim" title={telemetryText(state.ui.lastTelemetry, lang)}>
          {telemetryText(state.ui.lastTelemetry, lang)}
          {state.ui.lastTelemetry?.latencyMs ? ` · ${state.ui.lastTelemetry.latencyMs}ms` : ""}
        </span>
      </footer>
    </section>
  );
}
