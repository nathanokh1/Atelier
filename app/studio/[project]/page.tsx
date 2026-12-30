"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ConnectGame } from "@/components/game/ConnectGame";
import { ConnectionPill } from "@/components/game/ConnectionPill";
import { AskBox } from "@/components/assist/AskAtelier";
import { GameGuide } from "@/components/studio/GameGuide";
import { ProjectMenu } from "@/components/studio/ProjectMenu";
import { ProjectSetup } from "@/components/studio/ProjectSetup";
import { renameProject } from "@/state/project-actions";
import { getProject, onProjectsChange, statusLabel, type SpriteProject, type SlotStatus } from "@/state/projects";
import { SANDBOX_ID, studioPath } from "@/state/studio";

const ORDER: SlotStatus[] = ["in-game-code", "planned", "in-progress", "ready", "changed", "exported"];

/**
 * Overview (NOK-392): the project's front page. The project (name, base size,
 * categories, where its sprites are), then its game: one button to connect it,
 * or what is connected.
 */
export default function StudioOverviewPage() {
  const id = decodeURIComponent(useParams<{ project: string }>().project);
  const router = useRouter();
  const [project, setProject] = useState<SpriteProject | undefined>(() => getProject(id));
  const [name, setName] = useState(project?.name ?? "");
  useEffect(() => {
    const read = () => {
      const p = getProject(id);
      setProject(p);
      if (p) setName(p.name);
    };
    read();
    return onProjectsChange(read);
  }, [id]);
  if (!project) return null;
  if (project.setup !== undefined && id !== SANDBOX_ID) return <ProjectSetup project={project} />;

  const live = project.slots.filter((s) => !s.archived);
  const counts = ORDER.map((status) => ({ status, n: live.filter((s) => s.status === status).length })).filter((c) => c.n > 0);
  const categories = [...new Set(live.map((s) => s.category))].map((c) => ({ c, n: live.filter((s) => s.category === c).length }));
  const sizes = new Map<string, number>();
  for (const s of live) if (s.width > 0 && s.height > 0) sizes.set(`${s.width}×${s.height}`, (sizes.get(`${s.width}×${s.height}`) ?? 0) + 1);
  const baseSize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const sandbox = id === SANDBOX_ID;

  const rename = () => {
    if (!name.trim()) return setName(project.name);
    renameProject(id, name);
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
              {sandbox ? "Sprites that belong to no game yet." : project.blurb || (project.game?.connected ? "Game art for a connected game." : project.game?.madeWith ? "Game art for a game on GitHub." : "A sprite project with no game connected yet.")}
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
              {project.game?.connected && (
                <>
                  <dt className="text-ink-faint">Game</dt>
                  <dd className="flex"><ConnectionPill /></dd>
                </>
              )}
            </dl>
          </div>
          <ProjectMenu project={project} onRemoved={() => router.push("/studio")} />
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
      ) : (
        <>
          <GameGuide project={project} />
          <ConnectGame projectId={id} />
        </>
      )}
      <AskBox placeholder="What should I work on next?" />
    </div>
  );
}
