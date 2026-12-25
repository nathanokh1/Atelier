"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, TriangleAlert, X } from "lucide-react";
import { PixelPreview } from "@/components/game/PixelPreview";
import { StatusChip, TypeBadge } from "@/components/game/badges";
import { cn } from "@/components/ui/cn";
import { SLOT_STATUS_LABEL, slotSpec, type SlotFrames, type SlotPlan } from "@/core/game";
import { addSlotLabel, removeSlotLabel, setSlotArchived, setSlotPlan, setSlotStatus, updateSlotPrompt, type SlotStatus, type SpriteSlot } from "@/state/projects";
import { FrameStrip, boxScale } from "./Frames";

export const STATUSES: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "changed", "exported"];

interface SlotProps {
  slot: SpriteSlot;
  art: SlotFrames | null;
  loading: boolean;
  hasGame: boolean;
  generated: boolean;
  projectId: string;
  /** What the upgrade checks found on this sprite. */
  warning?: string;
  selected: boolean;
  onSelect: (range: boolean) => void;
  onDetails: () => void;
  onOpen: () => void;
  onGenerate: () => void;
  onLabel: (label: string) => void;
  onChange: () => void;
}

function Tick({ slot, selected, onSelect, className }: Pick<SlotProps, "slot" | "selected" | "onSelect"> & { className?: string }) {
  return <input type="checkbox" aria-label={`Select ${slot.name}`} title="Shift-click selects everything in between" checked={selected} onChange={(e) => onSelect((e.nativeEvent as MouseEvent).shiftKey)} className={cn("h-4 w-4 cursor-pointer accent-[#ffb38a]", className)} />;
}

function Warning({ text }: { text?: string }) {
  return text ? <span role="img" aria-label={`Check: ${text}`} title={text} className="text-[#ffd36b]"><TriangleAlert size={12} /></span> : null;
}

function Picture({ slot, art, loading, maxW, maxH }: Pick<SlotProps, "slot" | "art" | "loading"> & { maxW: number; maxH: number }) {
  if (art) return <PixelPreview image={art.images[0]} scale={boxScale(art.images[0], maxW, maxH)} />;
  if (loading) return <span aria-label={`Loading ${slot.name}`} className="animate-pulse rounded-lg bg-panel-raised" style={{ width: maxH * 0.66, height: maxH * 0.66 }} />;
  return <span className="text-[11px] text-ink-faint">{slotSpec(slot).type === "code" ? "Drawn in code" : "No pixels yet"}</span>;
}

/** One line in the List view: the sprite, then its first four frames. */
export function SlotRow({ slot, art, loading, hasGame, projectId, warning, selected, onSelect, onDetails, onOpen, onChange }: SlotProps) {
  const spec = slotSpec(slot);
  const canOpen = drawable(slot, hasGame);
  const count = art?.images.length ?? 0;
  return (
    <article className={cn("flex items-center gap-3 rounded-xl border bg-panel px-3 py-2", selected ? "border-[#ffb38a]" : "border-panel-border", slot.archived && "border-dashed opacity-70")}>
      <Tick slot={slot} selected={selected} onSelect={onSelect} />
      <button type="button" onClick={onDetails} onDoubleClick={onOpen} aria-label={`Details for ${slot.name}`} title={canOpen ? "Click for details, double-click to edit" : "Click for details"} className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg bg-panel-sunken text-center">
        <Picture slot={slot} art={art} loading={loading} maxW={72} maxH={48} />
      </button>
      <div className="w-44 min-w-0 shrink-0">
        <h2 className="truncate font-mono text-sm font-semibold" title={slot.name}>{slot.name}</h2>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-faint">
          <TypeBadge type={spec.type} />
          <span>{slot.width > 0 && slot.height > 0 ? `${spec.width}×${spec.height}` : "size not set"}{count > 1 && ` · ${count} frames`}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">{art && count > 1 && <FrameStrip art={art} name={slot.name} size={36} max={4} onMore={onDetails} />}</div>
      <Warning text={warning} />
      <StatusChip status={slot.status} />
      {slot.archived ? (
        <button type="button" aria-label={`Restore ${slot.name}`} onClick={() => { setSlotArchived(projectId, slot.id, false); onChange(); }} className="rounded border border-panel-border px-2 py-1 text-xs">Restore</button>
      ) : canOpen && (
        <button type="button" aria-label={`Draw ${slot.name}`} onClick={onOpen} className="rounded bg-accent px-2.5 py-1 text-xs font-semibold text-white">Open</button>
      )}
    </article>
  );
}

