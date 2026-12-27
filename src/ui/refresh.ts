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
