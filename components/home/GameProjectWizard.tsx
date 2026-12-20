"use client";

import { useEffect, useMemo, useState } from "react";
import { ownedPlans, planFromHandshake, readSource, type PlanHandshake as Handshake, type SlotPlan } from "@/core/game/plan-source";
import { mergeSlots, type Handshake as FullHandshake } from "@/core/game";
import { newGameLink } from "@/core/project/model";
import { importSpriteSheet, sharedStrings, worksheetToRows } from "@/core/game/sprite-sheet";
import { STARTER_SETS, type StarterSlot } from "@/core/game/starters";
import JSZip from "jszip";
import { addSlot, loadHandshake, createGameProject, rememberPalette, saveHandshake, saveProject, type SpriteProject, type SpriteSlot } from "@/state/projects";

const PLANS: { id: SlotPlan; label: string }[] = [
  { id: "keep", label: "Keep in code" },
  { id: "replace-pixels", label: "Replace · start from game pixels" },
  { id: "replace-empty", label: "Replace · start empty" },
  { id: "new", label: "New in Atelier" },
];
const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

type DraftSlot = Omit<SpriteSlot, "id" | "status">;

/**
 * Plan the sprites. With `project` it adds the planned slots to that project
 * (the Studio's Plan page, NOK-395); without, it creates a new game project.
 * `inline` renders it as a page section instead of a dialog.
 */
