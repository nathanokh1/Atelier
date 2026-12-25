"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { loadAi, saveAi } from "@/components/home/ai-settings";
import { cn } from "@/components/ui/cn";
import { editPick, pickProblem, rowLabel, switchesToFit, toRecolor, togglePick, totals, withMethods, type GuidedIdea, type GuidedPick, type GuidedRun, type GuidedStep, type GuidedTier, type LookMethod } from "@/core/game";
import { changeRun, startRun } from "@/state/guided";
import { hasPixels, previewSteps, readForPlan } from "@/state/guided-plan";
import type { UpgradeView } from "@/state/upgrades";
import { PRIMARY, dollars } from "../RedrawForm";
import { METHOD_LABEL } from "./Steps";

const INPUT = "rounded-md border border-panel-border bg-panel-sunken px-2 py-1.5 text-xs text-ink";
const BTN = "rounded-lg border border-panel-border bg-panel-sunken px-3 py-1.5 text-xs text-ink hover:bg-panel-raised disabled:opacity-50";
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const price = (cents: number) => (cents ? dollars(cents) : "free");

/** Step 2: edit the ideas, see how each tier is made and what it all costs. Nothing is drawn until Start. */
export function Choose({ projectId, run }: { projectId: string; run: GuidedRun }) {
  const [view, setView] = useState<UpgradeView | null>(null);
  const [open, setOpen] = useState(run.picks[0]?.idea ?? "");
  const [ai, setAi] = useState(loadAi);
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    let live = true;
    void readForPlan(projectId).then((v) => { if (live) setView(v); });
    return () => { live = false; };
  }, [projectId]);
  const steps = useMemo(() => (view ? previewSteps(view, run) : []), [view, run]);

  const mayRedraw = Boolean(ai.guidedRedraw);
  const change = (fn: (r: GuidedRun) => GuidedRun) => changeRun(projectId, (r) => withMethods(fn(r), mayRedraw));
  const letRedraw = (on: boolean) => {
    const next = { ...loadAi(), guidedRedraw: on };
    saveAi(next);
    setAi(next);
    changeRun(projectId, (r) => withMethods(r, on));
  };
  const setNoArt = (idea: GuidedIdea, noArt: "draw" | "park") => {
    change((r) => editPick(r.picks.some((p) => p.idea === idea.id) ? r : togglePick(r, idea.id), idea.id, { noArt }));
    if (noArt === "draw") setOpen(idea.id);
  };

  const parked = (idea: GuidedIdea) => !idea.hasArt && run.picks.find((p) => p.idea === idea.id)?.noArt !== "draw";
  const cards = run.picks.flatMap((pick) => { const idea = run.ideas.find((i) => i.id === pick.idea)!; return parked(idea) ? [] : [{ pick, idea }]; });
  const sum = totals({ steps });
  const used = ai.spentCents, cap = Math.max(1, ai.monthlyCap * 100), left = Math.max(0, cap - used);
  const over = sum.estimated - left;
  const swap = over > 0 ? switchesToFit(steps, over) : null;
  const wrong = cards.map(({ pick }) => pickProblem(pick)).find(Boolean);
  const pictures = view?.project.slots.filter((s) => hasPixels(view)({ slot: s.id, tier: "t1", animation: "default" })) ?? [];

  const start = async () => {
    setStarting(true);
    await startRun(projectId);
    setStarting(false);
  };

  return (
    <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_17rem]">
      <div className="min-w-0 space-y-3">
        <div>
          <h2 className="font-semibold">{cards.length} {cards.length === 1 ? "line" : "lines"}, {sum.steps} {sum.steps === 1 ? "step" : "steps"}</h2>
          <p className="text-xs text-ink-dim">AI picked the cheapest way that fits each tier. Change any of them.</p>
        </div>
        {cards.map(({ pick, idea }) => (
          <Card key={pick.idea} pick={pick} idea={idea} steps={steps.filter((s) => s.idea === pick.idea)} open={open === pick.idea} onOpen={() => setOpen(open === pick.idea ? "" : pick.idea)}
            stats={view?.handshake?.stats ?? []} sprites={pictures.filter((s) => s.name !== idea.sprite)} onEdit={(patch) => change((r) => editPick(r, pick.idea, patch))}
            onPark={idea.hasArt ? undefined : () => setNoArt(idea, "park")} onRemove={() => change((r) => togglePick(r, pick.idea))} />
        ))}
        {run.ideas.filter(parked).map((idea) => (
          <section key={idea.id} aria-label={idea.name} className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-panel-border p-3 text-sm">
            <b>{idea.name}</b>
            <span className="min-w-[14rem] flex-1 text-xs text-ink-dim">{run.picks.some((p) => p.idea === idea.id) ? "Parked" : "Not picked"}: it has no starting art. If you add it, the first step is drawing T1.</span>
            <button type="button" onClick={() => setNoArt(idea, "draw")} className={BTN}>Add, draw T1 first</button>
            {!run.picks.some((p) => p.idea === idea.id) && <button type="button" onClick={() => setNoArt(idea, "park")} className={BTN}>Park until the game has art</button>}
          </section>
        ))}
      </div>

      <aside aria-label="Before anything draws" className="space-y-3 self-start rounded-xl border border-panel-border bg-panel p-4 text-sm">
        <h2 className="font-semibold">Before anything draws</h2>
        <dl className="space-y-1 text-xs">
          <Row name="Steps" value={String(sum.steps)} />
          <Row name="Recolor" value={`${sum.methods.recolor} · free`} />
          <Row name="Add-on" value={String(sum.methods["add-on"])} />
          <Row name="Redraw with AI" value={String(sum.methods.ai)} />
          {sum.methods.hand > 0 && <Row name="By hand" value={`${sum.methods.hand} · free`} />}
          {sum.parked > 0 && <Row name="Parked" value={String(sum.parked)} />}
          <div className="flex border-t border-panel-border pt-1.5 text-sm font-semibold"><dt>Estimated total</dt><dd className="ml-auto">{view ? price(sum.estimated) : "…"}</dd></div>
        </dl>
        <p className="text-xs text-ink-faint">Redos cost extra. Each one shows its price first.</p>
        <div>
          <p className="flex text-xs"><span>This month</span><span className="ml-auto">{money(used)} used of ${ai.monthlyCap}</span></p>
          <div role="img" aria-label={`${money(used)} used, this plan ${price(sum.estimated)}`} className="mt-1 flex h-2 overflow-hidden rounded bg-panel-sunken">
            <div className="bg-ink-faint" style={{ width: `${Math.min(100, (used / cap) * 100)}%` }} />
            <div className={over > 0 ? "bg-red-400" : "bg-[#ffb38a]"} style={{ width: `${Math.min(100, (sum.estimated / cap) * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-ink-faint">Grey is used. The colored part is this plan.</p>
        </div>
        {over > 0 && (
          <div role="alert" className="space-y-2 rounded-lg border border-red-400/60 bg-red-400/10 p-3 text-xs">
            <p className="font-semibold">{money(over)} more than you have left this month</p>
            <p className="text-ink-dim">You can start anyway. It pauses before the drawing that would go over, and keeps your place.</p>
            {swap && swap.tiers.length > 0 && <button type="button" onClick={() => changeRun(projectId, (r) => toRecolor(r, swap.tiers))} className={BTN}>Switch {swap.tiers.length} {swap.tiers.length === 1 ? "tier" : "tiers"} to Recolor (saves about {money(swap.saves)})</button>}
          </div>
        )}
        <label className="flex items-start gap-2 text-xs text-ink-dim"><input type="checkbox" checked={mayRedraw} onChange={(e) => letRedraw(e.target.checked)} className="mt-0.5 accent-[#ffb38a]" /> AI may pick Redraw by itself</label>
        <p className="text-xs text-ink-dim"><b className="text-ink">Order:</b> one group at a time, all T2s, then all T3s.</p>
        {wrong && <p role="alert" className="text-xs text-amber-300">{wrong}</p>}
        <button type="button" disabled={starting || !sum.steps || Boolean(wrong)} onClick={() => void start()} className={cn(PRIMARY, "w-full")}>{over > 0 ? "Start anyway" : "Start"}</button>
        <p className="text-xs text-ink-faint">Your picks are saved. You can leave and come back.</p>
      </aside>
    </div>
  );
}

const Row = ({ name, value }: { name: string; value: string }) => <div className="flex"><dt className="text-ink-dim">{name}</dt><dd className="ml-auto">{value}</dd></div>;

function Card({ pick, idea, steps, open, onOpen, stats, sprites, onEdit, onPark, onRemove }: {
  pick: GuidedPick; idea: GuidedIdea; steps: GuidedStep[]; open: boolean; onOpen: () => void; stats: { name: string; max?: number }[]; sprites: { id: string; name: string }[];
  onEdit: (patch: Partial<GuidedPick>) => void; onPark?: () => void; onRemove: () => void;
}) {
  const cents = steps.reduce((n, s) => n + s.cents, 0);
  const rows = [...new Set(steps.map((s) => rowLabel(s.row)))];
  const tier = (i: number, patch: Partial<GuidedTier>, mine = false) => onEdit({ tiers: pick.tiers.map((t, at) => {
    if (at !== i) return t;
    const { by, ...rest } = { ...t, ...patch };
    return { ...rest, ...(by && !mine ? { by } : {}) };
  }) });
  const known = stats.some((s) => s.name === pick.drivenBy);
  return (
    <section aria-label={idea.name} className="rounded-xl border border-panel-border bg-panel text-sm">
      <button type="button" aria-expanded={open} onClick={onOpen} className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left">
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <b>{idea.name}</b>
        <span className="text-xs text-ink-faint">{open ? idea.group : `${pick.drivenBy} · ${pick.tiers.slice(1).map((t, i) => `T${i + 2} ${METHOD_LABEL[t.method ?? "recolor"]}`).join(", ")}${rows.length ? ` · ${rows.join(", ")}` : ""}`}</span>
        <span className="ml-auto text-xs text-ink-dim">{steps.length} {steps.length === 1 ? "step" : "steps"} · {price(cents)}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-panel-border p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-dim">
            <label className="flex items-center gap-2">Driven by
              <select value={pick.drivenBy} onChange={(e) => onEdit({ drivenBy: e.target.value, max: stats.find((s) => s.name === e.target.value)?.max })} className={INPUT}>
                {!known && <option>{pick.drivenBy}</option>}
                {stats.map((s) => <option key={s.name}>{s.name}</option>)}
              </select>
            </label>
            {rows.length > 0 && <span>· animations: {rows.join(", ")}</span>}
            {onPark && <button type="button" onClick={onPark} className={cn(BTN, "ml-auto")}>Park until the game has art</button>}
            <button type="button" onClick={onRemove} className={cn(BTN, !onPark && "ml-auto")}>Leave out</button>
          </div>
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
            <thead className="text-[11px] text-ink-faint"><tr><th className="w-10 font-normal">Tier</th><th className="w-20 font-normal">From level</th><th className="font-normal">What it should look like</th><th className="w-52 font-normal">How to make it</th><th className="w-20 text-right font-normal">Est.</th></tr></thead>
            <tbody>
              {pick.tiers.map((t, i) => {
                const mine = steps.filter((s) => s.depth === i + 1);
                const cost = mine.reduce((n, s) => n + s.cents, 0);
                const name = `T${i + 1}`;
                return (
                  <tr key={i} className="align-top">
                    <td className="pt-1.5 font-semibold">{name}</td>
                    <td className="pr-2">{i ? <input type="number" min={1} aria-label={`${name} level`} value={t.from || ""} onChange={(e) => tier(i, { from: Math.max(0, Math.round(Number(e.target.value)) || 0) })} className={cn(INPUT, "w-full")} /> : <span className="block pt-1.5">0</span>}</td>
                    <td className="pr-2">{i || !idea.hasArt ? <input aria-label={`${name} look`} value={t.look} maxLength={120} onChange={(e) => tier(i, { look: e.target.value })} className={cn(INPUT, "w-full")} /> : <span className="block pt-1.5 text-ink-dim">Today&apos;s {idea.sprite}, kept as is</span>}</td>
                    <td className="space-y-1 pr-2">
                      {!i ? <span className="block pt-1.5 text-ink-dim">{idea.hasArt ? "Already drawn" : "Drawn with AI first"}</span> : mine.length || !steps.length ? (
                        <>
                          <select aria-label={`${name} method`} value={t.method ?? "recolor"} onChange={(e) => tier(i, { method: e.target.value as LookMethod }, true)} className={cn(INPUT, "w-full")}>
                            {(Object.keys(METHOD_LABEL) as LookMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}{t.by === "ai" && t.method === m ? " (AI pick)" : ""}</option>)}
                          </select>
                          {t.method === "add-on" && (
                            <select aria-label={`${name} add-on`} value={t.extra ?? ""} onChange={(e) => tier(i, { extra: e.target.value || undefined }, true)} className={cn(INPUT, "w-full")}>
                              <option value="">AI draws the piece</option>
                              {sprites.map((s) => <option key={s.id} value={s.id}>{s.name}, free</option>)}
                            </select>
                          )}
                          {t.method === "recolor" && t.colors && <span aria-label={`${name} colors`} className="flex flex-wrap gap-2">{Object.entries(t.colors).map(([was, now]) => <span key={was} className="flex items-center gap-0.5 text-ink-faint"><i className="h-3 w-3 rounded-sm" style={{ background: was }} />→<i className="h-3 w-3 rounded-sm" style={{ background: now }} /></span>)}</span>}
                        </>
                      ) : <span className="block pt-1.5 text-ink-dim">Already drawn</span>}
                    </td>
                    <td className="pt-1.5 text-right">{mine.length ? price(cost) : "free"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

