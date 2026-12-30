"use client";

import { useEffect, useRef, useState } from "react";
import type { ArtName } from "./art";
import { cx } from "./kit";
import { LiveScene } from "./live-scene";

export type Step = {
  title: string;
  state: string;
  says: string;
  art: ArtName;
};

/** On a wide screen the section is tall and scrolling turns the ring. */
const WIDE = "(min-width: 64rem) and (prefers-reduced-motion: no-preference)";

export function Story({ steps, title }: { steps: Step[]; title: string }) {
  const [current, setCurrent] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const progress = useRef(0);

  useEffect(() => {
    const wide = matchMedia(WIDE);
    const read = () => {
      const element = root.current;
      if (!element || !wide.matches) return;
      const room = element.offsetHeight - innerHeight;
      const passed = -element.getBoundingClientRect().top / room;
      const at = Math.min(1, Math.max(0, passed)) * (steps.length - 1);
      const near = Math.round(at);
      // Each object rests in front before the ring moves on.
      const rest = at - near;
      progress.current =
        near + (Math.sign(rest) * (Math.abs(rest) * 2) ** 3) / 2;
      setCurrent(near);
    };
    read();
    addEventListener("scroll", read, { passive: true });
    wide.addEventListener("change", read);
    return () => {
      removeEventListener("scroll", read);
      wide.removeEventListener("change", read);
    };
  }, [steps.length]);

  function choose(index: number) {
    const element = root.current;
    if (element && matchMedia(WIDE).matches) {
      const room = element.offsetHeight - innerHeight;
      scrollTo({
        top:
          element.getBoundingClientRect().top +
          scrollY +
          (room * index) / (steps.length - 1),
        behavior: "smooth",
      });
      return;
    }
    progress.current = index;
    setCurrent(index);
  }

  return (
    <div ref={root} className="story day bleed">
      <div className="story-stage">
        <div className="mx-auto grid w-full max-w-7xl items-center gap-x-10 gap-y-4 px-4 sm:px-6 lg:grid-cols-[.92fr_1.08fr]">
          <div>
            <h2 id="counted" className="display text-4xl sm:text-6xl">
              {title}
            </h2>
            <ol className="mt-8">
              {steps.map((step, index) => (
                <li
                  key={step.title}
                  className="border-t border-line first:border-0"
                >
                  <h3>
                    <button
                      type="button"
                      aria-expanded={index === current}
                      aria-controls={`step-${index}`}
                      aria-disabled={index === current}
                      className="flex w-full items-center gap-4 py-3.5 text-left text-xl font-semibold tracking-tight cursor-pointer hover:text-accent aria-disabled:cursor-default aria-disabled:text-accent sm:text-2xl"
                      onClick={() => choose(index)}
                    >
                      <span
                        aria-hidden="true"
                        className={cx("step-bar", index === current && "on")}
                      />
                      {step.title}
                    </button>
                  </h3>
                  <div
                    id={`step-${index}`}
                    hidden={index !== current}
                    className="pb-5 pl-10"
                  >
                    <p className="max-w-[44ch] text-faded">{step.says}</p>
                    <p className="mt-2 text-sm font-semibold text-accent">
                      {step.state}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="relative order-first h-64 sm:h-80 lg:order-none lg:h-[min(80vh,44rem)]">
            <LiveScene
              act="story"
              still={steps[current]?.art ?? "coins"}
              progress={progress}
              className="story-scene h-full lg:-mx-24"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
