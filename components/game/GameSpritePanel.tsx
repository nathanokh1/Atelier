"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Gamepad2, Lock, Plus } from "lucide-react";
import type { EditorEngine } from "@/core";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import {
  GameSpriteMeta,
  SLOT_STATUS_LABEL,
  SPRITE_TYPE_HELP,
  SPRITE_TYPE_LABEL,
  SlotSpec,
  hexToRgba32,
  indexesToRgba,
  quantize,
  sharedBy,
} from "@/core/game";
import { useShortcut } from "@/components/ui/Keys";
import { PanelSection } from "@/components/studio/PanelSection";
import { useEditor } from "@/state/editor-store";
import { useGame } from "@/state/game-store";
import { cn } from "@/components/ui/cn";
import { PixelPreview, fitScale } from "./PixelPreview";
import { useSliceDraft } from "@/state/slice-draft-store";
import { StatusChip, TypeBadge } from "./badges";
import { Guide, countSprites, moveGuide, showState, sliceOf, useOpenShared } from "./TypeEditors";
import { useGraphTick } from "./useGraphTick";

export function GameSpritePanel() {
  const sendKeys = useShortcut("mod+E");
  const engine = useEditor((s) => s.engine);
  const applied = useEditor((s) => s.historyApplied);
  const tick = useGraphTick(engine);
  const game = engine?.graph.getMeta().game ?? null;
  const project = useGame((s) => s.project);
  const handshake = useGame((s) => s.handshake);
  const setSlotStatus = useGame((s) => s.setSlotStatus);
  const updateSlotSpec = useGame((s) => s.updateSlotSpec);
  const slot = project && game && project.id === game.projectId ? project.slots.find((s) => s.name === game.slot) : undefined;

  // Keep the project's copy of the spec in step with the document (slice, states).
  useEffect(() => {
    if (slot && game && JSON.stringify(slot.spec) !== JSON.stringify(game.spec)) void updateSlotSpec(slot.name, game.spec);
  }, [slot, game, updateSlotSpec]);

  if (!engine || !game) return null;
  const spec = game.spec;
  const setSpec = (next: SlotSpec, label: string) => engine.setGameMeta({ ...game, spec: next } as GameSpriteMeta, label);

  return (
    <PanelSection id="sprite" title="Sprite">
    <div className="flex flex-col" data-tick={tick}>
      <div className="flex items-center gap-2 border-b border-panel-border px-4 py-3">
        <Gamepad2 size={16} className="text-[#ffb38a]" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-sm text-ink">{game.slot}</p>
          <p className="text-[11px] text-ink-faint">{project?.name ?? "Game"} · {spec.width}×{spec.height}</p>
        </div>
        <TypeBadge type={spec.type} />
      </div>

      <div className="space-y-1 border-b border-panel-border px-4 py-3 text-[11px] text-ink-dim">
        <p><span className="text-ink-faint">You draw:</span> {SPRITE_TYPE_HELP[spec.type].draw}</p>
        <p><span className="text-ink-faint">The game:</span> {SPRITE_TYPE_HELP[spec.type].game}</p>
      </div>

      {slot && (
        <div className="flex items-center gap-2 border-b border-panel-border px-4 py-3">
          <StatusChip status={slot.status} />
          <div className="ml-auto flex gap-1">
            {slot.status !== "ready" && slot.status !== "exported" && (
              <button className="rounded-md bg-[#3a2a20] px-2 py-1 text-xs text-[#ffb38a] hover:brightness-125" onClick={() => void setSlotStatus(slot.name, "ready")}>
                Mark Ready
              </button>
            )}
            {(slot.status === "ready") && (
              <button className="rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink-dim hover:text-ink" onClick={() => void setSlotStatus(slot.name, "in-progress")}>
                Back to In progress
              </button>
            )}
          </div>
        </div>
      )}
      {!slot && <p className="px-4 py-3 text-[11px] text-ink-faint">This sprite belongs to a game that isn&apos;t connected here. Statuses show once it is.</p>}

      <div data-type-editor className="px-4 py-3">
        {spec.type === "nineSlice" && <NineSliceEditor engine={engine} spec={spec} onChange={setSpec} />}
        {spec.type === "states" && <StatesEditor engine={engine} spec={spec} palette={handshake?.palette ?? null} />}
        {spec.type === "parts" && <PartsEditor engine={engine} spec={spec} projectId={game.projectId} />}
        {spec.type === "frames" && <FramesEditor engine={engine} version={`${tick}:${applied}`} />}
        {spec.type === "fixed" && <FixedPreview engine={engine} />}
      </div>
      <p className="mt-auto px-4 py-3 text-[11px] text-ink-faint">{SLOT_STATUS_LABEL[slot?.status ?? "in-progress"]} · {sendKeys} sends Ready sprites to the game.</p>
    </div>
    </PanelSection>
  );
}

