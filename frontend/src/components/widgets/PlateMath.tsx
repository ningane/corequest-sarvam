import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { calculatePlatesPerSide, formatKg, loadedTotal } from "../../state/gameMath";
import type { AppState } from "../../state/types";

const PLATE_STYLE: Record<string, { color: string; h: number; w: number }> = {
  "20": { color: "#2f6bff", h: 56, w: 9 },
  "15": { color: "#ffd23f", h: 50, w: 8 },
  "10": { color: "#22c55e", h: 44, w: 7 },
  "5": { color: "#f1f1f5", h: 34, w: 6 },
  "2.5": { color: "#ff4757", h: 26, w: 5 },
  "1.25": { color: "#b8b8cc", h: 20, w: 4 },
};

/** Visual barbell: exact plates per side, with a 20 kg / 15 kg bar toggle. */
export default function PlateMath({ state, data }: { state: AppState; data: Record<string, unknown> }) {
  const lang = state.profile.language;
  const initialTarget = typeof data.targetKg === "number" ? data.targetKg : 60;
  const initialBar = data.barKg === 15 ? 15 : 20;
  const [target, setTarget] = useState(initialTarget);
  const [bar, setBar] = useState(initialBar);

  useEffect(() => {
    setTarget(initialTarget);
    setBar(initialBar);
  }, [initialTarget, initialBar]);

  const plates = calculatePlatesPerSide(target, bar);
  const loaded = loadedTotal(plates, bar);
  const exact = Math.abs(loaded - target) < 0.01;
  // Plates stack outward from each collar (left collar ends at x=80, right starts at x=180).
  const side = (dir: 1 | -1) => {
    let x = dir === 1 ? 180 : 80;
    return plates.map((p, i) => {
      const s = PLATE_STYLE[String(p)];
      const rect = <rect key={`${dir}-${i}`} x={dir === 1 ? x : x - s.w} y={40 - s.h / 2} width={s.w} height={s.h} fill={s.color} stroke="#000" strokeWidth={1} />;
      x += dir * (s.w + 2);
      return rect;
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-pixel text-xs text-neon-yellow">🏋 {t(lang, "plate.title")}</h3>
        <label className="ml-auto flex items-center gap-1 text-sm">
          {t(lang, "plate.target")}
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={500}
            step={2.5}
            value={target}
            onChange={(e) => setTarget(Math.max(0, Math.min(500, Number(e.target.value) || 0)))}
            className="pixel-input w-24 py-1"
            aria-label={t(lang, "plate.target")}
          />
          kg
        </label>
        <div className="flex" role="group" aria-label={t(lang, "plate.bar")}>
          {[20, 15].map((b) => (
            <button key={b} type="button" className="pixel-btn" data-tone="yellow" aria-pressed={bar === b} onClick={() => setBar(b)}>
              {t(lang, "plate.bar")} {b}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="-40 0 340 80" className="h-auto w-full" shapeRendering="crispEdges" role="img" aria-label={`${formatKg(loaded)} kg`}>
        <rect x={-20} y={37} width={300} height={6} fill="#9aa0bf" stroke="#000" />
        <rect x={80} y={33} width={8} height={14} fill="#5d6390" stroke="#000" />
        <rect x={172} y={33} width={8} height={14} fill="#5d6390" stroke="#000" />
        {side(-1)}
        {side(1)}
        <text x={130} y={14} textAnchor="middle" fill="#ecebff" fontSize={9} fontFamily="Press Start 2P, monospace">
          {formatKg(loaded)} kg
        </text>
      </svg>

      <p className="text-sm">
        {plates.length ? (
          <>
            <span className="font-bold text-neon-yellow">{plates.map(formatKg).join(" + ")} kg</span> {t(lang, "plate.perSide")} ·{" "}
            <span className="text-arcade-dim">
              {t(lang, "plate.bar")} {bar} kg
            </span>
          </>
        ) : (
          <span className="text-neon-lime">{t(lang, "plate.justBar")}</span>
        )}
      </p>
      {!exact && target > bar && <p className="text-[12px] text-neon-orange">{t(lang, "plate.closest", { kg: formatKg(loaded) })}</p>}
    </div>
  );
}
