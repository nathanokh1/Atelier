"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { PALETTE_PRESETS, clonePalette, type EditorEngine, type Palette } from "@/core";
import { GameSpritePanel } from "@/components/game/GameSpritePanel";
import { PixelPreview, fitScale } from "@/components/game/PixelPreview";
import { LayersPanel } from "@/components/editor/LayersPanel";
import { SpriteDraft } from "@/components/editor/SpriteDraft";
import { cn } from "@/components/ui/cn";
import { PanelSection } from "@/components/studio/PanelSection";
import { usePanels, type SectionId } from "@/state/panel-layout";
import { useEditor } from "@/state/editor-store";
import { useSpriteColors } from "@/state/sprite-colors";
import { useTimeline } from "@/state/timeline-store";
import { useLoopOrder } from "./Timeline";

/** Re-render when the document changes (pixels, frames, palette). */
function useDocTick(engine: EditorEngine | null): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!engine) return;
    let raf = 0;
    const unsub = engine.graph.subscribe(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setTick((t) => t + 1));
    });
    return () => {
      cancelAnimationFrame(raf);
      unsub();
    };
  }, [engine]);
  return tick;
}

const SECTION: Record<SectionId, React.ReactNode> = {
  sprite: <GameSpritePanel />,
  preview: <SpritePreview />,
  palette: <SpritePalette />,
  layers: <LayersPanel variant="sprite" />,
  draft: <SpriteDraft />,
};

/**
 * The Sprite editor's right column (NOK-394): the game panel for game sprites,
 * Preview, Palette (FG/BG), Layers and AI drafts, in the user's order.
 */
export function SpriteSidebar() {
  const { order, side: width } = usePanels((s) => s.layout);
  const hidden = usePanels((s) => s.layout.hidden.includes("side"));
  return (
    <aside aria-label="Sprite panels" data-sections className={cn("h-full shrink-0 flex-col overflow-y-auto border-l border-panel-border bg-panel", hidden ? "hidden" : "flex")} style={{ width, maxWidth: "40vw" }}>
      {order.map((id) => <Fragment key={id}>{SECTION[id]}</Fragment>)}
    </aside>
  );
}

/**
 * The Preview at 1x and 4x, redrawn as you paint. Stopped, it shows the active
 * frame; playing (Timeline Play or Enter), it plays the Timeline's Loop.
 */
