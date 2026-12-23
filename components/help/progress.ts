"use client";

import { useEffect, useState } from "react";

const KEY = "atelier-learned";

/** Which tutorials this person has finished. A convenience, kept in this browser. */
export function useLearned(): [Set<string>, (slug: string) => void] {
  const [done, setDone] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      setDone(new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]));
    } catch {
      /* start fresh */
    }
  }, []);
  const toggle = (slug: string) => {
    const next = new Set(done);
    if (!next.delete(slug)) next.add(slug);
    setDone(next);
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]));
    } catch {
      /* private window */
    }
  };
  return [done, toggle];
}
