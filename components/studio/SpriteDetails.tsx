"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, X } from "lucide-react";
import { StatusChip, TypeBadge } from "@/components/game/badges";
import { SPRITE_TYPE_HELP, cannotRedraw, slotSpec, tierLabel, type Handshake, type SlotFrames } from "@/core/game";
import { canResize, getProject, setSlotSize, updateSlotPrompt, type SpriteSlot } from "@/state/projects";
import { compiledPrompt, startingPrompt } from "@/state/redraw";
import { studioPath } from "@/state/studio";
import { FrameStrip, PlayingSprite } from "./Frames";
import { AnimatorForm, FIELD, RedrawForm } from "./RedrawForm";

/**
 * One sprite up close, over the right side of the Library: it plays, shows
 * every frame and its facts, and holds the prompt to draw it again.
 */
export function SpriteDetails({ projectId, slot, art, loading, handshake, canOpen, onOpen, onClose, onChange }: {
  projectId: string;
  slot: SpriteSlot;
  art: SlotFrames | null;
  loading: boolean;
  handshake: Handshake | null;
  canOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChange: () => void;
}) {
  const [held, setHeld] = useState<number | null>(null);
  // A double-click on a card opens the editor. Until its second click has had time to land, let it through.
  const [settled, setSettled] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { setHeld(null); panel.current?.scrollTo(0, 0); }, [slot.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Another dialog on top of this one: leave the details open under it.
      if ([...document.querySelectorAll("[role=dialog]")].every((d) => d === panel.current)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const spec = slotSpec(slot);
  const count = art?.images.length ?? 0;
  const even = art?.durations.every((d) => d === art.durations[0]);
  const facts: [string, React.ReactNode][] = [
    ["Type", <span key="t" className="flex flex-wrap items-center gap-1.5"><TypeBadge type={spec.type} /> <span className="text-ink-dim">{SPRITE_TYPE_HELP[spec.type].game}</span></span>],
    ["Size", !art && !loading && canResize(slot) ? <SizeInputs key={`${slot.id} ${slot.width} ${slot.height}`} projectId={projectId} slot={slot} onChange={onChange} /> : slot.width > 0 && slot.height > 0 ? `${spec.width}×${spec.height}` : "Not set"],
    ["Frames", count > 1 ? `${count} · ${even ? `${art!.durations[0]} ms each` : "different speeds"}` : count ? "1" : "None yet"],
    ["Status", <StatusChip key="s" status={slot.status} />],
    ["Category", slot.category],
    ["Labels", slot.labels?.length ? slot.labels.join(", ") : "None"],
  ];
  const blocked = cannotRedraw(slot);
  return (
    <div ref={panel} role="dialog" aria-label={`${slot.name} details`} className="fixed bottom-0 right-0 top-0 z-40 w-[400px] max-w-full overflow-y-auto border-l border-panel-border bg-panel p-4 text-ink shadow-2xl" style={settled ? undefined : { pointerEvents: "none" }}>
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-mono text-base font-semibold" title={slot.name}>{slot.name}</h2>
        {canOpen && <button type="button" onClick={onOpen} className="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-white">Open in editor</button>}
        <button type="button" aria-label="Close details" onClick={onClose} className="rounded p-1 text-ink-faint hover:text-ink"><X size={16} /></button>
      </div>
      <div className="mt-3">
        {art ? <PlayingSprite art={art} label={`${slot.name} preview`} maxW={320} maxH={200} shown={held} onPause={setHeld} /> : (
          <div className="flex h-40 items-center justify-center rounded-lg bg-panel-sunken text-sm text-ink-faint">
            {loading ? <Loader2 size={18} className="animate-spin" aria-label="Loading" /> : spec.type === "code" ? "Drawn by the game's code" : "No pixels yet"}
          </div>
        )}
      </div>
      {art && count > 1 && (
        <div className="mt-3">
          <h3 className="mb-1.5 text-xs font-semibold">{spec.type === "states" ? "States" : "Frames"}</h3>
          <FrameStrip art={art} name={slot.name} size={44} active={held} onPick={(i) => setHeld(held === i ? null : i)} />
        </div>
      )}
      <dl className="mt-4 grid grid-cols-[5rem_1fr] gap-x-2 gap-y-1.5 text-xs">
        {facts.map(([name, value]) => (
          <div key={name} className="contents"><dt className="text-ink-faint">{name}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <UpgradeLink projectId={projectId} slot={slot} />
      <h3 className="mt-5 text-sm font-semibold">Draw it again</h3>
      {blocked ? <p className="mt-1 text-xs text-ink-dim">{blocked}</p> : loading ? null : (
        <>
          <Regenerate key={slot.id} projectId={projectId} slot={slot} art={art} handshake={handshake} onChange={onChange} />
          {(spec.type === "fixed" || spec.type === "frames") && (
            <>
              <h3 className="mb-1.5 mt-5 text-sm font-semibold">Animator</h3>
              <AnimatorForm key={slot.id} projectId={projectId} slot={slot} art={art} handshake={handshake} onKept={onChange} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** A sprite with no art yet can still change size. */
function SizeInputs({ projectId, slot, onChange }: { projectId: string; slot: SpriteSlot; onChange: () => void }) {
  const [width, setWidth] = useState(String(slot.width));
  const [height, setHeight] = useState(String(slot.height));
  const save = () => {
    const w = Number(width) || slot.width, h = Number(height) || slot.height;
    setWidth(String(w));
    setHeight(String(h));
    if (w === slot.width && h === slot.height) return;
    setSlotSize(projectId, slot.id, w, h);
    onChange();
  };
  const input = (label: string, value: string, set: (v: string) => void) => (
    <input aria-label={label} type="number" min={1} max={512} value={value} onChange={(e) => set(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="w-14 rounded border border-panel-border bg-panel-sunken px-1.5 py-0.5 text-xs text-ink" />
  );
  return <span className="flex items-center gap-1">{input("Width", width, setWidth)} × {input("Height", height, setHeight)}</span>;
}

function UpgradeLink({ projectId, slot }: { projectId: string; slot: SpriteSlot }) {
  const line = getProject(projectId)?.upgrades?.find((l) => l.looks.some((k) => k.slot === slot.id));
  const look = line?.looks.find((k) => k.slot === slot.id);
  return (
    <p className="mt-3 text-xs">
      <Link href={line ? `${studioPath(projectId, "upgrades", line.id)}?tier=${look!.tier}` : `${studioPath(projectId, "upgrades")}?new=${slot.id}`} className="text-accent underline">{line ? `${tierLabel(line, look!.tier)} of ${line.name}` : "Make upgradable"}</Link>
    </p>
  );
}

function Regenerate({ projectId, slot, art, handshake, onChange }: { projectId: string; slot: SpriteSlot; art: SlotFrames | null; handshake: Handshake | null; onChange: () => void }) {
  const written = compiledPrompt(slot, art, handshake);
  const start = startingPrompt(slot, art, handshake);
  const [prompt, setPrompt] = useState(start);
  const [note, setNote] = useState("");
  const { type } = slotSpec(slot);
  const now = art?.images.length || 1;
  const [frames, setFrames] = useState(String(now));
  // The sprite changed (a result was kept, or its art finished loading): describe it as it is now.
  useEffect(() => { setPrompt(start); }, [start]);
  useEffect(() => { setFrames(String(now)); }, [now]);
  const save = (text: string) => {
    const next = text.trim() === written ? "" : text.trim();
    if (next === (slot.prompt ?? "").trim()) return;
    updateSlotPrompt(projectId, slot.id, next);
    onChange();
  };
  return (
    <div className="mt-1.5 space-y-2">
      <label className="block text-xs text-ink-faint">Prompt
        <textarea aria-label="Prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} onBlur={() => save(prompt)} className={`${FIELD} mt-1 h-24`} />
      </label>
      <p className="text-[11px] text-ink-faint">
        {prompt.trim() === written ? "Written from the sprite itself. Edit it any way you like." : <button type="button" className="text-accent underline" onClick={() => { setPrompt(written); save(written); }}>Write it from the sprite instead</button>}
      </p>
      <label className="block text-xs text-ink-faint">What to change
        <input aria-label="What to change" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Thicker outline, brighter gold" className={`${FIELD} mt-1`} />
      </label>
      {(type === "fixed" || type === "frames") && (
        <label className="flex items-center gap-2 text-xs text-ink-faint">Frames
          <input aria-label="Frames to draw" type="number" min={1} max={32} value={frames} onChange={(e) => setFrames(e.target.value)} className="w-16 rounded-lg border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink" />
        </label>
      )}
      <p className="text-[11px] text-ink-faint">It stays {slot.width}×{slot.height} unless you write another size, such as 32x32.</p>
      <RedrawForm ask={{ projectId, slot, art, handshake, prompt, note, frames: Number(frames) || now, source: "New version" }} button="Regenerate" ready={Boolean(prompt.trim())} onKept={() => { setNote(""); onChange(); }} />
    </div>
  );
}
