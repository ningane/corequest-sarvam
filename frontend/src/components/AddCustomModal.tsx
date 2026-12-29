import { useEffect, useRef, useState } from "react";
import { muscleLabel, t } from "../i18n";
import { localResponse } from "../state/engine";
import { formatKg } from "../state/gameMath";
import { gameStore } from "../state/store";
import type { AppState, Metric } from "../state/types";
import { MUSCLE_GROUPS } from "../state/vocab";
import { IconPlus, IconX } from "./icons";

const METRICS: Metric[] = ["reps", "seconds", "minutes"];

/** "+ Add exercise": any off-plan lift, hold or cardio block, saved for 1-tap reuse. */
export default function AddCustomModal({ state, onClose }: { state: AppState; onClose: () => void }) {
  const lang = state.profile.language;
  const [name, setName] = useState("");
  const [metric, setMetric] = useState<Metric>("reps");
  const [sets, setSets] = useState(3);
  const [value, setValue] = useState(10);
  const [kg, setKg] = useState<string>("");
  const [muscle, setMuscle] = useState<string>("full_body");
  const [save, setSave] = useState(true);
  const [warn, setWarn] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const add = () => {
    const n = name.trim();
    if (!n) {
      setWarn(t(lang, "custom.needName"));
      return;
    }
    const weight = metric === "reps" && kg.trim() ? Number(kg) : null;
    gameStore.applyResponse(
      localResponse([
        {
          type: "ADD_CUSTOM_EXERCISE",
          exercise: {
            englishName: n,
            category: metric === "seconds" ? "mobility_skill" : metric === "minutes" ? "cardio_burn" : "hypertrophy",
            muscleGroup: metric === "minutes" && muscle === "full_body" ? "cardio" : muscle,
            metric,
            targetSets: sets,
            targetValue: value,
            targetWeightKg: weight && weight > 0 ? weight : null,
          },
          saveToLibrary: save,
        },
      ]),
    );
    onClose();
  };

  const reuse = (id: string) => {
    const ex = state.logs.customLibrary.find((x) => x.id === id);
    if (!ex) return;
    gameStore.applyResponse(
      localResponse([
        {
          type: "ADD_CUSTOM_EXERCISE",
          exercise: {
            englishName: ex.englishName,
            category: ex.category,
            muscleGroup: ex.muscleGroup,
            metric: ex.metric,
            targetSets: ex.targetSets,
            targetValue: ex.targetValue,
            targetWeightKg: ex.targetWeightKg ?? null,
            starterAdvice: ex.starterAdvice,
            cues: ex.cues,
          },
          saveToLibrary: false,
        },
      ]),
    );
    onClose();
  };

  const valueLabel = metric === "seconds" ? t(lang, "unit.seconds") : metric === "minutes" ? t(lang, "unit.minutes") : t(lang, "unit.reps");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="custom-title">
      <div className="card max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-b-none bg-arcade-panel p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl" lang={lang}>
        <div className="flex items-start gap-3">
          <h2 id="custom-title" className="min-w-0 flex-1 text-lg font-semibold text-arcade-ink">
            {t(lang, "custom.title")}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm btn-icon -mr-2 -mt-1" onClick={onClose} aria-label={t(lang, "widget.close")}>
            <IconX />
          </button>
        </div>

        {state.logs.customLibrary.length > 0 && (
          <div className="mt-4">
            <p className="label mb-2">{t(lang, "custom.library")}</p>
            <div className="flex flex-wrap gap-2">
              {state.logs.customLibrary.map((x) => (
                <button key={x.id} type="button" className="choice" onClick={() => reuse(x.id)}>
                  <IconPlus className="h-3.5 w-3.5" />
                  {x.englishName} · {x.targetSets}×{formatKg(x.targetValue)}
                  {x.metric === "seconds" ? "s" : x.metric === "minutes" ? "m" : ""}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label className="block">
            <span className="label block">{t(lang, "custom.name")}</span>
            <input ref={nameRef} className="input mt-1.5" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Wrist Curl" />
          </label>

          <div>
            <p className="label mb-1.5">{t(lang, "custom.metric")}</p>
            <div className="seg" role="group" aria-label={t(lang, "custom.metric")}>
              {METRICS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={metric === m}
                  onClick={() => {
                    setMetric(m);
                    setValue(m === "seconds" ? 30 : 10);
                    setSets(m === "minutes" ? 1 : 3);
                  }}
                >
                  {t(lang, `unit.${m}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="block">
              <span className="label block">{t(lang, "custom.sets")}</span>
              <input
                type="number"
                min={1}
                max={10}
                className="input mt-1.5 w-20 tabular-nums"
                value={sets}
                onChange={(e) => setSets(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
              />
            </label>
            <label className="block">
              <span className="label block">{valueLabel}</span>
              <input
                type="number"
                min={1}
                max={metric === "seconds" ? 600 : metric === "minutes" ? 180 : 100}
                className="input mt-1.5 w-24 tabular-nums"
                value={value}
                onChange={(e) => setValue(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            {metric === "reps" && (
              <label className="block">
                <span className="label block">{t(lang, "custom.kg")}</span>
                <input type="number" min={0} max={500} step={0.5} className="input mt-1.5 w-28 tabular-nums" value={kg} onChange={(e) => setKg(e.target.value)} />
              </label>
            )}
          </div>

          <div>
            <p className="label mb-2">{t(lang, "custom.muscle")}</p>
            <div className="flex flex-wrap gap-1.5">
              {MUSCLE_GROUPS.map((m) => (
                <button key={m} type="button" className="choice" aria-pressed={muscle === m} onClick={() => setMuscle(m)}>
                  {muscleLabel(lang, m)}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-arcade-dim">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4 accent-[var(--color-neon-cyan)]" />
            {t(lang, "custom.save")}
          </label>

          {warn && <p className="text-sm text-neon-orange">{warn}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t(lang, "setup.cancel")}
            </button>
            <button type="submit" className="btn btn-primary">
              <IconPlus /> {t(lang, "custom.add")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
