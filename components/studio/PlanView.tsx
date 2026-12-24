"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loading } from "@/components/ui/Loading";
import { GameProjectWizard } from "@/components/home/GameProjectWizard";
import { GenerateFlow } from "@/components/home/GenerateFlow";
import { loadInbox, onInboxChange } from "@/state/review-inbox";
import { getProject, loadProjects, type SpriteProject } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { SLOT_STATUS_LABEL } from "@/core/game/types";

/**
 * The project's Plan page (NOK-395): the sprite plan (starter sets, a game's
 * handshake, a sprite sheet) and Generate with AI (Brief, Plan, Review), both
 * inside the project. Generated sprites wait on the Review page.
 */
export function PlanView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<SpriteProject | undefined>(undefined);
  const [projects, setProjects] = useState<SpriteProject[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [genKey, setGenKey] = useState(0);
  const [added, setAdded] = useState("");

  const refresh = () => {
    setProject(getProject(projectId));
    setProjects(loadProjects());
  };
  useEffect(refresh, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const read = () => setWaiting(loadInbox().filter((item) => item.projectId === projectId).length);
    read();
    return onInboxChange(read);
  }, [projectId]);

  if (!project) return <Loading label="Loading the plan…" />;
  const counts = project.slots.reduce<Record<string, number>>((acc, slot) => ({ ...acc, [slot.status]: (acc[slot.status] ?? 0) + 1 }), {});

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-5">
      <div>
        <h1 className="text-xl font-bold">Plan</h1>
        <p className="mt-1 text-sm text-ink-dim">
          {project.slots.length} sprites in the <Link href={studioPath(projectId, "library")} className="text-accent underline">Library</Link>
          {Object.entries(counts).length > 0 && `: ${Object.entries(counts).map(([status, n]) => `${n} ${SLOT_STATUS_LABEL[status as keyof typeof SLOT_STATUS_LABEL] ?? status}`).join(", ")}`}.
          {waiting > 0 && <> <Link href={studioPath(projectId, "review")} className="text-accent underline">{waiting} waiting on Review</Link>.</>}
        </p>
        {!project.game && <p className="mt-1 text-xs text-ink-faint">Making art for a game? <Link href={studioPath(projectId)} className="text-accent underline">Connect it on the Overview</Link> to plan from its code.</p>}
        {added && <p className="mt-2 text-sm text-emerald-300">{added}</p>}
      </div>

      <GameProjectWizard
        inline
        project={project}
        onClose={() => undefined}
        onCreated={() => {
          const before = project.slots.length;
          refresh();
          const after = getProject(projectId)?.slots.length ?? before;
          setAdded(`Added ${after - before} to the Library.`);
        }}
      />

      <section className="rounded-2xl border border-panel-border bg-panel px-5 py-4" aria-label="Generate with AI">
        <div className="mb-3 flex items-baseline gap-2">
          <h2 className="font-bold">Generate with AI</h2>
          <span className="text-xs text-ink-faint">Describe a set, check the plan, draw. Results wait on Review.</span>
        </div>
        <GenerateFlow
          key={genKey}
          projects={projects.filter((item) => item.id === projectId)}
          onClose={() => setGenKey((k) => k + 1)}
          onSaved={() => {
            refresh();
            setGenKey((k) => k + 1);
          }}
          onUpdated={refresh}
        />
      </section>
    </div>
  );
}
