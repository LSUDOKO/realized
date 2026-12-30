"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "./kit";
import { openRibbon } from "./ribbon";

/**
 * The moving light behind a black section. It draws only while it is on screen
 * and stands still when the visitor asked for less motion. The still picture in
 * `.ribbon` shows until the first frame, and stays without WebGL.
 */
export function RibbonLight({
  seed,
  lift,
  className,
}: {
  seed: number;
  lift?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ribbon = openRibbon(surface, { seed, lift });
    if (!ribbon) return;
    let request = 0;
    let seconds = 0;
    let last = 0;
    const draw = (stamp: number) => {
      seconds += Math.min(0.05, last ? (stamp - last) / 1000 : 0);
      last = stamp;
      ribbon.draw(seconds);
      request = requestAnimationFrame(draw);
    };
    const fit = new ResizeObserver(() => {
      // Soft light needs few pixels: this keeps a phone cool.
      const scale = Math.min(1, 1100 / surface.clientWidth);
      surface.width = Math.round(surface.clientWidth * scale);
      surface.height = Math.round(surface.clientHeight * scale);
      ribbon.draw(seconds);
      setLive(true);
    });
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      last = 0;
      if (entry?.isIntersecting) request = requestAnimationFrame(draw);
    });
    fit.observe(surface);
    seen.observe(surface);
    return () => {
      cancelAnimationFrame(request);
      fit.disconnect();
      seen.disconnect();
    };
  }, [seed, lift]);

  return (
    <div
      aria-hidden="true"
      className={cx("ribbon pointer-events-none absolute", className)}
    >
      <canvas
        ref={canvas}
        className={cx(
          "h-full w-full transition-opacity duration-700",
          live ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
