"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * Moves the marked parts of a page as they scroll into view:
 * `data-rise` comes up once, `data-drift` floats against the scroll.
 * Nothing is hidden in the HTML, so the page is whole without this.
 */
export function Reveal({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false;
    let media: gsap.MatchMedia | null = null;
    void Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(
      ([{ default: gsap }, { ScrollTrigger }]) => {
        if (gone || !root.current) return;
        gsap.registerPlugin(ScrollTrigger);
        media = gsap.matchMedia(root.current);
        media.add("(prefers-reduced-motion: no-preference)", () => {
          for (const part of gsap.utils.toArray<HTMLElement>("[data-rise]")) {
            // What is on screen already stays where it is.
            if (part.getBoundingClientRect().top < innerHeight) continue;
            gsap.from(part, {
              y: 70,
              autoAlpha: 0,
              rotateX: -6,
              transformPerspective: 1000,
              transformOrigin: "50% 100%",
              duration: 1.1,
              ease: "power3.out",
              scrollTrigger: { trigger: part, start: "top 90%", once: true },
            });
          }
          for (const part of gsap.utils.toArray<HTMLElement>("[data-drift]")) {
            const far = Number(part.dataset.drift);
            gsap.fromTo(
              part,
              { y: far, rotate: -4 },
              {
                y: -far,
                rotate: 4,
                ease: "none",
                scrollTrigger: { trigger: part, scrub: 0.8 },
              },
            );
          }
        });
      },
    );
    return () => {
      gone = true;
      media?.revert();
    };
  }, []);
  return <div ref={root}>{children}</div>;
}
