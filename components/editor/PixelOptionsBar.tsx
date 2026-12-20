"use client";

import { useState } from "react";
import { PixelInk } from "@/core";
import { useEditor } from "@/state/editor-store";

const TOOL_NAME: Record<string, string> = { pencil: "Pencil", eraser: "Eraser", line: "Line", rect: "Rectangle", ellipse: "Ellipse", bucket: "Fill", eyedropper: "Eyedropper", select: "Select", "ellipse-select": "Ellipse select", lasso: "Lasso", wand: "Magic wand", move: "Move", hand: "Hand" };

/**
 * Pixel tool options. Floating over the canvas by default; "docked" is the
 * Sprite editor's full-width options bar (NOK-394) with Palette only on the right.
 */
export function PixelOptionsBar({ docked = false }: { docked?: boolean } = {}) {
  const tool = useEditor((s) => s.activeTool);
  const workspace = useEditor((s) => s.workspace);
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const [tick, setTick] = useState(0);
  if (workspace !== "pixel" || documentKind !== "sprite" || !engine) return docked ? <div className="h-10 shrink-0 border-b border-panel-border bg-panel" /> : null;
  const style = engine.getPixelStyle();
  if (!style) return null;
  const pixel = engine.graph.getPixelSettings();
  if (docked) {
    return (
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-panel-border bg-panel px-3 text-xs">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#ffb38a]">{TOOL_NAME[tool] ?? tool}</span>
        <label className="flex items-center gap-1 text-ink-dim">Size
          <input aria-label="Brush size" type="number" min={1} max={8} value={style.size} onChange={(e) => patch({ size: Number(e.target.value) || 1 })} className="w-12 rounded border border-panel-border bg-panel-sunken px-1 py-0.5 text-ink" />
        </label>
        <label className="flex items-center gap-1 text-ink-dim">
          <input type="checkbox" checked={style.pixelPerfect} onChange={(e) => patch({ pixelPerfect: e.target.checked })} /> Pixel-perfect
        </label>
        <label className="flex items-center gap-1 text-ink-dim">Ink
          <select aria-label="Ink" value={style.ink} onChange={(e) => patch({ ink: e.target.value as PixelInk })} className="rounded border border-panel-border bg-panel-sunken px-1 py-0.5 text-ink">
            <option value="simple">Simple</option>
            <option value="alpha">Alpha</option>
            <option value="lock">Lock alpha</option>
            <option value="shade">Shading</option>
          </select>
        </label>
        <label className="flex items-center gap-1 text-ink-dim">Symmetry
          <select aria-label="Symmetry" value={style.symmetry} onChange={(e) => patch({ symmetry: e.target.value as typeof style.symmetry })} className="rounded border border-panel-border bg-panel-sunken px-1 py-0.5 text-ink">
            <option value="none">Off</option>
            <option value="h">Horizontal</option>
            <option value="v">Vertical</option>
            <option value="both">Both</option>
          </select>
        </label>
        <label className="flex items-center gap-1 text-ink-dim">Opacity
          <input aria-label="Opacity" type="number" min={1} max={100} value={Math.round(style.opacity * 100)} onChange={(e) => patch({ opacity: Math.min(1, Math.max(0.01, (Number(e.target.value) || 100) / 100)) })} className="w-14 rounded border border-panel-border bg-panel-sunken px-1 py-0.5 text-ink" />%
        </label>
        {pixel && (
          <label className="ml-auto flex items-center gap-1.5 text-ink-dim">
            <input type="checkbox" aria-label="Palette only" checked={pixel.paletteOnly} onChange={() => { engine.setPixelView({ ...pixel, paletteOnly: !pixel.paletteOnly }); setTick((n) => n + 1); }} /> Palette only
          </label>
        )}
      </div>
    );
  }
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
