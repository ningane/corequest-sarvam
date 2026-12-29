import { useEffect, useId, useRef, useState } from "react";
import { t } from "../i18n";
import { gameStore } from "../state/store";
import type { AppState, Persona } from "../state/types";
import { IconCalendar, IconCheck, IconFastForward, IconHelp, IconReset, IconSettings } from "./icons";
import Tip from "./Tip";

const PERSONAS: Persona[] = ["gen_z", "anime_sensei", "science_bro"];

interface Props {
  state: AppState;
  onOpenPlan: () => void;
  onReplayTour: () => void;
}

/** Everything that is not needed mid-workout: coach style, voice, demo tools. */
export default function SettingsMenu({ state, onOpenPlan, onReplayTour }: Props) {
  const lang = state.profile.language;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const voice = state.profile.audioEnabled;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={ref} className="relative">
      <Tip content={t(lang, "top.settings")} describe={false}>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={t(lang, "top.settings")}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((o) => !o)}
        >
          <IconSettings />
        </button>
      </Tip>

      {open && (
        <div
          role="dialog"
          aria-labelledby={titleId}
          className="card absolute right-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-1.5rem))] bg-arcade-panel p-2 shadow-2xl shadow-black/60"
          lang={lang}
        >
          <h2 id={titleId} className="sr-only">
            {t(lang, "top.settings")}
          </h2>

          <p className="label px-2 pb-1 pt-2">{t(lang, "settings.coachStyle")}</p>
          <div role="group" aria-label={t(lang, "settings.coachStyle")}>
            {PERSONAS.map((p) => {
              const on = state.profile.persona === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => gameStore.setPersona(p)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition ${on ? "text-arcade-ink" : "text-arcade-dim hover:bg-white/5 hover:text-arcade-ink"}`}
                >
                  <span className={`flex h-4 w-4 items-center justify-center ${on ? "text-neon-cyan" : "text-transparent"}`}>
                    <IconCheck className="h-4 w-4" />
                  </span>
                  {t(lang, `persona.${p}`)}
                </button>
              );
            })}
          </div>

          <div className="divider my-2" />

          <button
            type="button"
            role="switch"
            aria-checked={voice}
            onClick={() => gameStore.toggleAudio()}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/5"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-arcade-ink">{t(lang, "settings.voice")}</span>
              <span className="block text-xs text-arcade-mute">{t(lang, "settings.voiceHint")}</span>
            </span>
            <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${voice ? "bg-neon-cyan" : "bg-arcade-line"}`} aria-hidden="true">
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-arcade-ink transition-all ${voice ? "left-[18px]" : "left-0.5"}`} />
            </span>
          </button>

          <div className="divider my-2" />

          <button type="button" onClick={run(onOpenPlan)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-arcade-dim hover:bg-white/5 hover:text-arcade-ink">
            <IconCalendar /> {t(lang, "settings.plan")}
          </button>
          <button type="button" onClick={run(onReplayTour)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-arcade-dim hover:bg-white/5 hover:text-arcade-ink">
            <IconHelp /> {t(lang, "settings.replayTour")}
          </button>

          <p className="label px-2 pb-1 pt-3">{t(lang, "settings.demo")}</p>
          <button
            type="button"
            onClick={run(() => gameStore.simulateMissDays(2))}
            className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-white/5"
          >
            <IconFastForward className="mt-0.5 h-4 w-4 text-neon-orange" />
            <span>
              <span className="block text-sm text-arcade-ink">{t(lang, "settings.simMiss")}</span>
              <span className="block text-xs text-arcade-mute">{t(lang, "settings.simMissHint")}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={run(() => gameStore.resetDemo())}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-arcade-dim hover:bg-white/5 hover:text-neon-red"
          >
            <IconReset /> {t(lang, "setup.reset")}
          </button>
        </div>
      )}
    </div>
  );
}
