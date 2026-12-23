"use client";

import { create } from "zustand";
import type { SliceRect } from "@/core/game";

/**
 * The 9-Slice guide being dragged right now (NOK-310), so the canvas, the
 * sidebar and the width previews move together. Saved to the Document as one
 * undo step when the drag ends.
 */
export const useSliceDraft = create<{ slice: SliceRect | null; setSlice: (slice: SliceRect | null) => void }>((set) => ({
  slice: null,
  setSlice: (slice) => set({ slice }),
}));
