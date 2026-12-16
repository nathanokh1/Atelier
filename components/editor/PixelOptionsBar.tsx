"use client";

import { useState } from "react";
import { PixelInk } from "@/core";
import { useEditor } from "@/state/editor-store";

export function PixelOptionsBar() {
  const workspace = useEditor((s) => s.workspace);
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const [tick, setTick] = useState(0);
  if (workspace !== "pixel" || documentKind !== "sprite" || !engine) return null;
  const style = engine.getPixelStyle();
  if (!style) return null;
  const patch = (next: Partial<typeof style>) => {
    engine.setPixelStyle(next);
    setTick((n) => n + 1);
  };
  void tick;

  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
      <div className="pointer-events-auto flex max-w-[min(96vw,880px)] flex-wrap items-center gap-2 rounded-xl border border-panel-border bg-panel/95 px-3 py-2 text-xs shadow-panel">
        <label className="flex items-center gap-1">
          Size
          <input aria-label="Brush size" type="number" min={1} max={8} value={style.size} onChange={(e) => patch({ size: Number(e.target.value) || 1 })} className="w-12 rounded border border-panel-border bg-panel-sunken px-1 py-0.5" />
        </label>
        <select aria-label="Ink" value={style.ink} onChange={(e) => patch({ ink: e.target.value as PixelInk })} className="rounded border border-panel-border bg-panel-sunken px-1 py-0.5">
          <option value="simple">Simple</option>
          <option value="alpha">Alpha</option>
          <option value="lock">Lock alpha</option>
          <option value="shade">Shading</option>
        </select>
        <select aria-label="Symmetry" value={style.symmetry} onChange={(e) => patch({ symmetry: e.target.value as typeof style.symmetry })} className="rounded border border-panel-border bg-panel-sunken px-1 py-0.5">
          <option value="none">No symmetry</option>
          <option value="h">Horizontal</option>
          <option value="v">Vertical</option>
          <option value="both">Both</option>
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={style.pixelPerfect} onChange={(e) => patch({ pixelPerfect: e.target.checked })} />
          Pixel-perfect
        </label>
      </div>
    </div>
  );
}
