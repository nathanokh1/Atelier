"use client";

import { useState } from "react";
import { PALETTE_PRESETS, Palette, clonePalette } from "@/core";
import { useEditor } from "@/state/editor-store";

export function PalettePanel() {
  const documentKind = useEditor((s) => s.documentKind);
  const engine = useEditor((s) => s.engine);
  const setPalette = useEditor((s) => s.setPalette);
  const [, bump] = useState(0);
  if (documentKind !== "sprite" || !engine) return null;
  const palette = engine.graph.getPalette();
  const pixel = engine.graph.getPixelSettings();
  if (!palette || !pixel) return null;
  const color = engine.getPaintStyle()?.color ?? "#ffffff";

  const commit = (next: Palette, label: string) => {
    setPalette(clonePalette(next), label);
    bump((n) => n + 1);
  };

  return (
    <div className="max-h-56 shrink-0 overflow-y-auto border-t border-panel-border p-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Palette</h2>
        <span className="text-[11px] text-ink-faint">{palette.name}</span>
      </div>
      <div className="grid grid-cols-8 gap-1">
        {palette.colors.map((swatch, index) => (
          <button
            key={`${swatch}-${index}`}
            type="button"
            aria-label={swatch}
            title={swatch}
            onClick={() => {
              engine.setPaintStyle({ color: swatch });
              bump((n) => n + 1);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const colors = palette.colors.filter((_, i) => i !== index);
              commit({ ...palette, colors, ramps: [{ name: "All", indexes: colors.map((_, i) => i) }] }, "Remove color");
            }}
            className="h-5 w-full rounded border border-black/40"
            style={{ background: swatch, outline: color.toLowerCase() === swatch.toLowerCase() ? "2px solid white" : undefined }}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {PALETTE_PRESETS.map((preset) => (
          <button key={preset.name} type="button" className="rounded border border-panel-border px-2 py-0.5 text-[11px]" onClick={() => commit(preset, `Palette ${preset.name}`)}>
            {preset.name}
          </button>
        ))}
        <button
          type="button"
          className="rounded border border-panel-border px-2 py-0.5 text-[11px]"
          onClick={() => {
            engine.setPixelView({ ...pixel, paletteOnly: !pixel.paletteOnly });
            bump((n) => n + 1);
          }}
        >
          {pixel.paletteOnly ? "Palette only" : "Any color"}
        </button>
      </div>
    </div>
  );
}
