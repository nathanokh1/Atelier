"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Eye, EyeOff, Link2, Pause, Play, Plus, SkipBack, SkipForward, Sparkles, Trash2, Unlink } from "lucide-react";
import { celMark, playOrder, tagFrames, type EditorEngine, type FrameTag, type TagDirection } from "@/core";
import { PixelPreview } from "@/components/game/PixelPreview";
import { cn } from "@/components/ui/cn";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import { useEditor } from "@/state/editor-store";
import { usePanels } from "@/state/panel-layout";
import { useTimeline } from "@/state/timeline-store";
import { boxScale } from "./Frames";

const DIRECTIONS: { id: TagDirection; label: string }[] = [
  { id: "forward", label: "Forward" },
  { id: "reverse", label: "Reverse" },
  { id: "pingpong", label: "Ping-pong" },
];
const COL = 44; // px per frame column
const PICTURE = 36;

/** Re-render when the document changes. */
export function useDocTick(engine: EditorEngine | null): number {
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

/**
 * A small picture of every frame. Edits replace a cel's pixels whole, so a frame
 * whose cels and layers are the same objects and settings as last time keeps its
 * picture, and only frames that changed are read again.
 */
function useFramePictures(engine: EditorEngine | null, tick: number): Map<string, PixelImage> {
  const [pictures, setPictures] = useState<Map<string, PixelImage>>(new Map());
  const seen = useRef<{ engine: EditorEngine | null; parts: Map<string, unknown[]>; pictures: Map<string, PixelImage> }>({ engine: null, parts: new Map(), pictures: new Map() });
  useEffect(() => {
    if (!engine || engine.graph.getKind() !== "sprite") return;
    const read = () => {
      const { graph } = engine;
      const last = seen.current.engine === engine ? seen.current : { parts: new Map<string, unknown[]>(), pictures: new Map<string, PixelImage>() };
      const layers = graph.getLayers();
      const { width, height } = graph.getCanvasSize();
      const active = graph.getActiveFrameId();
      const parts = new Map<string, unknown[]>(), next = new Map<string, PixelImage>();
      let changed = seen.current.engine !== engine;
      for (const frame of graph.getFrames()) {
        const now: unknown[] = [width, height];
        for (const l of layers) {
          const cel = graph.resolveCel(l.id, frame.id);
          now.push(l.id, l.visible, l.opacity, l.blendMode, l.mask, l.transform.x, l.transform.y, l.transform.scaleX, l.transform.scaleY, l.transform.rotation, l.parentId, l.maskEnabled, l.clip, cel?.offsetX, cel?.offsetY, cel?.opacity, cel?.frameId === active && cel.layerId === l.id && l.type !== "group" ? l.source : cel?.source);
        }
        const before = last.parts.get(frame.id);
        const kept = last.pictures.get(frame.id);
        parts.set(frame.id, now);
        if (kept && before?.length === now.length && before.every((v, i) => v === now[i])) next.set(frame.id, kept);
        else {
          next.set(frame.id, engine.readFramePixels(frame.id));
          changed = true;
        }
      }
      changed ||= next.size !== last.pictures.size;
      seen.current = { engine, parts, pictures: next };
      if (changed) setPictures(next);
    };
    // A brush stroke changes the sprite many times a second; the pictures can follow a moment later.
    const t = setTimeout(read, seen.current.engine === engine ? 120 : 0);
    return () => clearTimeout(t);
  }, [engine, tick]);
  return pictures;
}

/** The frames the Timeline plays right now: the Loop tag's, else all of them. */
export function useLoopOrder(engine: EditorEngine | null, tick: number): { order: string[]; tag: FrameTag | null } {
  const loopTagId = useTimeline((s) => s.loopTagId);
  return useMemo(() => {
    if (!engine) return { order: [], tag: null };
    const tag = engine.graph.getTags().find((t) => t.id === loopTagId) ?? null;
    return { order: playOrder(engine.graph.getFrames(), tag), tag };
  }, [engine, loopTagId, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The Sprite editor's Timeline (NOK-192): a row per layer, a column per frame,
 * a Tags band on top, and play / onion skin / loop / duration controls. Every
 * change to the Document goes through the engine's Commands, so undo works.
 */
export function Timeline() {
  const engine = useEditor((s) => s.engine);
  const documentKind = useEditor((s) => s.documentKind);
  const showFrame = useEditor((s) => s.showFrame);
  const selectLayer = useEditor((s) => s.selectLayer);
  const toggleVisibility = useEditor((s) => s.toggleVisibility);
  const tall = usePanels((s) => s.layout.timeline !== null);
  const tick = useDocTick(engine);
  const { playing, playheadId, onion, loopTagId, setPlaying, setPlayhead, setOnion, setLoopTag } = useTimeline();
  const pictures = useFramePictures(engine, tick);
  const { order, tag: loopTag } = useLoopOrder(engine, tick);
  const [editTagId, setEditTagId] = useState<string | null>(null);
  const [msDraft, setMsDraft] = useState<string | null>(null);

  // Playback: step the playhead through the loop at each frame's duration.
  useEffect(() => {
    if (!playing || !engine || order.length === 0) return;
    const at = playheadId ? order.indexOf(playheadId) : -1;
    const current = order[at === -1 ? 0 : at];
    if (at === -1) {
      setPlayhead(current);
      return;
    }
    const ms = engine.graph.getFrames().find((f) => f.id === current)?.durationMs ?? 100;
    const t = setTimeout(() => setPlayhead(order[(at + 1) % order.length]), Math.max(16, ms));
    return () => clearTimeout(t);
  }, [playing, playheadId, order, engine, setPlayhead]);

  // Keep the engine's onion skin in step (a new document starts with it off).
  useEffect(() => {
    if (engine && engine.isOnionSkin() !== onion) engine.setOnionSkin(onion);
  }, [engine, onion]);

  // A deleted Tag can't stay the Loop.
  useEffect(() => {
    if (loopTagId && engine && !engine.graph.getTags().some((t) => t.id === loopTagId)) setLoopTag(null);
  }, [engine, loopTagId, tick, setLoopTag]);

  if (documentKind !== "sprite" || !engine) return null;
  const graph = engine.graph;
  const frames = graph.getFrames();
  const activeId = graph.getActiveFrameId();
  const activeIndex = Math.max(0, frames.findIndex((f) => f.id === activeId));
  const activeFrame = frames[activeIndex];
  const layers = [...graph.getLayers()].filter((l) => l.type !== "group").reverse();
  const activeLayerId = graph.getActiveLayer()?.id ?? null;
  const cels = graph.getCels();
  const tags = graph.getTags();
  const activeCel = activeLayerId ? cels.find((c) => c.layerId === activeLayerId && c.frameId === activeId) : undefined;
  const editTag = tags.find((t) => t.id === editTagId) ?? null;

  const go = (index: number) => {
    const f = frames[Math.max(0, Math.min(frames.length - 1, index))];
    if (f && f.id !== activeId) showFrame(f.id);
  };
  const commitMs = (all: boolean) => {
    if (msDraft === null) return;
    const ms = Number(msDraft);
    setMsDraft(null);
    if (!Number.isFinite(ms) || ms <= 0) return;
    engine.setFrameDuration(all ? frames.map((f) => f.id) : [activeId], ms);
  };
  const putTags = (next: FrameTag[], label: string) => engine.setTags(next, label);
  const addTag = () => {
    const name = tags.length === 0 ? "idle" : `tag ${tags.length + 1}`;
    const tag: FrameTag = { id: `tag-${Date.now().toString(36)}`, name, fromFrameId: frames[0].id, toFrameId: frames[frames.length - 1].id, direction: "forward" };
    putTags([...graph.getStoredTags(), tag], "Add tag");
    setEditTagId(tag.id);
  };
  const patchTag = (id: string, patch: Partial<FrameTag>, label: string) =>
    putTags(graph.getStoredTags().map((t) => (t.id === id ? { ...t, ...patch } : t)), label);
  const fps = order.length > 0 ? Math.round(1000 / (order.reduce((a, id) => a + (frames.find((f) => f.id === id)?.durationMs ?? 100), 0) / order.length)) : 0;

  const btn = "flex h-7 items-center gap-1 rounded border border-panel-border px-2 text-[11px] text-ink-dim hover:text-ink disabled:opacity-40";
  const icon = "flex h-7 w-7 items-center justify-center rounded border border-panel-border text-ink-dim hover:text-ink disabled:opacity-40";

  return (
    <section aria-label="Timeline" className={cn("flex flex-col border-t border-panel-border bg-panel text-ink", tall ? "h-full" : "max-h-72")}>
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">Timeline</span>
        <button type="button" className={icon} aria-label="First frame" title="First frame" disabled={activeIndex === 0} onClick={() => go(0)}><SkipBack size={13} /></button>
        <button type="button" className={icon} aria-label="Previous frame (, or ←)" title="Previous frame (, or ←)" disabled={activeIndex === 0} onClick={() => go(activeIndex - 1)}>‹</button>
        <button
          type="button"
          className={cn(icon, playing && "border-accent text-ink")}
          aria-label={playing ? "Stop (Enter)" : "Play (Enter)"}
          title={playing ? "Stop (Enter)" : "Play (Enter)"}
          disabled={frames.length < 2}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button type="button" className={icon} aria-label="Next frame (. or →)" title="Next frame (. or →)" disabled={activeIndex >= frames.length - 1} onClick={() => go(activeIndex + 1)}>›</button>
        <button type="button" className={icon} aria-label="Last frame" title="Last frame" disabled={activeIndex >= frames.length - 1} onClick={() => go(frames.length - 1)}><SkipForward size={13} /></button>
        <span className="w-14 text-[11px] text-ink-faint" aria-live="polite">{playing ? "Playing" : "Stopped"}</span>
        <button type="button" className={cn(btn, onion && "border-accent text-ink")} aria-pressed={onion} onClick={() => setOnion(!onion)} title="Show the frames before (red) and after (blue) faintly">
          Onion Skin
        </button>
        <label className="flex items-center gap-1 text-[11px] text-ink-faint">
          Loop
          <select aria-label="Loop" value={loopTagId ?? ""} onChange={(e) => setLoopTag(e.target.value || null)} className="h-7 rounded border border-panel-border bg-panel-sunken px-1 text-[11px] text-ink">
            <option value="">All frames</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <span className="ml-1 text-[11px] text-ink-faint">Frame {activeIndex + 1} ·</span>
        <input
          aria-label="Frame duration in ms"
          inputMode="numeric"
          value={msDraft ?? String(activeFrame?.durationMs ?? 100)}
          onChange={(e) => setMsDraft(e.target.value.replace(/[^0-9]/g, ""))}
          onBlur={() => commitMs(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitMs(e.shiftKey);
            if (e.key === "Escape") setMsDraft(null);
          }}
          title="Enter sets this frame, Shift+Enter sets every frame"
          className="h-7 w-14 rounded border border-panel-border bg-panel-sunken px-1 text-right text-[11px]"
        />
        <span className="text-[11px] text-ink-faint">ms</span>
        <button
          type="button"
          className={btn}
          disabled={frames.every((f) => f.durationMs === activeFrame?.durationMs)}
          onClick={() => engine.setFrameDuration(frames.map((f) => f.id), activeFrame?.durationMs ?? 100)}
          title="Give every frame this frame's duration"
        >
          All frames {activeFrame?.durationMs ?? 100} ms
        </button>
        <span className="mx-1 h-5 w-px bg-panel-border" />
        <button type="button" className={btn} onClick={() => engine.addFrame()} title="New empty frame after this one (Alt+N)"><Plus size={12} /> Frame</button>
        <button type="button" className={btn} aria-label="Duplicate frame" title="Copy this frame after it" onClick={() => engine.duplicateFrame(activeId)}><Copy size={12} /> Duplicate</button>
        <button type="button" className={btn} aria-label="Delete frame" title="Delete this frame" disabled={frames.length <= 1} onClick={() => engine.deleteFrame(activeId)}><Trash2 size={12} /></button>
        <button type="button" className={btn} title="Have AI draw the next frames" onClick={() => {
          const { layout, change } = usePanels.getState();
          change({ hidden: layout.hidden.filter((p) => p !== "side"), collapsed: layout.collapsed.filter((s) => s !== "animator") });
          requestAnimationFrame(() => document.querySelector("[data-section=animator]")?.scrollIntoView({ block: "start", behavior: "smooth" }));
        }}><Sparkles size={12} /> Animator</button>
        {activeCel?.linkedTo ? (
          <button type="button" className={btn} onClick={() => activeLayerId && engine.unlinkCel(activeLayerId, activeId)} title="Give this cel its own copy of the pixels"><Unlink size={12} /> Unlink cel</button>
        ) : (
          <button
            type="button"
            className={btn}
            disabled={!activeLayerId || activeIndex === 0}
            onClick={() => activeLayerId && engine.linkCel(activeLayerId, activeId, frames[activeIndex - 1].id)}
            title="Share pixels with the previous frame's cel on this layer"
          >
            <Link2 size={12} /> Link to previous
          </button>
        )}
        <span className="ml-auto text-[11px] text-ink-faint">{loopTag ? `${loopTag.name} · ` : ""}{fps} fps</span>
      </div>

      <div className="min-h-0 overflow-auto px-2 pb-2">
        <div className="inline-block min-w-full">
          {/* Tags band */}
          <div className="flex items-center" style={{ height: 22 }}>
            <div className="flex w-36 shrink-0 items-center gap-1 pr-2 text-[10px] uppercase tracking-wide text-ink-faint">
              Tags
              <button type="button" className="ml-auto rounded border border-panel-border px-1 text-[10px] normal-case text-ink-dim hover:text-ink" onClick={addTag} title="Add a Tag over every frame, then set its range">+ Tag</button>
            </div>
            <div className="relative h-full" style={{ width: frames.length * COL }}>
              {tags.map((t) => {
                const ids = tagFrames(frames, t);
                const start = frames.findIndex((f) => f.id === ids[0]);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={editTagId === t.id}
                    onClick={() => setEditTagId(editTagId === t.id ? null : t.id)}
                    className={cn("absolute top-0.5 h-[18px] truncate rounded-sm border px-1 text-left text-[10px]", editTagId === t.id ? "border-accent bg-accent/30" : "border-accent/50 bg-accent/15")}
                    style={{ left: start * COL + 1, width: ids.length * COL - 2 }}
                    title={`${t.name}: frames ${start + 1} to ${start + ids.length}, ${DIRECTIONS.find((d) => d.id === t.direction)?.label}`}
                  >
                    {t.name}{t.direction !== "forward" ? ` · ${DIRECTIONS.find((d) => d.id === t.direction)?.label}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
          {editTag && (
            <div className="mb-1 flex flex-wrap items-center gap-1.5 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-[11px]" aria-label={`Tag ${editTag.name}`}>
              <input aria-label="Tag name" defaultValue={editTag.name} key={editTag.id + editTag.name} onBlur={(e) => e.target.value.trim() && e.target.value !== editTag.name && patchTag(editTag.id, { name: e.target.value.trim() }, "Rename tag")} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-6 w-24 rounded border border-panel-border bg-panel px-1" />
              <label className="flex items-center gap-1 text-ink-faint">From
                <select aria-label="Tag from frame" value={editTag.fromFrameId} onChange={(e) => patchTag(editTag.id, { fromFrameId: e.target.value }, "Tag range")} className="h-6 rounded border border-panel-border bg-panel px-1 text-ink">
                  {frames.map((f, i) => <option key={f.id} value={f.id}>{i + 1}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1 text-ink-faint">To
                <select aria-label="Tag to frame" value={editTag.toFrameId} onChange={(e) => patchTag(editTag.id, { toFrameId: e.target.value }, "Tag range")} className="h-6 rounded border border-panel-border bg-panel px-1 text-ink">
                  {frames.map((f, i) => <option key={f.id} value={f.id}>{i + 1}</option>)}
                </select>
              </label>
              <select aria-label="Tag direction" value={editTag.direction} onChange={(e) => patchTag(editTag.id, { direction: e.target.value as TagDirection }, "Tag direction")} className="h-6 rounded border border-panel-border bg-panel px-1">
                {DIRECTIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
              <button type="button" className="rounded border border-panel-border px-2 py-0.5 text-ink-dim hover:text-ink" disabled={loopTagId === editTag.id} onClick={() => setLoopTag(editTag.id)}>Loop this tag</button>
              <button type="button" className="rounded border border-panel-border px-2 py-0.5 text-ink-dim hover:text-ink" onClick={() => { putTags(graph.getStoredTags().filter((t) => t.id !== editTag.id), "Delete tag"); setEditTagId(null); }}>Delete tag</button>
            </div>
          )}

          {/* Frames: a picture and a number each */}
          <div className="flex items-center">
            <div className="w-36 shrink-0" />
            {frames.map((f, i) => (
              <button
                key={f.id}
                type="button"
                aria-label={`Frame ${i + 1}`}
                aria-pressed={f.id === activeId}
                onClick={() => go(i)}
                title={`Frame ${i + 1} · ${f.durationMs} ms`}
                className={cn(
                  "flex shrink-0 flex-col items-center gap-0.5 rounded-sm py-1 text-[10px]",
                  f.id === activeId ? "bg-accent/25 text-ink" : "text-ink-faint hover:text-ink",
                  playing && f.id === playheadId && "ring-1 ring-accent",
                )}
                style={{ width: COL }}
              >
                <span className="flex items-center justify-center" style={{ width: PICTURE, height: PICTURE }}>
                  {pictures.has(f.id) && <PixelPreview image={pictures.get(f.id)!} scale={boxScale(pictures.get(f.id)!, PICTURE)} />}
                </span>
                {i + 1}
              </button>
            ))}
          </div>

          {/* Layer rows */}
          {layers.map((layer) => (
            <div key={layer.id} className={cn("flex items-center", layer.id === activeLayerId && "bg-panel-sunken")}>
              <div className="flex w-36 shrink-0 items-center gap-1 pr-2">
                <button type="button" aria-label={`${layer.visible ? "Hide" : "Show"} ${layer.name}`} onClick={() => toggleVisibility(layer.id)} className="rounded p-0.5 text-ink-faint hover:text-ink">
                  {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
                <span className="truncate text-[11px]">{layer.name}</span>
              </div>
              {frames.map((f, i) => {
                const cel = cels.find((c) => c.layerId === layer.id && c.frameId === f.id);
                const mark = celMark(cel);
                const target = cel?.linkedTo ? frames.findIndex((x) => x.id === cel.linkedTo!.frameId) + 1 : 0;
                const here = f.id === activeId && layer.id === activeLayerId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-label={`${layer.name}, frame ${i + 1}: ${mark === "linked" ? `linked cel (shares pixels with frame ${target})` : mark === "filled" ? "cel with pixels" : "empty cel"}`}
                    aria-pressed={here}
                    onClick={() => {
                      if (layer.id !== activeLayerId) selectLayer(layer.id);
                      if (f.id !== activeId) showFrame(f.id);
                    }}
                    className={cn("flex h-6 shrink-0 items-center justify-center rounded-sm", here ? "bg-accent/30" : f.id === activeId ? "bg-accent/10" : "hover:bg-panel-sunken")}
                    style={{ width: COL }}
                  >
                    {mark === "filled" && <span className="h-2 w-2 rounded-full bg-ink" />}
                    {mark === "empty" && <span className="h-2 w-2 rounded-full border border-ink-faint" />}
                    {mark === "linked" && <span className="h-1 w-4 rounded bg-ink-dim" />}
                  </button>
                );
              })}
            </div>
          ))}
          <p className="mt-1 text-[10px] text-ink-faint">Filled dot = Cel with pixels · ring = empty Cel · bar = Linked Cel (shares pixels with another frame)</p>
        </div>
      </div>
    </section>
  );
}
