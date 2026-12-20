"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { archivePaintedSlots, loadArchive, restoreSlotPalettes, type ArchiveTake } from "@/components/home/archive";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import { PixelBox } from "@/components/home/PixelBox";
import { ConnectionStatus, FolderStatus, ProjectLinkDialog } from "@/components/home/ProjectLink";
import { studioPath } from "@/state/studio";
import { slotSpec } from "@/core/game";
import { appendPromptToAll, ensureProjectsMigrated, onProjectsChange, formatTarget, loadProjects, markSlotOpened, setSlotPlan, setSlotStatus, updateProjectBrief, updateSlotPrompt, type SpriteProject, type SpriteSlot, type SlotStatus } from "@/state/projects";

const FILTERS: { id: "all" | SlotStatus; label: string }[] = [
  { id: "all", label: "All" },
  { id: "in-game-code", label: "In game code" },
  { id: "planned", label: "Planned" },
  { id: "in-progress", label: "In progress" },
  { id: "ready", label: "Ready" },
  { id: "changed", label: "Changed" },
  { id: "exported", label: "Exported" },
];

/** The Studio Library (NOK-391): one project's sprites, with filters, prompts and Generate. */
export function LibraryView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [category, setCategory] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [brief, setBrief] = useState("");
  const [genId, setGenId] = useState("");
  const [archive, setArchive] = useState<ArchiveTake[]>([]);
  const [theme, setTheme] = useState("");
  const [themeNote, setThemeNote] = useState("");

  useEffect(() => {
    void ensureProjectsMigrated().then(() => setProjects(loadProjects()));
    archivePaintedSlots();
    restoreSlotPalettes();
    const loaded = loadProjects();
    setProjects(loaded);
    setArchive(loadArchive());
    const params = new URLSearchParams(window.location.search);
    setBrief(loaded.find((item) => item.id === projectId)?.brief ?? "");
    const status = params.get("status");
    if (status && FILTERS.some((f) => f.id === status)) setFilter(status as (typeof FILTERS)[number]["id"]);
    setCategory(params.get("category") ?? "");
    const slot = params.get("slot");
    if (slot && loaded.some((item) => item.slots.some((entry) => entry.id === slot))) setGenId(slot);
    return onProjectsChange(() => setProjects(loadProjects()));
  }, [projectId]);

  const project = projects.find((item) => item.id === projectId);
  const slots = (project?.slots ?? []).filter((slot) => (filter === "all" || slot.status === filter) && (!category || slot.category === category));
  const refresh = () => {
    setProjects(loadProjects());
    setArchive(loadArchive());
  };

  const openSlot = (slotId: string) => {
    if (!project) return;
    const slot = project.slots.find((item) => item.id === slotId);
    if (!slot || !drawable(slot, Boolean(project.game))) return;
    markSlotOpened(project.id, slot.id);
    router.push(studioPath(project.id, "sprite", slot.name));
  };

  if (projects.length && !project) return <p className="p-6 text-sm text-ink-dim">This project no longer exists.</p>;

  return (
    <div className="text-ink">
        <div className="p-5">
          {project && (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <h1 className="text-2xl font-bold">{project.name}</h1>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
                  <span>{formatTarget(project.game)}</span>
                  <span>·</span>
                  <FolderStatus project={project} onOpen={() => setLinkOpen(true)} />
                  <span>·</span>
                  <ConnectionStatus project={project} onOpen={() => setLinkOpen(true)} />
                </p>
              </div>
              <details className="mt-3 rounded-lg border border-panel-border px-3 py-2">
                <summary className="cursor-pointer text-sm">Project brief</summary>
                <p className="mt-2 text-xs text-ink-faint">Notes or a prompt file for the whole game. Each sprite keeps the prompt from the sheet on its card. Generate this one opens that prompt and draws only that sprite.</p>
                <textarea aria-label="Project brief" value={brief} onChange={(e) => setBrief(e.target.value)} onBlur={() => { updateProjectBrief(project.id, brief); refresh(); }} className="mt-2 h-24 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
                <label className="mt-2 block text-xs text-ink-faint">Prompt file (.md or .txt)
                  <input aria-label="Project prompt file" type="file" accept=".md,.txt,.markdown,text/plain,text/markdown" className="mt-1 block w-full" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = (await file.text()).trim();
                    if (!text) return;
                    setBrief(text.slice(0, 4000));
                    updateProjectBrief(project.id, text.slice(0, 4000));
                    refresh();
                  }} />
                </label>
              </details>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="min-w-[16rem] flex-1 text-xs text-ink-faint">Add to every sprite
                  <input aria-label="Theme for every sprite" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="Realistic, cartoony, thick outline" className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
                </label>
                <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => {
                  const count = appendPromptToAll(project.id, theme);
                  if (!count) return;
                  setTheme("");
                  setThemeNote(`Added to ${count} sprites.`);
                  refresh();
                }}>Add to all prompts</button>
              </div>
              {themeNote && <p className="mt-2 text-xs text-ink-dim">{themeNote}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {FILTERS.map((item) => (
                  <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`rounded-full border px-2 py-1 text-xs ${filter === item.id ? "border-accent" : "border-panel-border"}`}>
                    {item.label} {item.id === "all" ? project.slots.length : project.slots.filter((slot) => slot.status === item.id).length}
                  </button>
                ))}
              </div>
              {category && (
                <button type="button" onClick={() => setCategory("")} className="mt-2 rounded-full border border-accent px-2 py-1 text-xs" title="Show every category">Category: {category} ✕</button>
              )}
              {slots.length === 0 && <p className="mt-4 text-sm text-ink-dim">No sprites here yet. Start one from Home › Sprite, or plan a set from Home › New Project.</p>}
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {slots.map((slot) => {
                  const painted = slot.grid?.some((row) => row.some((index) => index >= 0)) ?? false;
                  const generated = painted || archive.some((take) => take.slotId === slot.id);
                  const canOpen = drawable(slot, Boolean(project.game));
                  const coded = slot.plan === "keep" && Boolean(project.game);
                  return (
                  <article key={slot.id} className="flex gap-3 rounded-xl border border-panel-border bg-panel p-3">
                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => { if (canOpen) setGenId(slot.id); }}>
                    <div className="flex items-center gap-2">
                      <h2 className="font-semibold">{slot.name}</h2>
                      <StageSelect projectId={project.id} slot={slot} onChange={refresh} />
                    </div>
                    <p className="text-xs text-ink-faint">{slot.category} · {slot.width > 0 && slot.height > 0 ? `${slot.width}×${slot.height}` : "size not set"}</p>
                    <details className="mt-2" onClick={(e) => e.stopPropagation()}>
                      <summary className="cursor-pointer text-xs text-ink-dim">Prompt</summary>
                      <textarea aria-label={`Prompt for ${slot.name}`} key={`${slot.id}-${slot.prompt ?? ""}`} defaultValue={slot.prompt ?? ""} placeholder="Add the prompt for this sprite." onBlur={(e) => { if ((slot.prompt ?? "") !== e.target.value) { updateSlotPrompt(project.id, slot.id, e.target.value); refresh(); } }} className="mt-2 h-24 w-full rounded border border-panel-border bg-panel-sunken px-2 py-1 text-xs text-ink" />
                    </details>
                    <div className="mt-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
                      {coded ? (
                        canOpen ? (
                          <>
                            <button type="button" aria-label={`Draw ${slot.name}`} title="Opens the game's own pixels; saving makes it In progress" className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => openSlot(slot.id)}>Draw</button>
                            <span className="self-center text-[11px] text-ink-faint">Kept in game code until you change it</span>
                          </>
                        ) : (
                          <span className="text-xs text-ink-faint">Drawn by the game&apos;s code, no pixels to edit</span>
                        )
                      ) : slot.plan === "keep" ? (
                        <>
                          <button type="button" className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => { setSlotPlan(project.id, slot.id, slot.grid?.length ? "replace-pixels" : "replace-empty"); refresh(); }}>Replace</button>
                          <button type="button" className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => { setSlotPlan(project.id, slot.id, "keep"); refresh(); }}>Keep</button>
                        </>
                      ) : slot.width < 1 || slot.height < 1 ? (
                        <span className="text-xs text-ink-faint">Needs a size before it can be drawn</span>
                      ) : (
                        <>
                          <button type="button" aria-label={`Draw ${slot.name}`} className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => openSlot(slot.id)}>Draw</button>
                          <button type="button" aria-label={generated ? `Open Generator ${slot.name}` : `Generate ${slot.name}`} className="rounded border border-panel-border px-2 py-1 text-xs" onClick={() => setGenId(slot.id)}>{generated ? "Open Generator" : "Generate this one"}</button>
                        </>
                      )}
                    </div>
                    </div>
                    <div className="flex shrink-0 items-center">
                      {canOpen ? (
                        <button type="button" aria-label={`Open ${slot.name} in Draw`} className="rounded" onClick={() => openSlot(slot.id)}>
                          <SlotCanvas slot={slot} palette={project.palette} />
                        </button>
                      ) : <SlotCanvas slot={slot} palette={project.palette} />}
                    </div>
                  </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      {linkOpen && project && (
        <ProjectLinkDialog project={project} onClose={() => setLinkOpen(false)} onSaved={refresh} />
      )}
      {genId && project && project.slots.some((slot) => slot.id === genId) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div role="dialog" aria-label="Generate one sprite" className="max-h-[92dvh] w-full max-w-3xl overflow-auto rounded-2xl border border-panel-border bg-panel px-5 py-4">
            <div className="mb-3 flex items-center gap-2">
              <div className="font-bold">Generate with AI</div>
              <StageSelect projectId={project.id} slot={project.slots.find((item) => item.id === genId)!} onChange={refresh} />
              <button type="button" className="ml-auto text-sm text-ink-dim" onClick={() => setGenId("")}>Close</button>
            </div>
            <GenerateFlow
              projects={projects}
              start={(() => {
                const slot = project.slots.find((item) => item.id === genId)!;
                return { slotId: slot.id, projectId: project.id, name: slot.name, prompt: slot.prompt || slot.name, width: slot.width, height: slot.height, category: slot.category, sequence: slot.sequence };
              })()}
              onClose={() => setGenId("")}
              onSaved={() => { setGenId(""); refresh(); }}
              onUpdated={refresh}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function StageSelect({ projectId, slot, onChange }: { projectId: string; slot: SpriteSlot; onChange: () => void }) {
  return (
    <select
      aria-label={`Stage for ${slot.name}`}
      value={slot.status}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { setSlotStatus(projectId, slot.id, e.target.value as SlotStatus); onChange(); }}
      className="ml-auto max-w-[9rem] rounded border border-panel-border bg-panel-sunken px-1.5 py-0.5 text-[10px] uppercase text-ink-faint"
    >
      {FILTERS.filter((item) => item.id !== "all").map((item) => (
        <option key={item.id} value={item.id}>{item.label}</option>
      ))}
    </select>
  );
}

function SlotCanvas({ slot, palette }: { slot: SpriteSlot; palette: string[] }) {
  const painted = slot.grid?.some((row) => row.some((index) => index >= 0)) ?? false;
  return (
    <div className="flex h-16 items-center">
      <PixelBox width={slot.width} height={slot.height} grid={slot.grid} palette={slot.palette?.length ? slot.palette : palette} label={painted ? `${slot.name} preview` : `${slot.name} blank canvas`} />
    </div>
  );
}

/**
 * Whether a slot can open in the Sprite editor. A game's coded sprite opens on
 * its own pixels (unless it's drawn in code); a planned "keep" needs Replace first.
 */
function drawable(slot: SpriteSlot, hasGame: boolean): boolean {
  if (slot.width < 1 || slot.height < 1) return false;
  if (slot.plan !== "keep") return true;
  return hasGame && slotSpec(slot).type !== "code";
}
