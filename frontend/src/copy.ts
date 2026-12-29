// Display helpers for quest cards (localized copy + target text).
import { t } from "./i18n";
import { formatKg } from "./state/gameMath";
import type { ExerciseQuest, LangCode, LocalizedExerciseCopy } from "./state/types";

export function cardCopy(q: ExerciseQuest, lang: LangCode): LocalizedExerciseCopy & { localized: boolean } {
  if (lang !== "en-IN") {
    const loc = q.localized?.[lang];
    if (loc) return { ...loc, localized: true };
  }
  return { displayName: q.name || q.englishName, starterAdvice: q.starterAdvice, cues: q.cues, localized: lang === "en-IN" };
}

export function targetText(q: ExerciseQuest, lang: LangCode): string {
  if (q.metric === "seconds") return `${q.targetSets} × ${q.targetValue}${t(lang, "unit.seconds")}`;
  if (q.metric === "minutes") return `${q.targetSets > 1 ? `${q.targetSets} × ` : ""}${formatKg(q.targetValue)} ${t(lang, "unit.minutes")}`;
  const kg = q.targetWeightKg ? ` @ ${formatKg(q.targetWeightKg)} kg${q.perHand ? t(lang, "quest.perHand") : ""}` : "";
  return `${q.targetSets} × ${q.targetValue} ${t(lang, "unit.reps")}${kg}`;
}
