"use client";

import { useEffect } from "react";

const EVENT = "realized:refresh";

/** Tells every page on screen that money or time moved. */
export function refreshAll(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function useRefresh(reload: () => void): void {
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
}

const EVERY = 15_000;

/** The market moves by itself, so ask again while the page is on screen. */
export function useMarketClock(reload: () => void): void {
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, EVERY);
    return () => clearInterval(timer);
  }, [reload]);
}