function SpritePreview() {
  const engine = useEditor((s) => s.engine);
  const tick = useDocTick(engine);
  const playing = useTimeline((s) => s.playing);
  const playheadId = useTimeline((s) => s.playheadId);
  const { order, tag } = useLoopOrder(engine, tick);
  const width = usePanels((s) => s.layout.side);
  const height = usePanels((s) => s.layout.heights.preview);
  const shownId = engine ? (playing && playheadId ? playheadId : engine.graph.getActiveFrameId()) : null;
  const frame = useMemo(() => {
    if (!engine || !shownId) return null;
    try {
      return engine.readFramePixels(shownId);
    } catch {
      return null;
    }
  }, [engine, shownId, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!engine || !frame) return null;
  const frames = engine.graph.getFrames();
  const ms = order.reduce((a, id) => a + (frames.find((f) => f.id === id)?.durationMs ?? 100), 0);
  const fps = order.length > 1 && ms > 0 ? Math.round((1000 * order.length) / ms) : 0;
  const index = frames.findIndex((f) => f.id === shownId) + 1;
  // Given a height, the preview grows to fill it.
  const scale = height ? fitScale(frame.width, frame.height, width - 90 - frame.width, height - 70) : Math.min(4, fitScale(frame.width, frame.height, 180, 96));
  return (
    <PanelSection id="preview" title="Preview" info={frames.length > 1 ? `${tag ? `${tag.name} · ` : ""}${fps} fps · ${playing ? "playing" : `frame ${index}`}` : "1 frame"}>
      <div className="p-3">
      <div className="flex items-end justify-center gap-4 rounded-lg bg-panel-sunken p-3">
        <div className="flex flex-col items-center gap-1"><PixelPreview image={frame} scale={1} /><span className="text-[10px] text-ink-faint">1×</span></div>
        <div className="flex flex-col items-center gap-1"><PixelPreview image={frame} scale={scale} /><span className="text-[10px] text-ink-faint">{scale}×</span></div>
      </div>
      </div>
    </PanelSection>
  );
}

/** FG/BG, swatches, + Add, From canvas, Presets, palette-only, and ramps. */
function SpritePalette() {
  const engine = useEditor((s) => s.engine);
  const documentKind = useEditor((s) => s.documentKind);
  const setPalette = useEditor((s) => s.setPalette);
  const tick = useDocTick(engine);
  const bg = useSpriteColors((s) => s.bg);
  const setBg = useSpriteColors((s) => s.setBg);
  const swap = useSpriteColors((s) => s.swap);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [, bump] = useState(0);
  // The eyedropper changes the paint color without touching the document; catch it after each click.
  useEffect(() => {
    const later = () => setTimeout(() => bump((n) => n + 1), 0);
    window.addEventListener("pointerup", later);
    return () => window.removeEventListener("pointerup", later);
  }, []);
  void tick;
  if (documentKind !== "sprite" || !engine) return null;
  // A blank sprite may have no palette yet: show FG/BG and let + Add, From canvas or Presets make one.
  const palette: Palette = engine.graph.getPalette() ?? { id: "sprite", name: "No palette yet", colors: [], ramps: [] };
  const fg = (engine.getPaintStyle()?.color ?? "#ffffff").slice(0, 7);
  const commit = (next: Palette, label: string) => {
    setPalette(clonePalette(next), label);
    bump((n) => n + 1);
  };
  const withColors = (colors: string[]): Palette => ({ ...palette, colors, ramps: palette.ramps.filter((r) => r.indexes.every((i) => i < colors.length)) });
  const add = () => {
    if (palette.colors.some((c) => c.toLowerCase() === fg.toLowerCase())) return;
    commit(withColors([...palette.colors, fg]), "Add color");
  };
  const fromCanvas = () => {
    const frameId = engine.graph.getActiveFrameId();
    const img = engine.readFramePixels(frameId);
    const seen = new Set<string>();
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] < 128) continue;
      seen.add(`#${[img.data[i], img.data[i + 1], img.data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
      if (seen.size >= 256) break;
    }
    if (seen.size) commit({ id: `canvas-${Date.now()}`, name: "From canvas", colors: [...seen], ramps: [] }, "Palette from canvas");
  };
  const ramps = palette.ramps.filter((r) => r.name !== "All" && r.indexes.length > 1);

  return (
    <PanelSection id="palette" title="Palette" info={`${palette.name} · ${palette.colors.length}`}>
      <div className="p-3">
      <div className="mb-2 flex items-center gap-3">
        <div className="relative h-10 w-10">
          <button type="button" aria-label={`Background color ${bg}`} title="Background (right-click a swatch to set)" className="absolute bottom-0 right-0 h-6 w-6 rounded border border-black/50" style={{ background: bg }} onClick={() => { swap(engine); bump((n) => n + 1); }} />
          <span aria-label={`Foreground color ${fg}`} className="absolute left-0 top-0 h-7 w-7 rounded border-2 border-panel shadow" style={{ background: fg }} />
        </div>
        <div className="font-mono text-[11px] text-ink-dim">
          <div>FG {fg.toUpperCase()}</div>
          <div>BG {bg.toUpperCase()}</div>
        </div>
        <button type="button" aria-label="Swap FG and BG (X)" title="Swap (X)" onClick={() => { swap(engine); bump((n) => n + 1); }} className="ml-auto rounded p-1 text-ink-dim hover:text-ink"><ArrowLeftRight size={14} /></button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(26px,1fr))] gap-1">
        {palette.colors.map((swatch, index) => (
          <button
            key={`${swatch}-${index}`}
            type="button"
            aria-label={swatch}
            title={`${swatch} · click for FG, right-click for BG, shift-click to remove`}
            onClick={(e) => {
              if (e.shiftKey) {
                commit(withColors(palette.colors.filter((_, i) => i !== index)), "Remove color");
                return;
              }
              engine.setPaintStyle({ color: swatch });
              bump((n) => n + 1);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setBg(swatch);
            }}
            className="h-6 w-full rounded border border-black/40"
            style={{ background: swatch, outline: fg.toLowerCase() === swatch.toLowerCase() ? "2px solid white" : undefined }}
          />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1">
        <button type="button" onClick={add} disabled={palette.colors.some((c) => c.toLowerCase() === fg.toLowerCase())} className="rounded border border-panel-border px-2 py-1 text-[11px] disabled:opacity-40" title="Add the FG color to the palette (off when it's already there)">+ Add</button>
        <button type="button" onClick={fromCanvas} className="rounded border border-panel-border px-2 py-1 text-[11px]" title="Make a palette from this frame's colors">From canvas</button>
        <button type="button" aria-expanded={presetsOpen} onClick={() => setPresetsOpen((v) => !v)} className={cn("rounded border px-2 py-1 text-[11px]", presetsOpen ? "border-accent" : "border-panel-border")}>Presets</button>
      </div>
      {presetsOpen && (
        <div className="mt-1 flex flex-wrap gap-1">
          {PALETTE_PRESETS.map((preset) => (
            <button key={preset.name} type="button" className="rounded border border-panel-border px-2 py-0.5 text-[11px]" onClick={() => { commit(preset, `Palette ${preset.name}`); setPresetsOpen(false); }}>{preset.name}</button>
          ))}
        </div>
      )}
      {ramps.length > 0 && (
        <div className="mt-2 space-y-1">
          {ramps.slice(0, 8).map((r) => (
            <div key={r.name} className="flex items-center gap-2 text-[10px] text-ink-faint">
              <span className="w-14 truncate">{r.name}</span>
              <span className="flex gap-0.5">{r.indexes.map((i, k) => <button key={k} type="button" aria-label={`${r.name} ${palette.colors[i]}`} onClick={() => { engine.setPaintStyle({ color: palette.colors[i] }); bump((n) => n + 1); }} className="h-3.5 w-3.5 rounded-sm" style={{ background: palette.colors[i] }} />)}</span>
            </div>
          ))}
        </div>
      )}
      </div>
    </PanelSection>
  );
}
