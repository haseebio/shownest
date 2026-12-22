"use client";

/**
 * Shared motion primitives (Motion library, motion/react).
 * Patterns follow the 10 UI/UX tips Haseeb picked:
 *  1 pulse-to-confirm success, 3 icon crossfade (scale+blur),
 *  5 masked reveals, 7 frequent actions stay near-instant.
 * Reduced motion is honoured globally via MotionConfig in Providers
 * plus the CSS media query in globals.css.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useReducedMotion,
} from "motion/react";

/** Shared strong ease-out (matches the CSS/Tailwind token). */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/**
 * Exits are shorter than entrances and ease in — leaving should feel
 * quicker than arriving. Panels/toasts/backdrops share this.
 */
export const EXIT_TRANSITION = {
  duration: 0.16,
  ease: [0.4, 0, 1, 1] as const,
};

/** Snappy spring for panels expanding from their trigger (tip 2). */
export const panelSpring = {
  type: "spring" as const,
  stiffness: 420,
  damping: 34,
  mass: 0.9,
};

/** Gentle spring for cards/messages entering. */
export const enterSpring = {
  type: "spring" as const,
  stiffness: 380,
  damping: 32,
};

/**
 * Tip 1 — confirm success with a drawn check + one pulse ring,
 * never just the word "Saved".
 */
export function SuccessPulse({ size = 22 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <span className="absolute inset-0 rounded-full bg-accent/50 animate-pulse-ring motion-reduce:animate-none" />
      <span className="relative inline-flex h-full w-full items-center justify-center rounded-full bg-accent text-white">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[62%] w-[62%]"
        >
          <path className="check-path" d="M4.5 12.5 L9.5 17.5 L19.5 6.5" />
        </svg>
      </span>
    </span>
  );
}

/**
 * Tip 3 — crossfade icons with scale + blur instead of hard-swapping.
 * Pass a stable `iconKey` for the current icon; children is the icon.
 */
export function IconSwap({
  iconKey,
  children,
  className = "inline-flex h-5 w-5 items-center justify-center",
}: {
  iconKey: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`relative ${className}`} aria-hidden="true">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={iconKey}
          initial={{ opacity: 0, scale: 0.6, filter: "blur(4px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, scale: 0.6, filter: "blur(4px)" }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          className="inline-flex items-center justify-center"
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * Tip 5 — reveal with a mask (clip) + slight rise, not a plain fade.
 * Used for hero blocks and cards entering the viewport; runs once.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18, clipPath: "inset(0 0 12% 0)" }}
      whileInView={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.55, delay, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Count-up for stat numbers: animates to the value on mount (and
 * glides from the previous value when it changes live), so the eye
 * lands on the final figure. Tabular numbers + a reserved width in
 * `ch` keep layout still while digits grow. Screen readers get the
 * final value only; reduced motion shows it instantly.
 */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(reduced ? value : 0);
  const previous = useRef(reduced ? value : 0);
  const first = useRef(true);

  useEffect(() => {
    if (reduced) {
      previous.current = value;
      setDisplay(value);
      return;
    }
    const from = previous.current;
    const controls = animate(from, value, {
      // Mount gets the full count; live updates stay near-instant.
      duration: first.current ? 0.65 : 0.3,
      ease: EASE_OUT,
      onUpdate: (latest) => setDisplay(latest),
    });
    first.current = false;
    previous.current = value;
    return () => controls.stop();
  }, [value, reduced]);

  const finalText = format(value);
  return (
    <>
      <span
        aria-hidden="true"
        className="inline-block tabular-nums"
        style={{ minWidth: `${finalText.length}ch` }}
      >
        {format(display)}
      </span>
      <span className="sr-only">{finalText}</span>
    </>
  );
}
