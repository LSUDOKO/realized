"use client";

import { useState } from "react";
import { Art, type ArtName } from "./art";
import { cx } from "./kit";

export type Step = {
  title: string;
  state: string;
  says: string;
  art: ArtName;
};

export function Story({ steps }: { steps: Step[] }) {
  const [current, setCurrent] = useState(0);
  return (
    <div className="sheet mt-10 grid items-center gap-6 overflow-hidden p-5 sm:p-8 md:grid-cols-[.9fr_1.1fr]">
      <div
        aria-hidden="true"
        className="relative grid h-44 place-items-center sm:h-60 md:h-full"
      >
        <div className="gridlines absolute inset-0" />
        {steps.map((step, index) => (
          <div
            key={step.title}
            className={cx(
              "absolute inset-0 grid place-items-center motion-safe:transition-all motion-safe:duration-500",
              index === current ? "opacity-100" : "scale-95 opacity-0",
            )}
          >
            <Art
              name={step.art}
              className="h-full w-full min-h-0 object-contain"
            />
          </div>
        ))}
      </div>
      <ol>
        {steps.map((step, index) => (
          <li key={step.title} className="border-t border-line first:border-0">
            <h3>
              <button
                type="button"
                aria-expanded={index === current}
                aria-controls={`step-${index}`}
                aria-disabled={index === current}
                className="flex w-full items-center gap-4 py-4 text-left text-xl cursor-pointer hover:text-accent aria-disabled:cursor-default aria-disabled:text-accent sm:text-2xl"
                onClick={() => setCurrent(index)}
              >
                <span className="num text-sm">0{index + 1}</span>
                {step.title}
                <span className="ml-auto" aria-hidden="true">
                  {index === current ? "−" : "+"}
                </span>
              </button>
            </h3>
            <div
              id={`step-${index}`}
              hidden={index !== current}
              className="pb-6 pl-8"
            >
              <p className="max-w-[44ch] text-faded">{step.says}</p>
              <p className="num mt-3 text-xs text-accent">{step.state}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
