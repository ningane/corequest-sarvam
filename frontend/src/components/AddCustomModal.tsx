import { useEffect, useRef, useState } from "react";
import { muscleLabel, t } from "../i18n";
import { localResponse } from "../state/engine";
import { formatKg } from "../state/gameMath";
import { gameStore } from "../state/store";
import type { AppState, Metric } from "../state/types";
import { MUSCLE_GROUPS } from "../state/vocab";

const METRICS: Metric[] = ["reps", "seconds", "minutes"];

/** "+ Add Custom": any off-plan lift, hold or cardio block, saved for 1-tap reuse. */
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
      localResponse(
        [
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
        ],
      ),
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2" role="dialog" aria-modal="true" aria-labelledby="custom-title">
      <div className="pixel-box max-h-[92dvh] w-full max-w-lg overflow-y-auto p-4" data-edge="lime">
        <h2 id="custom-title" className="font-pixel text-xs text-neon-lime">
          {t(lang, "custom.title")}
        </h2>

        {state.logs.customLibrary.length > 0 && (
          <div className="mt-3">
            <p className="text-[11px] text-arcade-dim">{t(lang, "custom.library")}</p>
            <div className="flex flex-wrap">
              {state.logs.customLibrary.map((x) => (
                <button key={x.id} type="button" className="pixel-btn" data-tone="purple" onClick={() => reuse(x.id)}>
                  {x.englishName} · {x.targetSets}×{formatKg(x.targetValue)}
                  {x.metric === "seconds" ? "s" : x.metric === "minutes" ? "m" : ""}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label className="block text-[12px] text-arcade-dim">
            {t(lang, "custom.name")}
            <input ref={nameRef} className="pixel-input mt-1 w-full" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Wrist Curl" />
          </label>

          <div>
            <p className="text-[12px] text-arcade-dim">{t(lang, "custom.metric")}</p>
            <div className="flex" role="radiogroup">
              {METRICS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={metric === m}
                  aria-pressed={metric === m}
                  className="pixel-btn"
                  data-tone="cyan"
                  onClick={() => {
                    setMetric(m);
                    setValue(m === "seconds" ? 30 : m === "minutes" ? 10 : 10);
                    setSets(m === "minutes" ? 1 : 3);
                  }}
                >
                  {t(lang, `unit.${m}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="text-[12px] text-arcade-dim">
              {t(lang, "custom.sets")}
              <input type="number" min={1} max={10} className="pixel-input mt-1 block w-20" value={sets} onChange={(e) => setSets(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} />
            </label>
            <label className="text-[12px] text-arcade-dim">
              {valueLabel}
              <input
                type="number"
                min={1}
                max={metric === "seconds" ? 600 : metric === "minutes" ? 180 : 100}
                className="pixel-input mt-1 block w-24"
                value={value}
                onChange={(e) => setValue(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            {metric === "reps" && (
              <label className="text-[12px] text-arcade-dim">
                {t(lang, "custom.kg")}
                <input type="number" min={0} max={500} step={0.5} className="pixel-input mt-1 block w-28" value={kg} onChange={(e) => setKg(e.target.value)} />
              </label>
            )}
          </div>

          <div>
            <p className="text-[12px] text-arcade-dim">{t(lang, "custom.muscle")}</p>
            <div className="flex flex-wrap">
              {MUSCLE_GROUPS.map((m) => (
                <button key={m} type="button" className="pixel-btn" data-tone="lime" aria-pressed={muscle === m} onClick={() => setMuscle(m)}>
                  {muscleLabel(lang, m)}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4 accent-[var(--color-neon-lime)]" />
            {t(lang, "custom.save")}
          </label>

          {warn && <p className="text-sm text-neon-orange">{warn}</p>}

          <div className="flex gap-2">
            <button type="submit" className="pixel-btn" data-tone="lime">
              {t(lang, "custom.add")}
            </button>
            <button type="button" className="pixel-btn" onClick={onClose}>
              {t(lang, "setup.cancel")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
