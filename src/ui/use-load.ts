"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "./api";
import { useRefresh } from "./refresh";

/**
 * Loads something on mount, again when `key` changes, and again whenever
 * money or time moves anywhere on the page. A null key loads nothing.
 */
export function useLoad<T>(key: string | null, load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(key !== null);
  const latest = useRef(load);
  latest.current = load;
  const current = useRef(key);
  current.current = key;

  const reload = useCallback(async () => {
    const mine = current.current;
    if (mine === null) return;
    try {
      const next = await latest.current();
      // An answer for an older key is dropped.
      if (current.current !== mine) return;
      setData(next);
      setError(null);
    } catch (cause) {
      if (current.current === mine) setError(messageOf(cause));
    } finally {
      if (current.current === mine) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (key === null) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void reload();
  }, [key, reload]);
  useRefresh(reload);

  return { data, error, loading, reload };
}
