"use client";

import { rowLabel, totals, type GuidedRun } from "@/core/game";
import { dollars } from "../RedrawForm";

export const METHOD_LABEL = { recolor: "Recolor", "add-on": "Add-on", ai: "Redraw with AI", hand: "By hand" } as const;

/** Step 3: the list, in the order it is made. */
export function Steps({ run }: { run: GuidedRun }) {
  const sum = totals(run);
  return (
    <section aria-label="The list" className="mt-4 max-w-2xl">
      <h2 className="font-semibold">{sum.done} of {sum.steps} done</h2>
      <ol className="mt-2 divide-y divide-panel-border rounded-xl border border-panel-border bg-panel text-sm">
        {run.steps.map((s) => (
          <li key={s.id} className="flex gap-3 px-3 py-2">
            <b>{run.ideas.find((i) => i.id === s.idea)?.name} T{s.depth}</b>
            <span className="text-ink-dim">{rowLabel(s.row)} · {METHOD_LABEL[s.method]}</span>
            <span className="ml-auto text-xs text-ink-faint">{s.state === "parked" ? "Parked until the game has art" : s.cents ? dollars(s.cents) : "free"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
