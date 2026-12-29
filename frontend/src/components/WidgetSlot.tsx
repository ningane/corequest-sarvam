import type { ReactNode } from "react";
import { t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState } from "../state/types";
import AuraTimer from "./widgets/AuraTimer";
import BattleReceipt from "./widgets/BattleReceipt";
import PlateMath from "./widgets/PlateMath";
import ScheduleEditor from "./widgets/ScheduleEditor";
import TimedHold from "./widgets/TimedHold";

/** Generative UI slot: renders only the tool the AI (or a tap) asked for. */
export default function WidgetSlot({ state }: { state: AppState }) {
  const lang = state.profile.language;
  const w = state.ui.activeWidget;
  const edge = !w ? undefined : w.type === "PLATE_MATH" ? "yellow" : w.type === "TIMED_HOLD" ? "lime" : w.type === "SCHEDULE_EDITOR" ? "purple" : w.type === "BATTLE_RECEIPT" ? "yellow" : "cyan";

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

  return (
    <section className="pixel-box relative min-h-[120px] p-3" data-edge={edge} aria-label="Widget slot" aria-live="polite">
      {body ? (
        <>
          <button
            type="button"
            className="absolute right-2 top-2 font-pixel text-[10px] text-arcade-dim hover:text-neon-red"
            onClick={() => gameStore.setWidget(null)}
            aria-label={t(lang, "widget.close")}
            title={t(lang, "widget.close")}
          >
            ✕
          </button>
          <div className="pr-6">{body}</div>
        </>
      ) : (
        <div className="flex h-full min-h-[96px] items-center justify-center border-2 border-dashed border-arcade-line p-3 text-center text-[12px] text-arcade-dim">
          {t(lang, "widget.empty")}
        </div>
      )}
    </section>
  );
}
