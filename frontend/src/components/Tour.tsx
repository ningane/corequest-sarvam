import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t, type StringKey } from "../i18n";
import type { LangCode } from "../state/types";
import { IconArrowRight, IconX } from "./icons";

interface Step {
  /** data-tour value of the element to spotlight; none = centered card. */
  target?: string;
  title: StringKey;
  body: StringKey;
}

const STEPS: Step[] = [
  { title: "tour.welcome.title", body: "tour.welcome.body" },
  { target: "boss", title: "tour.boss.title", body: "tour.boss.body" },
  { target: "momentum", title: "tour.momentum.title", body: "tour.momentum.body" },
  { target: "checkin", title: "tour.checkin.title", body: "tour.checkin.body" },
  { target: "quest", title: "tour.quest.title", body: "tour.quest.body" },
  { target: "composer", title: "tour.coach.title", body: "tour.coach.body" },
  { target: "top", title: "tour.top.title", body: "tour.top.body" },
];

type Box = { top: number; left: number; width: number; height: number };

const findTarget = (target: string) => document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
const nextFrame = (cb: () => void): (() => void) => {
  if (typeof window.requestAnimationFrame === "function") {
    const id = window.requestAnimationFrame(cb);
    return () => window.cancelAnimationFrame(id);
  }
  const id = window.setTimeout(cb, 16);
  return () => window.clearTimeout(id);
};

/** First-run guided tour: spotlights one part of the screen per step. */
export default function Tour({ lang, onClose }: { lang: LangCode; onClose: () => void }) {
  // Steps whose target is not on screen (e.g. no quest on a free day) are skipped.
  const [steps] = useState(() => STEPS.filter((s) => !s.target || findTarget(s.target)));
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const step = steps[Math.min(i, steps.length - 1)];
  const last = i >= steps.length - 1;

  // The app behind the tour is inert: no stray clicks, and Tab stays in the tour card.
  useEffect(() => {
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    return () => root?.removeAttribute("inert");
  }, []);

  // Scroll the target into view, then keep the spotlight on it while the page moves.
  useLayoutEffect(() => {
    const el = step.target ? findTarget(step.target) : null;
    if (!el) {
      setBox(null);
      return;
    }
    const first = el.getBoundingClientRect();
    if (first.top < 64 || first.bottom > window.innerHeight - 8) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView?.({ block: "center", behavior: reduce ? "auto" : "smooth" });
    }
    let cancel = () => {};
    const measure = () => {
      cancel();
      cancel = nextFrame(() => {
        const r = el.getBoundingClientRect();
        setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
      });
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => {
      cancel();
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [step]);

  // Card goes below the target, else above it, else pinned to the bottom edge.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const m = 12;
    const gap = 18;
    if (!box) {
      setCardPos({ top: Math.max(m, (vh - h) / 2), left: Math.max(m, (vw - w) / 2) });
      return;
    }
    let top: number;
    if (box.top + box.height + gap + h + m <= vh) top = box.top + box.height + gap;
    else if (box.top - gap - h >= m) top = box.top - gap - h;
    else top = Math.max(m, vh - h - m);
    const left = Math.max(m, Math.min(box.left + box.width / 2 - w / 2, vw - w - m));
    setCardPos({ top, left });
  }, [box, i, lang]);

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, [i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (last) onClose();
        else setI((x) => x + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setI((x) => Math.max(0, x - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, onClose]);

  const pad = 8;
  return createPortal(
    <div className="fixed inset-0 z-[90]">
      {box ? (
        <div
          className="tour-spot"
          style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 }}
          aria-hidden="true"
        />
      ) : (
        <div className="fixed inset-0 bg-[rgb(3_3_14/0.74)]" aria-hidden="true" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        lang={lang}
        className="tour-card card bg-arcade-panel p-5 shadow-2xl shadow-black/60"
        style={cardPos ?? { top: 0, left: 0, visibility: "hidden" }}
      >
        <div className="flex items-center gap-2">
          <span className="label">{t(lang, "tour.step", { i: i + 1, n: steps.length })}</span>
          <div className="ml-auto flex items-center gap-1" aria-hidden="true">
            {steps.map((s, k) => (
              <span key={s.title} className={`h-1.5 rounded-full transition-all ${k === i ? "w-4 bg-neon-cyan" : "w-1.5 bg-arcade-line"}`} />
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-icon -mr-2" onClick={onClose} aria-label={t(lang, "widget.close")}>
            <IconX />
          </button>
        </div>
        <h2 id={titleId} className="mt-3 text-lg font-semibold leading-snug text-arcade-ink">
          {t(lang, step.title)}
        </h2>
        <p id={bodyId} className="mt-1.5 text-[15px] leading-relaxed text-arcade-dim">
          {t(lang, step.body)}
        </p>
        <div className="mt-5 flex items-center gap-2">
          {i === 0 ? (
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t(lang, "tour.skip")}
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setI((x) => Math.max(0, x - 1))}>
              {t(lang, "tour.back")}
            </button>
          )}
          <button
            ref={primaryRef}
            type="button"
            className="btn btn-primary ml-auto"
            onClick={() => (last ? onClose() : setI((x) => x + 1))}
          >
            {i === 0 ? t(lang, "tour.start") : last ? t(lang, "tour.done") : t(lang, "tour.next")}
            {!last && <IconArrowRight />}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
