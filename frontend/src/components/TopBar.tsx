import { LANG_LABELS, t } from "../i18n";
import { localResponse } from "../state/engine";
import { msg } from "../state/messages";
import { gameStore } from "../state/store";
import type { AppState, LangCode, Persona } from "../state/types";

export type AiStatus = "checking" | "online" | "nokey" | "offline";

const LANGS: LangCode[] = ["en-IN", "hi-IN", "te-IN"];
const PERSONAS: Persona[] = ["gen_z", "anime_sensei", "science_bro"];

interface Props {
  state: AppState;
  status: AiStatus;
  onOpenPlan: () => void;
  onRetryStatus: () => void;
}

export default function TopBar({ state, status, onOpenPlan, onRetryStatus }: Props) {
  const lang = state.profile.language;
  const mode = state.session.locationMode;
  const persona = state.profile.persona;
  const nextPersona = PERSONAS[(PERSONAS.indexOf(persona) + 1) % PERSONAS.length];

  const setMode = (m: "gym" | "room") => {
    if (m === mode) return;
    gameStore.applyResponse(localResponse([{ type: "TOGGLE_LOCATION_MODE", mode: m }], { coachReply: msg(m === "room" ? "coach.room" : "coach.gym") }));
  };

  const statusColor =
    status === "online" ? "bg-neon-lime" : status === "checking" ? "bg-neon-yellow blink" : status === "nokey" ? "bg-neon-orange" : "bg-neon-red";
  const statusText =
    status === "online" ? t(lang, "status.online") : status === "checking" ? t(lang, "status.checking") : status === "nokey" ? t(lang, "status.nokey") : t(lang, "status.offline");

  return (
    <header className="pixel-box flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2" data-edge="cyan">
      <div className="mr-auto flex min-w-0 items-center gap-3">
        <span className="font-pixel text-sm text-neon-cyan sm:text-base" style={{ textShadow: "3px 3px 0 #ff3d81" }}>
          COREQUEST
        </span>
        <button
          type="button"
          onClick={onRetryStatus}
          className="flex min-w-0 items-center gap-1.5 text-left text-[11px] text-arcade-dim hover:text-arcade-ink"
          title={statusText}
          aria-label={statusText}
        >
          <span className={`inline-block h-2.5 w-2.5 shrink-0 ${statusColor}`} />
          <span className="hidden max-w-[22ch] truncate md:inline">{statusText}</span>
        </button>
      </div>

      <div className="flex items-center" role="group" aria-label="Gym or room mode">
        <button type="button" className="pixel-btn" data-tone="cyan" aria-pressed={mode === "gym"} onClick={() => setMode("gym")}>
          {t(lang, "top.gym")}
        </button>
        <button type="button" className="pixel-btn" data-tone="cyan" aria-pressed={mode === "room"} onClick={() => setMode("room")}>
          {t(lang, "top.room")}
        </button>
      </div>

      <div className="flex items-center" role="group" aria-label={t(lang, "top.language")}>
        {LANGS.map((l) => (
          <button
            key={l}
            type="button"
            className="pixel-btn"
            data-tone="pink"
            aria-pressed={lang === l}
            onClick={() => gameStore.setLanguage(l)}
            lang={l}
          >
            {LANG_LABELS[l]}
          </button>
        ))}
      </div>

      <button
        type="button"
        className="pixel-btn"
        data-tone="purple"
        onClick={() => gameStore.setPersona(nextPersona)}
        title={`${t(lang, "top.coach")}: ${t(lang, `persona.${nextPersona}`)}`}
      >
        {t(lang, `persona.${persona}`)} ▸
      </button>

      <button
        type="button"
        className="pixel-btn"
        data-tone="yellow"
        aria-pressed={state.profile.audioEnabled}
        onClick={() => gameStore.toggleAudio()}
      >
        {state.profile.audioEnabled ? t(lang, "top.voiceOn") : t(lang, "top.voiceOff")}
      </button>

      <button type="button" className="pixel-btn" data-tone="lime" onClick={onOpenPlan}>
        {t(lang, "top.plan")}
      </button>
    </header>
  );
}
