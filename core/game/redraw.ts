// Redrawing a sprite with AI: what it is in words, what size and how many
// frames to ask for, and its pixels in the format the model reads and writes.
//
// Framework-agnostic: no React, DOM or Next.js imports.

import type { PixelImage } from "../file-io/pixel-ops";
import { slotSpec, type GameSlot, type HandshakeSprite } from "./types";

/** The model draws at most this many pixels a side, and this many in one answer. */
export const MAX_DRAW_SIDE = 96;
export const MAX_DRAW_PIXELS = 8192;
export const MAX_DRAW_FRAMES = 32;

/** One picture per frame, with how long each shows. */
export interface SlotFrames {
  images: PixelImage[];
  durations: number[];
}

/** Pixels in palette numbers: rows of hex digits, "." see-through. At most 16 colors. */
export interface IndexedFrames {
  palette: string[];
  frames: string[][];
}

/** A named run of frames, such as "walk". The first frame is 1. */
export interface PendingTag {
  name: string;
  from: number;
  to: number;
}

export interface PendingFrames {
  /** replace: these are all its frames now. append: they go after the last one. picture: one picture on the current frame. */
  mode: "replace" | "append" | "picture";
  width: number;
  height: number;
  palette: string[];
  frames: number[][][];
  /** How long each shows. Missing keeps the sprite's own timing. */
  durations?: number[];
  /** Turn a one-picture sprite into an animated one. */
  animate?: boolean;
  /** Names for runs of these frames. Only used by replace. */
  tags?: PendingTag[];
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const rgb = (color: string) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) || 0);

/** Colors in use, most used first. */
export function colorsOf(images: PixelImage[]): string[] {
  const counts = new Map<string, number>();
  for (const { data } of images) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const key = hex(data[i], data[i + 1], data[i + 2]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([color]) => color);
}

/** Past 16 colors, the rarer ones become the nearest common one. */
export function indexFrames(images: PixelImage[]): IndexedFrames {
  const palette = colorsOf(images).slice(0, 16);
  const known = new Map(palette.map((c, i) => [c, i]));
  const numbers = palette.map(rgb);
  const find = (color: string) => {
    const hit = known.get(color);
    if (hit !== undefined) return hit;
    const [r, g, b] = rgb(color);
    let best = 0, near = Infinity;
    numbers.forEach(([pr, pg, pb], i) => {
      const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
      if (d < near) { near = d; best = i; }
    });
    known.set(color, best);
    return best;
  };
  const frames = images.map(({ width, height, data }) =>
    Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => {
        const i = (y * width + x) * 4;
        return data[i + 3] < 128 ? "." : find(hex(data[i], data[i + 1], data[i + 2])).toString(16);
      }).join("")));
  return { palette, frames };
}

