"use client";

import { useState } from "react";
import { FromImage } from "@/components/home/FromImage";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import type { SpriteProject } from "@/state/projects";
import { SANDBOX_ID } from "@/state/studio";

const SIZES = [8, 16, 32, 48, 64];
export const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

/** New Sprite: Blank, From image or Generate with AI, into a project (or Sandbox). */
export function SpriteSetup({
  projects,
  initialProjectId,
  onClose,
  onCreate,
  onSaved,
}: {
  projects: SpriteProject[];
  /** Preselect a project (the Library's New Sprite). */
  initialProjectId?: string;
  onClose: () => void;
  onCreate: (draft: { name: string; width: number; height: number; category: string; projectId?: string; palette?: string[]; grid?: number[][] }) => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"blank" | "image" | "ai">("blank");
  const [name, setName] = useState("ball");
  const [projectId, setProjectId] = useState(initialProjectId ?? projects.find((p) => p.id !== SANDBOX_ID)?.id ?? SANDBOX_ID);
  const [category, setCategory] = useState("Item");
  const [width, setWidth] = useState(16);
  const [height, setHeight] = useState(8);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-label="New Sprite" className="max-h-[92dvh] w-full max-w-3xl overflow-auto rounded-2xl border border-panel-border bg-panel">
        <div className="flex items-center gap-2 border-b border-panel-border px-5 py-4">
          <div className="font-bold">New Sprite</div>
          <div className="ml-auto flex gap-1">
            {(["blank", "image", "ai"] as const).map((id) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-full px-3 py-1 text-xs ${tab === id ? "bg-[#ffb38a] text-black" : "border border-panel-border"}`}>
                {id === "blank" ? "Blank" : id === "image" ? "From image" : "Generate with AI"}
              </button>
            ))}
          </div>
          <button type="button" className="text-sm text-ink-dim" onClick={onClose}>Close</button>
        </div>
        <div className="px-5 py-4">
          {tab === "ai" && <GenerateFlow projects={projects} onClose={onClose} onSaved={onSaved} />}
          {tab === "image" && <FromImage projects={projects} onCreate={onCreate} />}
          {tab === "blank" && (
            <div className="flex flex-col gap-4">
              <label className="text-xs text-ink-faint">Name
                <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
              </label>
              <label className="text-xs text-ink-faint">Project
                <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink">
                  <option value={SANDBOX_ID}>Sandbox (no game)</option>
                  {projects.filter((p) => p.id !== SANDBOX_ID).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <fieldset>
                <legend className="text-xs text-ink-faint">Category</legend>
                <p className="text-[11px] text-ink-faint">One kind for this sprite. Character is a person or creature, Tile is a level block, Item is a pickup, UI is an icon, Effect is a burst.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CATEGORIES.map((c) => (
                    <button key={c} type="button" onClick={() => setCategory(c)} className={`rounded-md border px-2 py-1 text-xs ${category === c ? "border-[#ffb38a]" : "border-panel-border"}`}>{c}</button>
                  ))}
                </div>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                {SIZES.map((s) => (
                  <button key={s} type="button" onClick={() => { setWidth(s); setHeight(s); }} className={`rounded-md border px-2 py-1 text-xs ${width === s && height === s ? "border-accent" : "border-panel-border"}`}>{s}</button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input aria-label="Width" type="number" min={1} max={512} value={width} onChange={(e) => setWidth(Number(e.target.value) || 1)} className="w-24 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm" />
                <span>×</span>
                <input aria-label="Height" type="number" min={1} max={512} value={height} onChange={(e) => setHeight(Number(e.target.value) || 1)} className="w-24 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm" />
              </div>
              <div className="flex justify-end">
                <button type="button" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={() => onCreate({ name: name || "sprite", width, height, category, projectId })}>Create sprite</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
