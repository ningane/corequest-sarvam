import { useEffect, useRef } from "react";
import { beep } from "../../audio";
import { useNow } from "../../hooks";
import { t } from "../../i18n";
import { gameStore } from "../../state/store";
import type { AppState } from "../../state/types";

/** Goal-tuned pixel "Aura Charge" rest bar (120s strength / 75s hypertrophy / 45s conditioning). */
export default function AuraTimer({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const end = state.ui.restTimerEndTs;
  const total = state.ui.restTimerTotalSec ?? 0;
  const now = useNow(200, !!end);
  const left = end ? Math.max(0, (end - now) / 1000) : 0;
  const pct = total > 0 ? Math.min(100, Math.max(0, ((total - left) / total) * 100)) : 0;
  const chimed = useRef<number | null>(null);

  useEffect(() => {
    if (end && left <= 0 && chimed.current !== end) {
      chimed.current = end;
      if (state.profile.audioEnabled) beep("done");
    }
  }, [end, left, state.profile.audioEnabled]);

  const secs = Math.ceil(left);
  const charged = !!end && left <= 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-pixel text-xs text-neon-cyan">⚡ {t(lang, "aura.title")}</h3>
        <span className="font-pixel text-lg tabular-nums text-arcade-ink">
          {end ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : "--:--"}
        </span>
      </div>
      <div className="gauge" style={{ height: 26 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div
          className="fill"
          style={{
            width: `${pct}%`,
            background: charged ? "var(--color-neon-lime)" : "linear-gradient(90deg, var(--color-neon-purple), var(--color-neon-cyan))",
            transition: "width 200ms linear",
          }}
        />
      </div>
      <p className={`text-sm ${charged ? "font-bold text-neon-lime" : "text-arcade-dim"}`}>
        {charged ? t(lang, "aura.done") : end ? `${total}s · ${t(lang, "quest.restAura")}` : t(lang, "aura.idle")}
      </p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="pixel-btn" data-tone="cyan" onClick={() => gameStore.addRest(30)}>
          {t(lang, "aura.add30")}
        </button>
        <button type="button" className="pixel-btn" disabled={!end} onClick={() => gameStore.skipRest()}>
          {t(lang, "aura.skip")}
        </button>
      </div>
    </div>
  );
}
