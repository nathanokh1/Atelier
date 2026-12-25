"use client";

import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";
import { childrenOf, findLook, levelsLabel, lineProblems, resolveLook, slotSpec, tierLabel, type LookKey, type UpgradeLine, type UpgradeProblem, type UpgradeTier } from "@/core/game";
import { onProjectsChange } from "@/state/projects";
import { loadInbox, onInboxChange } from "@/state/review-inbox";
import { hasLook, readUpgrades, type UpgradeView } from "@/state/upgrades";
import { PlayingSprite } from "../Frames";

/** The project's lines and their art, read again when a sprite, a line or Review changes. */
export function useUpgradeView(projectId: string): { view: UpgradeView | null; waiting: Set<string> } {
  const [view, setView] = useState<UpgradeView | null>(null);
  const [waiting, setWaiting] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true, turn = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      const mine = ++turn;
      setWaiting(new Set(loadInbox().filter((i) => i.projectId === projectId).flatMap((i) => i.slotId ?? [])));
      void readUpgrades(projectId).then((v) => { if (live && mine === turn) setView(v); });
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(read, 30); };
    read();
    const offs = [onProjectsChange(soon), onInboxChange(soon)];
    return () => { live = false; clearTimeout(timer); offs.forEach((off) => off()); };
  }, [projectId]);
  return { view, waiting };
}

export const problemsOf = (view: UpgradeView, line: UpgradeLine): UpgradeProblem[] => lineProblems(line, view.facts, view.project.upgradeRules);

export type TierState = "done" | "part" | "review" | "stale" | "empty";
export const STATE_LABEL: Record<TierState, string> = { done: "Done", part: "Part drawn", review: "Waiting on Review", stale: "May be out of date", empty: "Empty" };
const STATE_DOT: Record<TierState, string> = { done: "bg-[#6fd39a]", part: "bg-sky-300", review: "bg-[#ffb38a]", stale: "bg-[#ffd36b]", empty: "border border-ink-faint" };

export function tierState(view: UpgradeView, waiting: Set<string>, line: UpgradeLine, tier: string, skin?: string): TierState {
  const looks = line.rows.map((row) => findLook(line, { ...row, tier, skin }));
  if (looks.some((l) => l && waiting.has(l.slot))) return "review";
  const drawn = looks.filter((l) => l && hasLook(view)(l)).length;
  if (!drawn) return "empty";
  if (problemsOf(view, line).some((p) => p.kind === "stale" && looks.some((l) => l?.slot === p.slot))) return "stale";
  return drawn === line.rows.length ? "done" : "part";
}

export function StateDot({ state }: { state: TierState }) {
  return <span role="img" aria-label={STATE_LABEL[state]} title={STATE_LABEL[state]} className={cn("inline-block h-2 w-2 shrink-0 rounded-full", STATE_DOT[state])} />;
}

/** What the game shows for a look, playing, and where it comes from when that is somewhere else. */
export function LookPicture({ view, line, want, size = 72 }: { view: UpgradeView; line: UpgradeLine; want: LookKey; size?: number }) {
  const look = resolveLook(line, want, hasLook(view));
  const art = look && view.arts.get(look.slot);
  const slot = look && view.project.slots.find((s) => s.id === look.slot);
  const own = look && look.tier === want.tier && (look.skin ?? "") === (want.skin ?? "");
  const from = look && !own ? `Shows ${tierLabel(line, look.tier)}${want.skin && !look.skin ? ", default skin" : ""}` : "";
  return (
    <span className="flex flex-col items-center gap-1">
      <span className={cn("block", !own && "opacity-50")}>
        {art ? <PlayingSprite art={art} label={`${line.name} ${tierLabel(line, want.tier)}${want.skin ? ` ${want.skin}` : ""}`} maxW={size} maxH={size} /> : (
          <span className="flex items-center justify-center rounded-lg bg-panel-sunken p-2 text-center text-[10px] text-ink-faint" style={{ width: size + 24, height: size * 0.7 }}>{slot && slotSpec(slot).type === "code" ? "Drawn by the game's code" : "Nothing drawn"}</span>
        )}
      </span>
      {from && <span className="text-[10px] text-ink-faint">{from}</span>}
    </span>
  );
}

/** A line's tiers from left to right, splitting where the player picks. */
export function TierTree({ view, waiting, line, active, onPick, tier = line.tiers[0] }: { view: UpgradeView; waiting: Set<string>; line: UpgradeLine; active?: string | null; onPick: (tier: UpgradeTier) => void; tier?: UpgradeTier }) {
  const next = childrenOf(line, tier.id);
  return (
    <div className="flex items-center">
      <button type="button" aria-label={`${line.name} ${tierLabel(line, tier.id)} ${tier.name}`} aria-pressed={active === tier.id} onClick={() => onPick(tier)} className={cn("w-36 shrink-0 rounded-xl border bg-panel p-2 text-left", active === tier.id ? "border-[#ffb38a]" : "border-panel-border hover:border-ink-faint")}>
        <LookPicture view={view} line={line} want={{ ...line.rows[0], tier: tier.id }} size={64} />
        <span className="mt-1.5 flex items-center gap-1.5 text-xs"><StateDot state={tierState(view, waiting, line, tier.id)} /><span className="font-semibold">{tierLabel(line, tier.id)}</span><span className="truncate" title={tier.name}>{tier.name}</span></span>
        <span className="text-[11px] text-ink-faint">{levelsLabel(line, tier)}</span>
      </button>
      {next.length > 0 && (
        <>
          <span className="w-5 shrink-0 border-t border-ink-faint" aria-hidden />
          <div className={cn("flex flex-col gap-2", next.length > 1 && "border-l border-ink-faint pl-3")}>
            {next.length > 1 && <span className="text-[10px] text-ink-faint">Player picks one</span>}
            {next.map((t) => <TierTree key={t.id} view={view} waiting={waiting} line={line} active={active} onPick={onPick} tier={t} />)}
          </div>
        </>
      )}
    </div>
  );
}

/** Tree or list, remembered in this browser. */
export function useTreeOrList(): ["tree" | "list", (v: "tree" | "list") => void] {
  const KEY = "atelier-upgrades-layout";
  const [value, setValue] = useState<"tree" | "list">("tree");
  useEffect(() => { if (localStorage.getItem(KEY) === "list") setValue("list"); }, []);
  return [value, (v) => { localStorage.setItem(KEY, v); setValue(v); }];
}

export function TreeOrList({ value, onChange }: { value: "tree" | "list"; onChange: (v: "tree" | "list") => void }) {
  return (
    <div role="group" aria-label="Show as" className="flex overflow-hidden rounded-md border border-panel-border text-xs">
      {(["tree", "list"] as const).map((v) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn("px-3 py-1", value === v ? "bg-[#3a2a20] text-[#ffb38a]" : "text-ink-dim hover:text-ink")}>{v === "tree" ? "Tree" : "List"}</button>)}
    </div>
  );
}

export const SMALL = "rounded border border-panel-border px-2 py-1 text-xs text-ink-dim hover:text-ink disabled:opacity-40";
