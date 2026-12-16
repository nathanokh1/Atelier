"use client";

import { useState } from "react";
import { useEditor } from "@/state/editor-store";

/** A frame strip. Each frame is a cel slot, not a video timeline. */
export function FrameStrip() {
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const addFrame = useEditor((s) => s.addFrame);
  const showFrame = useEditor((s) => s.showFrame);
  const [, bump] = useState(0);
  if (documentKind !== "sprite" || !engine) return null;
  const frames = engine.graph.getFrames();
  const active = engine.graph.getActiveFrameId();

  return (
    <div className="flex items-center gap-1 border-t border-panel-border px-2 py-2">
      <span className="mr-1 text-[10px] uppercase tracking-wide text-ink-faint">Frames</span>
      {frames.map((frame, index) => (
        <button
          key={frame.id}
          type="button"
          aria-pressed={frame.id === active}
          onClick={() => {
            showFrame(frame.id);
            bump((n) => n + 1);
          }}
          className={`h-7 min-w-7 rounded border px-1 text-[11px] ${frame.id === active ? "border-accent bg-accent/20" : "border-panel-border"}`}
        >
          {index + 1}
        </button>
      ))}
      <button type="button" className="h-7 rounded border border-panel-border px-2 text-[11px]" onClick={() => { addFrame(); bump((n) => n + 1); }}>
        Add
      </button>
    </div>
  );
}
