"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "./kit";

/**
 * A silent film that plays once when it comes into view, then holds its last
 * frame. The still is that same frame: for reduced motion, for browsers that
 * refuse to play, and for a video driver that gets stuck.
 */
export function Film({
  src,
  still,
  className,
}: {
  src: string;
  still: string;
  className?: string;
}) {
  const film = useRef<HTMLVideoElement>(null);
  const [plays, setPlays] = useState(false);

  useEffect(() => {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setPlays(true);
  }, []);

  useEffect(() => {
    const video = film.current;
    if (!plays || !video) return;
    let check: ReturnType<typeof setTimeout>;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watcher.disconnect();
        video.play().then(
          () => {
            check = setTimeout(() => {
              if (video.currentTime < 0.5) setPlays(false);
            }, 1500);
          },
          () => setPlays(false),
        );
      },
      { threshold: 0.5 },
    );
    watcher.observe(video);
    return () => {
      watcher.disconnect();
      clearTimeout(check);
    };
  }, [plays]);

  const look = cx("pointer-events-none", className);
  if (!plays) {
    return (
      // biome-ignore lint/performance/noImgElement: a fixed 24 KB file
      <img src={still} alt="" loading="lazy" className={look} />
    );
  }
  return (
    <video
      ref={film}
      src={src}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      tabIndex={-1}
      className={look}
    />
  );
}
