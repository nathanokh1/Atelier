"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Download, Plus, Search, X } from "lucide-react";
import { archivePaintedSlots, loadArchive, restoreSlotPalettes, type ArchiveTake } from "@/components/home/archive";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import { PixelBox } from "@/components/home/PixelBox";
import { ConnectionStatus, FolderStatus, ProjectLinkDialog } from "@/components/home/ProjectLink";
import { CATEGORIES, SpriteSetup } from "@/components/home/SpriteSetup";
import { PixelPreview, fitScale } from "@/components/game/PixelPreview";
import { StatusChip, TypeBadge } from "@/components/game/badges";
import { codedThumb } from "@/components/game/thumbs";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";
import { SLOT_STATUS_LABEL, SPRITE_TYPES, SPRITE_TYPE_LABEL, slotSpec, type Handshake, type SlotPlan, type SpriteType } from "@/core/game";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import { openGameDocs } from "@/state/editor-store";
import { useGame } from "@/state/game-store";
import { loadGamePreview } from "@/state/persistence";
import {
  addSlotLabel,
  appendPromptToAll,
  ensureProjectsMigrated,
  formatTarget,
  loadHandshake,
  loadProjects,
  markSlotOpened,
  onProjectsChange,
  removeSlotLabel,
  setSlotArchived,
  setSlotPlan,
  setSlotStatus,
  updateProjectBrief,
  updateSlotPrompt,
  type SlotStatus,
  type SpriteProject,
  type SpriteSlot,
} from "@/state/projects";
import { createStudioSprite, studioPath } from "@/state/studio";

const STATUSES: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "changed", "exported"];
type View = "all" | SlotStatus | "archived";

/**
 * The Studio Library (NOK-195): every sprite in one project. Coded sprites
 * show the game's pixels, drawn ones their saved art. Filter by status, type,
 * category, label or name; Open goes to the Sprite editor.
 */
