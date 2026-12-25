"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, TriangleAlert } from "lucide-react";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";
import { levelsLabel, lineProgress, thinGuide, tierLabel, type UpgradeLine, type UpgradeTier } from "@/core/game";
import { openRun, syncRun } from "@/state/guided";
import { loadGuide } from "@/state/guides";
import { studioPath } from "@/state/studio";
import { ContinueCard } from "../guided/ContinueCard";
import { PRIMARY } from "../RedrawForm";
import { NewLine } from "./NewLine";
import { LookPicture, STATE_LABEL, StateDot, TierTree, TreeOrList, problemsOf, tierState, useTreeOrList, useUpgradeView } from "./shared";

/** AI suggests lines and helps make them one at a time. */
const Guided = ({ projectId }: { projectId: string }) => <Link href={studioPath(projectId, "upgrades", "guided")} className="rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm hover:bg-panel-raised">Guided upgrades</Link>;

/** Every upgrade line in the project. Working on one happens on its own page. */
export function UpgradesView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { view, waiting } = useUpgradeView(projectId);
  const [layout, setLayout] = useTreeOrList();
  const [group, setGroup] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ line: string; tier: string } | null>(null);
  // "Make upgradable" on a sprite opens the form with it chosen.
  useEffect(() => { const slot = new URLSearchParams(window.location.search).get("new"); if (slot) setAdding(slot); }, []);
  // A drawing cut off by closing Atelier, art that changed, and sprites that arrived for parked ideas.
  useEffect(() => { openRun(projectId); if (view) void syncRun(projectId); }, [projectId, view]);
  if (!view) return <Loading label="Opening Upgrades…" className="min-h-[50vh]" />;

  const lines = view.project.upgrades ?? [];
  const nameOf = (l: UpgradeLine) => l.group || l.name;
  const groups = [...new Set(lines.map(nameOf))];
  const current = groups.includes(group) ? group : groups[0];
  const shown = lines.filter((l) => nameOf(l) === current);
  const open = (line: UpgradeLine, tier?: UpgradeTier) => router.push(`${studioPath(projectId, "upgrades", line.id)}${tier ? `?tier=${tier.id}` : ""}`);
  const count = (g: string) => lines.filter((l) => nameOf(l) === g).reduce((n, l) => n + problemsOf(view, l).length, 0);
  const pick = picked && shown.find((l) => l.id === picked.line);
  const pickTier = pick && pick.tiers.find((t) => t.id === picked!.tier);
  const run = view.project.guided?.stage === "steps" ? view.project.guided : undefined;
  const card = run && <ContinueCard projectId={projectId} project={view.project.name} run={run} />;
  const progress = (l: UpgradeLine) => run && lineProgress(run, l.id);
  const form = adding !== null && <NewLine projectId={projectId} view={view} slotId={adding} group={lines.some((l) => l.group === current) ? current : ""} onClose={() => setAdding(null)} onMade={(l) => open(l)} />;

  if (!lines.length) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <h1 className="text-xl font-bold">Upgrades</h1>
        {card}
        <p className="mt-4 font-semibold">No upgrade lines yet</p>
        <p className="mt-2 text-sm text-ink-dim">An upgrade line gives a sprite better looks as something in your game levels up. AI can suggest some from your Game Guide and sprites, or make one by hand.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link href={studioPath(projectId, "upgrades", "guided")} className={PRIMARY}>Suggest upgrade ideas</Link>
          <button type="button" onClick={() => setAdding("")} className="flex items-center gap-1 rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm hover:bg-panel-raised"><Plus size={14} /> New line by hand</button>
        </div>
        {thinGuide(loadGuide(projectId)).rules && <p className="mt-4 text-xs text-ink-faint">Your Game Guide has no Upgrades rules yet, so ideas will be more generic. <Link href={studioPath(projectId, "plan")} className="underline">Open the Game Guide</Link></p>}
        {form}
      </div>
    );
  }
  return (
    <div className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">Upgrades</h1>
        <TreeOrList value={layout} onChange={setLayout} />
        <span className="ml-auto" />
        <Guided projectId={projectId} />
        <button type="button" onClick={() => setAdding("")} className={cn(PRIMARY, "flex items-center gap-1")}><Plus size={14} /> New line by hand</button>
      </div>
      {card}
      <div className="mt-4 flex gap-5">
        <nav aria-label="Upgrade lines" className="w-44 shrink-0 space-y-0.5">
          {groups.map((g) => {
            const n = count(g);
            const started = lines.some((l) => nameOf(l) === g && l.tiers.length > 1);
            return (
              <button key={g} type="button" aria-pressed={g === current} onClick={() => { setGroup(g); setPicked(null); }} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm", g === current ? "bg-[#3a2a20] text-[#ffb38a]" : "text-ink-dim hover:bg-panel-raised hover:text-ink")}>
                <span className="min-w-0 flex-1 truncate">{g}</span>
                {n > 0 ? <Warnings n={n} /> : !started && <span className="text-[10px] text-ink-faint">not started</span>}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 flex-1 space-y-4">
          {layout === "tree" ? shown.map((line) => (
            <section key={line.id} aria-label={line.name} className="rounded-xl border border-panel-border bg-panel-sunken p-3">
              <div className="mb-2 flex items-center gap-2 text-sm">
                <Link href={studioPath(projectId, "upgrades", line.id)} className="font-semibold hover:underline">{line.name}</Link>
                <span className="text-xs text-ink-faint">follows {line.drivenBy}{line.max ? `, up to level ${line.max}` : ""}</span>
                {problemsOf(view, line).length > 0 && <Warnings n={problemsOf(view, line).length} />}
                {progress(line) && <span className="ml-auto text-xs text-[#ffb38a]">{progress(line)}</span>}
              </div>
              <div className="overflow-x-auto pb-1"><TierTree view={view} waiting={waiting} line={line} active={picked?.line === line.id ? picked.tier : null} onPick={(t) => setPicked({ line: line.id, tier: t.id })} /></div>
            </section>
          )) : (
            <table className="w-full text-left text-sm">
              <thead><tr className="text-xs text-ink-faint"><th className="py-1 font-normal">Line</th><th className="font-normal">Tier</th><th className="font-normal">Levels</th><th className="font-normal">Status</th><th className="font-normal">Notes</th></tr></thead>
              <tbody>
                {shown.flatMap((line) => line.tiers.map((t) => (
                  <tr key={line.id + t.id} className="border-t border-panel-border">
                    <td className="py-2">{line.name} <span className="text-xs text-ink-faint">{line.drivenBy}{progress(line) ? ` · ${progress(line)}` : ""}</span></td>
                    <td><button type="button" onClick={() => open(line, t)} className="hover:underline">{tierLabel(line, t.id)} {t.name}</button></td>
                    <td>{levelsLabel(line, t)}</td>
                    <td><span className="flex items-center gap-1.5"><StateDot state={tierState(view, waiting, line, t.id)} />{STATE_LABEL[tierState(view, waiting, line, t.id)]}</span></td>
                    <td className="text-xs text-[#ffd36b]">{problemsOf(view, line).filter((p) => p.tier === t.id).map((p) => p.text).join(". ")}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          )}
        </div>
        {layout === "tree" && pick && pickTier && (
          <aside aria-label="Selected tier" className="w-56 shrink-0 space-y-2 rounded-xl border border-panel-border bg-panel p-3 text-sm">
            <h2 className="font-semibold">{pick.name}: {tierLabel(pick, pickTier.id)} {pickTier.name}</h2>
            <LookPicture view={view} line={pick} want={{ ...pick.rows[0], tier: pickTier.id }} size={130} />
            <p className="text-xs text-ink-dim">{levelsLabel(pick, pickTier)} of {pick.drivenBy} · {STATE_LABEL[tierState(view, waiting, pick, pickTier.id)]}</p>
            {problemsOf(view, pick).filter((p) => p.tier === pickTier.id).map((p) => <p key={p.text} className="text-xs text-[#ffd36b]">{p.text}</p>)}
            <button type="button" onClick={() => open(pick, pickTier)} className={PRIMARY}>Open this tier</button>
          </aside>
        )}
      </div>
      {form}
    </div>
  );
}

function Warnings({ n }: { n: number }) {
  return <span title={`${n} ${n === 1 ? "thing" : "things"} to check`} aria-label={`${n} to check`} role="img" className="flex items-center gap-0.5 text-[11px] text-[#ffd36b]"><TriangleAlert size={11} />{n}</span>;
}