export function GameProjectWizard({ onClose, onCreated, project, inline }: { onClose: () => void; onCreated: () => void; project?: SpriteProject; inline?: boolean }) {
  const [name, setName] = useState(project?.name ?? "Bap");
  const [blurb, setBlurb] = useState("");
  const [format, setFormat] = useState<"pngJson" | "swift" | "unity">("swift");
  const [linkedFolder, setLinkedFolder] = useState("");
  const [brief, setBrief] = useState("");
  const [palette, setPalette] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  // The full handshake when the source was a game's file: saved with the project so the game panel can use it.
  const [fullHandshake, setFullHandshake] = useState<FullHandshake | null>(null);
  const [slots, setSlots] = useState<DraftSlot[]>([]);
  const [draftAi, setDraftAi] = useState(false);
  const [error, setError] = useState("");
  const [sheetNotes, setSheetNotes] = useState<string[]>([]);
  const [starter, setStarter] = useState("");
  // On a project's Plan page, the game's saved handshake (when it is connected) is a source too.
  const [saved, setSaved] = useState<FullHandshake | null>(null);
  useEffect(() => {
    if (!project?.game) return;
    let live = true;
    void loadHandshake(project.id).then((h) => live && setSaved(h));
    return () => {
      live = false;
    };
  }, [project?.id, project?.game]);
  const fromCode = () => {
    if (connected) return setStarter("");
    if (!saved) return;
    applyHandshake(planFromHandshake(saved));
    setFullHandshake(saved);
  };
  const owned = useMemo(() => ownedPlans(slots.map((slot) => slot.plan)), [slots]);
  const kept = slots.filter((slot) => slot.plan === "keep").length;
  const replaced = slots.filter((slot) => slot.plan === "replace-pixels" || slot.plan === "replace-empty").length;
  const added = slots.filter((slot) => slot.plan === "new").length;

  const applyStarter = (id: string) => {
    const set = STARTER_SETS.find((item) => item.id === id);
    if (!set) return;
    setStarter(id);
    setConnected(false);
    setFullHandshake(null);
    setBlurb(set.blurb);
    setSlots(set.slots.map((slot) => toNewSlot(slot)));
    setError("");
  };

  const applyHandshake = (handshake: Handshake) => {
    setName(handshake.name);
    setPalette(handshake.palette);
    setConnected(true);
    setStarter("");
    setSlots(handshake.sprites.map((sprite) => ({
      name: sprite.name,
      category: sprite.category,
      width: sprite.width,
      height: sprite.height,
      sequence: "still" as const,
      plan: "keep" as const,
      grid: sprite.grid.length ? sprite.grid : undefined,
    })));
    setError("");
  };

  const applySheet = async (file: File) => {
    try {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const sharedFile = zip.file("xl/sharedStrings.xml");
      const shared = sharedFile ? sharedStrings(await sharedFile.async("string")) : [];
      const sheet = zip.file("xl/worksheets/sheet1.xml");
      if (!sheet) throw new Error("The workbook has no Sprites sheet.");
      const imported = importSpriteSheet(worksheetToRows(await sheet.async("string"), shared));
      setName(imported.name);
      setBrief("");
      setConnected(false);
      setFullHandshake(null);
    setFullHandshake(null);
      setStarter("");
      setPalette([]);
      setSlots(imported.slots.map((slot) => ({
        name: slot.name,
        category: slot.category,
        width: slot.width,
        height: slot.height,
        sequence: slot.sequence,
        plan: slot.plan,
        prompt: slot.prompt,
      })));
      setSheetNotes(imported.notes);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "That workbook could not be read.");
    }
  };

  const applyText = async (text: string) => {
    const read = readSource(text);
    if (read.kind === "error") {
      setError(read.message);
      return;
    }
    if (read.kind === "brief") {
      setName(read.brief.name);
      setBrief(read.brief.description);
      setConnected(false);
      setFullHandshake(null);
    setFullHandshake(null);
      setSlots([toNewSlot({ name: "sprite", category: "Item", width: 16, height: 16, sequence: "still" }, read.brief.description)]);
      setError("");
      return;
    }
    applyHandshake(read.handshake);
    setFullHandshake(read.full);
  };

  const create = () => {
    if (project) {
      const have = new Set(project.slots.map((slot) => slot.name));
      const fresh = slots.filter((slot) => !have.has(slot.name));
      if (!fresh.length) {
        setError(slots.length ? "Every sprite here is already in the Library." : "Pick a starter set or load a file first.");
        return;
      }
      for (const slot of fresh) {
        addSlot(project.id, {
          ...slot,
          status: slot.plan === "keep" ? "in-game-code" : slot.plan === "replace-pixels" ? "in-progress" : "planned",
          prompt: draftAi && slot.plan !== "keep" ? slot.prompt || brief || slot.name : slot.prompt,
          grid: slot.plan === "replace-empty" ? undefined : slot.grid,
        });
      }
      rememberPalette(project.id, palette);
      setSlots([]);
      setStarter("");
      setError("");
      onCreated();
      return;
    }
    if (!name.trim()) {
      setError("Name the game.");
      return;
    }
    const linked = connected || linkedFolder.trim() !== "";
    const created = createGameProject({
      name: name.trim(),
      blurb,
      game: linked ? newGameLink({ format, folderLabel: linkedFolder.trim() || "Art/Atelier", connected: Boolean(connected && fullHandshake) }) : null,
      palette,
      brief,
      slots: slots.map((slot) => ({
        ...slot,
        id: crypto.randomUUID(),
        status: slot.plan === "keep" ? "in-game-code" : slot.plan === "replace-pixels" ? "in-progress" : "planned",
        prompt: draftAi && slot.plan !== "keep" ? slot.prompt || brief || slot.name : slot.prompt,
        grid: slot.plan === "replace-empty" ? undefined : slot.grid,
      })),
    });
    if (connected && fullHandshake) {
      // Give the coded sprites their game types and keep the handshake next to the project.
      saveProject({ ...created, slots: mergeSlots(created.slots, fullHandshake) });
      void saveHandshake(created.id, fullHandshake);
    }
    onCreated();
    onClose();
  };

  const coded = slots.filter((slot) => slot.plan !== "new");
  const fresh = slots.filter((slot) => slot.plan === "new");

  const have = new Set((project?.slots ?? []).map((slot) => slot.name));
  const adding = slots.filter((slot) => !have.has(slot.name)).length;
  const body = (
      <div role={inline ? "region" : "dialog"} aria-label="Plan the sprites" className={inline ? "flex w-full flex-col overflow-hidden rounded-2xl border border-panel-border bg-panel" : "flex max-h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-panel-border bg-panel"}>
        <div className="flex items-center gap-3 border-b border-panel-border px-5 py-3">
          <div className="font-bold">Plan {name || "the game"}&apos;s sprites</div>
          {!inline && <button type="button" className="ml-auto text-sm text-ink-dim" onClick={onClose}>Close</button>}
        </div>
        <div className="grid min-h-0 flex-1 gap-4 overflow-auto p-4 lg:grid-cols-[220px_1fr_220px]">
          <aside className="flex flex-col gap-2">
            <button type="button" disabled={!connected && !saved} onClick={fromCode} className={`rounded-xl border p-3 text-left text-sm disabled:opacity-50 ${connected ? "border-[#ffb38a]" : "border-panel-border"}`}>
              <div className="font-semibold">From the game&apos;s code</div>
              <div className="text-xs text-ink-faint">{connected ? `${coded.length} sprites found` : saved ? `${saved.sprites.length} sprites in the connected game` : "Drop a handshake to use this"}</div>
            </button>
            <label className="rounded-lg border border-panel-border px-3 py-2 text-xs">
              Handshake or notes file
              <input aria-label="Handshake file" type="file" accept=".json,.md,.xlsx,text/markdown,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="mt-1 block w-full text-xs" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.name.toLowerCase().endsWith(".xlsx")) await applySheet(file);
                else await applyText(await file.text());
              }} />
            </label>
            {STARTER_SETS.map((set) => (
              <button key={set.id} type="button" onClick={() => applyStarter(set.id)} className={`rounded-xl border p-3 text-left ${starter === set.id ? "border-accent" : "border-panel-border"}`}>
                <div className="text-sm font-semibold">{set.label}</div>
                <div className="text-xs text-ink-faint">{set.slots.length} slots · {set.blurb}</div>
              </button>
            ))}
          </aside>
          <section className="flex min-w-0 flex-col gap-3">
            {project && slots.length === 0 && <p className="rounded-lg border border-dashed border-panel-border p-4 text-sm text-ink-dim">{project.slots.length} sprites are planned in the Library. Pick a starter set or load a file on the left to add more; sprites already in the Library are skipped.</p>}
            {!project && <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-ink-faint">Game name
                <input aria-label="Game name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
              </label>
              <label className="text-xs text-ink-faint">Export format
                <select aria-label="Export format" value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink">
                  <option value="swift">Swift code · SpriteKit + SwiftUI</option>
                  <option value="unity">Unity · PNG + JSON</option>
                  <option value="pngJson">PNG + JSON</option>
                </select>
              </label>
              <label className="text-xs text-ink-faint sm:col-span-2">Linked folder
                <input aria-label="Linked folder" value={linkedFolder} onChange={(e) => setLinkedFolder(e.target.value)} placeholder="Not linked" className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
              </label>
            </div>}
            <SlotTable title="In the game" slots={coded} all={slots} setSlots={setSlots} />
            <SlotTable title="New in Atelier" slots={fresh} all={slots} setSlots={setSlots} />
            {error && <p className="text-sm text-red-300">{error}</p>}
            {sheetNotes.length > 0 && (
              <div className="max-h-36 overflow-auto rounded-lg border border-panel-border px-3 py-2 text-xs text-ink-dim">
                <div className="mb-1 font-semibold text-ink">{sheetNotes.length} rows need a look</div>
                {sheetNotes.map((note) => <p key={note}>{note}</p>)}
              </div>
            )}
          </section>
          <aside className="flex flex-col gap-3">
            <div className="rounded-xl border border-panel-border p-3 text-sm">
              <div className="font-semibold">What happens</div>
              <p className="mt-2">{replaced} replaced by Atelier</p>
              <p>{kept} kept in code</p>
              <p>{added} new</p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={draftAi} onChange={(e) => setDraftAi(e.target.checked)} />
              <span>Draft every new slot with AI now. Off by default. This step does not draw them.</span>
            </label>
          </aside>
        </div>
        <div className="flex justify-end gap-2 border-t border-panel-border px-5 py-3">
          {!inline && <button type="button" onClick={onClose} className="px-3 py-2 text-sm text-ink-dim">Back</button>}
          {project ? (
            <button type="button" disabled={adding === 0} className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40" onClick={create}>Add {adding} to the Library</button>
          ) : (
            <button type="button" className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black" onClick={create}>Create {owned} Atelier sprites</button>
          )}
        </div>
      </div>
  );
  if (inline) return body;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">{body}</div>;
}

