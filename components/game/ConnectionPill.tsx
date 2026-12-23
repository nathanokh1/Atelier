"use client";

import { isWatching, useGame } from "@/state/game-store";

export function ConnectionPill() {
  const project = useGame((s) => s.project);
  const handshake = useGame((s) => s.handshake);
  const heartbeatAt = useGame((s) => s.heartbeatAt);
  if (!project) return null;
  if (!handshake) return <span className="rounded-full bg-zinc-600/30 px-2 py-0.5 text-[10px] text-zinc-300">Not connected</span>;
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-[#6fd39a]">
      Connected
      {isWatching(heartbeatAt) && <span className="flex items-center gap-1 text-[#ffd36b]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ffd36b]" />Simulator watching</span>}
    </span>
  );
}
