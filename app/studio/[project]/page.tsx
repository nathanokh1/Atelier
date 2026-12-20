"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { ConnectTab, ConnectionPill } from "@/components/game/GamePanel";
import { useGame } from "@/state/game-store";
import { getProject, onProjectsChange, removeProject, saveProject, statusLabel, type SpriteProject, type SlotStatus } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

const ORDER: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "changed", "exported"];

/**
 * Overview (NOK-392): the project's front page. The project (name, base size,
 * categories, where its sprites are), then the game connection: output,
 * folder, palette, the developer step and live status. No game linked shows
 * one Connect a game button instead.
 */
export default function StudioOverviewPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  const router = useRouter();
  const [project, setProject] = useState<SpriteProject | undefined>(() => getProject(id));
  const [connecting, setConnecting] = useState(false);
  const [name, setName] = useState(project?.name ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => {
    const read = () => {
      const p = getProject(id);
      setProject(p);
      if (p) setName(p.name);
    };
    read();
    setConnecting(false);
    setConfirmRemove(false);
    return onProjectsChange(read);
  }, [id]);
  if (!project) return null;

  const live = project.slots.filter((s) => !s.archived);
  const counts = ORDER.map((status) => ({ status, n: live.filter((s) => s.status === status).length })).filter((c) => c.n > 0);
  const categories = [...new Set(live.map((s) => s.category))].map((c) => ({ c, n: live.filter((s) => s.category === c).length }));
  const sizes = new Map<string, number>();
  for (const s of live) if (s.width > 0 && s.height > 0) sizes.set(`${s.width}×${s.height}`, (sizes.get(`${s.width}×${s.height}`) ?? 0) + 1);
  const baseSize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const sandbox = id === SANDBOX_ID;

  const rename = () => {
    const clean = name.trim();
    if (!clean || clean === project.name) return setName(project.name);
    saveProject({ ...project, name: clean });
    // The game store holds its own copy of the linked project.
    const game = useGame.getState();
    if (game.project?.id === id) void game.updateProject({ name: clean });
  };

  const remove = async () => {
    const game = useGame.getState();
    if (game.project?.id === id) useGame.setState({ project: null, handshake: null, folder: null, folderWritable: false, heartbeatAt: null, connectionError: null });
    await removeProject(id);
    router.push("/studio");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-5">
      <section className="rounded-xl border border-panel-border bg-panel p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            {sandbox ? (
              <h1 className="text-2xl font-bold">{project.name}</h1>
            ) : (
              <input
                aria-label="Project name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={rename}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                className="w-full max-w-md rounded-md border border-transparent bg-transparent px-1 text-2xl font-bold text-ink hover:border-panel-border focus:border-panel-border focus:outline-none"
              />
            )}
            <p className="mt-1 px-1 text-sm text-ink-dim">
              {sandbox ? "Sprites that belong to no game yet." : project.blurb || (project.game ? "Game art for a linked game." : "A sprite project with no game linked yet.")}
            </p>
            <dl className="mt-3 grid max-w-xl grid-cols-[8rem_1fr] gap-y-1 px-1 text-sm">
              <dt className="text-ink-faint">Base size</dt>
              <dd>{baseSize ? `${baseSize} px (most common)` : "No sprites yet"}</dd>
              <dt className="text-ink-faint">Categories</dt>
              <dd className="flex flex-wrap gap-1">
                {categories.length ? categories.map(({ c, n }) => (
                  <Link key={c} href={`${studioPath(id, "library")}?category=${encodeURIComponent(c)}`} className="rounded-full bg-panel-sunken px-2 py-0.5 text-xs text-ink-dim hover:text-ink">{c} {n}</Link>
                )) : <span className="text-ink-dim">None yet</span>}
              </dd>
              {project.game && (
                <>
                  <dt className="text-ink-faint">Game</dt>
                  <dd className="flex"><ConnectionPill /></dd>
                </>
              )}
            </dl>
          </div>
          {!sandbox && (
            <div className="flex flex-col items-end gap-2">
              {confirmRemove ? (
                <div role="alertdialog" aria-label="Remove project" className="w-72 rounded-lg border border-red-400/40 bg-red-500/10 p-3 text-xs">
                  <p className="text-ink">Remove {project.name}?</p>
                  <p className="mt-1 text-ink-dim">Its {project.slots.length} sprites and plans leave Atelier. Nothing in the game&apos;s folder changes.</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => void remove()} className="rounded-md bg-red-500/80 px-2.5 py-1 font-medium text-white">Remove project</button>
                    <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-md border border-panel-border px-2.5 py-1">Cancel</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(true)} className="flex items-center gap-1.5 text-xs text-ink-faint hover:text-red-300"><Trash2 size={13} /> Remove project</button>
              )}
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={studioPath(id, "library")} className="rounded-xl border border-panel-border bg-panel-sunken px-4 py-3">
            <div className="text-2xl font-bold">{live.length}</div>
            <div className="text-xs text-ink-faint">sprites · open the Library</div>
          </Link>
          {counts.map((c) => (
            <Link key={c.status} href={`${studioPath(id, "library")}?status=${c.status}`} className="rounded-xl border border-panel-border bg-panel-sunken px-4 py-3">
              <div className="text-2xl font-bold">{c.n}</div>
              <div className="text-xs text-ink-faint">{statusLabel(c.status)}</div>
            </Link>
          ))}
        </div>
      </section>

      {sandbox ? (
        <p className="text-sm text-ink-dim">To send sprites to a game, make a project for it on the <Link href="/studio?connect=1" className="text-accent underline">Studio page</Link>.</p>
      ) : project.game || connecting ? (
        <section className="rounded-xl border border-panel-border bg-panel">
          <h2 className="border-b border-panel-border px-5 py-3 text-sm font-semibold">Game connection</h2>
          <ConnectTab forProject={id} />
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-panel-border p-5">
          <p className="text-sm text-ink">No game linked yet.</p>
          <p className="mt-1 text-xs text-ink-dim">Link the game&apos;s folder so Atelier can read its sprites and send art back.</p>
          <button type="button" onClick={() => setConnecting(true)} className="mt-3 rounded-lg bg-[#ffb38a] px-3 py-1.5 text-sm font-medium text-black">Connect a game</button>
        </section>
      )}
    </div>
  );
}