function SlotTable({ title, slots, all, setSlots }: { title: string; slots: DraftSlot[]; all: DraftSlot[]; setSlots: (slots: DraftSlot[]) => void }) {
  if (!slots.length) return null;
  const groups = CATEGORIES.map((category) => ({ category, slots: slots.filter((slot) => slot.category === category) })).filter((group) => group.slots.length);
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-ink-faint">{title}</div>
      {groups.map((group) => (
        <div key={group.category} className="mb-2 overflow-hidden rounded-lg border border-panel-border">
          <div className="bg-panel-sunken px-3 py-1 text-xs">{group.category}</div>
          {group.slots.map((slot) => {
            const index = all.indexOf(slot);
            return (
              <div key={`${slot.name}-${index}`} className="grid grid-cols-[1fr_auto] items-center gap-2 border-t border-panel-border px-3 py-2">
                <div className="text-sm">{slot.name} · {slot.width > 0 && slot.height > 0 ? `${slot.width}×${slot.height}` : "size not set"} · {slot.sequence}</div>
                <select aria-label={`Plan for ${slot.name}`} value={slot.plan} onChange={(e) => setSlots(all.map((item, i) => i === index ? { ...item, plan: e.target.value as SlotPlan } : item))} className="rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs">
                  {PLANS.map((plan) => <option key={plan.id} value={plan.id} disabled={plan.id === "replace-pixels" && !slot.grid?.length}>{plan.label}</option>)}
                </select>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function toNewSlot(slot: StarterSlot, prompt?: string): DraftSlot {
  return { ...slot, plan: "new", prompt };
}
