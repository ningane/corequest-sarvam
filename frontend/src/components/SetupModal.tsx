import { useEffect, useMemo, useRef, useState } from "react";
import { DAY_LETTERS, LANG_LABELS, t, tAny } from "../i18n";
import type { Constraint, Experience, Gear, Goal, LangCode, SessionMinutes, UserProfile } from "../state/types";
import { CONSTRAINTS, FOCUS_AREAS, GOALS } from "../state/vocab";

const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
const EXPERIENCES: Experience[] = ["beginner", "returning", "intermediate", "experienced"];
const GEARS: Gear[] = ["full_gym", "home_dumbbells", "bodyweight", "mixed"];
const MINUTES: SessionMinutes[] = [25, 45, 60];
const LANGS: LangCode[] = ["en-IN", "hi-IN", "te-IN"];
const PRESETS: Array<{ key: "setup.presetRecomp" | "setup.presetMuscleMobility"; goals: Goal[] }> = [
  { key: "setup.presetRecomp", goals: ["lose_fat", "get_stronger"] },
  { key: "setup.presetMuscleMobility", goals: ["build_muscle", "mobility_calisthenics"] },
];

/** Default rest-day pattern for a given number of training days (Mon-first spread). */
function defaultFreeDays(trainingDays: number): number[] {
  const patterns: Record<number, number[]> = {
    2: [1, 4],
    3: [1, 3, 5],
    4: [1, 2, 4, 5],
    5: [1, 2, 3, 5, 6],
    6: [1, 2, 3, 4, 5, 6],
  };
  const train = patterns[trainingDays] ?? patterns[3];
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => !train.includes(d));
}

interface Props {
  profile: UserProfile;
  busy: boolean;
  error: string | null;
  onSubmit: (profile: UserProfile) => void;
  onClose: () => void;
  onReset: () => void;
}

