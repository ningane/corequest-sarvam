import { useState } from "react";
import { soreLabel, t } from "../i18n";
import { localResponse } from "../state/engine";
import { gameStore } from "../state/store";
import type { AppState, Readiness } from "../state/types";
import { SORE_TAGS } from "../state/vocab";
import { IconPlus, IconX } from "./icons";
import Tip from "./Tip";

const LEVELS: Array<{ id: Readiness; tone: string }> = [
  { id: "cooked", tone: "red" },
  { id: "mid", tone: "yellow" },
  { id: "locked_in", tone: "lime" },
];

/** 2-second check-in: readiness + optional sore spots (lowers loads, joint-friendly swaps). */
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
    <div data-tour="checkin">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Tip content={t(lang, "tip.checkin")} tapToggle>
          <button type="button" className="tip-label inline-flex items-center gap-2 text-sm font-medium text-arcade-dim">
            {!checkedIn && <span className="h-2 w-2 rounded-full bg-neon-yellow" aria-hidden="true" />}
            {t(lang, "ready.title")}
          </button>
        </Tip>
        <div className="seg" role="group" aria-label={t(lang, "ready.title")}>
          {LEVELS.map((l) => (
            <button key={l.id} type="button" data-tone={l.tone} aria-pressed={checkedIn && readiness === l.id} onClick={() => apply(l.id, soreMuscles)}>
              {t(lang, `ready.${l.id}`)}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={tagsOpen} onClick={() => setTagsOpen((o) => !o)}>
          <IconPlus /> {t(lang, "ready.addTag")}
        </button>
        {soreMuscles.map((s) => (
          <button key={s} type="button" className="tag hover:brightness-125" data-tone="orange" onClick={() => toggleSore(s)} aria-label={`${soreLabel(lang, s)} ✕`}>
            {soreLabel(lang, s)}
            <IconX className="h-3 w-3" />
          </button>
        ))}
      </div>
      {reduced && <p className="mt-2 text-xs text-neon-lime">{t(lang, "ready.loadNote")}</p>}
      {tagsOpen && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SORE_TAGS.map((tag) => (
            <button key={tag.id} type="button" className="choice" aria-pressed={soreMuscles.includes(tag.id)} onClick={() => toggleSore(tag.id)}>
              {soreLabel(lang, tag.id)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
