"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Gamepad2, Image as ImageIcon, LayoutGrid, Sparkles } from "lucide-react";
import { loadSession, SessionRecord } from "@/state/persistence";
import { setHomeIntent, type HomeIntent } from "@/state/home-intent";
import { RecentCard } from "@/components/home/RecentCard";
import { SpriteSetup } from "@/components/home/SpriteSetup";
import { ConnectionStatus, FolderStatus, ProjectLinkDialog } from "@/components/home/ProjectLink";
import { AskAtelier } from "@/components/assist/AskAtelier";
import { UpdateButton } from "@/components/update/UpdateButton";
import { ProjectMenu } from "@/components/studio/ProjectMenu";
import { Loading } from "@/components/ui/Loading";
import { SpriteProject, createGameProject, ensureProjectsMigrated, formatTarget, loadProjects, onProjectsChange } from "@/state/projects";
import { createStudioSprite, studioPath } from "@/state/studio";


export default function StudioHomePage() {
  const router = useRouter();
  const [recent, setRecent] = useState<SessionRecord | null>(null);
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [spriteOpen, setSpriteOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [linkId, setLinkId] = useState<string | null>(null);
  const openRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadSession().then((s) => setRecent(s ?? null));
    setProjects(loadProjects());
    void ensureProjectsMigrated().then(() => {
      setProjects(loadProjects());
      setLoaded(true);
    });
    return onProjectsChange(() => setProjects(loadProjects()));
  }, []);

  /** Everything else uses the editor's Home intent (NOK-183). */
  const open = (intent: HomeIntent) => {
    setHomeIntent(intent);
    router.push("/editor");
  };

  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex items-center gap-3 border-b border-panel-border bg-panel px-6 py-3">
        <Link href="/" className="font-semibold">Atelier</Link>
        <span className="ml-auto flex items-center gap-3"><UpdateButton /><AskAtelier /></span>
        <Link href="/studio" className="text-sm text-ink-dim">Sprite Studio</Link>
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
        <Link href="/help" className="text-sm text-ink-dim">Learn</Link>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-10">
        <section>
          <h1 className="text-3xl font-bold tracking-tight">What are you making?</h1>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Choice title="Photo" body="Edit photos with layers, masks, retouch and adjustments." foot="Opens the Photo workspace" onClick={() => open({ kind: "new", mode: "photo" })} icon={<ImageIcon size={22} />} />
            <Choice title="Design" body="Posters, social posts and graphics from size presets." foot="Opens the Photo workspace" onClick={() => open({ kind: "new", mode: "photo" })} icon={<LayoutGrid size={22} />} />
            <Choice title="Sprite" body="Pixel art and animation for games, saved to a game Project." foot="Opens Sprite setup, then the Sprite Studio" onClick={() => setSpriteOpen(true)} icon={<Sparkles size={22} />} accent />
          </div>
        </section>
        <section>
          <h2 className="text-base font-semibold">Recent <span className="text-xs font-normal text-ink-faint">Autosaved in this browser</span></h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {recent?.docs.length ? recent.docs.map((doc) => (
              <RecentCard key={doc.id} doc={doc} projects={projects} onOpen={() => open({ kind: "tab", id: doc.id })} />
            )) : <p className="col-span-full text-sm text-ink-dim">Nothing saved yet.</p>}
          </div>
        </section>
        <section>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold">Game Projects</h2>
            <button type="button" className="ml-auto rounded-lg border border-panel-border px-3 py-1.5 text-sm" onClick={() => setGameOpen(true)}>+ New Project</button>
            <button type="button" className="rounded-lg border border-panel-border px-3 py-1.5 text-sm" onClick={() => router.push("/studio?connect=1")}>Connect a game</button>
          </div>
          <div className="mt-3 overflow-hidden rounded-xl border border-panel-border bg-panel">
            {projects.length === 0 && !loaded && <Loading label="Loading your projects…" />}
            {projects.length === 0 && loaded && <p className="px-4 py-3 text-sm text-ink-dim">No projects yet. New Project makes one and walks you through setting it up.</p>}
            {projects.length > 0 && (
              <div className="grid grid-cols-[1.4fr_1.4fr_0.6fr_1fr_2rem] gap-2 px-4 py-2 text-[10px] uppercase tracking-wide text-ink-faint">
                <span>Project</span><span>Engine target</span><span>Sprites</span><span>Linked folder</span><span />
              </div>
            )}
            {projects.map((project) => (
              <div key={project.id} className="grid w-full grid-cols-[1.4fr_1.4fr_0.6fr_1fr_2rem] items-center gap-2 border-t border-panel-border px-4 py-3 text-left">
                <span>
                  <button type="button" className="block font-medium hover:underline" onClick={() => router.push(studioPath(project.id, "library"))}>{project.name}</button>
                  <span className="text-xs text-ink-faint">{project.blurb || <ConnectionStatus project={project} onOpen={() => setLinkId(project.id)} />}</span>
                </span>
                {project.game ? (
                  <button type="button" className="flex items-center gap-1.5 text-left text-sm" title="Open this project's Overview in the Sprite Studio" onClick={() => router.push(studioPath(project.id))}>
                    <Gamepad2 size={14} className="shrink-0 text-[#ffb38a]" />{formatTarget(project.game)}
                  </button>
                ) : (
                  <button type="button" className="text-left text-sm text-ink-dim" onClick={() => router.push(studioPath(project.id, "library"))}>{formatTarget(null)}</button>
                )}
                <button type="button" className="text-left text-sm" onClick={() => router.push(studioPath(project.id, "library"))}>{project.slots.length}</button>
                <span className="min-w-0 text-sm text-ink-dim"><FolderStatus project={project} onOpen={() => setLinkId(project.id)} /></span>
                <span className="flex justify-end"><ProjectMenu project={project} /></span>
              </div>
            ))}
          </div>
        </section>
      </main>
      {gameOpen && (
        <NewProjectDialog
          onClose={() => setGameOpen(false)}
          onCreate={(name) => {
            const made = createGameProject({ name, palette: [], slots: [], setup: 0 });
            setGameOpen(false);
            router.push(studioPath(made.id));
          }}
        />
      )}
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
            // Every sprite lives in a project; no project means Sandbox (NOK-391).
            const made = createStudioSprite(draft);
            setSpriteOpen(false);
            router.push(studioPath(made.projectId, "sprite", made.slot.name));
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

function NewProjectDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState("");
  const submit = () => {
    if (name.trim()) onCreate(name.trim());
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
      <div role="dialog" aria-label="New project" className="w-full max-w-md rounded-2xl border border-panel-border bg-panel p-5">
        <h2 className="text-lg font-bold">New project</h2>
        <p className="mt-1 text-sm text-ink-dim">Name it, then set it up in three short steps.</p>
        <input
          aria-label="Project name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="My game"
          className="mt-3 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm text-ink-dim">Cancel</button>
          <button type="button" disabled={!name.trim()} onClick={submit} className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40">Create project</button>
        </div>
      </div>
    </div>
  );
}
