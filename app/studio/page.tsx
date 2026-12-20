"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gamepad2, Plus } from "lucide-react";
import { createGameProject, ensureProjectsMigrated, formatTarget, loadProjects, onProjectsChange, type SpriteProject } from "@/state/projects";
import { ensureSandbox, studioPath } from "@/state/studio";
import { StudioSwitch } from "@/components/studio/StudioSwitch";

/** Sprite Studio front door: pick a project or start one. ?connect=1 starts one to link a game. */
export default function StudioIndexPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [name, setName] = useState("");
  const [connect, setConnect] = useState(false);
  useEffect(() => {
    setConnect(new URLSearchParams(window.location.search).get("connect") === "1");
    void ensureProjectsMigrated().then(() => {
      ensureSandbox();
      setProjects(loadProjects());
    });
    return onProjectsChange(() => setProjects(loadProjects()));
  }, []);
  const create = () => {
    const project = createGameProject({ name: name.trim() || "New game", palette: [], slots: [], game: null });
    // A new project lands on Overview, where Connect a game lives.
    router.push(studioPath(project.id));
  };
  return (
    <div className="min-h-[100dvh] bg-panel-sunken text-ink">
      <header className="flex h-12 items-center gap-3 border-b border-panel-border bg-panel px-4">
        <Link href="/home" className="font-semibold">Atelier</Link>
        <span className="text-sm text-ink-faint">Sprite Studio</span>
        <div className="ml-auto"><StudioSwitch current="studio" /></div>
        <Link href="/settings" className="text-sm text-ink-dim hover:text-ink">Settings</Link>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-2xl font-bold">{connect ? "Connect a game" : "Pick a project"}</h1>
        <p className="mt-1 text-sm text-ink-dim">
          {connect ? "Choose the project the game belongs to, or start a new one. Its Overview page walks you through linking the folder." : "Every sprite lives in a project. Sprites with no game go in Sandbox."}
        </p>
        <div className="mt-6 overflow-hidden rounded-xl border border-panel-border bg-panel">
          {projects.map((p) => (
            <Link key={p.id} href={connect ? studioPath(p.id) : studioPath(p.id, "library")} className="flex items-center gap-3 border-t border-panel-border px-4 py-3 first:border-t-0 hover:bg-panel-raised">
              {p.game ? <Gamepad2 size={16} className="text-[#ffb38a]" /> : <span className="w-4" />}
              <span className="font-medium">{p.name}</span>
              <span className="text-xs text-ink-faint">{formatTarget(p.game)}</span>
              <span className="ml-auto text-xs text-ink-faint">{p.slots.length} sprites</span>
            </Link>
          ))}
        </div>
        <div className="mt-6 flex items-end gap-2">
          <label className="flex-1 text-xs text-ink-faint">New project
            <input aria-label="New project name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") create(); }} placeholder="My game" className="mt-1 w-full rounded-lg border border-panel-border bg-panel px-3 py-2 text-sm text-ink" />
          </label>
          <button type="button" onClick={create} className="flex items-center gap-1 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white"><Plus size={14} /> Create</button>
        </div>
      </main>
    </div>
  );
}
