import { useEffect, useMemo, useRef, useState } from "react";
import { beep } from "../audio";
import { goalSummary, muscleLabel, renderMsg, t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState, FxEvent } from "../state/types";
import { SPRITES, spriteRuns } from "./sprites";

interface Pop {
  id: number;
  text: string;
  color: string;
  size: string;
  top: number;
  dx: number;
}

/** Web Animations API restarts cleanly on every hit; skipped where unsupported. */
function animateEl(el: Element | null, frames: Keyframe[], duration: number, easing: string): void {
  if (el && typeof el.animate === "function") el.animate(frames, { duration, easing });
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const HIT_FRAMES: Keyframe[] = [
  { transform: "translate(0,0)", filter: "brightness(2.4) saturate(0.2)" },
  { transform: "translate(-6px,2px)" },
  { transform: "translate(6px,-2px)", filter: "brightness(1.6)" },
  { transform: "translate(-4px,1px)" },
  { transform: "translate(3px,0)" },
  { transform: "translate(0,0)", filter: "none" },
];
const SHAKE_FRAMES: Keyframe[] = [
  { transform: "translate(0,0)" },
  { transform: "translate(-8px,3px)" },
  { transform: "translate(7px,-4px)" },
  { transform: "translate(-6px,4px)" },
  { transform: "translate(5px,-2px)" },
  { transform: "translate(0,0)" },
];

export default function BossArena({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const { boss, momentum, session } = state;
  const [pops, setPops] = useState<Pop[]>([]);
  const [critKey, setCritKey] = useState(0);
  const spriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);
  const idRef = useRef(0);
  const soundRef = useRef(state.profile.audioEnabled);
  soundRef.current = state.profile.audioEnabled;

  const sprite = SPRITES[boss.id] ?? SPRITES.burnout_golem;
  const runs = useMemo(() => spriteRuns(sprite), [sprite]);

  useEffect(() => {
    const addPop = (text: string, color: string, size = "text-base") => {
      const id = ++idRef.current;
      const top = 18 + ((id * 13) % 34);
      const dx = ((id * 37) % 60) - 30;
      setPops((p) => [...p.slice(-7), { id, text, color, size, top, dx }]);
      window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 1300);
    };
    const handle = (e: FxEvent) => {
      const motion = !reducedMotion();
      switch (e.kind) {
        case "damage": {
          addPop(`-${e.amount} DMG!`, e.crit ? "text-neon-yellow" : "text-neon-red", e.crit ? "text-xl" : "text-lg");
          if (e.crit) addPop("CRIT!", "text-neon-yellow", "text-2xl");
          if (e.burn) addPop("BURN!", "text-neon-orange", "text-base");
          if (e.tag === "SUPER_EFFECTIVE") addPop("2x WEAK!", "text-neon-lime", "text-sm");
          if (e.tag === "ARMOR_RESIST") addPop("0.5x RESIST", "text-arcade-dim", "text-sm");
          if (motion) animateEl(spriteRef.current, HIT_FRAMES, 420, "steps(6)");
          if (e.crit) {
            setCritKey((k) => k + 1);
            if (motion) animateEl(arenaRef.current, SHAKE_FRAMES, 500, "steps(8)");
          }
          if (soundRef.current) beep(e.crit ? "crit" : "hit");
          break;
        }
        case "heal":
          addPop(`+${e.amount} HP REGEN`, "text-neon-lime", "text-base");
          break;
        case "shield":
          addPop(e.blockedDays > 0 ? `SHIELD BLOCK x${e.blockedDays}` : "FREEZE SHIELD!", "text-neon-cyan", "text-base");
          break;
        case "momentum":
          if (e.to < e.from) addPop(`MOM ${e.from}→${e.to}%`, "text-neon-orange", "text-sm");
          break;
        case "potion":
          addPop(e.label === "standard" ? "STAMINA +10%" : "POTION +15%", "text-neon-yellow", "text-sm");
          break;
        case "bounty":
          addPop("1.5x BOUNTY!", "text-neon-purple", "text-sm");
          break;
        case "defeat":
          addPop("K.O.!", "text-neon-pink", "text-3xl");
          break;
      }
    };
    return gameStore.onFx(handle);
  }, []);

  const pct = boss.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((boss.currentHp / boss.maxHp) * 100))) : 0;
  const hpColor = pct > 50 ? "var(--color-neon-lime)" : pct > 25 ? "var(--color-neon-yellow)" : "var(--color-neon-red)";
  const defeated = !!boss.defeatedAt;
  const taunt = renderMsg(lang, state.ui.bossTaunt);
  const comboActive = session.combo.count > 1 && Date.now() - session.combo.lastTs < 4 * 60_000;

  return (
    <section ref={arenaRef} className="pixel-box overflow-hidden p-3" data-edge="pink" aria-label="Boss arena">
      <div className="flex items-start gap-3">
        <div className="relative w-28 shrink-0 sm:w-36">
          <div ref={spriteRef} className={defeated ? "rotate-90 opacity-50 grayscale" : "boss-idle"}>
            <svg viewBox="0 0 24 24" shapeRendering="crispEdges" className="h-auto w-full" role="img" aria-label={boss.name}>
              {runs.map((r, i) => (
                <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
              ))}
            </svg>
          </div>
          {boss.freezeShieldActive && (
            <div className="glow-pulse pointer-events-none absolute -inset-1 border-4 border-dashed border-neon-cyan/80" aria-hidden />
          )}
          {pops.map((p) => (
            <span key={p.id} className={`dmg-pop ${p.color} ${p.size}`} style={{ top: `${p.top}%`, marginLeft: p.dx }} aria-hidden>
              {p.text}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-pixel text-[10px] text-arcade-dim">{t(lang, "boss.label")}:</span>
            <h2 className="font-pixel text-xs text-neon-pink sm:text-sm">{boss.name.toUpperCase()}</h2>
            <span className="chip text-arcade-dim">{t(lang, "boss.level", { n: boss.level })}</span>
            {boss.isBonus && <span className="chip text-neon-yellow">{t(lang, "boss.bonus")}</span>}
            <button type="button" className="pixel-btn ml-auto" data-tone="red" onClick={() => gameStore.simulateMissDays(2)}>
              {t(lang, "boss.simMiss")}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-pixel text-[10px] text-arcade-dim">HP</span>
            <div className="gauge flex-1" role="meter" aria-valuemin={0} aria-valuemax={boss.maxHp} aria-valuenow={boss.currentHp} aria-label="Boss HP">
              <div className="fill" style={{ width: `${pct}%`, background: hpColor }} />
            </div>
            <span className="font-pixel w-24 text-right text-[10px] tabular-nums">
              {pct}% <span className="text-arcade-dim">{boss.currentHp}</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            <span>
              <span className="text-arcade-dim">{t(lang, "boss.goal")}:</span> {goalSummary(lang, state.profile.goals)}
            </span>
            <span className="flex flex-wrap items-center gap-1">
              <span className="text-neon-lime">{t(lang, "boss.weak")}:</span>
              {boss.weakMuscles.map((m) => (
                <span key={m} className="chip text-neon-lime">
                  {muscleLabel(lang, m)}
                </span>
              ))}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
            <span className="flex flex-wrap items-center gap-1">
              <span className="text-arcade-dim">{t(lang, "boss.armor")} 0.5x:</span>
              {boss.armoredMuscles.length ? (
                boss.armoredMuscles.map((m) => (
                  <span key={m} className="chip text-arcade-dim">
                    {muscleLabel(lang, m)}
                  </span>
                ))
              ) : (
                <span className="text-neon-cyan">{t(lang, "boss.armorNone")}</span>
              )}
            </span>
            {boss.neglectedMuscles.length > 0 && (
              <span className="flex flex-wrap items-center gap-1">
                <span className="text-neon-purple">{t(lang, "boss.bounty")}:</span>
                {boss.neglectedMuscles.map((m) => (
                  <span key={m} className="chip text-neon-purple">
                    {muscleLabel(lang, m)}
                  </span>
                ))}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="font-pixel text-[10px] text-neon-yellow">
              {t(lang, "boss.momentum")}: {momentum.multiplier.toFixed(2)}x
            </span>
            <div className="gauge thin flex-1" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={momentum.score} aria-label="Momentum">
              <div className="fill" style={{ width: `${momentum.score}%`, background: "var(--color-neon-yellow)" }} />
            </div>
            <span className="font-pixel w-10 text-right text-[10px] tabular-nums">{momentum.score}%</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {boss.freezeShieldActive && (
              <span className="chip text-neon-cyan">
                {t(lang, "boss.shield")} · {t(lang, "boss.shieldCharges", { n: boss.freezeShieldCharges })}
              </span>
            )}
            {session.staminaBuffActive && session.staminaPotionType && (
              <span className="chip text-neon-yellow">{t(lang, `potion.${session.staminaPotionType}`)}</span>
            )}
            {session.recoveryBuffActive && <span className="chip text-neon-lime">{t(lang, "boss.recovery")}</span>}
            {comboActive && <span className="chip text-neon-orange">{t(lang, "boss.combo", { n: Math.min(1.3, 1 + 0.1 * (session.combo.count - 1)).toFixed(1) })}</span>}
          </div>

          {taunt && !defeated && (
            <p className="relative inline-block max-w-full bg-black/60 px-2 py-1 text-[12px] italic text-neon-pink" lang={lang}>
              “{taunt}”
            </p>
          )}
        </div>
      </div>

      {defeated && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t-4 border-dashed border-neon-pink/60 pt-3">
          <span className="font-pixel text-sm text-neon-pink blink">{t(lang, "boss.defeated")}</span>
          <button type="button" className="pixel-btn" data-tone="yellow" onClick={() => gameStore.setWidget({ type: "BATTLE_RECEIPT", data: {} })}>
            {t(lang, "quest.receipt")}
          </button>
          <button type="button" className="pixel-btn" data-tone="pink" onClick={() => gameStore.nextBoss()}>
            {t(lang, "boss.nextBoss")}
          </button>
        </div>
      )}

      {critKey > 0 && (
        <div key={critKey} className="crit-banner pointer-events-none absolute inset-x-0 top-1/3 text-center font-pixel text-lg text-neon-yellow sm:text-2xl" style={{ textShadow: "3px 3px 0 #000, -2px -2px 0 #ff3d81" }} aria-live="polite">
          CRITICAL HIT! NEW PR!
        </div>
      )}
    </section>
  );
}
