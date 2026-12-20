"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import {
  exportCells,
  frameStates,
  stepCaption,
  tagFrames,
  type EditorEngine,
  type Frame,
  type FrameTag,
  type Sequence,
  type SequenceStep,
} from "@/core";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import { PixelPreview, fitScale } from "@/components/game/PixelPreview";
import { SLOT_STATUS_LABEL } from "@/core/game/types";
import { cn } from "@/components/ui/cn";
import { useEditor } from "@/state/editor-store";
import { getProject } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { useSpriteView } from "@/state/sprite-view-store";

type Filter = "all" | "animation" | "upgrade" | "state";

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

/** Composite of a frame (or of some layers on it), cached per render pass. */
function usePixels(engine: EditorEngine, tick: number) {
  return useMemo(() => {
    const cache = new Map<string, PixelImage>();
    return (frameId: string, layerIds?: string[] | null): PixelImage => {
      const key = `${frameId}|${layerIds ? layerIds.join(",") : "*"}`;
      let img = cache.get(key);
      if (!img) {
        img = engine.readFramePixels(frameId, layerIds ?? undefined);
        cache.set(key, img);
      }
      return img;
    };
  }, [engine, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Thumb({ image, size = 84 }: { image: PixelImage; size?: number }) {
  return (
    <div className="flex items-center justify-center rounded-md bg-[conic-gradient(#2a2d34_25%,#22252b_0_50%,#2a2d34_0_75%,#22252b_0)] bg-[length:12px_12px]" style={{ width: size + 16, height: Math.round(size * 0.75) + 8 }}>
      <PixelPreview image={image} scale={fitScale(image.width, image.height, size, Math.round(size * 0.65))} />
    </div>
  );
}

/**
 * The Sequences tab of the Sprite editor (NOK-194), after `sprite-detail.png`:
 * a header, rows of slot cards for Animations (Tags), Upgrades and States, the
 * "Try it" picker and the grid of what export writes. Every change goes
 * through the engine's Commands.
 */
export function SequencesView({ projectId }: { projectId: string }) {
  const engine = useEditor((s) => s.engine);
  const active = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  if (!engine || engine.graph.getKind() !== "sprite") return null;
  return <Sequences engine={engine} projectId={projectId} slotName={active?.slot} />;
}

function Sequences({ engine, projectId, slotName }: { engine: EditorEngine; projectId: string; slotName?: string }) {
  const tick = useDocTick(engine);
  const pixels = usePixels(engine, tick);
  const setView = useSpriteView((s) => s.setView);
  const showFrame = useEditor((s) => s.showFrame);
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState<string | null>(null);
  const [branchFor, setBranchFor] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [tryStep, setTryStep] = useState<string | null>(null);
  const [tryFrame, setTryFrame] = useState<string | null>(null);

  const graph = engine.graph;
  const frames = graph.getFrames();
  const tags = graph.getTags();
  const sequences = graph.getSequences();
  const upgrades = sequences.filter((s) => s.kind === "upgrade");
  const states = sequences.filter((s) => s.kind === "state");
  const meta = graph.getMeta();
  const spec = meta.game?.spec;
  const gameStates = states.length === 0 && spec?.type === "states" ? frameStates(spec.states, frames) : [];
  const animations: { tag: FrameTag | null; ids: string[] }[] = tags.length ? tags.map((t) => ({ tag: t, ids: tagFrames(frames, t) })) : [{ tag: null, ids: frames.map((f) => f.id) }];
  const slot = slotName ? getProject(projectId)?.slots.find((s) => s.name === slotName) : undefined;
  const size = graph.getCanvasSize();
  const layers = graph.getLayers().filter((l) => l.type === "raster");
  const layerName = (id: string) => graph.getLayer(id)?.name ?? "deleted layer";
  const frameIndex = (id: string) => frames.findIndex((f) => f.id === id) + 1;
  const frameMs = (id: string) => frames.find((f) => f.id === id)?.durationMs ?? 100;

  // Try it: an upgrade step (or state) × a frame of the first animation.
  const trySteps: { seq: Sequence; step: SequenceStep }[] = [...upgrades, ...states].flatMap((seq) => seq.steps.map((step) => ({ seq, step })));
  const pickedStep = trySteps.find((x) => x.step.id === tryStep) ?? trySteps[0] ?? null;
  const animFrames = animations[0].ids;
  const pickedFrame = animFrames.includes(tryFrame ?? "") ? tryFrame! : animFrames[0];
  const firstTag = animations[0].tag;
  const cells = exportCells(sequences, frames, firstTag);
  const cols = [...new Set(cells.map((c) => c.frameId))];
  const rows = [...new Map(cells.map((c) => [`${c.upgrade ?? ""}|${c.state ?? ""}`, c])).values()];

  const openCanvas = (frameId?: string, layerIds?: string[]) => {
    if (frameId && frameId !== graph.getActiveFrameId()) showFrame(frameId);
    if (layerIds) engine.showStepLayers(layerIds);
    setView("canvas");
  };
  const newFrameIn = (tag: FrameTag | null, ids: string[]) => {
    const last = ids[ids.length - 1];
    if (last && last !== graph.getActiveFrameId()) showFrame(last);
    engine.addFrame();
    const added = graph.getActiveFrameId();
    if (tag && frames.length < graph.getFrames().length) {
      const at = graph.getFrames().findIndex((f) => f.id === added);
      const newId = at === -1 ? graph.getFrames()[graph.getFrames().length - 1].id : graph.getFrames()[at].id;
      engine.setTags(graph.getStoredTags().map((t) => (t.id === tag.id ? { ...t, toFrameId: newId } : t)), "Tag range");
    }
  };
  const addAnimation = () => {
    const name = tags.length === 0 ? "idle" : `anim ${tags.length + 1}`;
    engine.setTags([...graph.getStoredTags(), { id: `tag-${Date.now().toString(36)}`, name, fromFrameId: frames[0].id, toFrameId: frames[frames.length - 1].id, direction: "forward" }], "New animation");
  };
  const rename = (seq: Sequence, name: string) => {
    if (!name.trim() || name === seq.name) return;
    engine.setSequences(graph.getStoredSequences().map((s) => (s.id === seq.id ? { ...s, name: name.trim() } : s)), "Rename sequence");
  };
  const deleteSequence = (seq: Sequence) => engine.setSequences(graph.getStoredSequences().filter((s) => s.id !== seq.id), "Delete sequence");
  const deleteStep = (seq: Sequence, step: SequenceStep) =>
    engine.setSequences(
      graph.getStoredSequences().map((s) => (s.id === seq.id ? { ...s, steps: s.steps.filter((x) => x.id !== step.id).map((x) => (x.parentId === step.id ? { ...x, parentId: step.parentId ?? null } : x)) } : s)),
      "Delete step",
    );

  const chip = (id: Filter, label: string) => (
    <button type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("rounded-md border px-3 py-1 text-xs", filter === id ? "border-accent bg-accent/15 text-ink" : "border-panel-border text-ink-dim hover:text-ink")}>
      {label}
    </button>
  );
  const show = (f: Filter) => filter === "all" || filter === f;
  const card = "flex flex-col gap-1 rounded-lg border p-1.5 text-left";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-panel-sunken text-ink" aria-label="Sequences">
      {/* Header */}
      <header className="flex items-center gap-4 border-b border-panel-border bg-panel px-5 py-3">
        <Link href={studioPath(projectId, "library")} className="flex items-center gap-1 text-sm text-ink-dim hover:text-ink"><ArrowLeft size={14} /> Library</Link>
        <Thumb image={pixels(frames[0].id)} size={40} />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold">{meta.name}</h1>
          <p className="truncate text-xs text-ink-faint">
            {[slot?.category, `${size.width}×${size.height}`, graph.getPalette()?.name, `${layers.length} ${layers.length === 1 ? "layer" : "layers"}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {slot && <span className="rounded bg-amber-400/15 px-2 py-0.5 text-[11px] text-amber-200">{SLOT_STATUS_LABEL[slot.status]}</span>}
          <button type="button" onClick={() => openCanvas()} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white">Open in workspace</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 overflow-auto p-5">
        {/* Rows */}
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {chip("all", "All sequences")}
            {chip("animation", `Animations ${animations.filter((a) => a.tag).length}`)}
            {chip("upgrade", `Upgrades ${upgrades.reduce((n, s) => n + s.steps.length, 0)}`)}
            {chip("state", `States ${states.reduce((n, s) => n + s.steps.length, 0) || gameStates.length}`)}
            <div className="relative ml-auto">
              <button type="button" aria-expanded={newOpen} onClick={() => setNewOpen(!newOpen)} className="flex items-center gap-1 rounded-md border border-panel-border px-3 py-1 text-xs text-ink-dim hover:text-ink"><Plus size={12} /> New sequence</button>
              {newOpen && (
                <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-panel-border bg-panel p-1 shadow-xl" role="menu">
                  <button type="button" role="menuitem" className="block w-full rounded px-3 py-1.5 text-left text-xs hover:bg-panel-sunken" onClick={() => { addAnimation(); setNewOpen(false); }}>Animation <span className="text-ink-faint">frames over time</span></button>
                  <button type="button" role="menuitem" className="block w-full rounded px-3 py-1.5 text-left text-xs hover:bg-panel-sunken" onClick={() => { engine.addSequence("upgrade"); setNewOpen(false); }}>Upgrade <span className="text-ink-faint">steps that build on each other</span></button>
                  <button type="button" role="menuitem" className="block w-full rounded px-3 py-1.5 text-left text-xs hover:bg-panel-sunken" onClick={() => { engine.addSequence("state"); setNewOpen(false); }}>State <span className="text-ink-faint">named looks that swap in</span></button>
                </div>
              )}
            </div>
          </div>

          {show("animation") && animations.map(({ tag, ids }) => (
            <section key={tag?.id ?? "all"} className="rounded-xl border border-panel-border bg-panel p-3" aria-label={`Animation ${tag?.name ?? "all frames"}`}>
              <div className="mb-2 flex items-center gap-2">
                <span className="rounded bg-orange-400/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-orange-200">Animation</span>
                <span className="text-sm font-semibold">{tag?.name ?? "All frames"}</span>
                <span className="text-xs text-ink-faint">Frames over time · {tag ? { forward: "Forward", reverse: "Reverse", pingpong: "Ping-pong" }[tag.direction] : "Forward"} loop · each slot is one frame</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {ids.map((id) => (
                  <button key={id} type="button" className={cn(card, id === graph.getActiveFrameId() ? "border-accent" : "border-panel-border hover:border-ink-faint")} onClick={() => openCanvas(id)} aria-label={`Open frame ${frameIndex(id)} in the workspace`}>
                    <Thumb image={pixels(id)} />
                    <span className="text-xs">Frame {frameIndex(id)}</span>
                    <span className="text-[10px] text-ink-faint">{frameMs(id)} ms</span>
                  </button>
                ))}
                <button type="button" onClick={() => newFrameIn(tag, ids)} className="flex w-[100px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-panel-border text-xs text-ink-dim hover:text-ink"><Plus size={14} /> New frame</button>
              </div>
            </section>
          ))}

          {[...upgrades, ...states].filter((s) => show(s.kind)).map((seq) => (
            <section key={seq.id} className="rounded-xl border border-panel-border bg-panel p-3" aria-label={`${seq.kind === "upgrade" ? "Upgrade" : "State"} ${seq.name}`}>
              <div className="mb-2 flex items-center gap-2">
                <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", seq.kind === "upgrade" ? "bg-indigo-400/15 text-indigo-200" : "bg-emerald-400/15 text-emerald-200")}>{seq.kind === "upgrade" ? "Upgrade" : "State"}</span>
                <input aria-label={`Name of ${seq.name}`} defaultValue={seq.name} key={seq.name} onBlur={(e) => rename(seq, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="w-44 rounded border border-transparent bg-transparent px-1 text-sm font-semibold hover:border-panel-border focus:border-panel-border" />
                <span className="text-xs text-ink-faint">{seq.kind === "upgrade" ? "Steps that build on each other · each slot adds one layer" : "Named looks that swap in, like full, cracked, broken"}</span>
                <button type="button" aria-label={`Delete ${seq.name}`} title="Delete this sequence (its layers stay)" onClick={() => deleteSequence(seq)} className="ml-auto rounded p-1 text-ink-faint hover:text-ink"><Trash2 size={13} /></button>
              </div>
              <div className="flex flex-wrap gap-2">
                {seq.steps.map((step, i) => (
                  <div key={step.id} className="relative">
                    <button type="button" className={cn(card, pickedStep?.step.id === step.id ? "border-accent" : "border-panel-border hover:border-ink-faint")} onClick={() => setTryStep(step.id)} aria-label={`Try ${step.name}`} aria-pressed={pickedStep?.step.id === step.id}>
                      <Thumb image={pixels(pickedFrame, step.layerIds)} />
                      <span className="text-xs">{step.name}</span>
                      <span className="w-[100px] text-[10px] leading-tight text-ink-faint">{stepCaption(seq, step, layerName)}</span>
                    </button>
                    <button type="button" aria-label={`Actions for ${step.name}`} aria-expanded={menu === step.id} onClick={() => { setMenu(menu === step.id ? null : step.id); setBranchFor(null); }} className="absolute right-1 top-1 rounded bg-panel/80 p-0.5 text-ink-dim hover:text-ink"><MoreHorizontal size={13} /></button>
                    {menu === step.id && (
                      <div role="menu" className="absolute left-full top-2 z-20 ml-1 w-64 rounded-lg border border-panel-border bg-panel p-1 text-xs shadow-xl">
                        <MenuItem label="Duplicate" hint="independent copy" onClick={() => { engine.duplicateStep(seq.id, step.id); setMenu(null); }} />
                        <MenuItem label="Build on this" hint="adds a layer" onClick={() => { engine.buildOnStep(seq.id, step.id); setMenu(null); }} />
                        {i > 0 && <MenuItem label="Branch from parent…" hint="pick any slot" onClick={() => setBranchFor(branchFor === step.id ? null : step.id)} />}
                        {branchFor === step.id && (
                          <div className="my-1 space-y-1 rounded bg-panel-sunken p-1">
                            {seq.steps.slice(0, i).map((p) => (
                              <div key={p.id} className="flex items-center gap-1">
                                <span className="flex-1 truncate px-1">{p.name}</span>
                                <button type="button" className="rounded border border-panel-border px-1.5 py-0.5 hover:text-ink" onClick={() => { engine.buildOnStep(seq.id, p.id); setMenu(null); }}>Build on {p.name}</button>
                                <button type="button" className="rounded border border-panel-border px-1.5 py-0.5 hover:text-ink" onClick={() => { engine.duplicateStep(seq.id, p.id); setMenu(null); }}>Copy</button>
                              </div>
                            ))}
                          </div>
                        )}
                        <MenuItem label="Open in workspace" hint="shows its layers" onClick={() => { setMenu(null); openCanvas(pickedFrame, step.layerIds); }} />
                        {i > 0 && <MenuItem label="Delete step" hint="its layers stay" onClick={() => { deleteStep(seq, step); setMenu(null); }} />}
                      </div>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => engine.buildOnStep(seq.id, seq.steps[seq.steps.length - 1].id)} className="flex w-[100px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-panel-border text-xs text-ink-dim hover:text-ink">
                  <Plus size={14} /> {seq.kind === "upgrade" ? "New upgrade" : "New state"}
                </button>
              </div>
            </section>
          ))}

          {show("state") && gameStates.length > 0 && (
            <section className="rounded-xl border border-panel-border bg-panel p-3" aria-label="States from the game">
              <div className="mb-2 flex items-center gap-2">
                <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-200">State</span>
                <span className="text-sm font-semibold">States (from the game)</span>
                <span className="text-xs text-ink-faint">One frame per state · the game picks the state and recolors it</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {gameStates.map((s) => (
                  <button key={s.frameId} type="button" className={cn(card, "border-panel-border hover:border-ink-faint")} onClick={() => openCanvas(s.frameId)} aria-label={`Open state ${s.name} in the workspace`}>
                    <Thumb image={pixels(s.frameId)} />
                    <span className="text-xs">{s.name}</span>
                    <span className="text-[10px] text-ink-faint">frame {frameIndex(s.frameId)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {filter !== "all" && filter !== "animation" && (filter === "upgrade" ? upgrades.length === 0 : states.length === 0 && gameStates.length === 0) && (
            <p className="rounded-xl border border-dashed border-panel-border p-6 text-center text-xs text-ink-dim">
              No {filter === "upgrade" ? "upgrades" : "states"} yet. New sequence adds one; its first step shows the layers you have now.
            </p>
          )}
        </div>

        {/* Right column */}
        <aside className="w-[340px] shrink-0 space-y-3">
          <section className="rounded-xl border border-panel-border bg-panel p-3" aria-label="Try it">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Try it: pick an upgrade and a frame</h2>
            <div className="mb-2 flex justify-center rounded-lg bg-panel-sunken p-3">
              {(() => {
                const img = pixels(pickedFrame, pickedStep?.step.layerIds);
                return <PixelPreview image={img} scale={fitScale(img.width, img.height, 300, 140)} />;
              })()}
            </div>
            {trySteps.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1">
                {trySteps.map(({ step }) => (
                  <button key={step.id} type="button" aria-pressed={pickedStep?.step.id === step.id} onClick={() => setTryStep(step.id)} className={cn("rounded border px-2 py-0.5 text-xs", pickedStep?.step.id === step.id ? "border-accent bg-accent/20" : "border-panel-border text-ink-dim")}>{step.name}</button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1 text-xs text-ink-faint">
              {firstTag?.name ?? "frame"}
              {animFrames.map((id) => (
                <button key={id} type="button" aria-label={`Try frame ${frameIndex(id)}`} aria-pressed={pickedFrame === id} onClick={() => setTryFrame(id)} className={cn("rounded border px-2 py-0.5", pickedFrame === id ? "border-accent bg-accent/20 text-ink" : "border-panel-border")}>{frameIndex(id)}</button>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-dim">
              {pickedStep
                ? `${pickedStep.step.name}, ${firstTag?.name ?? "frame"} ${frameIndex(pickedFrame)}: drawn from ${pickedStep.step.layerIds.map(layerName).join(" + ") || "no layers"}.`
                : "Add an Upgrade or State sequence to try its steps on every frame."}
            </p>
          </section>

          <section className="rounded-xl border border-panel-border bg-panel p-3" aria-label="What export writes">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">What export writes: every upgrade × every frame</h2>
            <div className="overflow-x-auto">
              <table className="text-[10px] text-ink-faint">
                <thead>
                  <tr>
                    <th />
                    {cols.map((id) => <th key={id} className="px-1 font-normal">F{frameIndex(id)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.upgrade}|${r.state}`}>
                      <td className="pr-2 text-left text-xs text-ink-dim">{[r.upgrade, r.state].filter(Boolean).join(" · ") || "Sprite"}</td>
                      {cols.map((id) => {
                        const img = pixels(id, r.layerIds);
                        return (
                          <td key={id} className="p-0.5">
                            <div className="flex h-9 w-12 items-center justify-center rounded bg-panel-sunken"><PixelPreview image={img} scale={fitScale(img.width, img.height, 44, 30)} /></div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-ink-dim">{cells.length} {cells.length === 1 ? "texture" : "textures"}.</p>
          </section>

          <section className="rounded-xl border border-panel-border bg-panel p-3" aria-label="How export knows">
            <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">How export knows</h2>
            <p className="mb-2 text-xs text-ink-dim">Each upgrade and state is saved as a named list of layers. Nothing is guessed from layer names.</p>
            <pre className="max-h-64 overflow-auto rounded-lg bg-panel-sunken p-2 text-[10px] leading-snug text-ink-dim">{JSON.stringify(manifestPreview(meta.name, size, layers.map((l) => l.id), upgrades, states, tags, frames, layerName), null, 2)}</pre>
          </section>
        </aside>
      </div>
    </div>
  );
}

function MenuItem({ label, hint, onClick }: { label: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-panel-sunken">
      <span className="text-ink">{label}</span>
      <span className="ml-auto text-[10px] text-ink-faint">{hint}</span>
    </button>
  );
}

function manifestPreview(
  name: string,
  size: { width: number; height: number },
  layerIds: string[],
  upgrades: Sequence[],
  states: Sequence[],
  tags: FrameTag[],
  frames: readonly Frame[],
  layerName: (id: string) => string,
) {
  const byName = (seqs: Sequence[]) => Object.fromEntries(seqs.flatMap((s) => s.steps.map((st) => [st.name, st.layerIds.map(layerName)])));
  return {
    sprite: name,
    size: [size.width, size.height],
    layers: layerIds.map(layerName),
    ...(upgrades.length ? { upgrades: byName(upgrades) } : {}),
    ...(states.length ? { states: byName(states) } : {}),
    animations: tags.length
      ? Object.fromEntries(tags.map((t) => [t.name, { frames: tagFrames(frames, t).length, loop: t.direction }]))
      : { default: { frames: frames.length, loop: "forward" } },
  };
}