export default function SetupModal({ profile, busy, error, onSubmit, onClose, onReset }: Props) {
  const [lang, setLang] = useState<LangCode>(profile.language);
  const knownGoals = profile.goals.filter((g): g is Goal => (GOALS as string[]).includes(g));
  const customStart = profile.goals.find((g) => !(GOALS as string[]).includes(g)) ?? "";
  const [goals, setGoals] = useState<Goal[]>(knownGoals.length ? knownGoals.slice(0, 2) : ["build_muscle"]);
  const [customGoal, setCustomGoal] = useState(customStart);
  const [focus, setFocus] = useState<string[]>(() =>
    FOCUS_AREAS.filter((a) => a.muscles.every((m) => profile.priorityMuscles.includes(m))).map((a) => a.id),
  );
  const [experience, setExperience] = useState<Experience>(profile.experience);
  const [gear, setGear] = useState<Gear>(profile.gear);
  const [minutes, setMinutes] = useState<SessionMinutes>(profile.sessionMinutes);
  const [freeDays, setFreeDays] = useState<number[]>(profile.freeDays);
  const [constraints, setConstraints] = useState<string[]>(profile.constraints.filter((c) => (CONSTRAINTS as string[]).includes(c)));
  const [warn, setWarn] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const totalGoals = goals.length + (customGoal.trim() ? 1 : 0);
  const toggleGoal = (g: Goal) => {
    setWarn(null);
    setGoals((cur) => {
      if (cur.includes(g)) return cur.filter((x) => x !== g);
      const max = customGoal.trim() ? 1 : 2;
      return [...cur, g].slice(-max);
    });
  };
  const toggleFocus = (id: string) => setFocus((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const toggleConstraint = (c: string) => setConstraints((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const toggleDay = (d: number) =>
    setFreeDays((cur) => {
      const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
      return next.length >= 7 ? cur : next.sort((a, b) => a - b);
    });

  const priorityMuscles = useMemo(
    () => Array.from(new Set(FOCUS_AREAS.filter((a) => focus.includes(a.id)).flatMap((a) => a.muscles))),
    [focus],
  );

  const submit = () => {
    if (totalGoals < 1) {
      setWarn(t(lang, "setup.pickGoal"));
      return;
    }
    const finalGoals: string[] = [...goals];
    if (customGoal.trim()) finalGoals.push(customGoal.trim().slice(0, 40));
    const finalConstraints = [...constraints];
    if (minutes === 25 && !finalConstraints.includes("short_time")) finalConstraints.push("short_time" satisfies Constraint);
    onSubmit({
      ...profile,
      language: lang,
      goals: finalGoals.slice(0, 2),
      priorityMuscles,
      experience,
      gear,
      sessionMinutes: minutes,
      constraints: finalConstraints,
      freeDays,
      trainingDaysPerWeek: 7 - freeDays.length,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="pixel-box max-h-[92dvh] w-full max-w-3xl overflow-y-auto p-4" data-edge="lime" lang={lang}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="setup-title" className="font-pixel text-sm text-neon-lime">
            {t(lang, "setup.title")}
          </h2>
          <div className="ml-auto flex" role="group" aria-label={t(lang, "setup.language")}>
            {LANGS.map((l) => (
              <button key={l} type="button" className="pixel-btn" data-tone="pink" aria-pressed={lang === l} onClick={() => setLang(l)} lang={l}>
                {LANG_LABELS[l]}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1 text-[12px] text-arcade-dim">{t(lang, "setup.subtitle")}</p>

        <fieldset className="mt-4" disabled={busy}>
          <legend className="font-pixel text-[10px] text-neon-cyan">{t(lang, "setup.step1")}</legend>
          <p className="mt-2 text-[11px] text-arcade-dim">{t(lang, "setup.presets")}</p>
          <div className="flex flex-wrap">
            {PRESETS.map((p, i) => (
              <button
                key={p.key}
                ref={i === 0 ? firstRef : undefined}
                type="button"
                className="pixel-btn"
                data-tone="yellow"
                aria-pressed={p.goals.length === goals.length && p.goals.every((g) => goals.includes(g)) && !customGoal.trim()}
                onClick={() => {
                  setGoals(p.goals);
                  setCustomGoal("");
                  setWarn(null);
                }}
              >
                ★ {t(lang, p.key)}
              </button>
            ))}
          </div>
          <div className="mt-1 flex flex-wrap">
            {GOALS.map((g) => (
              <button key={g} type="button" className="pixel-btn" data-tone="cyan" aria-pressed={goals.includes(g)} onClick={() => toggleGoal(g)}>
                {t(lang, `goal.${g}`)}
              </button>
            ))}
          </div>
          <input
            className="pixel-input mt-2 w-full"
            placeholder={t(lang, "setup.customGoal")}
            value={customGoal}
            maxLength={40}
            onChange={(e) => {
              const v = e.target.value;
              setCustomGoal(v);
              if (v.trim() && goals.length > 1) setGoals((cur) => cur.slice(-1));
            }}
          />
        </fieldset>

        <fieldset className="mt-4" disabled={busy}>
          <legend className="font-pixel text-[10px] text-neon-cyan">{t(lang, "setup.step2")}</legend>
          <div className="mt-2 flex flex-wrap">
            {FOCUS_AREAS.map((a) => (
              <button key={a.id} type="button" className="pixel-btn" data-tone="lime" aria-pressed={focus.includes(a.id)} onClick={() => toggleFocus(a.id)}>
                {tAny(lang, `focus.${a.id}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4 space-y-2" disabled={busy}>
          <legend className="font-pixel text-[10px] text-neon-cyan">{t(lang, "setup.step3")}</legend>
          <div>
            <p className="text-[11px] text-arcade-dim">{t(lang, "setup.experience")}</p>
            <div className="flex flex-wrap">
              {EXPERIENCES.map((x) => (
                <button key={x} type="button" className="pixel-btn" data-tone="purple" aria-pressed={experience === x} onClick={() => setExperience(x)}>
                  {t(lang, `exp.${x}`)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[11px] text-arcade-dim">{t(lang, "setup.gear")}</p>
            <div className="flex flex-wrap">
              {GEARS.map((g) => (
                <button key={g} type="button" className="pixel-btn" data-tone="purple" aria-pressed={gear === g} onClick={() => setGear(g)}>
                  {t(lang, `gear.${g}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <p className="text-[11px] text-arcade-dim">{t(lang, "setup.session")}</p>
              <div className="flex">
                {MINUTES.map((m) => (
                  <button key={m} type="button" className="pixel-btn" data-tone="yellow" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                    {t(lang, "setup.minutes", { n: m })}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11px] text-arcade-dim">
                {t(lang, "setup.freeDays")} · {t(lang, "sched.trainingDays", { n: 7 - freeDays.length })}
              </p>
              <div className="flex flex-wrap">
                {MONDAY_FIRST.map((d) => (
                  <button key={d} type="button" className="pixel-btn w-10 text-center" data-tone="pink" aria-pressed={freeDays.includes(d)} onClick={() => toggleDay(d)}>
                    {DAY_LETTERS[lang][d]}
                  </button>
                ))}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {[2, 3, 4, 5, 6].map((n) => (
                  <button key={n} type="button" className="text-[11px] text-arcade-dim underline hover:text-arcade-ink" onClick={() => setFreeDays(defaultFreeDays(n))}>
                    {n}×
                  </button>
                ))}
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset className="mt-4" disabled={busy}>
          <legend className="font-pixel text-[10px] text-neon-cyan">{t(lang, "setup.step4")}</legend>
          <div className="mt-2 flex flex-wrap">
            {CONSTRAINTS.map((c) => (
              <button key={c} type="button" className="pixel-btn" data-tone="red" aria-pressed={constraints.includes(c)} onClick={() => toggleConstraint(c)}>
                {t(lang, `con.${c}`)}
              </button>
            ))}
          </div>
        </fieldset>

        {(warn || error) && <p className="mt-3 text-sm text-neon-orange">{warn ?? error}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="pixel-btn" data-tone="lime" onClick={submit} disabled={busy}>
            {busy ? t(lang, "setup.forging") : t(lang, "setup.start")}
          </button>
          <button type="button" className="pixel-btn" onClick={onClose} disabled={busy}>
            {t(lang, "setup.cancel")}
          </button>
          <button type="button" className="ml-auto text-[11px] text-arcade-dim underline hover:text-neon-red" onClick={onReset} disabled={busy}>
            {t(lang, "setup.reset")}
          </button>
        </div>
      </div>
    </div>
  );
}
