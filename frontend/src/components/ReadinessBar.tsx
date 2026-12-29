import { useState } from "react";
import { soreLabel, t } from "../i18n";
import { localResponse } from "../state/engine";
import { gameStore } from "../state/store";
import type { AppState, Readiness } from "../state/types";
import { SORE_TAGS } from "../state/vocab";

const LEVELS: Array<{ id: Readiness; tone: string }> = [
  { id: "cooked", tone: "red" },
  { id: "mid", tone: "yellow" },
  { id: "locked_in", tone: "lime" },
];

export default function ReadinessBar({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const { readiness, soreMuscles, checkedIn } = state.session;
  const [tagsOpen, setTagsOpen] = useState(false);

  const apply = (r: Readiness, sore: string[]) =>
    gameStore.applyResponse(localResponse([{ type: "SET_SORENESS", readiness: r, soreMuscles: sore }]));

  const toggleSore = (id: string) => {
    const next = soreMuscles.includes(id) ? soreMuscles.filter((s) => s !== id) : [...soreMuscles, id].slice(0, 5);
    apply(readiness, next);
  };

  const reduced = readiness === "cooked" || soreMuscles.length > 0;

  return (
    <section className="pixel-box px-3 py-2" data-edge={checkedIn ? "lime" : "yellow"} aria-label={t(lang, "ready.title")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`font-pixel text-[10px] ${checkedIn ? "text-neon-lime" : "text-neon-yellow blink"}`}>{t(lang, "ready.title")}:</span>
        <div className="flex" role="radiogroup" aria-label={t(lang, "ready.title")}>
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={checkedIn && readiness === l.id}
              aria-pressed={checkedIn && readiness === l.id}
              className="pixel-btn"
              data-tone={l.tone}
              onClick={() => apply(l.id, soreMuscles)}
            >
              {t(lang, `ready.${l.id}`)}
            </button>
          ))}
        </div>
        <span className="ml-1 font-pixel text-[10px] text-arcade-dim">{t(lang, "ready.sore")}</span>
        {soreMuscles.map((s) => (
          <button key={s} type="button" className="chip text-neon-orange hover:text-neon-red" onClick={() => toggleSore(s)} title="✕">
            {soreLabel(lang, s)} ✕
          </button>
        ))}
        <button type="button" className="pixel-btn" aria-expanded={tagsOpen} onClick={() => setTagsOpen((o) => !o)}>
          {t(lang, "ready.addTag")}
        </button>
        {reduced && <span className="text-[11px] text-neon-lime">{t(lang, "ready.loadNote")}</span>}
      </div>
      {tagsOpen && (
        <div className="mt-2 flex flex-wrap gap-1">
          {SORE_TAGS.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="pixel-btn"
              data-tone="red"
              aria-pressed={soreMuscles.includes(tag.id)}
              onClick={() => toggleSore(tag.id)}
            >
              {soreLabel(lang, tag.id)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
