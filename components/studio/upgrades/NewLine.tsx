"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { UpgradeLine } from "@/core/game";
import { createStudioSprite } from "@/state/studio";
import { createLine, lineOf, type UpgradeView } from "@/state/upgrades";
import { FIELD, PRIMARY } from "../RedrawForm";

const NEW = "__new";

/** Pick a sprite and the stat that upgrades it. */
export function NewLine({ projectId, view, slotId = "", group = "", onClose, onMade }: { projectId: string; view: UpgradeView; slotId?: string; group?: string; onClose: () => void; onMade: (line: UpgradeLine) => void }) {
  const [slot, setSlot] = useState(slotId);
  const [sprite, setSprite] = useState("");
  const [size, setSize] = useState("16");
  const [name, setName] = useState("");
  const [kin, setKin] = useState(group);
  const [stat, setStat] = useState("");
  const [max, setMax] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stats = view.handshake?.stats ?? [];
  const free = view.project.slots.filter((s) => !s.archived && s.width > 0 && s.height > 0 && !lineOf(view.project, s.id));
  const groups = [...new Set((view.project.upgrades ?? []).flatMap((l) => l.group ?? []))];
  const picked = free.find((s) => s.id === slot);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const pickStat = (value: string) => {
    setStat(value);
    const known = stats.find((s) => s.name === value);
    if (known) setMax(known.max ? String(known.max) : "");
  };
  const make = async () => {
    setBusy(true);
    setError("");
    const side = Math.max(1, Math.min(512, Math.round(Number(size)) || 16));
    const id = slot === NEW ? createStudioSprite({ name: sprite, width: side, height: side, category: "Effect", projectId }).slot.id : slot;
    const line = await createLine(projectId, { slotId: id, name: name.trim() || sprite.trim() || picked?.name || "", group: kin, drivenBy: stat, max: Math.max(0, Math.round(Number(max)) || 0) || undefined });
    if (line) return onMade(line);
    setBusy(false);
    setError("That sprite already has upgrades.");
  };
  const ready = (slot === NEW ? sprite.trim() : picked) && stat.trim();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <form role="dialog" aria-label="New upgrade line" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void make(); }} className="max-h-[92dvh] w-full max-w-md space-y-3 overflow-auto rounded-2xl border border-panel-border bg-panel p-5 text-sm">
        <div className="flex items-center"><h2 className="font-bold">New upgrade line</h2><button type="button" aria-label="Close" onClick={onClose} className="ml-auto text-ink-faint hover:text-ink"><X size={16} /></button></div>
        <label className="block text-xs text-ink-faint">What gets better
          <select autoFocus aria-label="What gets better" value={slot} onChange={(e) => setSlot(e.target.value)} className={`${FIELD} mt-1`}>
            <option value="">Choose a sprite…</option>
            {free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value={NEW}>A new sprite…</option>
          </select>
        </label>
        {slot === NEW && (
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <label className="block text-xs text-ink-faint">New sprite&apos;s name<input value={sprite} onChange={(e) => setSprite(e.target.value)} placeholder="fire.trail" className={`${FIELD} mt-1`} /></label>
            <label className="block text-xs text-ink-faint">Pixels a side<input type="number" min={1} max={512} value={size} onChange={(e) => setSize(e.target.value)} className={`${FIELD} mt-1`} /></label>
          </div>
        )}
        <label className="block text-xs text-ink-faint">Which stat upgrades it
          <input list="upgrade-stats" value={stat} onChange={(e) => pickStat(e.target.value)} placeholder="Duration" className={`${FIELD} mt-1`} />
          <datalist id="upgrade-stats">{stats.map((s) => <option key={s.name} value={s.name} />)}</datalist>
        </label>
        <label className="block text-xs text-ink-faint">Highest level of that stat (leave empty if it never ends)
          <input type="number" min={1} max={9999} value={max} onChange={(e) => setMax(e.target.value)} className={`${FIELD} mt-1`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-ink-faint">Line name<input value={name} onChange={(e) => setName(e.target.value)} placeholder={sprite || picked?.name || "Flame trail"} className={`${FIELD} mt-1`} /></label>
          <label className="block text-xs text-ink-faint">Group (optional)<input list="upgrade-groups" value={kin} onChange={(e) => setKin(e.target.value)} placeholder="Fire" className={`${FIELD} mt-1`} /></label>
          <datalist id="upgrade-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </div>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
        <button type="submit" disabled={!ready || busy} className={PRIMARY}>{busy ? "Making…" : "Make upgradable"}</button>
      </form>
    </div>
  );
}
