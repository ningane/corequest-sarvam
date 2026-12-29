import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DAY_LETTERS, LANG_LABELS, t, tAny } from "../i18n";
import type { Constraint, Experience, Gear, Goal, LangCode, SessionMinutes, UserProfile } from "../state/types";
import { CONSTRAINTS, FOCUS_AREAS, GOALS } from "../state/vocab";
import { IconArrowRight, IconSpinner, IconX } from "./icons";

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

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold text-arcade-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-[13px] text-arcade-mute">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

interface Props {
  profile: UserProfile;
  busy: boolean;
  error: string | null;
  onSubmit: (profile: UserProfile) => void;
  onClose: () => void;
}

export default function SetupModal({ profile, busy, error, onSubmit, onClose }: Props) {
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="card flex max-h-[94dvh] w-full max-w-2xl flex-col rounded-b-none bg-arcade-panel sm:rounded-2xl" lang={lang}>
        <div className="flex items-start gap-3 border-b border-arcade-line/50 px-5 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <h2 id="setup-title" className="text-lg font-semibold text-arcade-ink">
              {t(lang, "setup.title")}
            </h2>
            <p className="mt-0.5 text-[13px] text-arcade-mute">{t(lang, "setup.subtitle")}</p>
          </div>
          <div className="seg seg-sm" role="group" aria-label={t(lang, "setup.language")}>
            {LANGS.map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} lang={l}>
                {LANG_LABELS[l]}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-icon -mr-2 -mt-1" onClick={onClose} disabled={busy} aria-label={t(lang, "widget.close")}>
            <IconX />
          </button>
        </div>

        <div className="overflow-y-auto px-5 pb-2">
          <fieldset disabled={busy}>
            <Section title={t(lang, "setup.step1")} hint={t(lang, "setup.presets")}>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p, i) => (
                  <button
                    key={p.key}
                    ref={i === 0 ? firstRef : undefined}
                    type="button"
                    className="choice"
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
              <div className="mt-2 flex flex-wrap gap-2">
                {GOALS.map((g) => (
                  <button key={g} type="button" className="choice" aria-pressed={goals.includes(g)} onClick={() => toggleGoal(g)}>
                    {t(lang, `goal.${g}`)}
                  </button>
                ))}
              </div>
              <input
                className="input mt-3"
                placeholder={t(lang, "setup.customGoal")}
                value={customGoal}
                maxLength={40}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustomGoal(v);
                  if (v.trim() && goals.length > 1) setGoals((cur) => cur.slice(-1));
                }}
              />
            </Section>

            <Section title={t(lang, "setup.step2")}>
              <div className="flex flex-wrap gap-2">
                {FOCUS_AREAS.map((a) => (
                  <button key={a.id} type="button" className="choice" aria-pressed={focus.includes(a.id)} onClick={() => toggleFocus(a.id)}>
                    {tAny(lang, `focus.${a.id}`)}
                  </button>
                ))}
              </div>
            </Section>

            <Section title={t(lang, "setup.step3")}>
              <p className="label mb-2">{t(lang, "setup.experience")}</p>
              <div className="flex flex-wrap gap-2">
                {EXPERIENCES.map((x) => (
                  <button key={x} type="button" className="choice" aria-pressed={experience === x} onClick={() => setExperience(x)}>
                    {t(lang, `exp.${x}`)}
                  </button>
                ))}
              </div>
              <p className="label mb-2 mt-4">{t(lang, "setup.gear")}</p>
              <div className="flex flex-wrap gap-2">
                {GEARS.map((g) => (
                  <button key={g} type="button" className="choice" aria-pressed={gear === g} onClick={() => setGear(g)}>
                    {t(lang, `gear.${g}`)}
                  </button>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-start gap-x-8 gap-y-4">
                <div>
                  <p className="label mb-2">{t(lang, "setup.session")}</p>
                  <div className="seg" role="group" aria-label={t(lang, "setup.session")}>
                    {MINUTES.map((m) => (
                      <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                        {t(lang, "setup.minutes", { n: m })}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="label mb-2">
                    {t(lang, "setup.freeDays")} · {t(lang, "sched.trainingDays", { n: 7 - freeDays.length })}
                  </p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t(lang, "setup.freeDays")}>
                    {MONDAY_FIRST.map((d) => (
                      <button key={d} type="button" className="choice h-9 w-10 justify-center px-0" aria-pressed={freeDays.includes(d)} onClick={() => toggleDay(d)}>
                        {DAY_LETTERS[lang][d]}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-xs text-arcade-mute">{t(lang, "setup.daysPerWeek")}</span>
                    {[2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`rounded-md px-2 py-0.5 text-xs tabular-nums transition ${7 - freeDays.length === n ? "bg-neon-cyan/15 text-neon-cyan" : "text-arcade-dim hover:text-arcade-ink"}`}
                        onClick={() => setFreeDays(defaultFreeDays(n))}
                      >
                        {n}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Section>

            <Section title={t(lang, "setup.step4")}>
              <div className="flex flex-wrap gap-2">
                {CONSTRAINTS.map((c) => (
                  <button key={c} type="button" className="choice" aria-pressed={constraints.includes(c)} onClick={() => toggleConstraint(c)}>
                    {t(lang, `con.${c}`)}
                  </button>
                ))}
              </div>
            </Section>
          </fieldset>
          {(warn || error) && <p className="mt-4 text-sm text-neon-orange">{warn ?? error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-arcade-line/50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t(lang, "setup.cancel")}
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? <IconSpinner /> : null}
            {busy ? t(lang, "setup.forging") : t(lang, "setup.start")}
            {!busy && <IconArrowRight />}
          </button>
        </div>
      </div>
    </div>
  );
}
