"use client";

import { create } from "zustand";

/** Which view the Sprite editor shows: the canvas, or the Sequences tab (NOK-194). Not part of the Document. */
export type SpriteView = "canvas" | "sequences";

export const useSpriteView = create<{ view: SpriteView; setView: (v: SpriteView) => void }>((set) => ({
  view: "canvas",
  setView: (view) => set({ view }),
}));
