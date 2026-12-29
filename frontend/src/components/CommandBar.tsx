import { useRef, useState } from "react";
import { renderMsg, renderSummary, t, type StringKey } from "../i18n";
import type { AppState, SarvamTelemetry } from "../state/types";
import { IconBattery, IconBulb, IconCamera, IconCheck, IconMessage, IconMic, IconSend, IconSpinner, IconStop, IconSwap, IconUndo, IconX } from "./icons";
import Tip from "./Tip";
import type { AiStatus } from "./TopBar";

export type Chip = "machineTaken" | "zeroEnergy" | "askCoach";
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

const EXAMPLES: StringKey[] = ["ex.1", "ex.2", "ex.3", "ex.4"];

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
  showExamples: boolean;
  onSend: (text: string) => void;
  onChip: (chip: Chip) => void;
  onPhoto: (file: File) => void;
  onMicToggle: () => void;
  onUndo: () => void;
  onDismissNotice: () => void;
}

/** The coach panel: latest reply, what just happened (+ Undo), and the one command bar. */
export default function CommandBar(props: Props) {
  const { state, status, busy, recordingSeconds, notice, canUndo } = props;
  const lang = state.profile.language;
  const [text, setText] = useState("");
  const [expanded, setExpanded] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const coach = renderMsg(lang, state.ui.coachMessage);
  const persona = t(lang, `persona.${state.profile.persona}`);
  const summary = renderSummary(lang, state.ui.lastActionSummary);
  const recording = recordingSeconds !== null;
  const online = status === "online";
  const working = busy !== "idle";
  const tele = telemetryText(state.ui.lastTelemetry, lang);
  const latency = state.ui.lastTelemetry?.latencyMs ? ` · ${state.ui.lastTelemetry.latencyMs}ms` : "";

  const submit = () => {
    const v = text.trim();
    if (!v || working) return;
    props.onSend(v);
    setText("");
  };

  const busyText =
    busy === "thinking" ? t(lang, "cmd.thinking") : busy === "transcribing" ? t(lang, "cmd.transcribing") : busy === "scanning" ? t(lang, "cmd.scanning") : "";

  const chips: Array<{ id: Chip; label: StringKey; tip: StringKey; icon: typeof IconSwap }> = [
    { id: "machineTaken", label: "chip.machineTaken", tip: "tip.machineTaken", icon: IconSwap },
    { id: "zeroEnergy", label: "chip.zeroEnergy", tip: "tip.zeroEnergy", icon: IconBattery },
    { id: "askCoach", label: "chip.askCoach", tip: "tip.askCoach", icon: IconBulb },
  ];

  return (
    <section className="space-y-3" aria-label={t(lang, "top.coach")}>
      {coach && (
        <div className="flex gap-3" aria-live="polite">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neon-purple/15 text-neon-purple" aria-hidden="true">
            <IconMessage className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-neon-purple">{persona}</p>
            <p
              className={`mt-0.5 text-[15px] leading-relaxed text-arcade-ink ${expanded ? "" : "max-lg:line-clamp-2"}`}
              lang={lang}
              onClick={() => setExpanded((e) => !e)}
            >
              {coach}
            </p>
          </div>
        </div>
      )}

      {summary ? (
        <div className="flex items-center gap-2 rounded-xl bg-neon-lime/[0.07] py-1.5 pl-3 pr-1">
          <IconCheck className="h-4 w-4 text-neon-lime" />
          <p className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-snug text-neon-lime" title={summary} lang={lang}>
            {summary}
          </p>
          <Tip content={t(lang, "tip.undo")} describe={false}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={props.onUndo} disabled={!canUndo}>
              <IconUndo /> {t(lang, "cmd.undo")}
            </button>
          </Tip>
        </div>
      ) : (
        canUndo && (
          <div className="-mt-1 flex justify-end">
            <Tip content={t(lang, "tip.undo")} describe={false}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={props.onUndo}>
                <IconUndo /> {t(lang, "cmd.undo")}
              </button>
            </Tip>
          </div>
        )
      )}

      <div data-tour="composer" className="space-y-2.5">
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
          {chips.map(({ id, label, tip, icon: Icon }) => (
            <Tip key={id} content={t(lang, tip)}>
              <button type="button" className="btn btn-sm shrink-0" onClick={() => props.onChip(id)} disabled={working}>
                <Icon className="h-3.5 w-3.5 text-arcade-dim" />
                {t(lang, label)}
              </button>
            </Tip>
          ))}
        </div>

        {props.showExamples && (
          <div className="flex items-start gap-2">
            <span className="label shrink-0 pt-1.5">{t(lang, "cmd.try")}</span>
            <div className="no-scrollbar -mr-1 flex min-w-0 gap-1.5 overflow-x-auto py-0.5 pr-1 max-lg:[mask-image:linear-gradient(to_right,black_82%,transparent)] lg:flex-wrap lg:overflow-visible">
              {EXAMPLES.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="shrink-0 rounded-full border border-dashed border-arcade-line px-3 py-1 text-[13px] text-arcade-dim transition hover:border-neon-cyan/60 hover:text-arcade-ink"
                  onClick={() => {
                    setText(t(lang, k));
                    inputRef.current?.focus();
                  }}
                  lang={lang}
                >
                  {t(lang, k)}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="sr-only" htmlFor="cq-command">
            {t(lang, "cmd.placeholder")}
          </label>
          <div className="relative min-w-0 flex-1">
            <input
              ref={inputRef}
              id="cq-command"
              className="input pr-[4.75rem]"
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
            <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
              <Tip content={online ? t(lang, "tip.cam") : t(lang, "status.needOnline")} describe={false}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => fileRef.current?.click()}
                  disabled={working || recording || !online}
                  aria-label={t(lang, "cmd.cam")}
                >
                  <IconCamera />
                </button>
              </Tip>
              <Tip content={recording ? t(lang, "cmd.stop") : online ? t(lang, "tip.mic") : t(lang, "status.needOnline")} describe={false}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  data-recording={recording}
                  aria-pressed={recording}
                  onClick={props.onMicToggle}
                  disabled={(working && !recording) || !online}
                  aria-label={recording ? t(lang, "cmd.stop") : t(lang, "cmd.mic")}
                >
                  {recording ? <IconStop /> : <IconMic />}
                </button>
              </Tip>
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-icon h-11 w-11" disabled={working || recording || !text.trim()} aria-label={t(lang, "cmd.send")}>
            {working ? <IconSpinner /> : <IconSend />}
          </button>
        </form>
      </div>

      {(busyText || notice) && (
        <div className="flex items-start gap-2 text-[13px]" role="status">
          {busyText && <span className="pulse-soft text-neon-cyan">{busyText}</span>}
          {notice && (
            <span className={`flex min-w-0 items-start gap-1.5 ${notice.kind === "error" ? "text-neon-red" : notice.kind === "warn" ? "text-neon-orange" : "text-arcade-dim"}`}>
              <span className="min-w-0">{notice.text}</span>
              <button type="button" className="shrink-0 rounded p-0.5 text-arcade-mute hover:text-arcade-ink" onClick={props.onDismissNotice} aria-label={t(lang, "widget.close")}>
                <IconX className="h-3.5 w-3.5" />
              </button>
            </span>
          )}
        </div>
      )}

      <Tip content={t(lang, "tip.telemetry")} className="flex">
        <footer className="flex min-w-0 flex-1 items-center gap-2 text-xs" tabIndex={0}>
          <span className="shrink-0 font-semibold text-neon-cyan">{t(lang, "tele.powered")}</span>
          <span className="min-w-0 truncate tabular-nums text-arcade-mute" title={tele}>
            {tele}
            {latency}
          </span>
        </footer>
      </Tip>
    </section>
  );
}
