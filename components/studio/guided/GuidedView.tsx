"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { loadAi } from "@/components/home/ai-settings";
import { cn } from "@/components/ui/cn";
import { Loading } from "@/components/ui/Loading";
import type { GuidedRun } from "@/core/game";
import { openRun, peekRun } from "@/state/guided";
import { getProject, onProjectsChange } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { Suggest } from "./Suggest";

const STEPS: [GuidedRun["stage"], string][] = [["suggest", "Suggest"], ["choose", "Choose"], ["steps", "One at a time"]];

/** Guided upgrades: AI suggests, the user picks, and each tier is made one at a time. Every change is saved on the project. */
export function GuidedView({ projectId }: { projectId: string }) {
  const [state, setState] = useState<{ run?: GuidedRun } | null>(null);
  useEffect(() => {
    openRun(projectId);
    const read = () => setState({ run: peekRun(projectId) });
    read();
    return onProjectsChange(read);
  }, [projectId]);
  if (!state) return <Loading label="Opening Guided upgrades…" className="min-h-[50vh]" />;
  if (!getProject(projectId)) return <p className="p-8 text-sm text-ink-dim">That project is gone.</p>;
  const stage = "suggest" as GuidedRun["stage"];
  return (
    <div className="p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-xl font-bold"><Link href={studioPath(projectId, "upgrades")} className="text-ink-dim hover:text-ink">Upgrades</Link> <ChevronRight size={16} className="inline text-ink-faint" /> Guided upgrades</h1>
        <ol aria-label="Steps" className="flex items-center gap-1 text-xs">
          {STEPS.map(([id, label], i) => (
            <li key={id} aria-current={id === stage ? "step" : undefined} className={cn("rounded-full px-2.5 py-1", id === stage ? "bg-[#3a2a20] font-semibold text-[#ffb38a]" : "text-ink-faint")}>{i + 1} {label}</li>
          ))}
        </ol>
        <MonthLeft />
      </div>
      <Suggest projectId={projectId} run={state.run} />
    </div>
  );
}

/** What is left under this month's AI cap. */
function MonthLeft() {
  const [ai, setAi] = useState<ReturnType<typeof loadAi> | null>(null);
  useEffect(() => {
    const read = () => setAi(loadAi());
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, []);
  if (!ai) return null;
  return <p className="ml-auto text-xs text-ink-dim">This month: ${Math.max(0, ai.monthlyCap - ai.spentCents / 100).toFixed(2)} left of ${ai.monthlyCap}</p>;
}
