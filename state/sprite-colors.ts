"use client";

import { create } from "zustand";
import type { EditorEngine } from "@/core";

/**
 * The Sprite editor's background color (FG is the engine's paint color).
 * X swaps them, as in Aseprite.
 */
interface SpriteColors {
  bg: string;
  setBg: (hex: string) => void;
  swap: (engine: EditorEngine | null) => void;
}

export const useSpriteColors = create<SpriteColors>((set, get) => ({
  bg: "#000000",
  setBg: (hex) => set({ bg: hex }),
  swap: (engine) => {
    if (!engine) return;
    const fg = engine.getPaintStyle()?.color ?? "#ffffff";
    engine.setPaintStyle({ color: get().bg });
    set({ bg: fg });
  },
}));