export function SlotCard({ slot, art, loading, hasGame, generated, projectId, warning, selected, onSelect, onDetails, onOpen, onGenerate, onLabel, onChange }: SlotProps) {
  const spec = slotSpec(slot);
  const code = spec.type === "code";
  const canOpen = drawable(slot, hasGame);
  const fromGame = hasGame && (slot.plan === "keep" || slot.status === "in-game-code" || Boolean(slot.spec));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  return (
    <article className={cn("relative flex flex-col rounded-xl border bg-panel", selected ? "border-[#ffb38a]" : "border-panel-border", slot.archived && "border-dashed opacity-70")}>
      <Tick slot={slot} selected={selected} onSelect={onSelect} className="absolute left-3.5 top-3.5 z-10" />
      <button type="button" onClick={onDetails} onDoubleClick={onOpen} aria-label={`Details for ${slot.name}`} title={canOpen ? "Click for details, double-click to edit" : "Click for details"} className="m-2 flex h-28 items-center justify-center rounded-lg bg-panel-sunken">
        <Picture slot={slot} art={art} loading={loading} maxW={180} maxH={96} />
      </button>
      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3">
        <div className="flex items-center gap-1.5">
          <h2 className="min-w-0 flex-1 truncate font-mono text-sm font-semibold" title={slot.name}>{slot.name}</h2>
          <Warning text={warning} />
          <StatusChip status={slot.status} />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-ink-faint">
          <TypeBadge type={spec.type} />
          <span>{slot.category} · {slot.width > 0 && slot.height > 0 ? `${spec.width}×${spec.height}` : "size not set"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(slot.labels ?? []).map((l) => (
            <span key={l} className="flex items-center gap-1 rounded-full bg-panel-sunken px-2 py-0.5 text-[10px] text-ink-dim">
              <button type="button" onClick={() => onLabel(l)} title={`Show only ${l}`} className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-sm" style={{ background: labelColor(l) }} />{l}
              </button>
              <button type="button" aria-label={`Remove label ${l} from ${slot.name}`} onClick={() => { removeSlotLabel(projectId, slot.id, l); onChange(); }} className="text-ink-faint hover:text-ink"><X size={10} /></button>
            </span>
          ))}
          {adding ? (
            <input
              autoFocus
              aria-label={`New label for ${slot.name}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => { if (draft.trim()) { addSlotLabel(projectId, slot.id, draft); onChange(); } setDraft(""); setAdding(false); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setDraft(""); setAdding(false); } }}
              className="w-24 rounded-full border border-panel-border bg-panel-sunken px-2 py-0.5 text-[10px] text-ink outline-none"
            />
          ) : (
            <button type="button" aria-label={`Add label to ${slot.name}`} onClick={() => setAdding(true)} className="rounded-full border border-dashed border-panel-border px-1.5 py-0.5 text-[10px] text-ink-faint hover:text-ink">+ label</button>
          )}
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-dim">Prompt</summary>
          <textarea aria-label={`Prompt for ${slot.name}`} key={`${slot.id}-${slot.prompt ?? ""}`} defaultValue={slot.prompt ?? ""} placeholder="Describe this sprite for AI drafts." onBlur={(e) => { if ((slot.prompt ?? "") !== e.target.value) { updateSlotPrompt(projectId, slot.id, e.target.value); onChange(); } }} className="mt-2 h-20 w-full rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs text-ink" />
        </details>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
          {slot.archived ? (
            <button type="button" aria-label={`Restore ${slot.name}`} onClick={() => { setSlotArchived(projectId, slot.id, false); onChange(); }} className="flex items-center gap-1 rounded border border-panel-border px-2 py-1 text-xs"><ArchiveRestore size={12} /> Restore</button>
          ) : (
            <>
              {canOpen ? (
                <button type="button" aria-label={`Draw ${slot.name}`} onClick={onOpen} className="rounded bg-accent px-2.5 py-1 text-xs font-semibold text-white">Open</button>
              ) : slot.width < 1 || slot.height < 1 ? (
                <span className="text-[11px] text-ink-faint">Needs a size first</span>
              ) : code ? (
                <span className="text-[11px] text-ink-faint">Drawn by the game&apos;s code</span>
              ) : null}
              {!code && slot.width > 0 && slot.height > 0 && (
                <button type="button" aria-label={generated ? `Open Generator ${slot.name}` : `Generate ${slot.name}`} onClick={onGenerate} className="rounded border border-panel-border px-2 py-1 text-xs">{generated ? "Generator" : "Generate"}</button>
              )}
              {!code && (fromGame ? <PlanMenu projectId={projectId} slot={slot} onChange={onChange} /> : <StageMenu projectId={projectId} slot={slot} onChange={onChange} />)}
              <button type="button" aria-label={`Archive ${slot.name}`} title="Archive: hide it here and keep it out of exports" onClick={() => { setSlotArchived(projectId, slot.id, true); onChange(); }} className="ml-auto text-ink-faint hover:text-ink"><Archive size={14} /></button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** For a game's sprites: keep the coded art, or replace it (from its pixels, or empty). Ready once drawn. */
function PlanMenu({ projectId, slot, onChange }: { projectId: string; slot: SpriteSlot; onChange: () => void }) {
  const value = slot.plan === "keep" ? "keep" : slot.status === "ready" ? "ready" : slot.plan === "replace-empty" ? "replace-empty" : "replace-pixels";
  return (
    <select
      aria-label={`Plan for ${slot.name}`}
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        if (v === "ready") {
          if (slot.plan === "keep") setSlotPlan(projectId, slot.id, "replace-pixels");
          setSlotStatus(projectId, slot.id, "ready");
        }
        else setSlotPlan(projectId, slot.id, v as SlotPlan);
        onChange();
      }}
      className="max-w-[10rem] rounded border border-panel-border bg-panel-sunken px-1.5 py-1 text-[11px] text-ink-dim"
    >
      <option value="keep">Keep in game code</option>
      <option value="replace-pixels">Replace from game pixels</option>
      <option value="replace-empty">Replace empty</option>
      <option value="ready">Ready to export</option>
    </select>
  );
}

/** For Atelier-only sprites: where it is in the pipeline. */
function StageMenu({ projectId, slot, onChange }: { projectId: string; slot: SpriteSlot; onChange: () => void }) {
  return (
    <select
      aria-label={`Stage for ${slot.name}`}
      value={slot.status}
      onChange={(e) => { setSlotStatus(projectId, slot.id, e.target.value as SlotStatus); onChange(); }}
      className="max-w-[9rem] rounded border border-panel-border bg-panel-sunken px-1.5 py-1 text-[11px] text-ink-dim"
    >
      {STATUSES.filter((s) => s !== "in-game-code").map((s) => <option key={s} value={s}>{SLOT_STATUS_LABEL[s]}</option>)}
    </select>
  );
}

/** A steady color per label name. */
export function labelColor(label: string): string {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 70% 60%)`;
}

/**
 * Whether a slot can open in the Sprite editor. A game's coded sprite opens on
 * its own pixels (unless it's drawn in code); a planned "keep" needs Replace first.
 */
export function drawable(slot: SpriteSlot, hasGame: boolean): boolean {
  if (slot.width < 1 || slot.height < 1) return false;
  if (slotSpec(slot).type === "code") return false;
  if (slot.plan !== "keep") return true;
  return hasGame;
}
