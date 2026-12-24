"use client";

// Live preview: the desktop app builds the game and runs it in the Simulator.

import { create } from "zustand";
import { desktop } from "@/core/desktop";

interface LivePreview {
  /** Null until asked. */
  can: { ok: boolean; reason: string } | null;
  running: string | null;
  startedAt: number;
  line: string;
  result: { projectId: string; ok: boolean; message: string } | null;
  look: () => Promise<void>;
  start: (projectId: string) => Promise<string>;
  stop: () => void;
}

export const useLivePreview = create<LivePreview>((set, get) => ({
  can: null,
  running: null,
  startedAt: 0,
  line: "",
  result: null,
  look: async () => {
    if (get().can) return;
    const app = desktop();
    set({ can: app ? await app.preview.available() : { ok: false, reason: "The Mac app can set this up for you. In a browser, follow the steps instead." } });
  },
  start: async (projectId) => {
    const app = desktop();
    if (!app) return "The Mac app can set this up for you.";
    if (get().running) return "Live preview is already starting.";
    set({ running: projectId, startedAt: Date.now(), line: "Waiting for your OK", result: null });
    const off = app.preview.onProgress((line) => set({ line }));
    try {
      const { ok, message, cancelled } = await app.preview.start(projectId);
      if (!cancelled) set({ result: { projectId, ok, message } });
      return message || "Live preview wasn't started.";
    } finally {
      off();
      set({ running: null, line: "" });
    }
  },
  stop: () => desktop()?.preview.stop(),
}));
