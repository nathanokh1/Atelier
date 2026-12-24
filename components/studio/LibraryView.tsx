"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import { archivePaintedSlots, loadArchive, restoreSlotPalettes, type ArchiveTake } from "@/components/home/archive";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import { ConnectionStatus, FolderStatus, ProjectLinkDialog } from "@/components/home/ProjectLink";
import { CATEGORIES, SpriteSetup } from "@/components/home/SpriteSetup";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";
import { SLOT_STATUS_LABEL, SPRITE_TYPES, SPRITE_TYPE_LABEL, slotSpec, type Handshake, type SlotFrames, type SpriteType } from "@/core/game";
import { useGame } from "@/state/game-store";
import { loadSlotFrames } from "@/state/slot-frames";
import {
  appendPromptToAll,
  ensureProjectsMigrated,
  formatTarget,
  loadHandshake,
  loadProjects,
  markSlotOpened,
  onProjectsChange,
  updateProjectBrief,
  type SlotStatus,
  type SpriteProject,
  type SpriteSlot,
} from "@/state/projects";
import { createStudioSprite, studioPath } from "@/state/studio";
import { SelectionBar, type Notice } from "./SelectionBar";
import { STATUSES, SlotCard, SlotRow, drawable, labelColor } from "./SlotCard";
import { SpriteDetails } from "./SpriteDetails";

type View = "all" | SlotStatus | "archived";
const LAYOUT_KEY = "atelier-library-layout";

/**
 * The Studio Library (NOK-195): every sprite in one project. Coded sprites
 * show the game's pixels, drawn ones their saved art. Filter by status, type,
 * category, label or name. One click shows a sprite's details, a double-click
 * or Open goes to the Sprite editor, and ticking several acts on all of them.
 */
export function LibraryView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [handshake, setHandshake] = useState<Handshake | null>(null);
  const [arts, setArts] = useState<Record<string, { art: SlotFrames | null; drawn: boolean }>>({});
  const artKeys = useRef<{ handshake: Handshake | null; keys: Record<string, string> }>({ handshake: null, keys: {} });
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [detailId, setDetailId] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef("");
  const [notice, setNotice] = useState<Notice | null>(null);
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
    if (localStorage.getItem(LAYOUT_KEY) === "list") setLayout("list");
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
  const found = Boolean(project);
  useEffect(() => {
    if (!found) return;
    if (!hasGame) {
      setHandshake(null);
      setGameRead(true);
      return;
    }
    void loadHandshake(projectId).then((h) => { setHandshake(h ?? null); setGameRead(true); });
    const game = useGame.getState();
    if (game.project?.id === projectId) void game.refreshChanged();
  }, [projectId, found, hasGame]);

  // Every sprite's frames. Only the ones that changed are read again.
  useEffect(() => {
    if (!project || !gameRead) return;
    let live = true;
    const keys: Record<string, string> = {};
    for (const s of project.slots) keys[s.id] = JSON.stringify([s.name, s.width, s.height, s.docId, s.palette, s.pendingGrid, s.grid, s.pendingFrames, project.palette]);
    const last = artKeys.current;
    const stale = project.slots.filter((s) => last.handshake !== handshake || keys[s.id] !== last.keys[s.id]);
    const colors = handshake?.palette.colors ?? project.palette;
    void Promise.all(stale.map(async (s) => [s.id, await loadSlotFrames(projectId, s, handshake?.sprites ?? [], colors)] as const)).then((rows) => {
      if (!live) return;
      artKeys.current = { handshake, keys };
      if (rows.length) setArts((all) => ({ ...all, ...Object.fromEntries(rows) }));
      setArtRead(true);
    });
    return () => {
      live = false;
    };
  }, [project, projectId, gameRead, handshake]);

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
  // Only what you can see is acted on: a filter that hides a sprite leaves it out.
  const chosen = slots.filter((s) => selected.has(s.id));
  const detail = all.find((s) => s.id === detailId);

  const select = (slot: SpriteSlot, range: boolean) => {
    const next = new Set(selected);
    const on = !selected.has(slot.id);
    const from = range ? slots.findIndex((s) => s.id === anchor.current) : -1;
    const to = slots.indexOf(slot);
    for (const s of from < 0 ? [slot] : slots.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (on) next.add(s.id);
      else next.delete(s.id);
    }
    anchor.current = slot.id;
    setSelected(next);
  };
  const arrange = (next: "grid" | "list") => {
    setLayout(next);
    localStorage.setItem(LAYOUT_KEY, next);
  };
  const closeDetails = useCallback(() => setDetailId(""), []);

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
        {slots.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-dim">
            <button type="button" className="rounded-md border border-panel-border px-2 py-1 hover:text-ink" onClick={() => setSelected(chosen.length === slots.length ? new Set() : new Set(slots.map((s) => s.id)))}>
              {chosen.length === slots.length ? "Select none" : `Select all ${slots.length}`}
            </button>
            <div role="group" aria-label="Show as" className="ml-auto flex gap-1">
              <button type="button" aria-pressed={layout === "grid"} onClick={() => arrange("grid")} className={cn("flex items-center gap-1 rounded-md border px-2 py-1", layout === "grid" ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border hover:text-ink")}><LayoutGrid size={13} /> Grid</button>
              <button type="button" aria-pressed={layout === "list"} onClick={() => arrange("list")} className={cn("flex items-center gap-1 rounded-md border px-2 py-1", layout === "list" ? "border-[#ffb38a] bg-[#3a2a20] text-[#ffb38a]" : "border-panel-border hover:text-ink")}><List size={13} /> List</button>
            </div>
          </div>
        )}
        <div className={cn("mt-3", layout === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" : "space-y-2")}>
          {slots.map((slot) => {
            const Item = layout === "grid" ? SlotCard : SlotRow;
            return (
              <Item
                key={slot.id}
                slot={slot}
                art={arts[slot.id]?.art ?? null}
                loading={!arts[slot.id] && !artRead}
                hasGame={hasGame}
                generated={archive.some((take) => take.slotId === slot.id)}
                selected={selected.has(slot.id)}
                onSelect={(range) => select(slot, range)}
                onDetails={() => setDetailId(slot.id)}
                onOpen={() => openSlot(slot)}
                onGenerate={() => setGenId(slot.id)}
                onLabel={(l) => setLabel(l)}
                projectId={project.id}
                onChange={refresh}
              />
            );
          })}
        </div>
        {notice && (
          <div role="status" className={cn("sticky z-30 mt-3 flex items-center gap-3 rounded-lg border border-panel-border bg-panel-raised px-3 py-2 text-sm shadow-panel", chosen.length ? "bottom-20" : "bottom-3")}>
            <span>{notice.text}</span>
            {notice.undo && <button type="button" className="font-semibold text-[#ffb38a]" onClick={() => { notice.undo!(); setNotice(null); refresh(); }}>Undo</button>}
            <button type="button" aria-label="Dismiss message" className="ml-auto text-ink-faint hover:text-ink" onClick={() => setNotice(null)}><X size={14} /></button>
          </div>
        )}
        {chosen.length > 0 && <SelectionBar projectId={project.id} chosen={chosen} arts={arts} handshake={handshake} hasGame={hasGame} onClear={() => setSelected(new Set())} onDone={(n) => { setNotice(n); refresh(); }} />}
      </div>

      {detail && <SpriteDetails projectId={project.id} slot={detail} art={arts[detail.id]?.art ?? null} loading={!arts[detail.id]} handshake={handshake} canOpen={drawable(detail, hasGame)} onOpen={() => openSlot(detail)} onClose={closeDetails} onChange={refresh} />}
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
