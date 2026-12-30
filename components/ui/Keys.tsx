"use client";

import { useEffect, useState } from "react";
import { shortcut } from "@/core/shortcut";

/** A shortcut in this computer's own words. Settles after the first paint, since the server can't know. */
export function useShortcut(keys: string): string {
  const [text, setText] = useState(() => shortcut(keys, false));
  useEffect(() => setText(shortcut(keys)), [keys]);
  return text;
}
