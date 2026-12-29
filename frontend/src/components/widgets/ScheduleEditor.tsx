import { DAY_LETTERS, muscleLabel, t } from "../../i18n";
import { localResponse } from "../../state/engine";
import { gameStore } from "../../state/store";
import type { AppState } from "../../state/types";
import { MUSCLE_GROUPS } from "../../state/vocab";

const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
const WEAK_OPTIONS = MUSCLE_GROUPS.filter((m) => m !== "cardio");

/** Compact 7-day pill bar + Boss 2x weakness chips for quick verification. */
export default function ScheduleEditor({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const free = state.profile.freeDays;
  const weak = state.profile.priorityMuscles;

  const toggleDay = (d: number) => {
    const next = free.includes(d) ? free.filter((x) => x !== d) : [...free, d];
    if (next.length >= 7) return; // at least one training day
    gameStore.applyResponse(localResponse([{ type: "UPDATE_SCHEDULE_AND_FOCUS", freeDays: next }]));
  };
  const toggleWeak = (m: string) => {
    const next = weak.includes(m) ? weak.filter((x) => x !== m) : [...weak, m].slice(-4);
    gameStore.applyResponse(localResponse([{ type: "UPDATE_SCHEDULE_AND_FOCUS", priorityMuscles: next }]));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="font-pixel text-xs text-neon-purple">📅 {t(lang, "sched.title")}</h3>
        <span className="ml-auto text-[12px] text-arcade-dim">{t(lang, "sched.trainingDays", { n: 7 - free.length })}</span>
      </div>
      <div>
        <p className="mb-1 text-[12px] text-arcade-dim">{t(lang, "sched.freeDays")}</p>
        <div className="flex flex-wrap" role="group" aria-label={t(lang, "sched.freeDays")}>
          {MONDAY_FIRST.map((d) => (
            <button
              key={d}
              type="button"
              className="pixel-btn w-10 text-center"
              data-tone="purple"
              aria-pressed={free.includes(d)}
              onClick={() => toggleDay(d)}
              lang={lang}
            >
              {DAY_LETTERS[lang][d]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 text-[12px] text-arcade-dim">{t(lang, "sched.weak")}</p>
        <div className="flex flex-wrap">
          {WEAK_OPTIONS.map((m) => (
            <button key={m} type="button" className="pixel-btn" data-tone="lime" aria-pressed={weak.includes(m)} onClick={() => toggleWeak(m)}>
              {muscleLabel(lang, m)}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="pixel-btn" data-tone="cyan" onClick={() => gameStore.setWidget(null)}>
        {t(lang, "sched.ok")}
      </button>
    </div>
  );
}
