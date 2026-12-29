import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { beep } from "../audio";
import { goalSummary, muscleLabel, renderMsg, t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState, FxEvent } from "../state/types";
import { IconReceipt, IconShield } from "./icons";
import { SPRITES, spriteRuns } from "./sprites";
import Tip from "./Tip";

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
  { transform: "translate(-6px,2px)" },
  { transform: "translate(5px,-3px)" },
  { transform: "translate(-4px,3px)" },
  { transform: "translate(3px,-1px)" },
  { transform: "translate(0,0)" },
];

/** A stat label that explains itself on hover, keyboard focus or tap. */
function InfoLabel({ tip, children, className = "" }: { tip: string; children: ReactNode; className?: string }) {
  return (
    <Tip content={tip} tapToggle>
      <button type="button" className={`tip-label ${className}`}>
        {children}
      </button>
    </Tip>
  );
}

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
    const addPop = (text: string, color: string, size = "text-sm") => {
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
          addPop(`-${e.amount} DMG!`, e.crit ? "text-neon-yellow" : "text-neon-red", e.crit ? "text-lg" : "text-base");
          if (e.crit) addPop("CRIT!", "text-neon-yellow", "text-xl");
          if (e.burn) addPop("BURN!", "text-neon-orange", "text-sm");
          if (e.tag === "SUPER_EFFECTIVE") addPop("2x WEAK!", "text-neon-lime", "text-xs");
          if (e.tag === "ARMOR_RESIST") addPop("0.5x RESIST", "text-arcade-dim", "text-xs");
          if (motion) animateEl(spriteRef.current, HIT_FRAMES, 420, "steps(6)");
          if (e.crit) {
            setCritKey((k) => k + 1);
            if (motion) animateEl(arenaRef.current, SHAKE_FRAMES, 450, "steps(8)");
          }
          if (soundRef.current) beep(e.crit ? "crit" : "hit");
          break;
        }
        case "heal":
          addPop(`+${e.amount} HP`, "text-neon-lime", "text-sm");
          break;
        case "shield":
          addPop(e.blockedDays > 0 ? `SHIELD x${e.blockedDays}` : "SHIELD UP!", "text-neon-cyan", "text-sm");
          break;
        case "momentum":
          if (e.to < e.from) addPop(`MOM ${e.from}→${e.to}%`, "text-neon-orange", "text-xs");
          break;
        case "potion":
          addPop(e.label === "standard" ? "+10% DMG" : "+15% DMG", "text-neon-yellow", "text-xs");
          break;
        case "bounty":
          addPop("1.5x BOUNTY!", "text-neon-purple", "text-xs");
          break;
        case "defeat":
          addPop("K.O.!", "text-neon-pink", "text-2xl");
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
  const potion = session.staminaBuffActive && session.staminaPotionType ? t(lang, `potion.${session.staminaPotionType}`) : null;
  const fmt = (n: number) => n.toLocaleString("en-IN");

  return (
    <section ref={arenaRef} className="card p-4 sm:p-5" aria-label={t(lang, "boss.label")} data-tour="boss">
      <div className="flex items-center gap-4 sm:gap-5">
        <div className="relative w-[4.5rem] shrink-0 sm:w-24">
          <div ref={spriteRef} className={defeated ? "rotate-90 opacity-50 grayscale" : "boss-idle"}>
            <svg viewBox="0 0 24 24" shapeRendering="crispEdges" className="h-auto w-full" role="img" aria-label={boss.name}>
              {runs.map((r, i) => (
                <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
              ))}
            </svg>
          </div>
          {boss.freezeShieldActive && <div className="glow-pulse pointer-events-none absolute -inset-1.5 rounded-2xl" aria-hidden="true" />}
          {pops.map((p) => (
            <span key={p.id} className={`dmg-pop ${p.color} ${p.size}`} style={{ top: `${p.top}%`, marginLeft: p.dx }} aria-hidden="true">
              {p.text}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-pixel text-xs leading-6 text-neon-pink sm:text-sm">{boss.name.toUpperCase()}</h2>
            <span className="text-xs font-medium text-arcade-mute">{t(lang, "boss.level", { n: boss.level })}</span>
            {boss.isBonus && (
              <span className="tag" data-tone="yellow">
                {t(lang, "boss.bonus")}
              </span>
            )}
          </div>
          <p className="truncate text-[13px] text-arcade-mute">
            {t(lang, "boss.goal")}: <span className="text-arcade-dim">{goalSummary(lang, state.profile.goals)}</span>
          </p>

          <div className="mt-3">
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
              <InfoLabel tip={t(lang, "tip.hp")} className="font-semibold text-arcade-dim">
                HP
              </InfoLabel>
              <span className="tabular-nums text-arcade-mute">
                <span className="font-semibold text-arcade-ink">{pct}%</span> · {fmt(boss.currentHp)} / {fmt(boss.maxHp)}
              </span>
            </div>
            <div className="meter lg" role="meter" aria-valuemin={0} aria-valuemax={boss.maxHp} aria-valuenow={boss.currentHp} aria-label="Boss HP">
              <div className="fill" style={{ width: `${pct}%`, background: hpColor }} />
            </div>
          </div>

          <div className="mt-3" data-tour="momentum">
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
              <InfoLabel tip={t(lang, "tip.momentum")} className="font-semibold text-arcade-dim">
                {t(lang, "boss.momentum")}
              </InfoLabel>
              <span className="tabular-nums text-arcade-mute">
                <span className="font-semibold text-neon-yellow">{momentum.multiplier.toFixed(2)}×</span> · {momentum.score}%
              </span>
            </div>
            <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={momentum.score} aria-label="Momentum">
              <div className="fill" style={{ width: `${momentum.score}%`, background: "var(--color-neon-yellow)" }} />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {boss.weakMuscles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <InfoLabel tip={t(lang, "tip.weak")} className="text-xs text-arcade-mute">
              {t(lang, "boss.weak")}
            </InfoLabel>
            {boss.weakMuscles.map((m) => (
              <span key={m} className="tag" data-tone="lime">
                {muscleLabel(lang, m)}
              </span>
            ))}
          </div>
        )}
        {boss.neglectedMuscles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <InfoLabel tip={t(lang, "tip.bounty")} className="text-xs text-arcade-mute">
              {t(lang, "boss.bounty")}
            </InfoLabel>
            {boss.neglectedMuscles.map((m) => (
              <span key={m} className="tag" data-tone="purple">
                {muscleLabel(lang, m)}
              </span>
            ))}
          </div>
        )}
        {boss.armoredMuscles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <InfoLabel tip={t(lang, "tip.armor")} className="text-xs text-arcade-mute">
              {t(lang, "boss.armor")}
            </InfoLabel>
            {boss.armoredMuscles.map((m) => (
              <span key={m} className="tag">
                {muscleLabel(lang, m)}
              </span>
            ))}
          </div>
        )}
      </div>

      {(boss.freezeShieldActive || potion || session.recoveryBuffActive || comboActive) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {boss.freezeShieldActive && (
            <Tip content={t(lang, "tip.shield")} tapToggle>
              <button type="button" className="tag cursor-help" data-tone="cyan">
                <IconShield className="h-3.5 w-3.5" />
                {t(lang, "boss.shield")} · {t(lang, "boss.shieldCharges", { n: boss.freezeShieldCharges })}
              </button>
            </Tip>
          )}
          {potion && (
            <Tip content={t(lang, "tip.potion")} tapToggle>
              <button type="button" className="tag cursor-help" data-tone="yellow">
                {potion}
              </button>
            </Tip>
          )}
          {session.recoveryBuffActive && (
            <Tip content={t(lang, "tip.recovery")} tapToggle>
              <button type="button" className="tag cursor-help" data-tone="lime">
                {t(lang, "boss.recovery")}
              </button>
            </Tip>
          )}
          {comboActive && (
            <Tip content={t(lang, "tip.combo")} tapToggle>
              <button type="button" className="tag cursor-help" data-tone="orange">
                {t(lang, "boss.combo", { n: Math.min(1.3, 1 + 0.1 * (session.combo.count - 1)).toFixed(1) })}
              </button>
            </Tip>
          )}
        </div>
      )}

      {taunt && !defeated && (
        <p className="mt-3 text-[13px] italic text-neon-pink/90" lang={lang}>
          “{taunt}”
        </p>
      )}

      {defeated && (
        <div className="divider mt-4 flex flex-wrap items-center gap-2 pt-4">
          <span className="mr-auto text-sm font-semibold text-neon-pink">{t(lang, "boss.defeated")}</span>
          <button type="button" className="btn btn-sm" onClick={() => gameStore.setWidget({ type: "BATTLE_RECEIPT", data: {} })}>
            <IconReceipt /> {t(lang, "quest.receipt")}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => gameStore.nextBoss()}>
            {t(lang, "boss.nextBoss")}
          </button>
        </div>
      )}

      {critKey > 0 && (
        <div
          key={critKey}
          className="crit-banner pointer-events-none absolute inset-x-0 top-1/3 text-center font-pixel text-base text-neon-yellow sm:text-xl"
          style={{ textShadow: "3px 3px 0 #000, -2px -2px 0 #ff3d81" }}
          aria-live="polite"
        >
          CRITICAL HIT! NEW PR!
        </div>
      )}
    </section>
  );
}
