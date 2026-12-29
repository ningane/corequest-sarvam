import { DAY_LETTERS, muscleLabel, t } from "../../i18n";
import { localResponse } from "../../state/engine";
import { gameStore } from "../../state/store";
import type { AppState } from "../../state/types";
import { MUSCLE_GROUPS } from "../../state/vocab";
import { IconCalendar, IconCheck } from "../icons";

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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-9">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-neon-purple">
          <IconCalendar /> {t(lang, "sched.title")}
        </h3>
        <span className="text-xs text-arcade-mute">{t(lang, "sched.trainingDays", { n: 7 - free.length })}</span>
      </div>
      <div>
        <p className="label mb-2">{t(lang, "sched.freeDays")}</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t(lang, "sched.freeDays")}>
          {MONDAY_FIRST.map((d) => (
            <button
              key={d}
              type="button"
              className="choice h-9 w-10 justify-center px-0"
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
        <p className="label mb-2">{t(lang, "sched.weak")}</p>
        <div className="flex flex-wrap gap-1.5">
          {WEAK_OPTIONS.map((m) => (
            <button key={m} type="button" className="choice" aria-pressed={weak.includes(m)} onClick={() => toggleWeak(m)}>
              {muscleLabel(lang, m)}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => gameStore.setWidget(null)}>
        <IconCheck className="h-3.5 w-3.5" /> {t(lang, "sched.ok")}
      </button>
    </div>
  );
}
