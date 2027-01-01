// What Atelier asks a model for, and how it reads the answer. Shared by the
// draft route and its tests.
//
// Framework-agnostic: no React, DOM or Next.js imports.

import { MAX_DRAW_FRAMES, MAX_DRAW_PIXELS, MAX_DRAW_SIDE, type IndexedFrames } from "./redraw";

export interface DrawOrder {
  prompt: string;
  width: number;
  height: number;
  frames: number;
  /** redraw: a new version. append: the frames that come after the ones in `start`. */
  mode: "redraw" | "append";
  /** The sprite as it is now. */
  start?: IndexedFrames;
  /** The game's own guide, sent with every drawing. */
  guide?: string;
}

export interface Drawing extends IndexedFrames {
  /** Rows the model got slightly the wrong length, now padded or trimmed. */
  repaired: number;
}

const whole = (value: unknown, fallback: number, max: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(max, n) : fallback;
};

function readStart(value: unknown): IndexedFrames | undefined {
  const raw = value as Partial<IndexedFrames> | undefined;
  if (!Array.isArray(raw?.palette) || !Array.isArray(raw.frames) || !raw.frames.length) return undefined;
  const palette = raw.palette.slice(0, 16);
  if (!palette.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))) return undefined;
  const rows = raw.frames.flat();
  if (!rows.length || !rows.every((r) => typeof r === "string" && r.length <= MAX_DRAW_SIDE && /^[0-9a-f.]+$/i.test(r))) return undefined;
  return rows.reduce((n, r) => n + r.length, 0) <= MAX_DRAW_PIXELS ? { palette, frames: raw.frames } : undefined;
}

/** A request body made safe to use. */
export function readOrder(body: { prompt?: unknown; width?: unknown; height?: unknown; frames?: unknown; mode?: unknown; start?: unknown; guide?: unknown }): DrawOrder | { error: string } {
  const width = whole(body.width, 16, MAX_DRAW_SIDE);
  const height = whole(body.height, 16, MAX_DRAW_SIDE);
  const frames = whole(body.frames, 1, MAX_DRAW_FRAMES);
  if (width * height * frames > MAX_DRAW_PIXELS) return { error: "That's too many pixels for one draw. Ask for fewer frames." };
  const start = readStart(body.start);
  const guide = typeof body.guide === "string" ? body.guide.trim().slice(0, 2400) : "";
  return {
    prompt: String(body.prompt || "").slice(0, 4000) || "A small game sprite.",
    width,
    height,
    frames,
    mode: body.mode === "append" && start ? "append" : "redraw",
    ...(start ? { start } : {}),
    ...(guide ? { guide } : {}),
  };
}

/** One picture from words alone uses "rows"; everything else uses "frames". */
const single = (o: DrawOrder) => o.frames === 1 && !o.start;

export function drawSystem(o: DrawOrder): string {
  const lines = [
    "You draw pixel art as data, not as an image.",
    single(o)
      ? `Return only JSON: {"palette":["#rrggbb"],"rows":["..."]}. rows must contain exactly ${o.height} strings.`
      : `Return only JSON: {"palette":["#rrggbb"],"frames":[["..."]]}. frames must contain exactly ${o.frames} ${o.frames === 1 ? "frame" : "frames"}, and each frame exactly ${o.height} strings.`,
    `Each string must contain exactly ${o.width} characters.`,
    'Each character is a hex digit 0-9 or a-f indexing the palette, or "." for a see-through pixel.',
    "Use at most 16 colors. No markdown.",
  ];
  if (o.frames > 1) lines.push("The frames play in order and loop: keep the character, outline, light and colors the same in every frame, and move only what should move.");
  if (o.start && o.mode === "append") lines.push("The sprite's last frames are given as data. Draw only the new frames that come after them, in the same style, size and place, using the same palette in the same order.");
  else if (o.start) lines.push("The sprite as it is now is given as data. Draw a new version of it: change what the request asks for and keep the rest, including its style and where it sits.");
  const how = lines.join(" ");
  return o.guide ? `${how}\n\nThis game's guide. Follow it, unless the request says otherwise:\n${o.guide}` : how;
}

export function drawMessage(o: DrawOrder): string {
  if (!o.start) return o.prompt;
  const { palette, frames } = o.start;
  return `${o.prompt}\n\nThe sprite now, ${frames[0][0].length}×${frames[0].length}, ${frames.length} ${frames.length === 1 ? "frame" : "frames"}:\n${JSON.stringify({ palette, frames })}`;
}

/** Models drop or add the odd pixel. A little is fixed here; more than that isn't the picture asked for. */
const slack = (n: number) => Math.max(1, Math.floor(n / 8));

export function readDrawing(text: string, o: DrawOrder): Drawing | { error: string } {
  const from = text.indexOf("{"), to = text.lastIndexOf("}");
  if (from < 0 || to <= from) return { error: "The model did not return a pixel grid." };
  let raw: { palette?: unknown; rows?: unknown; frames?: unknown };
  try {
    raw = JSON.parse(text.slice(from, to + 1));
  } catch {
    return { error: "The pixel grid could not be read." };
  }
  const palette = Array.isArray(raw.palette) ? raw.palette.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) : [];
  const given = (Array.isArray(raw.frames) ? raw.frames : [raw.rows]) as unknown[];
  if (!palette.length || palette.length !== (raw.palette as unknown[]).length || !given.every((f) => Array.isArray(f) && f.every((r) => typeof r === "string"))) return { error: "The pixel grid could not be read." };
  if (given.length < o.frames) return { error: `The model drew ${given.length} of ${o.frames} frames.` };
  let repaired = 0;
  const frames: string[][] = [];
  for (const rows of (given as string[][]).slice(0, o.frames)) {
    if (Math.abs(rows.length - o.height) > slack(o.height) || rows.some((r) => Math.abs(r.length - o.width) > slack(o.width))) return { error: "The pixel grid was the wrong size." };
    frames.push(Array.from({ length: o.height }, (_, y) => {
      const row = rows[y] ?? "";
      if (row.length !== o.width) repaired++;
      return row.slice(0, o.width).padEnd(o.width, ".");
    }));
  }
  return { palette, frames, repaired };
}

/** Rough tokens for a draw, to show a cost before it starts. `thinks`: the model reasons first, which is billed too. */
export function guessTokens(o: Pick<DrawOrder, "prompt" | "width" | "height" | "frames" | "start" | "guide">, thinks: boolean): { input: number; output: number } {
  const before = o.start ? o.start.frames.flat().reduce((n, r) => n + r.length, 0) : 0;
  return { input: Math.ceil(350 + (o.prompt.length + (o.guide?.length ?? 0)) / 4 + before / 2), output: Math.ceil(120 + (o.width * o.height * o.frames) / 2 + (thinks ? 4000 : 0)) };
}
