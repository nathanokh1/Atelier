"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderInput, Gamepad2, Plus } from "lucide-react";
import { createGameProject, ensureProjectsMigrated, formatTarget, loadProjects, onProjectsChange, type SpriteProject } from "@/state/projects";
import { createStudioSprite, ensureSandbox, studioPath } from "@/state/studio";
import { PROJECT_FILE_EXT, projectFromFile } from "@/state/project-actions";
import { ProjectMenu } from "@/components/studio/ProjectMenu";
import { Loading } from "@/components/ui/Loading";
import { AskAtelier } from "@/components/assist/AskAtelier";
import { UpdateButton } from "@/components/update/UpdateButton";
import { SpriteSetup } from "@/components/home/SpriteSetup";
import { StudioSwitch } from "@/components/studio/StudioSwitch";

/** Sprite Studio front door: pick a project or start one. ?connect=1 starts one to link a game, ?new=sprite opens New Sprite. */
export default function StudioIndexPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<SpriteProject[] | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [connect, setConnect] = useState(false);
  const [newSprite, setNewSprite] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setConnect(params.get("connect") === "1");
    void ensureProjectsMigrated().then(() => {
      ensureSandbox();
      setProjects(loadProjects());
      // Once the projects are in, so the dialog can offer them.
      if (params.get("new") === "sprite") setNewSprite(true);
    });
    return onProjectsChange(() => setProjects(loadProjects()));
  }, []);
  const create = () => {
    const project = createGameProject({ name: name.trim() || "New game", palette: [], slots: [], game: null, setup: 0 });
    // A new project lands on its setup steps.
    router.push(studioPath(project.id));
  };
  /** Closed: a reload or Back shouldn't open it again. */
  const closeNewSprite = () => {
    setNewSprite(false);
    router.replace("/studio");
  };
  const openFile = async (picked: File) => {
    setOpening(true);
    setError("");
    try {
      router.push(studioPath((await projectFromFile(picked)).id, "library"));
    } catch (err) {
      setError((err as Error).message);
      setOpening(false);
    }
  };
  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex h-12 items-center gap-3 border-b border-panel-border bg-panel px-4">
        <Link href="/home" className="font-semibold">Atelier</Link>
        <span className="text-sm text-ink-faint">Sprite Studio</span>
        <div className="ml-auto flex items-center gap-3"><UpdateButton /><AskAtelier /><StudioSwitch current="studio" /></div>
        <Link href="/settings" className="text-sm text-ink-dim hover:text-ink">Settings</Link>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{connect ? "Connect a game" : "Pick a project"}</h1>
          {!connect && <button type="button" disabled={!projects} onClick={() => setNewSprite(true)} className="ml-auto flex items-center gap-1 rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"><Plus size={14} /> New sprite</button>}
        </div>
        <p className="mt-1 text-sm text-ink-dim">
          {connect ? "Choose the project the game belongs to, or start a new one. Its Overview page walks you through linking the folder." : "Every sprite lives in a project. Sprites with no game go in Sandbox."}
        </p>
        <div className="mt-6 overflow-hidden rounded-xl border border-panel-border bg-panel">
          {!projects && <Loading label="Loading your projects…" />}
          {projects?.map((p) => (
            <div key={p.id} className="flex items-center border-t border-panel-border pr-2 first:border-t-0 hover:bg-panel-raised">
            <Link href={connect ? studioPath(p.id) : studioPath(p.id, "library")} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
              {p.game ? <Gamepad2 size={16} className="text-[#ffb38a]" /> : <span className="w-4" />}
              <span className="font-medium">{p.name}</span>
              <span className="text-xs text-ink-faint">{formatTarget(p.game)}</span>
              <span className="ml-auto text-xs text-ink-faint">{p.slots.length} sprites</span>
            </Link>
            <ProjectMenu project={p} />
            </div>
          ))}
        </div>
        <div className="mt-6 flex items-end gap-2">
          <label className="flex-1 text-xs text-ink-faint">New project
            <input aria-label="New project name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") create(); }} placeholder="My game" className="mt-1 w-full rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm text-ink" />
          </label>
          <button type="button" onClick={create} className="flex items-center gap-1 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white"><Plus size={14} /> Create</button>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button type="button" disabled={opening} onClick={() => file.current?.click()} className="flex items-center gap-1.5 text-sm text-ink-dim hover:text-ink"><FolderInput size={14} /> Open a project file</button>
          {opening && <Loading label="Opening the project…" className="p-0" />}
          {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
          <input ref={file} type="file" aria-label="Project file" accept={PROJECT_FILE_EXT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void openFile(f); }} />
        </div>
      </main>
      {newSprite && (
        <SpriteSetup
          projects={projects ?? []}
          onClose={closeNewSprite}
          onCreate={(draft) => {
            // Every sprite lives in a project; no project means Sandbox (NOK-391).
            const made = createStudioSprite(draft);
            router.push(studioPath(made.projectId, "sprite", made.slot.name));
          }}
          onSaved={closeNewSprite}
        />
      )}
    </div>
  );
}
