"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { Loading } from "@/components/ui/Loading";
import { cn } from "@/components/ui/cn";
import { DEFAULT_RULES, addTier, findLook, levelsLabel, rowLabel, setStart, slotSpec, startLimits, tierAndBelow, tierLabel, type UpgradeLine, type UpgradeRow } from "@/core/game";
import { loadGuide } from "@/state/guides";
import { getProject, saveProject } from "@/state/projects";
import { studioPath } from "@/state/studio";
import { addRow, deleteLine, deleteSkin, deleteTier, editLine, hasLook, keepLook, lineOf } from "@/state/upgrades";
import { FIELD } from "../RedrawForm";
import { LevelsBar } from "./LevelsBar";
import { MakeTier } from "./MakeTier";
import { LookPicture, SMALL, StateDot, TierTree, TreeOrList, problemsOf, tierState, useTreeOrList, useUpgradeView } from "./shared";

const CARD = "rounded-xl border border-panel-border bg-panel p-3";

/** One upgrade line: its tiers, the levels that show them, every animation and skin, and making the next one. */
export function UpgradeLineView({ projectId, lineId }: { projectId: string; lineId: string }) {
  const router = useRouter();
  const { view, waiting } = useUpgradeView(projectId);
  const [layout, setLayout] = useTreeOrList();
  const [picked, setPicked] = useState("t1");
  const [skin, setSkin] = useState<string | undefined>();
  const [asking, setAsking] = useState<"tier" | "line" | "skin" | null>(null);
  const [row, setRow] = useState<{ animation: string; state: string; slot: string } | null>(null);
  const [skinName, setSkinName] = useState<string | null>(null);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tier"); if (t) setPicked(t); }, []);
  if (!view) return <Loading label="Opening upgrades…" className="min-h-[50vh]" />;
  const line = view.project.upgrades?.find((l) => l.id === lineId);
  if (!line) return <p className="p-5 text-sm text-ink-dim">This upgrade line is gone. <Link href={studioPath(projectId, "upgrades")} className="text-accent underline">See the others</Link></p>;

  const edit = (fn: (l: UpgradeLine) => UpgradeLine) => editLine(projectId, line.id, fn);
  const tier = line.tiers.find((t) => t.id === picked) ?? line.tiers[0];
  const first = tier.parent === null;
  const problems = problemsOf(view, line);
  const has = hasLook(view);
  const rules = view.project.upgradeRules ?? DEFAULT_RULES;
  const stats = view.handshake?.stats ?? [];
  const limits = startLimits(line, tier.id);
  const free = view.project.slots.filter((s) => !s.archived && !lineOf(view.project, s.id) && s.width > 0);
  const name = (id: string) => view.project.slots.find((s) => s.id === id)?.name;
  const choose = (id: string, withSkin?: string) => { setPicked(id); setSkin(withSkin); setAsking(null); };
  const grow = (parent: string) => { const next = addTier(line, parent); if (next) { edit(() => next.line); choose(next.tier.id); } };
  const room = (parent: string) => addTier(line, parent) !== null;
  const tierLooks = line.rows.flatMap((r) => findLook(line, { ...r, tier: tier.id, skin }) ?? []);
  const here = problems.filter((p) => p.tier === tier.id && (!p.slot || tierLooks.some((l) => l.slot === p.slot)));

  return (
    <div className="space-y-4 p-5">
      <header className="flex flex-wrap items-center gap-3">
        <Link href={studioPath(projectId, "upgrades")} className="flex items-center gap-1 text-sm text-ink-dim hover:text-ink"><ArrowLeft size={14} /> Upgrades</Link>
        <input aria-label="Line name" key={`n${line.name}`} defaultValue={line.name} onBlur={(e) => { const v = e.target.value.trim(); if (v) edit((l) => ({ ...l, name: v })); }} className="w-52 rounded border border-transparent bg-transparent px-1 text-xl font-bold hover:border-panel-border focus:border-panel-border" />
        <label className="text-xs text-ink-faint">Follows <input aria-label="Follows" list="line-stats" key={`s${line.drivenBy}`} defaultValue={line.drivenBy} onBlur={(e) => { const v = e.target.value.trim(); const known = stats.find((s) => s.name === v); if (v) edit((l) => ({ ...l, drivenBy: v, ...(known ? { max: known.max } : {}) })); }} className="w-32 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink" /></label>
        <datalist id="line-stats">{stats.map((s) => <option key={s.name} value={s.name} />)}</datalist>
        <label className="text-xs text-ink-faint">Highest level <input aria-label="Highest level" type="number" min={1} max={9999} placeholder="none" key={`m${line.max}`} defaultValue={line.max ?? ""} onBlur={(e) => { const n = Math.round(Number(e.target.value)); edit((l) => ({ ...l, max: n > 0 ? n : undefined })); }} className="w-20 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink" /></label>
        {asking === "line" ? (
          <span role="alertdialog" aria-label="Remove line" className="ml-auto flex items-center gap-2 text-xs">Remove this line? Its sprites stay in the Library. <button type="button" className={SMALL} onClick={() => { deleteLine(projectId, line.id); router.push(studioPath(projectId, "upgrades")); }}>Remove</button><button type="button" className={SMALL} onClick={() => setAsking(null)}>Cancel</button></span>
        ) : <button type="button" onClick={() => setAsking("line")} className={cn(SMALL, "ml-auto")}>Remove line</button>}
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <section className={CARD} aria-label="Tiers">
            <div className="mb-3 flex items-center gap-2"><h2 className="text-sm font-semibold">Tiers</h2><TreeOrList value={layout} onChange={setLayout} />
              <span className="ml-auto flex gap-1.5">
                <button type="button" disabled={!room(tier.id)} title={room(tier.id) ? undefined : `${line.drivenBy} has no levels left`} onClick={() => grow(tier.id)} className={cn(SMALL, "flex items-center gap-1")}><Plus size={12} /> Tier after {tierLabel(line, tier.id)}</button>
                {!first && <button type="button" onClick={() => grow(tier.parent!)} className={SMALL}>Split beside {tierLabel(line, tier.id)}</button>}
              </span>
            </div>
            {layout === "tree" ? <div className="overflow-x-auto pb-1"><TierTree view={view} waiting={waiting} line={line} active={tier.id} onPick={(t) => choose(t.id)} /></div> : (
              <ul>{line.tiers.map((t) => <li key={t.id}><button type="button" aria-pressed={t.id === tier.id} onClick={() => choose(t.id)} className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm", t.id === tier.id ? "bg-[#3a2a20] text-[#ffb38a]" : "hover:bg-panel-raised")}><StateDot state={tierState(view, waiting, line, t.id)} />{tierLabel(line, t.id)} {t.name}<span className="ml-auto text-xs text-ink-faint">{levelsLabel(line, t)}</span></button></li>)}</ul>
            )}
          </section>

          <section className={CARD} aria-label="Levels">
            <h2 className="mb-2 text-sm font-semibold">Levels of {line.drivenBy}</h2>
            <LevelsBar line={line} onChange={(next) => edit((l) => ({ ...l, tiers: next.tiers }))} />
            {problems.filter((p) => p.kind === "levels" || p.kind === "unreachable").map((p) => <p key={p.text} className={cn("mt-1 text-xs", p.error ? "text-red-300" : "text-[#ffd36b]")}>{p.text}</p>)}
          </section>

          <section className={CARD} aria-label="Animations per tier">
            <div className="mb-2 flex items-center"><h2 className="text-sm font-semibold">Animations per tier</h2><button type="button" onClick={() => setRow({ animation: "", state: "", slot: "" })} className={cn(SMALL, "ml-auto")}>Add an animation</button></div>
            <div className="overflow-x-auto">
              <table className="text-xs">
                <thead><tr><th />{line.tiers.map((t) => <th key={t.id} className="px-2 pb-1 font-normal text-ink-faint">{tierLabel(line, t.id)}</th>)}</tr></thead>
                <tbody>{line.rows.map((r) => (
                  <tr key={rowLabel(r)}><th className="pr-3 text-left font-normal">{rowLabel(r)}</th>
                    {line.tiers.map((t) => <td key={t.id} className="p-1 align-top"><Cell line={line} row={r} tier={t.id} view={view} onOpen={(slot) => router.push(studioPath(projectId, "sprite", slot))} onPick={() => choose(t.id)} /></td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {row && (
              <form className="mt-3 flex flex-wrap items-end gap-2 text-xs text-ink-faint" onSubmit={(e) => { e.preventDefault(); if (!row.animation.trim() || !row.slot) return; addRow(projectId, line.id, { animation: row.animation.trim(), ...(row.state.trim() ? { state: row.state.trim() } : {}) }, row.slot); setRow(null); }}>
                <label>Animation<input autoFocus aria-label="Animation" value={row.animation} onChange={(e) => setRow({ ...row, animation: e.target.value })} placeholder="attack" className={`${FIELD} mt-1`} /></label>
                <label>State (optional)<input aria-label="State" value={row.state} onChange={(e) => setRow({ ...row, state: e.target.value })} placeholder="cracked" className={`${FIELD} mt-1`} /></label>
                <label>Its {tierLabel(line, line.tiers[0].id)} sprite<select aria-label="Its first sprite" value={row.slot} onChange={(e) => setRow({ ...row, slot: e.target.value })} className={`${FIELD} mt-1`}><option value="">Choose…</option>{free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                <button type="submit" className={SMALL}>Add</button><button type="button" className={SMALL} onClick={() => setRow(null)}>Cancel</button>
              </form>
            )}
          </section>

          <section className={CARD} aria-label="Skins">
            <div className="mb-2 flex items-center"><h2 className="text-sm font-semibold">Skins</h2><button type="button" onClick={() => setSkinName("")} className={cn(SMALL, "ml-auto")}>Add a skin</button></div>
            {!line.skins.length && skinName === null && <p className="text-xs text-ink-dim">A skin is a look the player picks. It can cover some tiers and leave the rest as they are.</p>}
            {skinName !== null && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const clean = skinName.trim(); const id = clean.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"); if (!clean || line.skins.some((s) => s.id === id)) return; edit((l) => ({ ...l, skins: [...l.skins, { id, name: clean }] })); setSkinName(null); choose("t1", id); }}>
                <input autoFocus aria-label="Skin name" value={skinName} onChange={(e) => setSkinName(e.target.value)} placeholder="Frost" className={FIELD} /><button type="submit" className={SMALL}>Add</button><button type="button" className={SMALL} onClick={() => setSkinName(null)}>Cancel</button>
              </form>
            )}
            {line.skins.length > 0 && (
              <div className="overflow-x-auto"><table className="text-xs">
                <thead><tr><th />{line.tiers.map((t) => <th key={t.id} className="px-2 pb-1 font-normal text-ink-faint">{tierLabel(line, t.id)}</th>)}</tr></thead>
                <tbody>{line.skins.map((s) => (
                  <tr key={s.id}><th className="pr-3 text-left font-normal">{s.name}</th>
                    {line.tiers.map((t) => <td key={t.id} className="p-1 align-top"><button type="button" aria-label={`${s.name} at ${tierLabel(line, t.id)}`} aria-pressed={skin === s.id && tier.id === t.id} onClick={() => choose(t.id, s.id)} className={cn("rounded-lg border p-1", skin === s.id && tier.id === t.id ? "border-[#ffb38a]" : "border-panel-border hover:border-ink-faint")}><LookPicture view={view} line={line} want={{ ...line.rows[0], tier: t.id, skin: s.id }} size={48} /></button></td>)}
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <section className={cn(CARD, "space-y-2")} aria-label="This tier">
            <div className="flex items-center gap-2"><h2 className="text-sm font-semibold">{tierLabel(line, tier.id)}{skin ? ` · ${line.skins.find((s) => s.id === skin)?.name}` : ""}</h2>
              <input aria-label="Tier name" key={tier.id + tier.name} defaultValue={tier.name} onBlur={(e) => { const v = e.target.value.trim(); if (v) edit((l) => ({ ...l, tiers: l.tiers.map((t) => (t.id === tier.id ? { ...t, name: v } : t)) })); }} className="min-w-0 flex-1 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm" />
              {(skin || !first) && <button type="button" aria-label={skin ? "Remove this skin" : `Remove ${tierLabel(line, tier.id)}`} onClick={() => setAsking(skin ? "skin" : "tier")} className="text-ink-faint hover:text-ink"><Trash2 size={14} /></button>}
            </div>
            <label className="block text-xs text-ink-faint">Starts at level <input aria-label="Starts at level" type="number" disabled={first} min={limits.min} max={limits.max} key={`${tier.id}${tier.from}`} defaultValue={tier.from} onBlur={(e) => edit((l) => setStart(l, tier.id, Number(e.target.value)))} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="ml-1 w-20 rounded border border-panel-border bg-panel-sunken px-2 py-1 text-sm text-ink disabled:opacity-50" /></label>
            {asking === "tier" && <p role="alertdialog" aria-label="Remove tier" className="space-x-2 text-xs">Remove {tierAndBelow(line, tier.id).map((t) => tierLabel(line, t)).join(", ")}? {tierAndBelow(line, tier.id).length > 1 ? "Their" : "Its"} drawings are archived. <button type="button" className={SMALL} onClick={() => { const parent = tier.parent!; deleteTier(projectId, line.id, tier.id); choose(parent); }}>Remove</button><button type="button" className={SMALL} onClick={() => setAsking(null)}>Cancel</button></p>}
            {asking === "skin" && skin && <p role="alertdialog" aria-label="Remove skin" className="space-x-2 text-xs">Remove this skin at every tier? Its drawings are archived. <button type="button" className={SMALL} onClick={() => { deleteSkin(projectId, line.id, skin); choose(tier.id); }}>Remove</button><button type="button" className={SMALL} onClick={() => setAsking(null)}>Cancel</button></p>}
            {tierLooks.filter(has).map((l) => name(l.slot) && <p key={l.slot} className="text-xs"><Link href={slotSpec(view.project.slots.find((s) => s.id === l.slot)!).type === "code" ? studioPath(projectId, "library") : studioPath(projectId, "sprite", name(l.slot)!)} className="font-mono text-accent underline">{name(l.slot)}</Link></p>)}
            {here.map((p) => (
              <p key={p.text} className="text-xs text-[#ffd36b]">{p.text}. {p.kind === "stale" && <button type="button" onClick={() => keepLook(projectId, view, line, line.looks.find((l) => l.slot === p.slot)!)} className={SMALL}>Keep it as it is</button>}</p>
            ))}
          </section>
          {(skin || !first) && <section className={CARD} aria-label="Make this tier"><h2 className="mb-2 text-sm font-semibold">{tierLooks.some(has) ? "Make it again" : `Make ${tierLabel(line, tier.id)}`}</h2><MakeTier projectId={projectId} view={view} line={line} tier={tier.id} skin={skin} /></section>}
          <section className={cn(CARD, "space-y-1.5 text-xs")} aria-label="Upgrade rules">
            <h2 className="text-sm font-semibold">Upgrade rules</h2>
            {([["sameSize", "Warn when a tier changes size"], ["sameFrames", "Warn when a tier changes its number of frames"]] as const).map(([id, text]) => (
              <label key={id} className="flex items-center gap-2"><input type="checkbox" checked={rules[id]} onChange={(e) => { const p = getProject(projectId); if (p) saveProject({ ...p, upgradeRules: { ...rules, [id]: e.target.checked } }); }} className="accent-[#ffb38a]" />{text}</label>
            ))}
            <p className="whitespace-pre-line text-ink-dim">{loadGuide(projectId).sections.upgrades?.text || "No written rules yet."}</p>
            <Link href={studioPath(projectId)} className="text-accent underline">Edit them in the Game Guide</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Cell({ line, row, tier, view, onOpen, onPick }: { line: UpgradeLine; row: UpgradeRow; tier: string; view: Parameters<typeof LookPicture>[0]["view"]; onOpen: (slot: string) => void; onPick: () => void }) {
  const look = findLook(line, { ...row, tier });
  const slot = look && hasLook(view)(look) ? view.project.slots.find((s) => s.id === look.slot) : undefined;
  const drawn = slot && slotSpec(slot).type !== "code";
  return <button type="button" aria-label={`${rowLabel(row)} at ${tierLabel(line, tier)}${drawn ? ": open in the editor" : ""}`} onClick={() => (drawn ? onOpen(slot.name) : onPick())} className="rounded-lg border border-panel-border p-1 hover:border-ink-faint"><LookPicture view={view} line={line} want={{ ...row, tier }} size={48} /></button>;
}
