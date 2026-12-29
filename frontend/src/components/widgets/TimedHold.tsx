import { useEffect, useState } from "react";
import { beep } from "../../audio";
import { useNow } from "../../hooks";
import { t } from "../../i18n";
import { localResponse } from "../../state/engine";
import { gameStore } from "../../state/store";
import type { AppState } from "../../state/types";

const REST_BETWEEN = 15;
type Phase = "ready" | "hold" | "rest" | "done";

/** Live countdown stopwatch for isometric / mobility holds, with a 1-tap log button. */
export default function TimedHold({ state, data }: { state: AppState; data: Record<string, unknown> }) {
  const lang = state.profile.language;
  const seconds = typeof data.seconds === "number" && data.seconds > 0 ? Math.round(data.seconds) : 30;
  const sets = typeof data.sets === "number" && data.sets > 0 ? Math.round(data.sets) : 3;
  const name = typeof data.name === "string" && data.name ? data.name : "Timed Hold";

  const [phase, setPhase] = useState<Phase>("ready");
  const [done, setDone] = useState(0);
  const [endTs, setEndTs] = useState<number | null>(null);
  const [pausedLeft, setPausedLeft] = useState<number | null>(null);
  const running = endTs !== null && pausedLeft === null;
  const now = useNow(100, running);
  const phaseLen = phase === "rest" ? REST_BETWEEN : seconds;
  const left = pausedLeft ?? (endTs ? Math.max(0, (endTs - now) / 1000) : phaseLen);

  useEffect(() => {
    if (!running || endTs === null || now < endTs) return;
    if (phase === "hold") {
      const next = done + 1;
      setDone(next);
      if (state.profile.audioEnabled) beep("done");
      if (next >= sets) {
        setPhase("done");
        setEndTs(null);
      } else {
        setPhase("rest");
        setEndTs(Date.now() + REST_BETWEEN * 1000);
      }
    } else if (phase === "rest") {
      setPhase("hold");
      setEndTs(Date.now() + seconds * 1000);
      if (state.profile.audioEnabled) beep("hit");
    }
  }, [now, running, endTs, phase, done, sets, seconds, state.profile.audioEnabled]);

  const start = () => {
    if (pausedLeft !== null) {
      setEndTs(Date.now() + pausedLeft * 1000);
      setPausedLeft(null);
      return;
    }
    if (phase === "done") setDone(0);
    setPhase("hold");
    setEndTs(Date.now() + seconds * 1000);
  };
  const pause = () => setPausedLeft(left);
  const reset = () => {
    setPhase("ready");
    setDone(0);
    setEndTs(null);
    setPausedLeft(null);
  };
  const log = () => {
    if (done < 1) return;
    gameStore.applyResponse(localResponse([{ type: "LOG_SET", exercise: name, metric: "seconds", sets: done, value: seconds }]));
    reset();
  };

  const pct = Math.min(100, Math.max(0, ((phaseLen - left) / phaseLen) * 100));
  const label = phase === "hold" ? t(lang, "hold.holdNow") : phase === "rest" ? t(lang, "hold.rest") : phase === "done" ? t(lang, "hold.done") : "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-pixel text-xs text-neon-lime">⏱ {t(lang, "hold.title")}</h3>
        <span className="text-sm text-arcade-dim">{name}</span>
        <span className="ml-auto font-pixel text-[10px]">{t(lang, "hold.set", { i: Math.min(done + (phase === "done" ? 0 : 1), sets), n: sets })}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className={`font-pixel text-3xl tabular-nums ${phase === "hold" ? "text-neon-lime" : phase === "rest" ? "text-neon-cyan" : "text-arcade-ink"}`}>
          {Math.ceil(left)}s
        </span>
        <span className={`font-pixel text-xs ${phase === "hold" ? "blink text-neon-lime" : "text-arcade-dim"}`}>{label}</span>
      </div>
      <div className="gauge" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="fill" style={{ width: `${pct}%`, background: phase === "rest" ? "var(--color-neon-cyan)" : "var(--color-neon-lime)", transition: "width 100ms linear" }} />
      </div>
      <div className="flex flex-wrap gap-1">
        {running ? (
          <button type="button" className="pixel-btn" data-tone="yellow" onClick={pause}>
            {t(lang, "hold.pause")}
          </button>
        ) : (
          <button type="button" className="pixel-btn" data-tone="lime" onClick={start}>
            ▶ {t(lang, "hold.start")}
          </button>
        )}
        <button type="button" className="pixel-btn" onClick={reset}>
          {t(lang, "hold.reset")}
        </button>
        <button type="button" className="pixel-btn" data-tone="pink" disabled={done < 1} onClick={log}>
          {t(lang, "hold.log", { n: done, s: seconds })}
        </button>
      </div>
    </div>
  );
}
