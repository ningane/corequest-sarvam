// Mayura card localization: translate today's Quest Cards once per exercise +
// language, persist in localStorage, and patch the cards. englishName stays
// canonical (Shorts URL + Ghost Rival key never change with the language).
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { ghostKey } from "./state/gameMath";
import { gameStore } from "./state/store";
import type { AppState, ExerciseQuest, IndicLang, LocalizedExerciseCopy } from "./state/types";

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Cache key: canonical name + a hash of the English copy (a new cue set gets a new translation). */
export function translationKey(q: ExerciseQuest): string {
  return `${ghostKey(q.englishName)}#${hash(`${q.name}|${q.starterAdvice}|${q.cues.setup}|${q.cues.move}|${q.cues.avoid}`)}`;
}

export function useCardTranslations(state: AppState, online: boolean): { translating: boolean; failed: boolean } {
  const lang = state.profile.language;
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(new Set<string>());
  const failedKeys = useRef(new Set<string>());
  const signature = state.session.todayExercises.map((q) => `${q.id}:${q.englishName}:${q.localized?.[lang as IndicLang] ? 1 : 0}`).join(",");

  // A new language or reconnecting gives failed cards another chance.
  useEffect(() => {
    failedKeys.current.clear();
    setFailed(false);
  }, [lang, online]);

  useEffect(() => {
    if (lang === "en-IN") return;
    const target = lang as IndicLang;
    const list = gameStore.getState().session.todayExercises;
    const fromCache: Array<{ key: string; questIds: string[]; copy: LocalizedExerciseCopy }> = [];
    const missing = new Map<string, { card: ExerciseQuest; ids: string[] }>();
    for (const q of list) {
      if (q.localized?.[target]) continue;
      const key = translationKey(q);
      const cached = gameStore.getCachedTranslation(target, key);
      if (cached) fromCache.push({ key, questIds: [q.id], copy: cached });
      else if (!inFlight.current.has(key) && !failedKeys.current.has(key)) {
        const entry = missing.get(key);
        if (entry) entry.ids.push(q.id);
        else missing.set(key, { card: q, ids: [q.id] });
      }
    }
    if (fromCache.length) gameStore.saveTranslations(target, fromCache);
    if (!missing.size) return;
    if (!online) {
      setFailed(true);
      return;
    }
    const batch = [...missing.entries()].slice(0, 8);
    batch.forEach(([key]) => inFlight.current.add(key));
    const telemetryBefore = gameStore.getState().ui.lastTelemetry;
    setPending((n) => n + 1);
    api
      .translateCards({
        targetLang: target,
        cards: batch.map(([key, { card }]) => ({
          key,
          displayName: card.name || card.englishName,
          starterAdvice: card.starterAdvice,
          cues: card.cues,
        })),
      })
      .then((res) => {
        const ids = new Map(batch.map(([key, v]) => [key, v.ids]));
        const entries = res.translations
          .filter((tr) => ids.has(tr.key))
          .map((tr) => ({ key: tr.key, questIds: ids.get(tr.key)!, copy: tr.copy }));
        if (entries.length) gameStore.saveTranslations(target, entries);
        // Show Mayura in the pill unless a newer AI turn already reported its own telemetry.
        if (res.telemetry?.modelsUsed?.length && gameStore.getState().ui.lastTelemetry === telemetryBefore) {
          gameStore.setTelemetry({ ...res.telemetry, source: "sarvam" });
        }
        res.failed.forEach((k) => failedKeys.current.add(k));
        if (res.failed.length) setFailed(true);
      })
      .catch(() => {
        batch.forEach(([key]) => failedKeys.current.add(key));
        setFailed(true);
      })
      .finally(() => {
        batch.forEach(([key]) => inFlight.current.delete(key));
        setPending((n) => n - 1);
      });
  }, [lang, online, signature]);

  return { translating: pending > 0, failed };
}
