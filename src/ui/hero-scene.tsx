"use client";

import { useEffect, useRef } from "react";
import { LiveScene } from "./live-scene";

/** The crumpled gain and the virtual card. Scrolling away turns the card. */
export function HeroScene() {
  const progress = useRef(0);
  useEffect(() => {
    const read = () => {
      progress.current = Math.min(1, scrollY / innerHeight);
    };
    read();
    addEventListener("scroll", read, { passive: true });
    return () => removeEventListener("scroll", read);
  }, []);
  return (
    <LiveScene
      act="hero"
      still="slab"
      progress={progress}
      className="hero-scene"
    />
  );
}
