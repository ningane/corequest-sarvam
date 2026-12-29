import { LANG_LABELS, t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState, LangCode } from "../state/types";
import { IconCalendar, IconHelp } from "./icons";
import SettingsMenu from "./SettingsMenu";
import Tip from "./Tip";

export type AiStatus = "checking" | "online" | "nokey" | "offline";

const LANGS: LangCode[] = ["en-IN", "hi-IN", "te-IN"];
const LANG_NAMES: Record<LangCode, string> = { "en-IN": "English", "hi-IN": "हिंदी", "te-IN": "తెలుగు" };

interface Props {
  state: AppState;
  status: AiStatus;
  onOpenPlan: () => void;
  onOpenTour: () => void;
  onRetryStatus: () => void;
}

export default function TopBar({ state, status, onOpenPlan, onOpenTour, onRetryStatus }: Props) {
  const lang = state.profile.language;

  const dot =
    status === "online" ? "bg-neon-lime" : status === "checking" ? "bg-neon-yellow pulse-soft" : status === "nokey" ? "bg-neon-orange" : "bg-neon-red";
  const statusText =
    status === "online"
      ? t(lang, "status.online")
      : status === "checking"
        ? t(lang, "status.checking")
        : status === "nokey"
          ? t(lang, "status.nokey")
          : t(lang, "status.offline");
  const shortText = status === "online" || status === "checking" ? statusText : t(lang, "status.short.local");
  const statusTip = status === "online" ? t(lang, "status.onlineHint") : status === "checking" ? statusText : `${statusText}. ${t(lang, "status.retryHint")}`;

  return (
    <header className="sticky top-0 z-30 border-b border-arcade-line/40 bg-arcade-bg/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1.5 px-3 sm:gap-2 sm:px-5">
        <span className="font-pixel text-[11px] text-neon-cyan sm:text-[13px]" style={{ textShadow: "2px 2px 0 #ff3d81" }}>
          COREQUEST
        </span>
        <Tip content={statusTip} describe={false} side="bottom">
          <button
            type="button"
            onClick={onRetryStatus}
            aria-label={statusText}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-arcade-dim transition hover:bg-white/5 hover:text-arcade-ink"
          >
            <span className={`h-2 w-2 rounded-full ${dot}`} />
            <span className="hidden md:inline">{shortText}</span>
          </button>
        </Tip>

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5" data-tour="top">
          <div className="seg seg-sm" role="group" aria-label={t(lang, "top.language")}>
            {LANGS.map((l) => (
              <Tip key={l} content={LANG_NAMES[l]} describe={false} side="bottom">
                <button type="button" aria-pressed={lang === l} onClick={() => gameStore.setLanguage(l)} lang={l}>
                  {LANG_LABELS[l]}
                </button>
              </Tip>
            ))}
          </div>

          <Tip content={t(lang, "tip.plan")} describe={false} side="bottom" className="hidden sm:inline-flex">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenPlan} aria-label={t(lang, "top.plan")}>
              <IconCalendar />
              <span>{t(lang, "top.plan")}</span>
            </button>
          </Tip>

          <Tip content={t(lang, "top.help")} describe={false} side="bottom">
            <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onOpenTour} aria-label={t(lang, "top.help")}>
              <IconHelp />
            </button>
          </Tip>

          <SettingsMenu state={state} onOpenPlan={onOpenPlan} onReplayTour={onOpenTour} />
        </div>
      </div>
    </header>
  );
}
