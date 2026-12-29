import { renderMsg, t } from "../i18n";
import { useNow } from "../hooks";
import { cardCopy, targetText } from "../copy";
import { calculatePlatesPerSide, formatKg, getShortsUrl, ghostKey } from "../state/gameMath";
import { gameStore } from "../state/store";
import type { AppState } from "../state/types";

interface Props {
  state: AppState;
  translating: boolean;
  translationFailed: boolean;
  onAddCustom: () => void;
}

export default function ActiveQuestCard({ state, translating, translationFailed, onAddCustom }: Props) {
  const lang = state.profile.language;
  const { todayExercises: list, activeExerciseIndex, zeroEnergyActive } = state.session;
  const q = list[activeExerciseIndex];
  const allDone = list.length > 0 && list.every((x) => x.completedSets >= x.targetSets);
  const restEnd = state.ui.restTimerEndTs;
  const now = useNow(250, !!restEnd && restEnd > Date.now() - 1000);
  const restLeft = restEnd ? Math.max(0, Math.ceil((restEnd - now) / 1000)) : 0;
  const restTotal = state.ui.restTimerTotalSec ?? 0;
  const coach = renderMsg(lang, state.ui.coachMessage);
  const persona = t(lang, `persona.${state.profile.persona}`);

  const copy = q ? cardCopy(q, lang) : null;
  const ghost = q ? state.logs.ghostRecords[ghostKey(q.englishName)] : undefined;
  let ghostText = t(lang, "quest.ghostNone");
  if (ghost) {
    if (ghost.metric === "seconds") ghostText = t(lang, "quest.ghostSecs", { v: ghost.value });
    else if (ghost.metric === "minutes") ghostText = t(lang, "quest.ghostMins", { v: formatKg(ghost.value) });
    else ghostText = t(lang, "quest.ghostReps", { kg: ghost.weightKg ? `${formatKg(ghost.weightKg)} kg` : t(lang, "quest.bodyweight"), reps: ghost.value });
  }
  const plateKg = q && q.equipment?.includes("barbell") && (q.targetWeightKg ?? 0) >= 20 ? q.targetWeightKg! : null;
  const plates = plateKg ? calculatePlatesPerSide(plateKg) : [];

  return (
    <section className="pixel-box p-3" data-edge="cyan" aria-label={t(lang, "quest.listTitle")}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-pixel text-xs text-neon-cyan">
          {list.length ? t(lang, "quest.title", { i: Math.min(activeExerciseIndex + 1, list.length), n: list.length }) : t(lang, "quest.listTitle")}
        </h2>
        <button type="button" className="pixel-btn" data-tone="lime" onClick={onAddCustom}>
          {t(lang, "quest.addCustom")}
        </button>
        {q && (
          <a className="pixel-btn ml-auto" data-tone="red" href={getShortsUrl(q.englishName)} target="_blank" rel="noopener noreferrer">
            ▶ {t(lang, "quest.watchForm")}
          </a>
        )}
      </div>

      {zeroEnergyActive && <p className="mt-2 font-pixel text-[10px] leading-5 text-neon-cyan">🛡 {t(lang, "quest.zeroEnergy")}</p>}

      {!list.length && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-neon-lime">{t(lang, "quest.freeDay")}</p>
          <button type="button" className="pixel-btn" data-tone="purple" onClick={() => gameStore.addBonusFlow()}>
            {t(lang, "quest.bonusFlow")}
          </button>
        </div>
      )}

      {list.length > 0 && (
        <ol className="mt-2 grid gap-1 sm:grid-cols-2">
          {list.map((x, i) => {
            const done = x.completedSets >= x.targetSets;
            const active = i === activeExerciseIndex && !allDone;
            return (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => gameStore.setActiveIndex(i)}
                  className={`flex w-full items-center gap-2 px-2 py-1 text-left text-[12px] ${active ? "bg-neon-cyan/15 text-arcade-ink" : "text-arcade-dim hover:bg-white/5"}`}
                  aria-current={active ? "step" : undefined}
                >
                  <span className={`font-pixel text-[10px] ${done ? "text-neon-lime" : active ? "text-neon-cyan" : ""}`}>{done ? "✓" : active ? "▶" : "○"}</span>
                  <span className={`truncate ${done ? "line-through opacity-70" : ""}`} lang={lang}>
                    {cardCopy(x, lang).displayName}
                  </span>
                  <span className="ml-auto shrink-0 tabular-nums">
                    {x.completedSets}/{x.targetSets}
                  </span>
                  {(x.isBonus || x.isCustom) && <span className="chip shrink-0 text-neon-purple">{t(lang, "quest.custom")}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {allDone && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="font-pixel text-[10px] leading-5 text-neon-lime">{t(lang, "quest.allDone")}</span>
          <button type="button" className="pixel-btn" data-tone="yellow" onClick={() => gameStore.setWidget({ type: "BATTLE_RECEIPT", data: {} })}>
            {t(lang, "quest.receipt")}
          </button>
        </div>
      )}

      {q && copy && !allDone && (
        <div className="mt-3 space-y-2 border-t-4 border-dashed border-arcade-line pt-3" lang={lang}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 className="font-pixel text-[11px] leading-5 text-arcade-ink sm:text-xs">{copy.displayName}</h3>
            {lang !== "en-IN" && copy.displayName !== q.englishName && <span className="text-[11px] text-arcade-dim">({q.englishName})</span>}
            <span className="chip text-neon-yellow">{t(lang, `cat.${q.category}`)}</span>
          </div>

          <p className="text-sm">
            <span className="text-arcade-dim">{t(lang, "quest.target")}:</span>{" "}
            <span className="font-bold text-neon-yellow">{targetText(q, lang)}</span>{" "}
            <span className="text-arcade-dim">
              · {t(lang, "quest.sets")} {q.completedSets}/{q.targetSets}
            </span>
            {q.loadReduced && <span className="chip ml-2 text-neon-lime">{t(lang, "quest.loadReduced")}</span>}
          </p>

          <p className="text-sm">
            <span className="text-neon-purple">👻 {t(lang, "quest.ghost")}:</span> {ghostText}
          </p>

          <p className="text-sm">
            <span className="text-arcade-dim">{t(lang, "quest.starter")}:</span> “{copy.starterAdvice}”
          </p>

          <ul className="grid gap-1 text-[13px] sm:grid-cols-3">
            <li>
              <span className="font-pixel text-[9px] text-neon-cyan">{t(lang, "quest.setup")}</span>
              <div>{copy.cues.setup}</div>
            </li>
            <li>
              <span className="font-pixel text-[9px] text-neon-lime">{t(lang, "quest.move")}</span>
              <div>{copy.cues.move}</div>
            </li>
            <li>
              <span className="font-pixel text-[9px] text-neon-red">{t(lang, "quest.avoid")}</span>
              <div>{copy.cues.avoid}</div>
            </li>
          </ul>

          {lang !== "en-IN" && !copy.localized && (
            <p className="text-[11px] text-arcade-dim">{translating ? t(lang, "quest.translating") : translationFailed ? t(lang, "quest.englishFallback") : ""}</p>
          )}

          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className="pixel-btn" data-tone="lime" onClick={() => gameStore.logActiveSet()}>
              ✚ {t(lang, "quest.logSet")}
            </button>
            {q.metric === "seconds" && (
              <button
                type="button"
                className="pixel-btn"
                data-tone="cyan"
                onClick={() =>
                  gameStore.setWidget({
                    type: "TIMED_HOLD",
                    data: { questId: q.id, name: q.englishName, seconds: q.targetValue, sets: Math.max(1, q.targetSets - q.completedSets) },
                  })
                }
              >
                {t(lang, "quest.startHold")}
              </button>
            )}
            {plateKg && (
              <button type="button" className="pixel-btn" data-tone="yellow" onClick={() => gameStore.setWidget({ type: "PLATE_MATH", data: { targetKg: plateKg, barKg: 20 } })}>
                {t(lang, "quest.plateHint", { kg: formatKg(plateKg), plates: plates.length ? plates.map(formatKg).join("+") : "0" })}
              </button>
            )}
          </div>

          {restEnd && restTotal > 0 && (
            <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => gameStore.setWidget({ type: "AURA_TIMER", data: {} })}>
              <span className="font-pixel text-[9px] text-neon-cyan">{t(lang, "quest.restAura")}</span>
              <div className="gauge thin flex-1">
                <div className="fill" style={{ width: `${Math.round((1 - restLeft / restTotal) * 100)}%`, background: "var(--color-neon-cyan)" }} />
              </div>
              <span className="font-pixel w-12 text-right text-[10px] tabular-nums">
                {restLeft > 0 ? `${Math.floor(restLeft / 60)}:${String(restLeft % 60).padStart(2, "0")}` : t(lang, "quest.ready")}
              </span>
            </button>
          )}
        </div>
      )}

      {coach && (
        <div className="mt-3 bg-black/50 p-2 text-sm" aria-live="polite">
          <span className="font-pixel text-[9px] text-neon-purple">{persona}:</span>{" "}
          <span lang={lang}>“{coach}”</span>
        </div>
      )}
    </section>
  );
}