function frameImage(engine: EditorEngine, index = 0, layers?: string[]): PixelImage | null {
  const frame = engine.graph.getFrames()[index];
  return frame ? engine.readFramePixels(frame.id, layers) : null;
}

function FixedPreview({ engine }: { engine: EditorEngine }) {
  const img = frameImage(engine);
  return img ? <PixelPreview image={img} scale={fitScale(img.width, img.height, 240, 120)} /> : null;
}

// ---- 9-Slice ---------------------------------------------------------------

function NineSliceEditor({ engine, spec, onChange }: { engine: EditorEngine; spec: SlotSpec; onChange: (s: SlotSpec, label: string) => void }) {
  const img = frameImage(engine);
  // The draft is shared with the canvas lines and the width previews, so all three move together.
  const draft = useSliceDraft((s) => s.slice);
  const setDraft = useSliceDraft((s) => s.setSlice);
  const slice = draft ?? sliceOf(spec);
  const drag = useRef<Guide | null>(null);
  const box = useRef<HTMLDivElement>(null);
  if (!img) return null;
  const scale = fitScale(img.width, img.height, 240, 140);

  const edges = { left: slice.x, right: slice.x + slice.width, top: slice.y, bottom: slice.y + slice.height };
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const vertical = drag.current === "left" || drag.current === "right";
    setDraft(moveGuide(useSliceDraft.getState().slice ?? sliceOf(spec), drag.current, (vertical ? e.clientX - r.left : e.clientY - r.top) / scale, img));
  };
  const end = () => {
    const last = useSliceDraft.getState().slice; // not `draft`: a quick drag lets go before the last move is drawn
    if (drag.current && last) onChange({ ...spec, slice: last }, "Move slice guide");
    drag.current = null;
    setDraft(null);
  };
  const guide = (g: Guide) => {
    const vertical = g === "left" || g === "right";
    const pos = edges[g] * scale;
    return (
      <div
        key={g}
        title={`Drag the ${g} guide`}
        onPointerDown={(e) => {
          drag.current = g;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        className={cn("absolute z-10 bg-[#ffb38a]/80 hover:bg-[#ffb38a]", vertical ? "top-0 h-full w-[2px] -translate-x-1/2 cursor-ew-resize" : "left-0 h-[2px] w-full -translate-y-1/2 cursor-ns-resize")}
        style={vertical ? { left: pos } : { top: pos }}
      >
        <div className={cn("absolute", vertical ? "-left-2 top-0 h-full w-5" : "-top-2 left-0 h-5 w-full")} />
      </div>
    );
  };
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-ink">Slice</p>
      <div ref={box} className="relative w-fit" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <PixelPreview image={img} scale={scale} />
        {(["left", "right", "top", "bottom"] as Guide[]).map(guide)}
      </div>
      <p className="font-mono text-[11px] text-ink-faint">
        caps {slice.x} | {img.width - slice.x - slice.width} px · center {slice.width}×{slice.height} at {slice.x},{slice.y}
      </p>
    </div>
  );
}

// ---- States ----------------------------------------------------------------

