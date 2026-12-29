"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "./kit";

/**
 * Three glass tiles in a beam of light: a chart, a virtual card, a receipt.
 * The same order a profit goes through. Drawn live with three.js, moved by
 * GSAP. Without WebGL, or with reduced motion, the picture behind it stays.
 */
export function HeroScene({ still }: { still: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: (() => void) | null = null;
    let gone = false;
    void import("./hero-engine")
      .then(({ startHero }) => {
        if (gone) return;
        stop = startHero(element, () => {
          setReady(false);
          stop?.();
          stop = null;
        });
        if (stop) setReady(true);
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
      setReady(false);
    };
  }, []);

  return (
    <div aria-hidden="true" className="scene absolute inset-0">
      <div
        className={cx(
          "absolute inset-0 transition-opacity duration-500",
          ready && "opacity-0",
        )}
      >
        {still}
      </div>
      <div
        ref={box}
        className={cx(
          "absolute inset-0 transition-opacity duration-1000",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
