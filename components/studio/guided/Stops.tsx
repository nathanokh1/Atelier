"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadAi } from "@/components/home/ai-settings";
import { cn } from "@/components/ui/cn";
import { acceptRedraws, isPaused, nextFree, nextStep, removeIdea, totals, type GuidedRun, type GuidedStep } from "@/core/game";
import { changeRun, keepAsTheyAre, unpark } from "@/state/guided";
import { monthLeft } from "@/state/guided-draw";
import { dollars } from "../RedrawForm";

const BTN = "rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised disabled:opacity-50";
export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const nameOf = (run: GuidedRun, step: GuidedStep) => `${run.ideas.find((i) => i.id === step.idea)?.name} T${step.depth}`;

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const read = () => setOnline(navigator.onLine);
    read();
    window.addEventListener("online", read);
    window.addEventListener("offline", read);
    return () => { window.removeEventListener("online", read); window.removeEventListener("offline", read); };
  }, []);
  return online;
}

const nextMonth = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString("en-US", { month: "long", day: "numeric" }); };

/** Would this drawing go past the month's limit? */
export const overLimit = (step: GuidedStep | null, cents: number) => Boolean(step && (step.state === "waiting" || step.state === "failed") && cents > 0 && cents > monthLeft());

function Bar({ title, tone = "warn", children, actions }: { title: string; tone?: "warn" | "calm"; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm", tone === "warn" ? "border-[#ffd36b]/50 bg-[#3a3220]/50" : "border-panel-border bg-panel")}>
      <div className="min-w-[16rem] flex-1"><b>{title}</b><p className="text-xs text-ink-dim">{children}</p></div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}

export interface StopActions {
  /** Price of the step it is on now, in cents. */
  price: number;
  retry: (id: string) => void;
  skip: () => void;
  freeSteps?: () => void;
}

/**
 * Everything that has stopped the run, or changed under it. On the One at a time
 * screen each has its buttons. The Continue card shows the same words without them.
 */
export function Stops({ projectId, run, project, cut, act }: { projectId: string; run: GuidedRun; project: string; /** The drawing that was cut off. */ cut?: string; act?: StopActions }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const step = nextStep(run);
  const cents = act?.price ?? step?.cents ?? 0;
  const { left, steps, done } = totals(run);
  const lost = run.steps.find((s) => s.id === cut);
  const redraws = run.steps.filter((s) => s.optional);
  const parked = run.picks.filter((p) => run.steps.some((s) => s.idea === p.idea && s.state === "parked"));
  const cap = loadAi().monthlyCap;
  const during = async (work: Promise<void>) => { setBusy(true); try { await work; } finally { setBusy(false); } };
  return (
    <>
      {lost && (
        <Bar title="1 drawing didn't finish" actions={act && lost.id === step?.id && <><button type="button" onClick={() => act.retry(lost.id)} className={BTN}>Try again · {dollars(cents)}</button><button type="button" onClick={act.skip} className={BTN}>Skip it</button></>}>
          {nameOf(run, lost)} was drawing when Atelier closed. Your key may have been charged for it.
        </Bar>
      )}
      {step && !online && (
        <Bar title="Offline. Drawing is paused.">Nothing is lost. When you&apos;re back online, it picks up where you were. Keep, Skip and Fix by hand still work, and so do free steps. Redo waits.</Bar>
      )}
      {online && overLimit(step, cents) && (
        <Bar title={`Paused: ${money(cap * 100 - monthLeft())} of $${cap} used`} actions={act && <><Link href="/settings" className={BTN}>Raise limit</Link>{act.freeSteps && nextFree(run) && <button type="button" onClick={act.freeSteps} className={BTN}>Do free steps</button>}</>}>
          {steps - done} {steps - done === 1 ? "step" : "steps"} left, about {money(left)}. It stopped before a drawing it couldn&apos;t pay for. It can go on {nextMonth()}, or when you raise your limit. Keep, Skip, Fix by hand and free steps still work.
        </Bar>
      )}
      {step?.state === "failed" && step.error && (
        <Bar title={isPaused(run) ? `Paused: ${run.failures} drawings failed in a row` : "The drawing failed"} actions={act && <button type="button" disabled={!online || overLimit(step, cents)} onClick={() => act.retry(step.id)} className={BTN}>Try again{cents ? ` · ${dollars(cents)}` : ""}</button>}>
          {nameOf(run, step)} didn&apos;t come back: {step.error} {step.charged === "unknown" ? "The connection was lost, so your key may have been charged." : step.charged === "yes" ? "The AI answered, so your key was charged." : "You weren't charged."}{isPaused(run) ? " Nothing more starts by itself until one works." : ""} You can also fix it by hand.
        </Bar>
      )}
      {redraws.length > 0 && (
        <Bar title={`${redraws.length} ${redraws.length === 1 ? "look" : "looks"} may be out of date`} actions={act && <><button type="button" onClick={() => changeRun(projectId, acceptRedraws)} className={BTN}>Redraw · {money(redraws.reduce((n, s) => n + s.cents, 0))}</button><button type="button" disabled={busy} onClick={() => void during(keepAsTheyAre(projectId))} className={BTN}>Keep as {redraws.length === 1 ? "it is" : "they are"}</button></>}>
          An earlier tier changed, and {redraws.map((s) => nameOf(run, s)).join(", ")} {redraws.length === 1 ? "was" : "were"} made from the old one. {redraws.length === 1 ? "It is" : "They are"} at the end of the list as &quot;Redraw?&quot;. Nothing redraws by itself.
        </Bar>
      )}
      {parked.map((p) => {
        const idea = run.ideas.find((i) => i.id === p.idea)!;
        return (
          <Bar key={p.idea} tone="calm" title={`${idea.name} is parked`} actions={act && <><button type="button" disabled={busy} onClick={() => void during(unpark(projectId, p.idea, true))} className={BTN}>Draw T1 now</button><button type="button" onClick={() => changeRun(projectId, (r) => removeIdea(r, p.idea))} className={BTN}>Remove idea</button></>}>
            Waiting on {project}: there is no first drawing to build on. It comes back when <span className="font-mono">{idea.sprite}</span> has art.
          </Bar>
        );
      })}
    </>
  );
}