/** Palette numbers (-1 see-through) to pixels. */
export function gridImage(grid: number[][], palette: string[], width = grid[0]?.length ?? 0, height = grid.length): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = grid[y]?.[x] ?? -1;
      if (n < 0) continue;
      const color = palette[n] ?? "#000000";
      data.set([...rgb(color), color.length >= 9 ? Number.parseInt(color.slice(7, 9), 16) : 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** What a sprite's frames become once the kept drawings are put on it. */
export function withPending(base: SlotFrames | null, slot: Pick<GameSlot, "grid" | "palette" | "pendingGrid" | "pendingFrames">, projectPalette: string[] = []): SlotFrames | null {
  let images = [...(base?.images ?? [])];
  let durations = [...(base?.durations ?? [])];
  const picture = (image: PixelImage) => { images[0] = image; durations[0] ??= 100; };
  if (slot.grid?.length && (slot.pendingGrid || !images.length)) picture(gridImage(slot.grid, slot.palette?.length ? slot.palette : projectPalette));
  for (const step of slot.pendingFrames ?? []) {
    const drawn = step.frames.map((g) => gridImage(g, step.palette, step.width, step.height));
    if (step.mode === "picture") picture(drawn[0]);
    else if (step.mode === "append") {
      const last = durations[durations.length - 1] ?? 100;
      images = [...images, ...drawn];
      durations = [...durations, ...drawn.map((_, i) => step.durations?.[i] ?? last)];
    } else {
      const last = durations[durations.length - 1] ?? 100;
      durations = drawn.map((_, i) => step.durations?.[i] ?? durations[i] ?? last);
      images = drawn;
    }
  }
  return images.length ? { images, durations } : null;
}

/** The last "32x32" or "32 by 32" written in the text. */
export function sizeInPrompt(text: string): { width: number; height: number } | null {
  const all = [...text.matchAll(/(?<![\w#.])(\d{1,4})\s*(?:x|×|by)\s*(\d{1,4})(?![\w.])/gi)];
  const last = all[all.length - 1];
  if (!last) return null;
  const width = Number(last[1]), height = Number(last[2]);
  return width >= 4 && height >= 4 ? { width, height } : null;
}

export interface RedrawPlan {
  width: number;
  height: number;
  frames: number;
  /** Why it can't be drawn. */
  problem?: string;
  /** Something to know before drawing. */
  note?: string;
}

type SlotLike = Pick<GameSlot, "name" | "width" | "height" | "spec">;

/** Why AI can't redraw this sprite as one picture, whatever is asked. */
export function cannotRedraw(slot: SlotLike): string | undefined {
  const { type } = slotSpec(slot);
  if (type === "code") return "The game's code draws this one.";
  if (type === "parts") return "It's built from separate parts. Open it and draft each part.";
  if (slot.width < 1 || slot.height < 1) return "It has no size yet.";
  return undefined;
}

/**
 * The size and number of frames to ask for. A redraw keeps the sprite's size
 * unless the words name another; a size or frame count the game fixed stays.
 */
export function planRedraw({ slot, text, frames, now, gameName, append = false }: {
  slot: SlotLike;
  /** The newest words last: the last size written wins. */
  text: string;
  /** Frames to draw. */
  frames: number;
  /** Frames it has. */
  now: number;
  /** Set when a connected game declares this sprite. */
  gameName?: string;
  append?: boolean;
}): RedrawPlan {
  const { type } = slotSpec(slot);
  const fixedCount = type === "states" || type === "nineSlice";
  const plan: RedrawPlan = {
    width: slot.width,
    height: slot.height,
    frames: Math.max(1, Math.round(type === "states" ? slot.spec?.states?.length || now || 1 : fixedCount ? 1 : frames) || 1),
  };
  const blocked = cannotRedraw(slot) ?? (append && fixedCount ? "Only Fixed and Animated sprites can have more frames." : undefined);
  if (blocked) return { ...plan, problem: blocked };
  const wanted = append ? null : sizeInPrompt(text);
  if (wanted && (wanted.width !== slot.width || wanted.height !== slot.height)) {
    if (gameName) plan.note = `${gameName} expects ${slot.width}×${slot.height}, so it stays that size.`;
    else if (fixedCount) plan.note = `It stays ${slot.width}×${slot.height}, because its ${type === "states" ? "states" : "end caps"} are set for that size.`;
    else {
      plan.width = wanted.width;
      plan.height = wanted.height;
      plan.note = `Changes size from ${slot.width}×${slot.height} to ${wanted.width}×${wanted.height}.`;
    }
  }
  if (!plan.note && gameName && type === "fixed" && (append || plan.frames > 1)) plan.note = `${gameName} shows one picture for this sprite, so extra frames stay in Atelier.`;
  if (plan.width > MAX_DRAW_SIDE || plan.height > MAX_DRAW_SIDE) plan.problem = `AI draws up to ${MAX_DRAW_SIDE}×${MAX_DRAW_SIDE}. This is ${plan.width}×${plan.height}.`;
  else {
    const most = Math.min(MAX_DRAW_FRAMES, Math.floor(MAX_DRAW_PIXELS / (plan.width * plan.height)));
    if (most < 1) plan.problem = `${plan.width}×${plan.height} is too many pixels for one draw. Try 96×80 or smaller.`;
    else if (plan.frames > most) plan.problem = `At ${plan.width}×${plan.height}, AI draws up to ${most} ${most === 1 ? "frame" : "frames"} at a time. This is ${plan.frames}.`;
  }
  return plan;
}

const KIND = { fixed: "", frames: "animated ", nineSlice: "stretchable ", states: "", parts: "", code: "" } as const;

/** The sprite in words, from its own pixels and what the game says about it. No AI involved. */
export function describeSprite(slot: Pick<GameSlot, "name" | "category" | "width" | "height" | "spec">, art: SlotFrames | null, coded?: Pick<HandshakeSprite, "motion">): string {
  const spec = slotSpec(slot);
  const kind = `${KIND[spec.type]}${slot.category.toLowerCase()} sprite`;
  const out = [`${slot.name.replace(/[._-]+/g, " ")}: ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}.`];
  if (spec.type === "states" && spec.states?.length) out.push(`One picture per state: ${spec.states.join(", ")}.`);
  if (spec.type === "nineSlice") out.push("The two ends keep their shape and the middle stretches.");
  if (art && art.images.length > 1 && spec.type !== "states") {
    const same = art.durations.every((d) => d === art.durations[0]);
    out.push(`${art.images.length} frames that loop${same ? `, ${art.durations[0]} ms each` : ""}.`);
  }
  const motion = spec.motion ?? coded?.motion;
  if (motion === "roll" || motion === "spin") out.push(`The game makes it ${motion}.`);
  if (art) {
    const colors = colorsOf(art.images);
    if (colors.length) out.push(`Main colors: ${colors.slice(0, 6).join(", ")}.`);
    const clear = art.images[0].data.some((v, i) => i % 4 === 3 && v < 128);
    out.push(clear ? "See-through background." : "Fills the whole canvas.");
  }
  return out.join(" ");
}
