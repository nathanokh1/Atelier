// Timeline helpers (NOK-192): play order for a Tag, and what each cel looks
// like in the Layers x Frames grid. No DOM, no React.

import type { Cel, Frame, FrameTag } from "../layer-graph";

/** The frames a Tag covers, first to last in frame order. */
export function tagFrames(frames: readonly Frame[], tag: FrameTag): string[] {
  const a = frames.findIndex((f) => f.id === tag.fromFrameId);
  const b = frames.findIndex((f) => f.id === tag.toFrameId);
  if (a === -1 || b === -1) return [];
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return frames.slice(lo, hi + 1).map((f) => f.id);
}

/**
 * Frame ids in the order one loop plays them. With no tag, every frame plays
 * forward. Ping-pong goes out and back without repeating the end frames, so
 * looping it never shows a frame twice in a row (1 2 3 4 3 2, then 1 again).
 */
export function playOrder(frames: readonly Frame[], tag: FrameTag | null): string[] {
  const ids = tag ? tagFrames(frames, tag) : frames.map((f) => f.id);
  if (!tag || tag.direction === "forward") return ids;
  if (tag.direction === "reverse") return [...ids].reverse();
  if (ids.length <= 2) return ids;
  return [...ids, ...ids.slice(1, -1).reverse()];
}

export type CelMark = "filled" | "empty" | "linked";

/** Filled dot = cel with pixels, ring = empty cel, bar = linked cel. */
export function celMark(cel: Cel | undefined): CelMark {
  if (!cel) return "empty";
  if (cel.linkedTo) return "linked";
  return cel.source ? "filled" : "empty";
}

/** The frames before and after `frameId` for onion skin (no wrap-around). */
export function onionNeighbors(frames: readonly Frame[], frameId: string): { prev: string | null; next: string | null } {
  const i = frames.findIndex((f) => f.id === frameId);
  if (i === -1) return { prev: null, next: null };
  return { prev: frames[i - 1]?.id ?? null, next: frames[i + 1]?.id ?? null };
}
