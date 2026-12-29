import type { ReactNode } from "react";
import { cardCopy, targetParts } from "../copy";
import { useNow } from "../hooks";
import { t } from "../i18n";
import { localResponse } from "../state/engine";
import { calculatePlatesPerSide, formatKg, getShortsUrl, ghostKey } from "../state/gameMath";
import { msg } from "../state/messages";
import { gameStore } from "../state/store";
import type { AppState, LocationMode } from "../state/types";
import { IconBulb, IconCheck, IconChevronDown, IconDisc, IconPlay, IconPlus, IconReceipt, IconShield, IconTimer } from "./icons";
import ReadinessBar from "./ReadinessBar";
import Tip from "./Tip";

interface Props {
  state: AppState;
  translating: boolean;
  translationFailed: boolean;
  onAddCustom: () => void;
}

function Stat({ label, main, sub, accent = "text-arcade-ink", className = "" }: { label: ReactNode; main: string; sub: ReactNode; accent?: string; className?: string }) {
  return (
    <div className={`min-w-0 rounded-xl bg-white/[0.035] px-3 py-2.5 ${className}`}>
      <dt className="label truncate">{label}</dt>
      <dd className={`mt-1 truncate text-base font-semibold tabular-nums ${accent}`}>{main}</dd>
      <dd className="mt-0.5 text-xs leading-snug text-arcade-mute">{sub}</dd>
    </div>
  );
}

