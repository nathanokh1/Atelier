"use client";

// The type-aware tools around the canvas (NOK-310): the state picker above it,
// the 9-Slice cap lines on it, and the width previews below it.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Share2 } from "lucide-react";
import type { EditorEngine } from "@/core";
import { GameSpriteMeta, SliceMiddle, SliceRect, SlotSpec, renderNineSlice, sharedBy, widthLabel } from "@/core/game";
import { useEditor } from "@/state/editor-store";
import { useGame } from "@/state/game-store";
import { useSliceDraft } from "@/state/slice-draft-store";
import { openStudioSprite, studioPath } from "@/state/studio";
import { cn } from "@/components/ui/cn";
import { PixelPreview } from "./PixelPreview";
import { useGraphTick } from "./useGraphTick";

function useGameSprite() {
  const engine = useEditor((s) => s.engine);
  useGraphTick(engine);
  const game = (engine?.graph.getMeta().game ?? null) as GameSpriteMeta | null;
  return { engine, game };
}

export function sliceOf(spec: SlotSpec): SliceRect {
  return spec.slice ?? { x: 0, y: 0, width: spec.width, height: spec.height };
}

export type Guide = "left" | "right" | "top" | "bottom";

/** Move one guide to a pixel position, keeping at least one pixel of middle. */
export function moveGuide(slice: SliceRect, guide: Guide, at: number, size: { width: number; height: number }): SliceRect {
  let left = slice.x, right = slice.x + slice.width, top = slice.y, bottom = slice.y + slice.height;
  const p = Math.round(at);
  if (guide === "left") left = Math.max(0, Math.min(p, right - 1));
  if (guide === "right") right = Math.min(size.width, Math.max(p, left + 1));
  if (guide === "top") top = Math.max(0, Math.min(p, bottom - 1));
  if (guide === "bottom") bottom = Math.min(size.height, Math.max(p, top + 1));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Show a state's frame, adding blank cels first when it (or one before it) has none. */
export function showState(engine: EditorEngine, index: number): void {
  let frames = engine.graph.getFrames();
  if (!frames[index]) {
    engine.showFrame(frames[frames.length - 1].id);
    for (let i = frames.length; i <= index; i++) engine.addFrame();
    frames = engine.graph.getFrames();
  }
  engine.showFrame(frames[index].id);
}

/** Opens the sprite a part is shared from. Its art is what every sprite using it shows. */
export function useOpenShared(): (projectId: string, name: string) => void {
  const router = useRouter();
  return (projectId, name) => {
    void openStudioSprite(projectId, name).then((id) => {
      if (id) router.push(studioPath(projectId, "sprite", name));
    });
  };
}

/** How many sprites use a shared one. */
export function useSharedCount(name: string | null): number {
  const project = useGame((s) => s.project);
  return name && project ? sharedBy(project.slots, name).length : 0;
}

export function countSprites(n: number): string {
  return `${n} sprite${n === 1 ? "" : "s"}`;
}

/** Above the canvas: which state you're drawing, or how far a shared sprite reaches. */
export function SpriteTypeBar() {
  const { engine, game } = useGameSprite();
  const users = useSharedCount(game?.slot ?? null);
  if (!engine || !game) return null;
  const states = game.spec.type === "states" ? game.spec.states ?? [] : [];
  if (!states.length && !users) return null;
  const frames = engine.graph.getFrames();
  const active = engine.graph.getActiveFrameId();
  return (
    <div data-type-editor className="flex shrink-0 flex-wrap items-center gap-2 border-b border-panel-border bg-panel px-3 py-1.5 text-xs">
      {states.length > 0 && (
        <div role="group" aria-label="State" className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-ink-faint">State</span>
          {states.map((name, i) => {
            const on = frames[i]?.id === active;
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                title={frames[i] ? `Draw ${name}` : `Add a cel for ${name} and draw it`}
                onClick={() => showState(engine, i)}
                className={cn("rounded-md border px-2 py-1 font-mono", on ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border bg-panel-sunken text-ink-dim hover:text-ink")}
              >
                {name}{frames[i] ? "" : " +"}
              </button>
            );
          })}
        </div>
      )}
      {users > 0 && (
        <p className="flex items-center gap-1.5 text-[#ffb38a]">
          <Share2 size={12} /> Shared. Editing this changes {countSprites(users)}.
        </p>
      )}
    </div>
  );
}

const HIT = 9;

/** On the canvas: dashed cap lines you can drag. They follow pan and zoom. */
export function SliceOverlay() {
  const { engine, game } = useGameSprite();
  const ready = useEditor((s) => s.ready);
  const draft = useSliceDraft((s) => s.slice);
  const setDraft = useSliceDraft((s) => s.setSlice);
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Guide | null>(null);
  const on = ready && game?.spec.type === "nineSlice";

  useEffect(() => {
    const renderer = on ? engine?.getRenderer() : null;
    if (!renderer) return;
    setView(renderer.getViewport());
    return renderer.onViewportChange(setView);
  }, [engine, on]);
  // Never carry a half-finished drag to another sprite.
  useEffect(() => () => setDraft(null), [engine, setDraft]);

  if (!engine || !game || !on) return null;
  const spec = game.spec;
  const slice = draft ?? sliceOf(spec);
  const commit = (next: SliceRect) => {
    const now = sliceOf(spec);
    if (next.x !== now.x || next.width !== now.width) engine.setGameMeta({ ...game, spec: { ...spec, slice: next } }, "Move slice guide");
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !root.current) return;
    const at = (e.clientX - root.current.getBoundingClientRect().left - view.x) / view.zoom;
    setDraft(moveGuide(useSliceDraft.getState().slice ?? sliceOf(spec), drag.current, at, spec));
  };
  const end = (save: boolean) => {
    const last = useSliceDraft.getState().slice;
    if (save && drag.current && last) commit(last);
    drag.current = null;
    setDraft(null);
  };

  const top = view.y - 22, height = spec.height * view.zoom + 44;
  const line = (guide: "left" | "right") => {
    const px = guide === "left" ? slice.x : slice.x + slice.width;
    const cap = guide === "left" ? slice.x : spec.width - slice.x - slice.width;
    return (
      <div
        key={guide}
        role="slider"
        tabIndex={0}
        aria-label={`${guide === "left" ? "Left" : "Right"} cap`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={spec.width}
        aria-valuenow={px}
        aria-valuetext={`${cap} px cap`}
        title="Drag to move the cap, or use the arrow keys"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = guide;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        onKeyDown={(e) => {
          const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          if (!step) return;
          // Keep the arrows from also stepping frames or nudging pixels.
          e.preventDefault();
          e.stopPropagation();
          commit(moveGuide(slice, guide, px + step, spec));
        }}
        className="group pointer-events-auto absolute touch-none cursor-ew-resize outline-none"
        style={{ left: view.x + px * view.zoom - HIT / 2, top, width: HIT, height }}
      >
        <div className="mx-auto h-full w-0 border-l-2 border-dashed border-[#ffb38a] group-hover:border-solid group-focus-visible:border-solid" />
      </div>
    );
  };
  const label = (text: string, from: number, to: number) => (
    <span className="absolute -translate-x-1/2 whitespace-nowrap rounded bg-panel/80 px-1 text-[11px] text-[#ffb38a]" style={{ left: view.x + ((from + to) / 2) * view.zoom, top: top - 18 }}>
      {text}
    </span>
  );
  return (
    <div ref={root} className="pointer-events-none absolute inset-0 overflow-hidden">
      {label("left cap", 0, slice.x)}
      {label(`middle · ${spec.middle === "stretch" ? "stretches" : "repeats"}`, slice.x, slice.x + slice.width)}
      {label("right cap", slice.x + slice.width, spec.width)}
      {line("left")}
      {line("right")}
    </div>
  );
}

/** Below the canvas: Middle repeat or stretch, and the sprite at every width the game asks for. */
export function SliceStrip() {
  const { engine, game } = useGameSprite();
  const draft = useSliceDraft((s) => s.slice);
  if (!engine || !game || game.spec.type !== "nineSlice") return null;
  const spec = game.spec;
  const frame = engine.graph.getFrames()[0];
  if (!frame) return null;
  const img = engine.readFramePixels(frame.id);
  const slice = draft ?? sliceOf(spec);
  const middle: SliceMiddle = spec.middle ?? "repeat";
  const widths = spec.widths?.length ? spec.widths : [spec.width];
  const scale = Math.max(1, Math.min(4, Math.floor(180 / Math.max(...widths)), Math.floor(56 / spec.height)));
  const setMiddle = (next: SliceMiddle) => {
    if (next === middle) return;
    // Repeat is the default and stays out of the file.
    const { middle: _old, ...rest } = spec;
    void _old;
    engine.setGameMeta({ ...game, spec: next === "stretch" ? { ...rest, middle: next } : rest }, `Middle: ${next}`);
  };
  return (
    <section data-type-editor aria-label="9-Slice" className="shrink-0 border-t border-panel-border bg-panel px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-faint">Drag the dashed lines to move the caps</span>
        <div role="group" aria-label="Middle" className="ml-auto flex gap-1">
          {(["repeat", "stretch"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={middle === m}
              onClick={() => setMiddle(m)}
              className={cn("rounded-md border px-2 py-1", middle === m ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border bg-panel-sunken text-ink-dim hover:text-ink")}
            >
              Middle: {m}
            </button>
          ))}
        </div>
      </div>
      {middle === "stretch" && <p className="mt-1 text-[11px] text-amber-300">Preview only for now: the game still repeats the middle until AtelierKit supports stretch.</p>}
      <p className="mb-1 mt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Preview at every width the game uses</p>
      <div className="flex flex-wrap items-end gap-3">
        {widths.map((w) => (
          <div key={w} data-width={w} className="flex flex-col items-center gap-1 rounded-lg bg-panel-sunken p-2">
            <PixelPreview image={renderNineSlice(img, slice, w, img.height, middle)} scale={scale} />
            <span className="text-[11px] text-ink-dim">{widthLabel(w, spec.width)} · {w}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The bars around the canvas change its height per sprite, so center the sprite again when that happens. */
export function useFitWithStrips(box: React.RefObject<HTMLElement>): void {
  const engine = useEditor((s) => s.engine);
  const height = useRef(0);
  useEffect(() => {
    const now = box.current?.clientHeight ?? 0;
    if (!engine || !now || now === height.current) return;
    height.current = now;
    if (engine.graph.getKind() !== "sprite") return;
    // Two frames: the canvas takes its new size first.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => engine.fitToView());
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [engine, box]);
}
