"use client";

import { useRef, useState } from "react";
import { levelTable, setStart, startLimits, tierLabel, type UpgradeLine } from "@/core/game";

const COLORS = ["#6b7280", "#d97742", "#e0a63a", "#c2558a", "#7a6ae0", "#3f9fb8", "#5fa868"];

type Held = { tiers: string[]; line: UpgradeLine; end: number } | null;

/** Levels along a bar, colored by the tier they show. Drag an edge to move where a tier starts. */
export function LevelsBar({ line, onChange }: { line: UpgradeLine; onChange: (line: UpgradeLine) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [held, showHeld] = useState<Held>(null);
  // Also kept outside the page's state: a quick drag lets go before the last move has been drawn.
  const drag = useRef<Held>(null);
  const setHeld = (next: Held) => { drag.current = next; showHeld(next); };
  const now = held?.line ?? line;
  const last = Math.max(...now.tiers.map((t) => t.from));
  // The scale stays still while an edge is dragged.
  const end = held?.end ?? (line.max !== undefined ? line.max + 1 : Math.max(10, Math.ceil((last * 1.25) / 5) * 5));
  const table = levelTable(now);
  const move = (tiers: string[], from: number, of: UpgradeLine) => tiers.reduce((l, id) => setStart(l, id, from), of);
  const startsAt = (from: number) => now.tiers.filter((t) => t.from === from && t.parent !== null).map((t) => t.id);
  return (
    <div>
      <div ref={bar} role="group" aria-label={`Levels of ${line.drivenBy}`} className="relative flex h-10 select-none overflow-hidden rounded-lg border border-panel-border">
        {table.map((step, i) => {
          const to = Math.min(end, step.to === null ? end : step.to + 1);
          if (step.from >= end) return null;
          return <div key={i} className="flex items-center justify-center overflow-hidden whitespace-nowrap text-xs font-semibold text-white" style={{ width: `${((to - step.from) / end) * 100}%`, background: COLORS[i % COLORS.length] }}>{step.tiers.map((t) => tierLabel(now, t)).join(" or ")}</div>;
        })}
        {table.slice(1).filter((s) => s.from < end).map((step, i) => {
          const tiers = startsAt(step.from);
          const { min, max } = startLimits(now, tiers[0]);
          const names = tiers.map((t) => tierLabel(now, t)).join(" and ");
          return (
            <div
              key={i} role="slider" tabIndex={0} aria-label={`${names} starts at level`} aria-valuemin={min} aria-valuemax={max} aria-valuenow={step.from} title={`${names} starts at level ${step.from}`}
              className="absolute top-0 h-full w-3 -translate-x-1/2 cursor-ew-resize touch-none border-x border-white/70 bg-black/30 focus:outline focus:outline-2 focus:outline-white" style={{ left: `${(step.from / end) * 100}%` }}
              onKeyDown={(e) => { const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (by) { e.preventDefault(); onChange(move(tiers, step.from + by, line)); } }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld({ tiers, line, end }); }}
              onPointerMove={(e) => { const held = drag.current; if (!held || !bar.current) return; const box = bar.current.getBoundingClientRect(); setHeld({ ...held, line: move(held.tiers, ((e.clientX - box.left) / box.width) * held.end, line) }); }}
              onPointerUp={() => { if (drag.current) onChange(drag.current.line); setHeld(null); }}
              onPointerCancel={() => setHeld(null)}
            />
          );
        })}
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-ink-faint">{table.filter((s) => s.from < end).map((s) => <span key={s.from} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: `${(s.from / end) * 100}%` }}>{s.from}</span>)}</div>
    </div>
  );
}
