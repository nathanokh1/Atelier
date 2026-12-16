"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Gamepad2, Image as ImageIcon, LayoutGrid, Sparkles } from "lucide-react";
import { loadGameValue, loadSession, SessionRecord } from "@/state/persistence";
import type { GameProject } from "@/state/game-store";
import { setHomeIntent, type HomeIntent } from "@/state/home-intent";
import { GameProjectWizard } from "@/components/home/GameProjectWizard";
import { FromImage } from "@/components/home/FromImage";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import { ConnectionStatus, FolderStatus, ProjectLinkDialog } from "@/components/home/ProjectLink";
import { SpriteProject, addSlot, formatTarget, loadProjects } from "@/components/home/projects";

const SIZES = [8, 16, 32, 48, 64];
const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

export default function StudioHomePage() {
  const router = useRouter();
  const [recent, setRecent] = useState<SessionRecord | null>(null);
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [spriteOpen, setSpriteOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [linkId, setLinkId] = useState<string | null>(null);
  // The game connected for the round trip (Game panel in the editor, NOK-165).
  const [connected, setConnected] = useState<GameProject | null>(null);
  const openRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadSession().then((s) => setRecent(s ?? null));
    void loadGameValue<GameProject>("active-project").then((p) => setConnected(p ?? null));
    setProjects(loadProjects());
  }, []);

  /** Sprite intents carry pixels and a palette, so they go through sessionStorage. */
  const go = (intent: unknown) => {
    sessionStorage.setItem("atelier-intent", JSON.stringify(intent));
    router.push("/editor");
  };
  /** Everything else uses the editor's Home intent (NOK-183). */
  const open = (intent: HomeIntent) => {
    setHomeIntent(intent);
    router.push("/editor");
  };

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex items-center gap-3 border-b border-panel-border bg-panel px-6 py-3">
        <Link href="/" className="font-semibold">Atelier</Link>
        <Link href="/library" className="ml-auto text-sm text-ink-dim">Library</Link>
        <Link href="/archive" className="text-sm text-ink-dim">The Archive</Link>
        <Link href="/settings" className="text-sm text-ink-dim">Settings</Link>
        <input
          ref={openRef}
          type="file"
          accept=".atelier,.cpe,image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) open({ kind: "open", file });
          }}
        />
        <button type="button" className="text-sm text-ink-dim" onClick={() => openRef.current?.click()}>Open file</button>
        <Link href="/help" className="text-sm text-ink-dim">Help</Link>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-10">
        <section>
          <h1 className="text-3xl font-bold tracking-tight">What are you making?</h1>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Choice title="Photo" body="Edit photos with layers, masks, retouch and adjustments." foot="Opens the Photo workspace" onClick={() => open({ kind: "new", mode: "photo" })} icon={<ImageIcon size={22} />} />
            <Choice title="Design" body="Posters, social posts and graphics from size presets." foot="Opens the Photo workspace" onClick={() => open({ kind: "new", mode: "photo" })} icon={<LayoutGrid size={22} />} />
            <Choice title="Sprite" body="Pixel art and animation for games, saved to a game Project." foot="Opens Sprite setup, then the Pixel workspace" onClick={() => setSpriteOpen(true)} icon={<Sparkles size={22} />} accent />
          </div>
        </section>
        <section>
          <h2 className="text-base font-semibold">Recent <span className="text-xs font-normal text-ink-faint">Autosaved in this browser</span></h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {recent?.docs.length ? recent.docs.map((doc) => (
              <button key={doc.id} type="button" onClick={() => open({ kind: "tab", id: doc.id })} className="rounded-xl border border-panel-border bg-panel px-3 py-3 text-left">
                <div className="font-medium">{doc.name}</div>
                <div className="text-xs text-ink-faint">Saved in this browser</div>
              </button>
            )) : <p className="text-sm text-ink-dim">Nothing saved yet.</p>}
          </div>
        </section>
        <section>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold">Game Projects</h2>
            <button type="button" className="ml-auto rounded-lg border border-panel-border px-3 py-1.5 text-sm" onClick={() => setGameOpen(true)}>+ New Project</button>
            {!connected && <button type="button" className="rounded-lg border border-panel-border px-3 py-1.5 text-sm" onClick={() => open({ kind: "game" })}>Connect a game</button>}
          </div>
          <div className="mt-3 overflow-hidden rounded-xl border border-panel-border bg-panel">
            {connected && (
              <button type="button" onClick={() => open({ kind: "game" })} className="flex w-full items-center gap-3 border-b border-panel-border px-4 py-3 text-left text-sm hover:bg-panel-raised">
                <Gamepad2 size={16} className="text-[#ffb38a]" />
                <span className="font-medium">{connected.name || "Untitled game"}</span>
                <span className="text-xs text-ink-faint">{connected.handshake ? "Connected" : "Not connected yet"} · {connected.slots.length} sprites · Game panel</span>
                <span className="ml-auto truncate font-mono text-xs text-ink-dim">{connected.folderLabel || "Not linked"}</span>
              </button>
            )}
            {projects.length === 0 && !connected && <p className="px-4 py-3 text-sm text-ink-dim">No projects yet. New Project takes a handshake, notes, or a starter set.</p>}
            {projects.length > 0 && (
              <div className="grid grid-cols-[1.4fr_1.4fr_0.6fr_1fr] gap-2 px-4 py-2 text-[10px] uppercase tracking-wide text-ink-faint">
                <span>Project</span><span>Engine target</span><span>Sprites</span><span>Linked folder</span>
              </div>
            )}
            {projects.map((project) => (
              <div key={project.id} className="grid w-full grid-cols-[1.4fr_1.4fr_0.6fr_1fr] gap-2 border-t border-panel-border px-4 py-3 text-left">
                <span>
                  <button type="button" className="block font-medium hover:underline" onClick={() => router.push(`/library?project=${project.id}`)}>{project.name}</button>
                  <span className="text-xs text-ink-faint">{project.blurb || <ConnectionStatus project={project} onOpen={() => setLinkId(project.id)} />}</span>
                </span>
                <button type="button" className="text-left text-sm" onClick={() => router.push(`/library?project=${project.id}`)}>{formatTarget(project.format)}</button>
                <button type="button" className="text-left text-sm" onClick={() => router.push(`/library?project=${project.id}`)}>{project.slots.length}</button>
                <span className="min-w-0 text-sm text-ink-dim"><FolderStatus project={project} onOpen={() => setLinkId(project.id)} /></span>
              </div>
            ))}
          </div>
        </section>
      </main>
      {gameOpen && <GameProjectWizard onClose={() => setGameOpen(false)} onCreated={() => setProjects(loadProjects())} />}
      {linkId && projects.find((project) => project.id === linkId) && (
        <ProjectLinkDialog
          project={projects.find((project) => project.id === linkId)!}
          onClose={() => setLinkId(null)}
          onSaved={() => setProjects(loadProjects())}
        />
      )}
      {spriteOpen && (
        <SpriteSetup
          projects={projects}
          onClose={() => setSpriteOpen(false)}
          onCreate={(draft) => {
            if (draft.projectId) addSlot(draft.projectId, draft);
            setSpriteOpen(false);
            go({ type: "sprite", name: draft.name, width: draft.width, height: draft.height, category: draft.category, projectId: draft.projectId, palette: draft.palette, grid: draft.grid });
          }}
          onSaved={() => {
            setProjects(loadProjects());
            setSpriteOpen(false);
          }}
        />
      )}
    </div>
  );
}

function Choice({ title, body, foot, onClick, icon, accent }: { title: string; body: string; foot: string; onClick: () => void; icon: React.ReactNode; accent?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex flex-col gap-3 rounded-2xl border p-5 text-left ${accent ? "border-[#ffb38a] bg-[#3a2a20]" : "border-panel-border bg-panel"}`}>
      <span className={accent ? "text-[#ffb38a]" : "text-accent"}>{icon}</span>
      <span className="text-lg font-bold">{title}</span>
      <span className="text-sm text-ink-dim">{body}</span>
      <span className="text-xs text-accent">{foot}</span>
    </button>
  );
}

function SpriteSetup({
  projects,
  onClose,
  onCreate,
  onSaved,
}: {
  projects: SpriteProject[];
  onClose: () => void;
  onCreate: (draft: { name: string; width: number; height: number; category: string; projectId?: string; palette?: string[]; grid?: number[][] }) => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"blank" | "image" | "ai">("ai");
  const [name, setName] = useState("ball");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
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
                  <option value="">None</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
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
                <button type="button" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={() => onCreate({ name: name || "sprite", width, height, category, projectId: projectId || undefined })}>Create sprite</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
