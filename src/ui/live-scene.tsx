"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { Art, type ArtName } from "./art";
import { cx } from "./kit";
import type { Act } from "./scene";

/**
 * A live 3D scene that only runs while it is on screen. Without WebGL, or when
 * the visitor asked for less motion, a still render stands in for it.
 */
export function LiveScene({
  act,
  still,
  progress,
  className,
}: {
  act: Act;
  still: ArtName;
  progress: RefObject<number>;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "live" | "still">("waiting");

  useEffect(() => {
    const element = box.current;
    const surface = canvas.current;
    if (!element || !surface) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setState("still");
      return;
    }
    let stop = () => {};
    let gone = false;
    void Promise.all([
      import("./scene"),
      document.fonts.load('600 20px "Instrument Sans"'),
      document.fonts.load('500 20px "JetBrains Mono"'),
    ])
      .then(([{ openScene }]) => {
        if (gone) return;
        const scene = openScene(surface, act);
        const goal = { x: 0, y: 0 };
        const now = { x: 0, y: 0 };
        let shown = progress.current;
        let seconds = 0;
        let last = 0;
        let request = 0;
        const draw = (stamp: number) => {
          // A long pause (another tab, scrolled away) does not skip the scene.
          const step = Math.min(0.05, last ? (stamp - last) / 1000 : 0);
          last = stamp;
          seconds += step;
          const ease = 1 - Math.exp(-step * 7);
          now.x += (goal.x - now.x) * ease;
          now.y += (goal.y - now.y) * ease;
          shown += (progress.current - shown) * ease;
          scene.frame(seconds, shown, now);
          request = requestAnimationFrame(draw);
        };
        const fit = new ResizeObserver(() => {
          const { clientWidth, clientHeight } = element;
          if (!clientWidth || !clientHeight) return;
          scene.resize(
            clientWidth,
            clientHeight,
            Math.min(devicePixelRatio, clientWidth < 600 ? 2 : 1.6),
          );
        });
        const seen = new IntersectionObserver(([entry]) => {
          cancelAnimationFrame(request);
          last = 0;
          if (entry?.isIntersecting) request = requestAnimationFrame(draw);
        });
        const point = (event: PointerEvent) => {
          if (event.pointerType !== "mouse") return;
          goal.x = (event.clientX / innerWidth) * 2 - 1;
          goal.y = (event.clientY / innerHeight) * 2 - 1;
        };
        fit.observe(element);
        seen.observe(element);
        addEventListener("pointermove", point, { passive: true });
        setState("live");
        stop = () => {
          cancelAnimationFrame(request);
          fit.disconnect();
          seen.disconnect();
          removeEventListener("pointermove", point);
          scene.dispose();
        };
      })
      .catch(() => {
        if (!gone) setState("still");
      });
    return () => {
      gone = true;
      stop();
    };
  }, [act, progress]);

  return (
    <div ref={box} aria-hidden="true" className={cx("relative", className)}>
      <canvas
        ref={canvas}
        className={cx(
          "absolute inset-0 h-full w-full transition-opacity duration-500",
          state === "live" ? "opacity-100" : "opacity-0",
        )}
      />
      {state === "still" ? (
        <Art
          name={still}
          eager
          className="absolute inset-0 m-auto max-h-[80%] w-[70%] object-contain"
        />
      ) : null}
    </div>
  );
}
