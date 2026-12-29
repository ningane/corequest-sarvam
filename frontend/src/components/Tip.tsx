import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type TriggerProps = { "aria-describedby"?: string; onClick?: (e: MouseEvent<HTMLElement>) => void };

interface Props {
  content: ReactNode;
  children: ReactElement<TriggerProps>;
  /** Link the tooltip to its trigger for screen readers. Off when the trigger's own label already says it. */
  describe?: boolean;
  /** Tapping the trigger toggles the tooltip (info labels on touch screens). */
  tapToggle?: boolean;
  side?: "top" | "bottom";
  /** Wrapper classes; sets its display (default inline-flex), e.g. "hidden sm:inline-flex". */
  className?: string;
}

const HOVER_DELAY_MS = 220;

function isKeyboardFocus(el: EventTarget | null): boolean {
  try {
    return el instanceof Element && el.matches(":focus-visible");
  } catch {
    return false;
  }
}

/**
 * Hover (mouse), keyboard-focus or tap (when `tapToggle`) tooltip. Rendered in a portal with
 * fixed positioning, so it is never clipped by a card and always stays on screen.
 */
export default function Tip({ content, children, describe = true, tapToggle = false, side = "top", className = "inline-flex" }: Props) {
  const id = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const trigger = wrapRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;
    const r = trigger.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const m = 8;
    const gap = 8;
    let top = side === "top" ? r.top - h - gap : r.bottom + gap;
    if (side === "top" && top < m) top = r.bottom + gap;
    else if (side === "bottom" && top + h > vh - m) top = r.top - h - gap;
    const left = Math.max(m, Math.min(r.left + r.width / 2 - w / 2, vw - w - m));
    const next = { top: Math.max(m, top), left };
    setPos((p) => (p && p.top === next.top && p.left === next.left ? p : next));
  }, [open, side, content]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) hide();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, hide]);

  let trigger: ReactNode = children;
  if (isValidElement(children)) {
    const own = children.props.onClick;
    trigger = cloneElement(children, {
      "aria-describedby": describe && open ? id : undefined,
      ...(tapToggle
        ? {
            onClick: (e: MouseEvent<HTMLElement>) => {
              own?.(e);
              setOpen((o) => !o);
            },
          }
        : {}),
    });
  }

  return (
    <span
      ref={wrapRef}
      className={`max-w-full [&>:disabled]:pointer-events-none ${className}`}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        clearTimer();
        timer.current = window.setTimeout(() => setOpen(true), HOVER_DELAY_MS);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") hide();
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") hide();
      }}
      onFocus={(e) => {
        if (isKeyboardFocus(e.target)) setOpen(true);
      }}
      onBlur={hide}
    >
      {trigger}
      {open &&
        createPortal(
          <div ref={tipRef} id={id} role="tooltip" className="tip" style={pos ?? { top: 0, left: 0, visibility: "hidden" }}>
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}
