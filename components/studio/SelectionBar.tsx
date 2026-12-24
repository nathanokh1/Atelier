"use client";

import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { slotSpec, type Handshake, type SlotFrames } from "@/core/game";
import { cleanLabel, stampPrompt, updateSlots, type BulkResult, type SpriteSlot } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { BulkDraw } from "./BulkDraw";

const sprites = (n: number) => `${n} ${n === 1 ? "sprite" : "sprites"}`;

export interface Notice {
  text: string;
  undo?: () => void;
}

/** What you can do to every selected sprite at once. Each change can be undone from the message it leaves. */
export function SelectionBar({ projectId, chosen, arts, handshake, hasGame, onClear, onDone }: {
  projectId: string;
  chosen: SpriteSlot[];
  arts: Record<string, { art: SlotFrames | null; drawn: boolean }>;
  handshake: Handshake | null;
  hasGame: boolean;
  onClear: () => void;
  onDone: (notice: Notice) => void;
}) {
  const [asking, setAsking] = useState<"label" | "prompt" | null>(null);
  const [text, setText] = useState("");
  const [drawing, setDrawing] = useState(false);
  const ids = chosen.map((s) => s.id);
  const labels = [...new Set(chosen.flatMap((s) => s.labels ?? []))].sort();
  const going = chosen.filter((s) => (s.status === "ready" || s.status === "changed") && !s.archived && slotSpec(s).type !== "code");
  const archived = chosen.every((s) => s.archived);

  const tell = (did: string, result: BulkResult, skipped = "") => onDone({ text: `${did}${skipped}`, undo: result.changed ? result.undo : undefined });
  const ready = () => {
    const can = chosen.filter((s) => slotSpec(s).type !== "code" && arts[s.id]?.drawn);
    const result = updateSlots(projectId, can.map((s) => s.id), (s) => {
      if (s.plan === "keep") s.plan = "replace-pixels";
      if (s.status !== "exported") s.status = "ready";
    });
    const left = chosen.length - can.length;
    tell(`${sprites(result.changed)} marked Ready.`, result, left ? ` ${left} skipped: nothing is drawn in Atelier for ${left === 1 ? "it" : "them"} yet.` : "");
  };
  const back = () => {
    const result = updateSlots(projectId, ids, (s) => { if (s.status === "ready" || s.status === "changed") s.status = "in-progress"; });
    tell(`${sprites(result.changed)} back to In progress.`, result, result.changed < chosen.length ? " The rest weren't Ready." : "");
  };
  const submit = () => {
    if (asking === "label") {
      const label = cleanLabel(text);
      if (!label) return;
      const result = updateSlots(projectId, ids, (s) => { if (!s.labels?.includes(label)) s.labels = [...(s.labels ?? []), label]; });
      tell(`“${label}” added to ${sprites(result.changed)}.`, result);
    } else {
      if (!text.trim()) return;
      const result = updateSlots(projectId, ids, (s) => { s.prompt = stampPrompt(s.prompt || s.name, text); });
      tell(`Added to ${result.changed} ${result.changed === 1 ? "prompt" : "prompts"}.`, result);
    }
    setText("");
    setAsking(null);
  };
  const btn = "rounded-md border border-panel-border px-2.5 py-1 text-xs text-ink-dim hover:text-ink disabled:opacity-40";
  return (
    <section aria-label="Selected sprites" className="sticky bottom-3 z-30 mt-4 rounded-xl border border-[#ffb38a] bg-panel p-3 shadow-2xl">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm font-semibold">{chosen.length} selected</span>
        <button type="button" className="rounded-md bg-[#ffb38a] px-2.5 py-1 text-xs font-semibold text-black" onClick={() => setDrawing(true)}>Update with AI</button>
        <button type="button" className={btn} onClick={ready}>Mark Ready</button>
        <button type="button" className={btn} onClick={back}>Back to In progress</button>
        <button type="button" className={btn} aria-expanded={asking === "label"} onClick={() => setAsking(asking === "label" ? null : "label")}>Add label</button>
        {labels.length > 0 && (
          <select aria-label="Remove a label" value="" className="rounded-md border border-panel-border bg-panel px-1.5 py-1 text-xs text-ink-dim" onChange={(e) => {
            const label = e.target.value;
            const result = updateSlots(projectId, ids, (s) => { if (s.labels?.includes(label)) s.labels = s.labels.filter((l) => l !== label); });
            tell(`“${label}” removed from ${sprites(result.changed)}.`, result);
          }}>
            <option value="">Remove label…</option>
            {labels.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        )}
        <button type="button" className={btn} aria-expanded={asking === "prompt"} onClick={() => setAsking(asking === "prompt" ? null : "prompt")}>Add to prompts</button>
        {hasGame && (going.length ? <Link href={`${studioPath(projectId, "export")}?only=${encodeURIComponent(going.map((s) => s.id).join(","))}`} className={btn}>Export only these{going.length < chosen.length ? ` (${going.length} Ready)` : ""}</Link>
          : <button type="button" className={btn} disabled title="None of these are Ready">Export only these</button>)}
        <button type="button" className={btn} onClick={() => {
          const result = updateSlots(projectId, ids, (s) => { if (archived) delete s.archived; else s.archived = true; });
          tell(`${sprites(result.changed)} ${archived ? "restored" : "archived"}.`, result);
        }}>{archived ? "Restore" : "Archive"}</button>
        <button type="button" aria-label="Clear selection" onClick={onClear} className="ml-auto rounded p-1 text-ink-faint hover:text-ink"><X size={15} /></button>
      </div>
      {asking && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input autoFocus aria-label={asking === "label" ? "Label for the selected sprites" : "Text for the selected prompts"} value={text} onChange={(e) => setText(e.target.value)} placeholder={asking === "label" ? "power-ups" : "Thick dark outline, bright colors"} className="min-w-0 flex-1 rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-sm text-ink" />
          <button type="submit" className={btn} disabled={!text.trim()}>Add</button>
        </form>
      )}
      {drawing && <BulkDraw projectId={projectId} chosen={chosen} arts={arts} handshake={handshake} onClose={() => setDrawing(false)} />}
    </section>
  );
}
