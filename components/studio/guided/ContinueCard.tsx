"use client";

import Link from "next/link";
import { isDone, nextStep, rowLabel, totals, type GuidedRun, type GuidedStep } from "@/core/game";
import { monthLeft } from "@/state/guided-draw";
import { loadAi } from "@/components/home/ai-settings";
import { studioPath } from "@/state/studio";
import { PRIMARY, dollars } from "../RedrawForm";
import { METHOD_LABEL } from "./Steps";
import { Stops, money, nameOf } from "./Stops";

/** On the Upgrades page while a guided run is open: where it was left, and what comes next. */
export function ContinueCard({ projectId, project, run }: { projectId: string; project: string; run: GuidedRun }) {
  const sum = totals(run), step = nextStep(run);
  const then = step && run.steps.slice(run.steps.indexOf(step) + 1).find((s) => !isDone(s) && s.state !== "parked" && !s.optional);
  const about = (s: GuidedStep) => `${nameOf(run, s)}${rowLabel(s.row) !== "default" ? ` · ${rowLabel(s.row)}` : ""} (${METHOD_LABEL[s.method]}, ${s.cents ? dollars(s.cents) : "free"})`;
  const href = studioPath(projectId, "upgrades", "guided");
  return (
    <div className="mt-4 space-y-2">
      <section aria-label="Guided run" className="flex flex-wrap items-center gap-4 rounded-xl border border-[#ffb38a]/50 bg-[#3a2a20]/30 p-4 text-sm">
        <div className="min-w-[16rem] flex-1 space-y-1.5">
          <h2 className="font-bold">{step ? "Continue: " : "All done: "}{sum.done} of {sum.steps} done</h2>
          <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={sum.steps} aria-valuenow={sum.done} className="h-1.5 overflow-hidden rounded-full bg-panel-raised"><div className="h-full bg-[#ffb38a]" style={{ width: `${sum.steps ? (sum.done / sum.steps) * 100 : 0}%` }} /></div>
          {step && <p className="text-xs text-ink-dim">Next: <b className="text-ink">{about(step)}</b>.{then ? ` Then ${about(then)}.` : ""}</p>}
          <p className="text-xs text-ink-faint">Spent {money(sum.spent)} of about {money(sum.estimated)} · This month: {money(monthLeft())} left of ${loadAi().monthlyCap}</p>
        </div>
        <div className="flex flex-col gap-2 text-center">
          <Link href={href} className={PRIMARY}>{step ? "Continue" : "See how it went"}</Link>
          {step && <Link href={`${href}#list`} className="rounded-lg border border-panel-border px-3 py-1.5 text-xs text-ink-dim hover:text-ink">See the full list</Link>}
        </div>
      </section>
      <Stops projectId={projectId} project={project} run={run} cut={run.steps.find((s) => s.unfinished)?.id} />
    </div>
  );
}
