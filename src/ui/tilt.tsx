"use client";

import type { PointerEvent, ReactNode } from "react";
import { cx } from "./kit";

/** Leans toward the mouse, with a light under the pointer. Still on touch. */
export function Tilt({
  children,
  className,
  max = 7,
}: {
  children: ReactNode;
  className?: string;
  /** Degrees at the edge. */
  max?: number;
}) {
  function move(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    const { style } = event.currentTarget;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    style.setProperty("--ry", `${(x - 0.5) * 2 * max}deg`);
    style.setProperty("--rx", `${(0.5 - y) * 2 * max}deg`);
    style.setProperty("--mx", `${x * 100}%`);
    style.setProperty("--my", `${y * 100}%`);
    style.setProperty("--lit", "1");
  }
  function rest(event: PointerEvent<HTMLDivElement>) {
    const { style } = event.currentTarget;
    for (const name of ["--rx", "--ry", "--lit"]) style.removeProperty(name);
  }
  return (
    <div
      className={cx("tilt", className)}
      onPointerMove={move}
      onPointerLeave={rest}
    >
      {children}
    </div>
  );
}
