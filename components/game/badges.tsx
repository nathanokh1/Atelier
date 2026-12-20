"use client";

import { SLOT_STATUS_LABEL, SPRITE_TYPE_LABEL, SlotStatus, SpriteType } from "@/core/game";
import { cn } from "@/components/ui/cn";

const TYPE_STYLE: Record<SpriteType, string> = {
  fixed: "bg-slate-500/20 text-slate-200",
  frames: "bg-sky-500/20 text-sky-200",
  nineSlice: "bg-violet-500/20 text-violet-200",
  states: "bg-amber-500/20 text-amber-200",
  parts: "bg-emerald-500/20 text-emerald-200",
  code: "bg-zinc-600/30 text-zinc-300",
};

export function TypeBadge({ type, className }: { type: SpriteType; className?: string }) {
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", TYPE_STYLE[type], className)}>{SPRITE_TYPE_LABEL[type]}</span>;
}

const STATUS_STYLE: Record<SlotStatus, string> = {
  "in-game-code": "bg-zinc-600/30 text-zinc-300",
  planned: "bg-panel-raised text-ink-faint",
  "in-progress": "bg-panel-raised text-ink-dim",
  ready: "bg-[#3a2a20] text-[#ffb38a]",
  exported: "bg-emerald-500/15 text-[#6fd39a]",
  changed: "bg-yellow-500/15 text-[#ffd36b]",
};

export function StatusChip({ status }: { status: SlotStatus }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", STATUS_STYLE[status])}>{SLOT_STATUS_LABEL[status]}</span>;
}