function recolor(img: PixelImage, colors: string[], from: number[], to: number[]): PixelImage {
  const pal = colors.map(hexToRgba32);
  const { indexes } = quantize(img.data, pal);
  const swap = new Map(from.map((f, i) => [f, to[i]]));
  for (let i = 0; i < indexes.length; i++) {
    const s = swap.get(indexes[i]);
    if (s !== undefined) indexes[i] = s;
  }
  return { width: img.width, height: img.height, data: indexesToRgba(indexes, pal) };
}

function StatesEditor({ engine, spec, palette }: { engine: EditorEngine; spec: SlotSpec; palette: { colors: string[]; ramps: { name: string; indexes: number[] }[] } | null }) {
  const states = spec.states ?? [];
  const frames = engine.graph.getFrames();
  const active = engine.graph.getActiveFrameId();
  const missing = Math.max(0, states.length - frames.length);
  const base = palette?.ramps.find((r) => r.name === spec.recolor);
  const siblings = base ? palette!.ramps.filter((r) => r.indexes.length === base.indexes.length && r.name !== base.name).slice(0, 8) : [];
  const first = frameImage(engine, Math.max(0, frames.findIndex((f) => f.id === active)));
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-ink">One cel per state</p>
      <div className="grid grid-cols-2 gap-2">
        {states.map((name, i) => {
          const frame = frames[i];
          const img = frame ? engine.readFramePixels(frame.id) : null;
          return (
            <button
              key={name}
              disabled={!frame}
              aria-pressed={frame?.id === active}
              onClick={() => showState(engine, i)}
              className={cn("flex flex-col items-center gap-1 rounded-lg border p-2 text-[11px]", frame?.id === active ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border bg-panel-sunken hover:border-ink-faint", !frame && "opacity-50")}
            >
              {img ? <PixelPreview image={img} scale={fitScale(img.width, img.height, 100, 48)} /> : <span className="py-3 text-ink-faint">No cel</span>}
              <span className="font-mono text-ink-dim">{name}</span>
            </button>
          );
        })}
      </div>
      {missing > 0 && (
        <button
          className="flex items-center gap-1 rounded-md bg-panel-sunken px-2 py-1 text-xs text-ink-dim hover:text-ink"
          onClick={() => showState(engine, states.length - 1)}
        >
          <Plus size={12} /> Add {missing} missing cel{missing === 1 ? "" : "s"}
        </button>
      )}
      {frames.length > states.length && (
        <p className="text-[11px] text-ink-faint">{frames.length - states.length} extra frame(s) are not exported.</p>
      )}
      {base && first && palette && (
        <>
          <p className="pt-1 text-xs font-medium text-ink">Recolored by the game ({spec.recolor})</p>
          <div className="flex flex-wrap gap-2">
            {[base, ...siblings].map((r) => (
              <PixelPreview key={r.name} title={r.name} image={recolor(first, palette.colors, base.indexes, r.indexes)} scale={fitScale(first.width, first.height, 56, 28)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---- Parts -----------------------------------------------------------------

function PartsEditor({ engine, spec, projectId }: { engine: EditorEngine; spec: SlotSpec; projectId: string }) {
  const project = useGame((s) => s.project);
  const openShared = useOpenShared();
  const parts = spec.parts ?? [];
  const layers = engine.graph.getLayersBottomUp().filter((l) => l.type === "raster");
  const frameId = engine.graph.getFrames()[0]?.id;
  const [phase, setPhase] = useState(0);
  const roll = spec.motion === "roll";
  useEffect(() => {
    if (!roll) return;
    const t = setInterval(() => setPhase((p) => (p + 1) % 12), 90);
    return () => clearInterval(t);
  }, [roll]);

  const preview = useMemo(() => {
    if (!frameId) return null;
    const ids = parts.map((p) => layers.find((l) => l.name === p.name)?.id).filter((x): x is string => !!x);
    if (!roll || ids.length < 2) return engine.readFramePixels(frameId, ids);
    // Roll: the shared shell stays put; the top part slides down over it and wraps,
    // clipped to the shell, like a label on a turning capsule.
    const shell = engine.readFramePixels(frameId, ids.slice(0, -1));
    const top = engine.readFramePixels(frameId, ids.slice(-1));
    const { width: w, height: h } = shell;
    const out = new Uint8ClampedArray(shell.data);
    const shift = Math.round((phase / 12) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sy = (y - shift + h) % h;
      const s = (sy * w + x) * 4, d = (y * w + x) * 4;
      if (top.data[s + 3] > 127 && shell.data[d + 3] > 127) out.set(top.data.subarray(s, s + 4), d);
    }
    return { width: w, height: h, data: out };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, frameId, phase, roll, parts, layers.map((l) => l.source).join()]);

  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-ink">Parts, bottom to top</p>
      <ul className="space-y-1">
        {parts.map((p) => {
          const layer = layers.find((l) => l.name === p.name);
          return (
            <li key={p.name}>
              <button
                disabled={!layer}
                onClick={() => layer && useEditor.getState().selectLayer(layer.id)}
                className="flex w-full items-center gap-2 rounded-md bg-panel-sunken px-2 py-1.5 text-left text-xs hover:bg-panel-raised disabled:opacity-50"
              >
                <span className="font-mono text-ink">{p.name}</span>
                {p.shared && (
                  <span className="ml-auto flex items-center gap-1 text-[10px] text-ink-faint" title={`Drawn once in ${p.shared}; locked here`}>
                    <Lock size={10} /> shared · locked
                  </span>
                )}
                {!layer && <span className="ml-auto text-[10px] text-amber-300">no layer</span>}
              </button>
              {p.shared && project && (
                <div className="mt-1 px-2 text-[11px] text-ink-faint">
                  <p>Shared by {countSprites(sharedBy(project.slots, p.shared).length)}. Change it once and they all change.</p>
                  <button type="button" onClick={() => openShared(projectId, p.shared!)} className="mt-1 rounded-md border border-panel-border bg-panel-sunken px-2 py-1 text-ink-dim hover:text-ink">
                    Edit {p.shared}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {preview && (
        <>
          <p className="pt-1 text-xs font-medium text-ink">{roll ? "Preview with the game's roll" : "Combined"}</p>
          <PixelPreview image={preview} scale={fitScale(preview.width, preview.height, 200, 100)} />
        </>
      )}
    </div>
  );
}

// ---- Frames ----------------------------------------------------------------

/** `version` changes when the art does: reading pixels is slow, so playing must not redo it.
 * The list is copied because the graph edits its own in place, and each frame needs its picture. */
function FramesEditor({ engine, version }: { engine: EditorEngine; version: string }) {
  const frames = useMemo(() => [...engine.graph.getFrames()], [engine, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const images = useMemo(() => frames.map((f) => engine.readFramePixels(f.id)), [engine, frames]);
  const active = engine.graph.getActiveFrameId();
  const [play, setPlay] = useState(0);
  useEffect(() => {
    const d = frames[play % frames.length]?.durationMs ?? 100;
    const t = setTimeout(() => setPlay((p) => (p + 1) % Math.max(1, frames.length)), d);
    return () => clearTimeout(t);
  }, [play, frames]);
  const playing = images[play % Math.max(1, frames.length)] ?? null;
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-ink">Frames ({frames.length})</p>
      <div className="flex flex-wrap gap-1">
        {frames.map((f, i) => {
          const img = images[i];
          return (
            <button key={f.id} onClick={() => engine.showFrame(f.id)} className={cn("rounded border p-1", f.id === active ? "border-[#ffb38a]" : "border-panel-border")} title={`Frame ${i + 1} · ${f.durationMs} ms`}>
              <PixelPreview image={img} scale={fitScale(img.width, img.height, 40)} />
            </button>
          );
        })}
        <button onClick={() => engine.addFrame()} className="flex items-center rounded border border-dashed border-panel-border px-2 text-ink-faint hover:text-ink" title="Add frame">
          <Plus size={12} />
        </button>
      </div>
      {playing && (
        <>
          <p className="text-xs font-medium text-ink">Playing</p>
          <PixelPreview image={playing} scale={fitScale(playing.width, playing.height, 120)} />
        </>
      )}
    </div>
  );
}