export function LibraryView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [handshake, setHandshake] = useState<Handshake | null>(null);
  const [previews, setPreviews] = useState<Record<string, PixelImage>>({});
  // Until both are read, a card with no picture is still loading, not empty.
  const [gameRead, setGameRead] = useState(false);
  const [artRead, setArtRead] = useState(false);
  const [view, setView] = useState<View>("all");
  const [type, setType] = useState<SpriteType | "all">("all");
  const [category, setCategory] = useState("");
  const [label, setLabel] = useState("");
  const [query, setQuery] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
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
    if (status && (STATUSES as string[]).includes(status)) setView(status as SlotStatus);
    if (params.get("view") === "archived") setView("archived");
    setCategory(params.get("category") ?? "");
    const slot = params.get("slot");
    if (slot && loaded.some((item) => item.slots.some((entry) => entry.id === slot))) setGenId(slot);
    return onProjectsChange(() => setProjects(loadProjects()));
  }, [projectId]);

  const project = projects.find((item) => item.id === projectId);
  const hasGame = Boolean(project?.game);

  // The game's handshake (coded pixels, palette) and "Changed since export".
  useEffect(() => {
    if (!hasGame) {
      setHandshake(null);
      setGameRead(true);
      return;
    }
    void loadHandshake(projectId).then((h) => { setHandshake(h ?? null); setGameRead(true); });
    const game = useGame.getState();
    if (game.project?.id === projectId) void game.refreshChanged();
  }, [projectId, hasGame]);

  // Saved art for sprites whose tabs are closed.
  const slotKey = project?.slots.map((s) => `${s.name}:${s.status}`).join("|") ?? "";
  useEffect(() => {
    if (!project) return;
    let live = true;
    void Promise.all(project.slots.map(async (s) => [s.name, await loadGamePreview(projectId, s.name)] as const)).then((rows) => {
      if (!live) return;
      const next: Record<string, PixelImage> = {};
      for (const [name, img] of rows) if (img) next[name] = img;
      setPreviews(next);
      setArtRead(true);
    });
    return () => {
      live = false;
    };
  }, [projectId, slotKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    setProjects(loadProjects());
    setArchive(loadArchive());
  };

  const all = useMemo(() => project?.slots ?? [], [project]);
  const live = all.filter((s) => !s.archived);
  const archived = all.filter((s) => s.archived);
  const q = query.trim().toLowerCase();
  // Each filter's counts ignore that filter itself, so a chip says what you'd get.
  const pass = (s: SpriteSlot, skip: "view" | "type" | "category" | "label" | "none") =>
    (skip === "view" || (view === "archived" ? s.archived : !s.archived && (view === "all" || s.status === view))) &&
    (skip === "type" || type === "all" || slotSpec(s).type === type) &&
    (skip === "category" || !category || s.category === category) &&
    (skip === "label" || !label || (s.labels ?? []).includes(label)) &&
    (!q || s.name.toLowerCase().includes(q) || (s.prompt ?? "").toLowerCase().includes(q) || (s.labels ?? []).some((l) => l.includes(q)));
  const slots = all.filter((s) => pass(s, "none"));
  const count = (skip: "view" | "type" | "category" | "label", test: (s: SpriteSlot) => boolean) => all.filter((s) => pass(s, skip) && test(s)).length;
  // The project's own categories (a game names its own); the defaults only for an empty project.
  const categories = all.length ? [...new Set(all.map((s) => s.category))] : CATEGORIES;
  const labels = [...new Set(all.flatMap((s) => s.labels ?? []))].sort();
  const outgoing = live.filter((s) => (s.status === "ready" || s.status === "changed") && slotSpec(s).type !== "code").length;
  const coded = handshake?.sprites ?? [];
  const openDocs = openGameDocs();

  const thumb = (slot: SpriteSlot): PixelImage | null => {
    const doc = openDocs.find((d) => d.projectId === projectId && d.slot === slot.name);
    if (doc) {
      try {
        return doc.engine.readFramePixels(doc.engine.graph.getFrames()[0].id);
      } catch {
        // fall through to the saved copy
      }
    }
    if (previews[slot.name]) return previews[slot.name];
    if (slot.grid?.some((row) => row.some((i) => i >= 0))) return null; // PixelBox draws the planned pixels
    return codedThumb(coded.find((s) => s.name === slot.name), coded);
  };

  const openSlot = (slot: SpriteSlot) => {
    if (!project || !drawable(slot, hasGame)) return;
    markSlotOpened(project.id, slot.id);
    router.push(studioPath(project.id, "sprite", slot.name));
  };

  if (projects.length && !project) return <p className="p-6 text-sm text-ink-dim">This project no longer exists.</p>;
  if (!project) return <Loading label="Loading your sprites…" />;

  return (
    <div className="flex min-h-full text-ink">
      <aside className="w-52 shrink-0 space-y-5 border-r border-panel-border p-4">
        <label className="flex items-center gap-2 rounded-lg border border-panel-border bg-panel px-2 py-1.5">
          <Search size={14} className="text-ink-faint" />
          <input aria-label="Search sprites" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sprites" className="w-full bg-transparent text-sm text-ink outline-none" />
        </label>
        <SideGroup title="Categories">
          <SideItem on={!category} onClick={() => setCategory("")} n={count("category", () => true)}>All</SideItem>
          {categories.map((c) => (
            <SideItem key={c} on={category === c} onClick={() => setCategory(category === c ? "" : c)} n={count("category", (s) => s.category === c)}>{c}</SideItem>
          ))}
        </SideGroup>
        <SideGroup title="Labels">
          {labels.length === 0 && <p className="px-2 text-[11px] text-ink-faint">Add labels on a sprite card with +.</p>}
          {labels.map((l) => (
            <SideItem key={l} on={label === l} onClick={() => setLabel(label === l ? "" : l)} n={count("label", (s) => (s.labels ?? []).includes(l))}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: labelColor(l) }} />{l}
            </SideItem>
          ))}
        </SideGroup>
        <SideGroup title="Archive">
          <SideItem on={view === "archived"} onClick={() => setView(view === "archived" ? "all" : "archived")} n={archived.length}>Archived</SideItem>
        </SideGroup>
      </aside>

      <div className="min-w-0 flex-1 p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">{project.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
              <span>{handshake ? `Palette: ${handshake.palette.name}` : project.palette.length ? `Palette: ${project.palette.length} colors` : "No palette yet"}</span>
              <span>·</span>
              <span>Output: {formatTarget(project.game)}</span>
              {project.game && (
                <>
                  <span>·</span>
                  <FolderStatus project={project} onOpen={() => setLinkOpen(true)} />
                  <span>·</span>
                  <ConnectionStatus project={project} onOpen={() => setLinkOpen(true)} />
                </>
              )}
            </p>
          </div>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setNewOpen(true)} className="flex items-center gap-1.5 rounded-lg border border-panel-border px-3 py-1.5 text-sm"><Plus size={14} /> New Sprite</button>
            {project.game && (
              <Link href={studioPath(project.id, "export")} className="flex items-center gap-1.5 rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-medium text-black">
                <Download size={14} /> Export to game · {outgoing} {outgoing === 1 ? "sprite" : "sprites"}
              </Link>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <Chip on={view === "all"} onClick={() => setView("all")}>All {count("view", (s) => !s.archived)}</Chip>
          {STATUSES.map((st) => {
            const n = count("view", (s) => !s.archived && s.status === st);
            if (!n && view !== st) return null;
            return <Chip key={st} on={view === st} onClick={() => setView(view === st ? "all" : st)}>{SLOT_STATUS_LABEL[st]} {n}</Chip>;
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-ink-faint">Type</span>
          <Chip on={type === "all"} onClick={() => setType("all")}>Any {count("type", () => true)}</Chip>
          {SPRITE_TYPES.map((t) => {
            const n = count("type", (s) => slotSpec(s).type === t);
            if (!n && type !== t) return null;
            return <Chip key={t} on={type === t} onClick={() => setType(type === t ? "all" : t)}>{SPRITE_TYPE_LABEL[t]} {n}</Chip>;
          })}
          {(category || label || q) && (
            <button type="button" onClick={() => { setCategory(""); setLabel(""); setQuery(""); }} className="ml-2 flex items-center gap-1 rounded-full border border-accent px-2 py-0.5 text-[11px]">
              {[category, label && `#${label}`, q && `“${query.trim()}”`].filter(Boolean).join(" · ")} <X size={11} />
            </button>
          )}
        </div>

        <details className="mt-3 rounded-lg border border-panel-border px-3 py-2">
          <summary className="cursor-pointer text-sm">Prompts for AI drafts</summary>
          <p className="mt-2 text-xs text-ink-faint">Notes or a prompt file for the whole game. Each sprite keeps its own prompt on its card; Generate draws only that sprite.</p>
          <textarea aria-label="Project brief" value={brief} onChange={(e) => setBrief(e.target.value)} onBlur={() => { updateProjectBrief(project.id, brief); refresh(); }} className="mt-2 h-24 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
          <label className="mt-2 block text-xs text-ink-faint">Prompt file (.md or .txt)
            <input aria-label="Project prompt file" type="file" accept=".md,.txt,.markdown,text/plain,text/markdown" className="mt-1 block w-full" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = (await file.text()).trim().slice(0, 4000);
              if (!text) return;
              setBrief(text);
              updateProjectBrief(project.id, text);
              refresh();
            }} />
          </label>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-[16rem] flex-1 text-xs text-ink-faint">Add to every sprite&apos;s prompt
              <input aria-label="Theme for every sprite" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="Realistic, cartoony, thick outline" className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
            </label>
            <button type="button" className="rounded-lg border border-panel-border px-3 py-2 text-sm" onClick={() => {
              const n = appendPromptToAll(project.id, theme);
              if (!n) return;
              setTheme("");
              setThemeNote(`Added to ${n} sprites.`);
              refresh();
            }}>Add to all prompts</button>
          </div>
          {themeNote && <p className="mt-2 text-xs text-ink-dim">{themeNote}</p>}
        </details>

        {slots.length === 0 && (
          <p className="mt-6 text-sm text-ink-dim">
            {all.length === 0 ? "No sprites yet. New Sprite adds one here; connecting a game on Overview brings in its coded sprites." : view === "archived" ? "Nothing archived." : "No sprites match these filters."}
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {slots.map((slot) => (
            <SlotCard
              key={slot.id}
              slot={slot}
              image={thumb(slot)}
              loading={!gameRead || !artRead}
              palette={slot.palette?.length ? slot.palette : handshake?.palette.colors ?? project.palette}
              hasGame={hasGame}
              generated={archive.some((take) => take.slotId === slot.id)}
              onOpen={() => openSlot(slot)}
              onGenerate={() => setGenId(slot.id)}
              onLabel={(l) => setLabel(l)}
              projectId={project.id}
              onChange={refresh}
            />
          ))}
        </div>
      </div>

      {linkOpen && <ProjectLinkDialog project={project} onClose={() => setLinkOpen(false)} onSaved={refresh} />}
      {newOpen && (
        <SpriteSetup
          projects={projects}
          initialProjectId={project.id}
          onClose={() => setNewOpen(false)}
          onCreate={(draft) => {
            const made = createStudioSprite({ ...draft, projectId: draft.projectId || project.id });
            setNewOpen(false);
            router.push(studioPath(made.projectId, "sprite", made.slot.name));
          }}
          onSaved={() => {
            setNewOpen(false);
            refresh();
          }}
        />
      )}
      {genId && project.slots.some((slot) => slot.id === genId) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div role="dialog" aria-label="Generate one sprite" className="max-h-[92dvh] w-full max-w-3xl overflow-auto rounded-2xl border border-panel-border bg-panel px-5 py-4">
            <div className="mb-3 flex items-center gap-2">
              <div className="font-bold">Generate with AI</div>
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

function SlotCard({ slot, image, loading, palette, hasGame, generated, projectId, onOpen, onGenerate, onLabel, onChange }: {
  slot: SpriteSlot;
  image: PixelImage | null;
  loading: boolean;
  palette: string[];
  hasGame: boolean;
  generated: boolean;
  projectId: string;
  onOpen: () => void;
  onGenerate: () => void;
  onLabel: (label: string) => void;
  onChange: () => void;
}) {
  const spec = slotSpec(slot);
  const code = spec.type === "code";
  const canOpen = drawable(slot, hasGame);
  const fromGame = hasGame && (slot.plan === "keep" || slot.status === "in-game-code" || Boolean(slot.spec));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const painted = slot.grid?.some((row) => row.some((i) => i >= 0)) ?? false;
  return (
    <article className={cn("flex flex-col rounded-xl border bg-panel", slot.archived ? "border-dashed border-panel-border opacity-70" : "border-panel-border")}>
      <button type="button" disabled={!canOpen} onClick={onOpen} aria-label={canOpen ? `Open ${slot.name}` : `${slot.name} preview`} className="m-2 flex h-28 items-center justify-center rounded-lg bg-panel-sunken disabled:cursor-default">
        {image ? (
          <PixelPreview image={image} scale={fitScale(image.width, image.height, 180, 96)} />
        ) : painted ? (
          <PixelBox width={slot.width} height={slot.height} grid={slot.grid} palette={palette} label={`${slot.name} preview`} max={96} />
        ) : loading ? (
          <span aria-label={`Loading ${slot.name}`} className="h-16 w-16 animate-pulse rounded-lg bg-panel-raised" />
        ) : (
          <span className="text-[11px] text-ink-faint">{code ? "Drawn in code" : "No pixels yet"}</span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3">
        <div className="flex items-center gap-1.5">
          <h2 className="min-w-0 flex-1 truncate font-mono text-sm font-semibold" title={slot.name}>{slot.name}</h2>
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

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border text-ink-dim hover:text-ink")}>
      {children}
    </button>
  );
}

function SideGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">{title}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function SideItem({ on, onClick, n, children }: { on: boolean; onClick: () => void; n: number; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("flex w-full items-center rounded-md px-2 py-1 text-left text-sm", on ? "bg-[#3a2a20] text-[#ffb38a]" : "text-ink-dim hover:bg-panel-raised hover:text-ink")}>
      <span className="flex min-w-0 flex-1 items-center truncate">{children}</span>
      <span className="text-[11px] text-ink-faint">{n}</span>
    </button>
  );
}

/** A steady color per label name. */
function labelColor(label: string): string {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 70% 60%)`;
}

/**
 * Whether a slot can open in the Sprite editor. A game's coded sprite opens on
 * its own pixels (unless it's drawn in code); a planned "keep" needs Replace first.
 */
function drawable(slot: SpriteSlot, hasGame: boolean): boolean {
  if (slot.width < 1 || slot.height < 1) return false;
  if (slotSpec(slot).type === "code") return false;
  if (slot.plan !== "keep") return true;
  return hasGame;
}
