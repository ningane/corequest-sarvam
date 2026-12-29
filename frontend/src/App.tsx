import { useCallback, useEffect, useState } from "react";
import ActiveQuestCard from "./components/ActiveQuestCard";
import AddCustomModal from "./components/AddCustomModal";
import BossArena from "./components/BossArena";
import CommandBar, { type BusyState, type Chip, type Notice } from "./components/CommandBar";
import ReadinessBar from "./components/ReadinessBar";
import SetupModal from "./components/SetupModal";
import TopBar, { type AiStatus } from "./components/TopBar";
import WidgetSlot from "./components/WidgetSlot";
import { t } from "./i18n";
import { parseLocalCommand } from "./state/localParser";
import { generateOfflinePlan } from "./state/planner";
import { gameStore, useGameState } from "./state/store";
import type { UserProfile } from "./state/types";

export default function App() {
  const state = useGameState();
  const lang = state.profile.language;
  const [setupOpen, setSetupOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy] = useState<BusyState>("idle");
  const status: AiStatus = "offline";

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // New calendar day while the tab stays open (or when the user comes back).
  useEffect(() => {
    const check = () => gameStore.checkRollover();
    const id = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const send = useCallback((text: string) => {
    const out = gameStore.applyResponse(parseLocalCommand(text, gameStore.getState()));
    if (out.openSetup) setSetupOpen(true);
  }, []);

  const onChip = (chip: Chip) => {
    if (chip === "logSet") gameStore.logActiveSet();
    else if (chip === "machineTaken") gameStore.machineTaken();
    else if (chip === "zeroEnergy") gameStore.zeroEnergy();
    else send("form tip");
  };

  const submitSetup = (profile: UserProfile) => {
    gameStore.completeSetup(profile, generateOfflinePlan(profile, gameStore.getState().session.date));
    setSetupOpen(false);
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col gap-1 p-2 pb-72 sm:p-3 sm:pb-72 lg:pb-3">
      <TopBar state={state} status={status} onOpenPlan={() => setSetupOpen(true)} onRetryStatus={() => undefined} />
      <main className="grid flex-1 gap-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-1">
          <BossArena state={state} />
          <ReadinessBar state={state} />
          <ActiveQuestCard state={state} translating={false} translationFailed={lang !== "en-IN"} onAddCustom={() => setCustomOpen(true)} />
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:sticky lg:top-2 lg:self-start">
          <WidgetSlot state={state} />
          <div className="fixed inset-x-0 bottom-0 z-40 border-t-4 border-arcade-line bg-arcade-bg/95 px-1 pb-1 lg:static lg:border-0 lg:bg-transparent lg:p-0">
            <CommandBar
              state={state}
              status={status}
              busy={busy}
              recordingSeconds={null}
              notice={notice}
              canUndo={gameStore.canUndo()}
              onSend={send}
              onChip={onChip}
              onPhoto={() => setNotice({ kind: "warn", text: t(lang, "status.needOnline") })}
              onMicToggle={() => setNotice({ kind: "warn", text: t(lang, "status.needOnline") })}
              onUndo={() => gameStore.undo()}
              onDismissNotice={() => setNotice(null)}
            />
          </div>
        </div>
      </main>

      {setupOpen && (
        <SetupModal
          profile={state.profile}
          busy={false}
          error={null}
          onSubmit={submitSetup}
          onClose={() => setSetupOpen(false)}
          onReset={() => {
            gameStore.resetDemo();
            setSetupOpen(false);
          }}
        />
      )}
      {customOpen && <AddCustomModal state={state} onClose={() => setCustomOpen(false)} />}
    </div>
  );
}
