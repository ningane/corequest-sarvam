import { useState } from "react";
import { t } from "../../i18n";
import { receiptStats, type ReceiptStats } from "../../state/receipt";
import type { AppState, BossId, LangCode } from "../../state/types";
import { IconDownload, IconReceipt } from "../icons";
import { SPRITES, spriteRuns } from "../sprites";

const FONT_STACK = `"Press Start 2P", "Noto Sans Devanagari", "Noto Sans Telugu", monospace`;

async function ensureFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`16px "Press Start 2P"`),
      document.fonts.load(`16px "Noto Sans Devanagari"`),
      document.fonts.load(`16px "Noto Sans Telugu"`),
    ]);
  } catch {
    /* fall back to system fonts */
  }
}

/** Draws an 8-bit receipt card onto a canvas and returns a PNG blob. */
async function renderReceiptPng(stats: ReceiptStats, lang: LangCode, bossId: BossId): Promise<Blob | null> {
  await ensureFonts();
  const W = 600;
  const H = 820;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = "#07071a";
  ctx.fillRect(0, 0, W, H);
  // notched pixel frame
  const frame = (inset: number, color: string, thick: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(inset + thick, inset, W - 2 * (inset + thick), thick);
    ctx.fillRect(inset + thick, H - inset - thick, W - 2 * (inset + thick), thick);
    ctx.fillRect(inset, inset + thick, thick, H - 2 * (inset + thick));
    ctx.fillRect(W - inset - thick, inset + thick, thick, H - 2 * (inset + thick));
  };
  frame(10, "#ff3d81", 6);
  frame(22, "#2de2e6", 3);
  // scanlines
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);

  const text = (s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left") => {
    ctx.font = `${size}px ${FONT_STACK}`;
    ctx.fillStyle = "#000";
    ctx.textAlign = align;
    ctx.fillText(s, x + 3, y + 3);
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };

  text("COREQUEST", W / 2, 78, 30, "#2de2e6", "center");
  text(t(lang, "receipt.title"), W / 2, 118, 16, "#ffd23f", "center");
  text(`${stats.fromDate} → ${stats.toDate}`, W / 2, 148, 11, "#a29fd6", "center");

  // boss sprite, 6px per pixel
  const sprite = SPRITES[bossId] ?? SPRITES.burnout_golem;
  const px = 6;
  const ox = (W - 24 * px) / 2;
  const oy = 170;
  for (const r of spriteRuns(sprite)) {
    ctx.fillStyle = r.fill;
    ctx.fillRect(ox + r.x * px, oy + r.y * px, r.w * px, px);
  }
  if (stats.defeated) {
    ctx.save();
    ctx.translate(W / 2, oy + 72);
    ctx.rotate(-0.25);
    text(t(lang, "receipt.defeated"), 0, 10, 22, "#ff3d81", "center");
    ctx.restore();
  }
  text(`${stats.bossName.toUpperCase()} · LV ${stats.bossLevel}`, W / 2, oy + 24 * px + 34, 13, "#ff3d81", "center");

  const rows: Array<[string, string, string]> = [
    [t(lang, "receipt.totalDmg"), stats.totalDamage.toLocaleString("en-IN"), "#ff4757"],
    [t(lang, "receipt.kg"), `${stats.kgLifted.toLocaleString("en-IN")} kg`, "#ecebff"],
    [t(lang, "receipt.burn"), stats.burnDamage.toLocaleString("en-IN"), "#ff8c42"],
    [t(lang, "receipt.crits"), String(stats.prCrits), "#ffd23f"],
    [t(lang, "receipt.sets"), String(stats.sets), "#9cff57"],
    [t(lang, "receipt.momentum"), `${stats.momentumScore}% · ${stats.momentumMultiplier.toFixed(2)}x`, "#ffd23f"],
    [t(lang, "receipt.bossLeft"), `${stats.hpLeft} / ${stats.maxHp}`, "#a970ff"],
  ];
  let y = oy + 24 * px + 84;
  for (const [k, v, color] of rows) {
    text(k, 60, y, 13, "#a29fd6");
    text(v, W - 60, y, 13, color, "right");
    ctx.fillStyle = "rgba(46,46,110,0.9)";
    for (let x = 60; x < W - 60; x += 12) ctx.fillRect(x, y + 12, 6, 2);
    y += 44;
  }
  text(stats.defeated ? t(lang, "receipt.defeated") : t(lang, "receipt.inProgress"), W / 2, H - 70, 12, stats.defeated ? "#9cff57" : "#2de2e6", "center");
  text("Powered by Sarvam AI", W / 2, H - 40, 10, "#a29fd6", "center");

  return new Promise((resolve) => c.toBlob((b) => resolve(b), "image/png"));
}

function Row({ k, v, color }: { k: string; v: string; color: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-arcade-line/40 py-1.5 last:border-0">
      <dt className="text-[13px] text-arcade-dim">{k}</dt>
      <dd className={`text-sm font-semibold tabular-nums ${color}`}>{v}</dd>
    </div>
  );
}

/** Exportable 8-bit workout summary card. */
export default function BattleReceipt({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const stats = receiptStats(state);
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const blob = await renderReceiptPng(stats, lang, state.boss.id);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `corequest-receipt-${stats.toDate}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 pr-9">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-neon-yellow">
          <IconReceipt /> {t(lang, "quest.receipt")}
        </h3>
        <span className="tag" data-tone={stats.defeated ? "lime" : "cyan"}>
          {stats.defeated ? t(lang, "receipt.defeated") : t(lang, "receipt.inProgress")}
        </span>
      </div>
      <p className="text-[13px] text-arcade-mute">
        {stats.bossName} · Lv {stats.bossLevel} · {stats.fromDate} → {stats.toDate}
      </p>
      <dl>
        <Row k={t(lang, "receipt.totalDmg")} v={stats.totalDamage.toLocaleString("en-IN")} color="text-neon-red" />
        <Row k={t(lang, "receipt.kg")} v={`${stats.kgLifted.toLocaleString("en-IN")} kg`} color="text-arcade-ink" />
        <Row k={t(lang, "receipt.burn")} v={stats.burnDamage.toLocaleString("en-IN")} color="text-neon-orange" />
        <Row k={t(lang, "receipt.crits")} v={String(stats.prCrits)} color="text-neon-yellow" />
        <Row k={t(lang, "receipt.sets")} v={String(stats.sets)} color="text-neon-lime" />
        <Row k={t(lang, "receipt.momentum")} v={`${stats.momentumScore}% · ${stats.momentumMultiplier.toFixed(2)}x`} color="text-neon-yellow" />
        <Row k={t(lang, "receipt.bossLeft")} v={`${stats.hpLeft} / ${stats.maxHp}`} color="text-neon-purple" />
      </dl>
      <button type="button" className="btn btn-primary btn-sm" onClick={download} disabled={busy}>
        <IconDownload className="h-3.5 w-3.5" /> {t(lang, "receipt.download")}
      </button>
    </div>
  );
}