function SetDots({ done, total }: { done: number; total: number }) {
  const n = Math.min(total, 8);
  return (
    <span className="flex items-center gap-1 pt-1" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < done ? "bg-neon-lime" : "bg-white/15"}`} />
      ))}
    </span>
  );
}

export default function ActiveQuestCard({ state, translating, translationFailed, onAddCustom }: Props) {
  const lang = state.profile.language;
  const { todayExercises: list, activeExerciseIndex, zeroEnergyActive, locationMode: mode } = state.session;
  const q = list[activeExerciseIndex];
  const allDone = list.length > 0 && list.every((x) => x.completedSets >= x.targetSets);
  const restEnd = state.ui.restTimerEndTs;
  const now = useNow(250, !!restEnd && restEnd > Date.now() - 1000);
  const restLeft = restEnd ? Math.max(0, Math.ceil((restEnd - now) / 1000)) : 0;
  const restTotal = state.ui.restTimerTotalSec ?? 0;

  const copy = q ? cardCopy(q, lang) : null;
  const parts = q ? targetParts(q, lang) : null;
  const ghost = q ? state.logs.ghostRecords[ghostKey(q.englishName)] : undefined;
  let ghostMain = "—";
  let ghostSub = t(lang, "quest.ghostFirst");
  if (ghost) {
    if (ghost.metric === "seconds") {
      ghostMain = `${ghost.value}${t(lang, "unit.seconds")}`;
      ghostSub = t(lang, "quest.ghostBeatSecs");
    } else if (ghost.metric === "minutes") {
      ghostMain = `${formatKg(ghost.value)} ${t(lang, "unit.minutes")}`;
      ghostSub = t(lang, "quest.ghostBeatMins");
    } else {
      ghostMain = `${ghost.weightKg ? `${formatKg(ghost.weightKg)} kg` : t(lang, "quest.bodyweight")} × ${ghost.value}`;
      ghostSub = t(lang, "quest.ghostBeatReps");
    }
  }
  const plateKg = q && q.equipment?.includes("barbell") && (q.targetWeightKg ?? 0) >= 20 ? q.targetWeightKg! : null;
  const plates = plateKg ? calculatePlatesPerSide(plateKg) : [];

  const setMode = (m: LocationMode) => {
    if (m === mode) return;
    gameStore.applyResponse(localResponse([{ type: "TOGGLE_LOCATION_MODE", mode: m }], { coachReply: msg(m === "room" ? "coach.room" : "coach.gym") }));
  };
  const openReceipt = () => gameStore.setWidget({ type: "BATTLE_RECEIPT", data: {} });

  return (
    <section className="card p-4 sm:p-5" aria-label={t(lang, "quest.listTitle")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold text-arcade-ink">{t(lang, "quest.listTitle")}</h2>
        {list.length > 0 && (
          <span className="text-sm tabular-nums text-arcade-mute">
            {t(lang, "quest.progress", { i: Math.min(activeExerciseIndex + 1, list.length), n: list.length })}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <div className="seg seg-sm" role="group" aria-label={t(lang, "top.mode")}>
            <Tip content={t(lang, "tip.gym")}>
              <button type="button" aria-pressed={mode === "gym"} onClick={() => setMode("gym")}>
                {t(lang, "top.gym")}
              </button>
            </Tip>
            <Tip content={t(lang, "tip.room")}>
              <button type="button" aria-pressed={mode === "room"} onClick={() => setMode("room")}>
                {t(lang, "top.room")}
              </button>
            </Tip>
          </div>
          <Tip content={t(lang, "tip.addCustom")}>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onAddCustom} aria-label={t(lang, "quest.addCustom")}>
              <IconPlus />
            </button>
          </Tip>
        </div>
      </div>

      <div className="mt-4">
        <ReadinessBar state={state} />
      </div>

      {zeroEnergyActive && (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-neon-cyan/[0.08] px-3 py-2 text-sm text-neon-cyan">
          <IconShield className="mt-0.5 h-4 w-4" />
          {t(lang, "quest.zeroEnergy")}
        </p>
      )}

      {!list.length && (
        <div className="mt-4 rounded-2xl border border-dashed border-arcade-line/80 p-4">
          <p className="text-sm text-neon-lime">{t(lang, "quest.freeDay")}</p>
          <button type="button" className="btn btn-sm mt-3" onClick={() => gameStore.addBonusFlow()}>
            <IconPlus /> {t(lang, "quest.bonusFlow")}
          </button>
        </div>
      )}

      {list.length > 0 && (
        <ol className="mt-4 grid gap-1 sm:grid-cols-2">
          {list.map((x, i) => {
            const done = x.completedSets >= x.targetSets;
            const active = i === activeExerciseIndex && !allDone;
            return (
              <li key={x.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => gameStore.setActiveIndex(i)}
                  aria-current={active ? "step" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${
                    active ? "bg-neon-cyan/[0.08] text-arcade-ink ring-1 ring-inset ring-neon-cyan/35" : "text-arcade-dim hover:bg-white/[0.04] hover:text-arcade-ink"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      done ? "bg-neon-lime/15 text-neon-lime" : active ? "bg-neon-cyan text-[#04131a]" : "bg-white/[0.07] text-arcade-mute"
                    }`}
                  >
                    {done ? <IconCheck className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className={`min-w-0 flex-1 truncate ${done ? "text-arcade-mute line-through decoration-arcade-mute/60" : ""}`} lang={lang}>
                    {cardCopy(x, lang).displayName}
                  </span>
                  {(x.isBonus || x.isCustom) && (
                    <span className="tag" data-tone="purple">
                      {t(lang, "quest.custom")}
                    </span>
                  )}
                  <span className="shrink-0 text-xs tabular-nums text-arcade-mute">
                    {x.completedSets}/{x.targetSets}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {allDone && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-neon-lime/[0.07] p-4">
          <p className="text-sm font-medium text-neon-lime">{t(lang, "quest.allDone")}</p>
          <button type="button" className="btn btn-sm ml-auto" onClick={openReceipt}>
            <IconReceipt /> {t(lang, "quest.receipt")}
          </button>
        </div>
      )}

      {q && copy && parts && !allDone && (
        <div className="mt-4 rounded-2xl border border-arcade-line/50 bg-arcade-bg/50 p-4" data-tour="quest" lang={lang}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-semibold leading-snug text-arcade-ink">{copy.displayName}</h3>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] text-arcade-mute">
                {lang !== "en-IN" && copy.displayName !== q.englishName && <span>{q.englishName}</span>}
                <span>{t(lang, `cat.${q.category}`)}</span>
                {q.loadReduced && <span className="text-neon-lime">{t(lang, "quest.loadReduced")}</span>}
              </p>
            </div>
            <Tip content={t(lang, "tip.watchForm")}>
              <a className="btn btn-sm shrink-0" href={getShortsUrl(q.englishName)} target="_blank" rel="noopener noreferrer">
                <IconPlay className="h-3.5 w-3.5" /> {t(lang, "quest.watchForm")}
              </a>
            </Tip>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label={t(lang, "quest.target")} main={parts.main} sub={parts.sub} accent="text-neon-yellow" />
            <Stat label={t(lang, "quest.setsDone")} main={`${q.completedSets}/${q.targetSets}`} sub={<SetDots done={q.completedSets} total={q.targetSets} />} />
            <Stat
              label={
                <Tip content={t(lang, "tip.ghost")} tapToggle>
                  <button type="button" className="tip-label uppercase">
                    {t(lang, "quest.ghost")}
                  </button>
                </Tip>
              }
              main={ghostMain}
              sub={ghostSub}
              accent="text-neon-purple"
              className="col-span-2 sm:col-span-1"
            />
          </dl>

          <p className="mt-3 flex gap-2 text-sm leading-relaxed text-arcade-dim">
            <IconBulb className="mt-0.5 h-4 w-4 text-neon-yellow" />
            <span>“{copy.starterAdvice}”</span>
          </p>

          <details className="disclosure mt-2">
            <summary className="inline-flex items-center gap-1 rounded-md py-1 text-sm font-medium text-neon-cyan hover:text-arcade-ink">
              {t(lang, "quest.cues")}
              <IconChevronDown className="chev h-4 w-4" />
            </summary>
            <ul className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
              <li>
                <p className="label text-neon-cyan">{t(lang, "quest.setup")}</p>
                <p className="mt-1 leading-relaxed">{copy.cues.setup}</p>
              </li>
              <li>
                <p className="label text-neon-lime">{t(lang, "quest.move")}</p>
                <p className="mt-1 leading-relaxed">{copy.cues.move}</p>
              </li>
              <li>
                <p className="label text-neon-red">{t(lang, "quest.avoid")}</p>
                <p className="mt-1 leading-relaxed">{copy.cues.avoid}</p>
              </li>
            </ul>
          </details>

          {lang !== "en-IN" && !copy.localized && (translating || translationFailed) && (
            <p className="mt-2 text-xs text-arcade-mute">{translating ? t(lang, "quest.translating") : t(lang, "quest.englishFallback")}</p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Tip content={t(lang, "tip.logSet")}>
              <button type="button" className="btn btn-primary" onClick={() => gameStore.logActiveSet()}>
                <IconPlus /> {t(lang, "quest.logSet")}
              </button>
            </Tip>
            {q.metric === "seconds" && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  gameStore.setWidget({
                    type: "TIMED_HOLD",
                    data: { questId: q.id, name: q.englishName, seconds: q.targetValue, sets: Math.max(1, q.targetSets - q.completedSets) },
                  })
                }
              >
                <IconTimer /> {t(lang, "quest.startHold")}
              </button>
            )}
            {plateKg && (
              <button type="button" className="btn" onClick={() => gameStore.setWidget({ type: "PLATE_MATH", data: { targetKg: plateKg, barKg: 20 } })}>
                <IconDisc /> {t(lang, "quest.plateHint", { kg: formatKg(plateKg), plates: plates.length ? plates.map(formatKg).join("+") : "0" })}
              </button>
            )}
          </div>

          {restEnd && restTotal > 0 && (
            <button type="button" className="mt-4 flex w-full items-center gap-3 text-left" onClick={() => gameStore.setWidget({ type: "AURA_TIMER", data: {} })}>
              <span className="label">{t(lang, "quest.restAura")}</span>
              <span className="meter block flex-1">
                <span className="fill live block" style={{ width: `${Math.round((1 - restLeft / restTotal) * 100)}%`, background: "var(--color-neon-cyan)" }} />
              </span>
              <span className="w-14 text-right text-sm font-semibold tabular-nums">
                {restLeft > 0 ? `${Math.floor(restLeft / 60)}:${String(restLeft % 60).padStart(2, "0")}` : t(lang, "quest.ready")}
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
