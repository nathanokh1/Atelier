"use client";

import { create } from "zustand";

/**
 * Timeline view state (NOK-192). Not part of the Document: playing, the loop
 * choice and the playhead are how you look at the frames, so they don't go
 * through Commands or undo. Onion skin lives on the engine; this mirrors it.
 */
interface TimelineState {
  playing: boolean;
  /** The Tag to loop, or null for every frame. */
  loopTagId: string | null;
  /** The frame the Preview shows while playing. */
  playheadId: string | null;
  onion: boolean;
  setPlaying: (on: boolean) => void;
  setLoopTag: (id: string | null) => void;
  setPlayhead: (id: string | null) => void;
  setOnion: (on: boolean) => void;
}

export const useTimeline = create<TimelineState>((set) => ({
  playing: false,
  loopTagId: null,
  playheadId: null,
  onion: false,
  setPlaying: (playing) => set(playing ? { playing } : { playing, playheadId: null }),
  setLoopTag: (loopTagId) => set({ loopTagId }),
  setPlayhead: (playheadId) => set({ playheadId }),
  setOnion: (onion) => set({ onion }),
}));
