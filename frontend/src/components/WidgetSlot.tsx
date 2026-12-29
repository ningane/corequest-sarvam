import { useEffect, useRef, type ReactNode } from "react";
import { t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState } from "../state/types";
import { IconX } from "./icons";
import AuraTimer from "./widgets/AuraTimer";
import BattleReceipt from "./widgets/BattleReceipt";
import PlateMath from "./widgets/PlateMath";
import ScheduleEditor from "./widgets/ScheduleEditor";
import TimedHold from "./widgets/TimedHold";

/** Generative UI slot: renders only the tool the AI (or a tap) asked for, nothing otherwise. */
export default function WidgetSlot({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const w = state.ui.activeWidget;
  const ref = useRef<HTMLElement>(null);
  const key = w ? `${w.type}:${JSON.stringify(w.data)}` : "";

  // Phones: bring a freshly spawned tool into view (the rest timer stays put; the quest card mirrors it).
  useEffect(() => {
    if (!w || w.type === "AURA_TIMER" || window.innerWidth >= 1024) return;
    ref.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [key]); // re-run only when a different tool (or payload) appears

  let body: ReactNode = null;
  switch (w?.type) {
    case "AURA_TIMER":
      body = <AuraTimer state={state} />;
      break;
    case "PLATE_MATH":
      body = <PlateMath key={JSON.stringify(w.data)} state={state} data={w.data} />;
      break;
    case "TIMED_HOLD":
      body = <TimedHold key={JSON.stringify(w.data)} state={state} data={w.data} />;
      break;
    case "SCHEDULE_EDITOR":
      body = <ScheduleEditor state={state} />;
      break;
    case "BATTLE_RECEIPT":
      body = <BattleReceipt state={state} />;
      break;
    default:
      body = null;
  }
  if (!body) return null;

  return (
    <section ref={ref} className="card scroll-mb-4 p-4 sm:p-5" aria-label={t(lang, "widget.region")}>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-icon absolute right-2.5 top-2.5"
        onClick={() => gameStore.setWidget(null)}
        aria-label={t(lang, "widget.close")}
      >
        <IconX />
      </button>
      {body}
    </section>
  );
}
