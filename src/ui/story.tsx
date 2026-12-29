"use client";

import { useEffect, useRef, useState } from "react";
import { Art, type ArtName } from "./art";
import { cx } from "./kit";

export type Step = {
  title: string;
  state: string;
  says: string;
  art: ArtName;
};

/** Steps that scroll past a picture that stays. The picture follows the step. */
export function Story({ steps }: { steps: Step[] }) {
  const [current, setCurrent] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          setCurrent(Number((entry.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const item of list.current?.children ?? []) watcher.observe(item);
    return () => watcher.disconnect();
  }, []);

  return (
    <div className="grid gap-x-12 lg:grid-cols-2">
      <div className="relative hidden lg:block" aria-hidden="true">
        <div className="sticky top-24 h-[min(34rem,calc(100vh-8rem))]">
          <div className="gridlines absolute inset-0" />
          {steps.map((step, index) => (
            <div
              key={step.title}
              className={cx(
                "absolute inset-0 flex items-center justify-center transition-all duration-700",
                index === current
                  ? "scale-100 opacity-100 blur-none"
                  : index < current
                    ? "-translate-y-16 scale-90 opacity-0 blur-md"
                    : "translate-y-16 scale-90 opacity-0 blur-md",
              )}
            >
              <Art name={step.art} className="floating max-h-full w-[34rem]" />
            </div>
          ))}
        </div>
      </div>
      <ol ref={list}>
        {steps.map((step, index) => (
          <li
            key={step.title}
            data-step={index}
            className="flex flex-col justify-center border-t border-line py-10 first:border-t-0 lg:min-h-[52vh] lg:border-t-0"
          >
            <Art name={step.art} className="mx-auto mb-2 h-64 w-64 lg:hidden" />
            <div
              className={cx(
                "border-l-2 pl-6 transition-colors duration-500",
                index === current ? "border-accent" : "border-line",
              )}
            >
              <p className="num text-sm text-accent">
                {index + 1}
                <span className="text-faded"> / {steps.length}</span>
              </p>
              <h3 className="display mt-3 text-3xl sm:text-5xl">
                {step.title}
              </h3>
              <p className="mt-4 max-w-[44ch] text-lg text-faded">
                {step.says}
              </p>
              <p
                className={cx(
                  "num mt-6 inline-flex rounded-full border px-3 py-1 text-xs",
                  index === steps.length - 1
                    ? "border-up/60 bg-up/10 text-up"
                    : "border-line text-faded",
                )}
              >
                {step.state}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
