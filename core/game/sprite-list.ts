// A list of sprites to make: the Plan page's rows, wherever they came from
// (a description, notes, another AI, a spreadsheet, a starter set, the game).
//
// Framework-agnostic: no React, DOM or storage here.

import { readJson } from "./guide";
import { MAX_DRAW_PIXELS, MAX_DRAW_SIDE } from "./redraw";
import type { GameSlot, SlotSequence } from "./types";

export const PLAN_CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"] as const;
export const MAX_ROWS = 60;

export interface PlanRow {
  include: boolean;
  name: string;
  category: string;
  width: number;
  height: number;
  /** 1 for a still picture. */
  frames: number;
  prompt: string;
  /** Set when the Library already has it: drawing goes into that sprite. */
  slotId?: string;
}

export const cleanName = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "_").replace(/^[_.-]+|[_.-]+$/g, "").slice(0, 40);
export const sequenceFor = (frames: number): SlotSequence => (frames > 1 ? "animation" : "still");

const whole = (value: unknown, low: number, high: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= low ? Math.min(high, n) : fallback;
};

function category(value: unknown): string {
  const text = String(value ?? "").trim();
  return PLAN_CATEGORIES.find((c) => c.toLowerCase() === text.toLowerCase()) ?? (text ? text.slice(0, 24) : "Item");
}

/** One row from anything shaped like a sprite. Null without a name. */
export function readRow(raw: unknown): PlanRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = cleanName(r.name);
  if (!name) return null;
  const size = /(\d+)\s*[x×]\s*(\d+)/i.exec(String(r.size ?? ""));
  return {
    include: true,
    name,
    category: category(r.category ?? r.kind),
    width: whole(r.width ?? size?.[1], 1, 512, 16),
    height: whole(r.height ?? size?.[2], 1, 512, 16),
    frames: whole(r.frames, 1, 32, 1),
    prompt: String(r.prompt ?? r.description ?? "").trim().slice(0, 1000),
  };
}

function unique(rows: (PlanRow | null)[]): PlanRow[] {
  const seen = new Set<string>();
  return rows.filter((r): r is PlanRow => Boolean(r) && !seen.has(r!.name) && Boolean(seen.add(r!.name))).slice(0, MAX_ROWS);
}

/** Rows from an AI's answer: JSON, or a Markdown table with a "name" column. */
export function readRows(text: string): PlanRow[] {
  const json = readJson(text);
  if (Array.isArray(json?.sprites)) return unique(json!.sprites.map(readRow));
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("|"));
  const cells = (l: string) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const head = lines.length > 2 ? cells(lines[0]).map((c) => c.toLowerCase()) : [];
  if (!head.includes("name")) return [];
  return unique(lines.slice(2).map((l) => readRow(Object.fromEntries(cells(l).map((c, i) => [head[i], c])))));
}

/** A list from plain words, without AI: the part after a colon, split at commas and "and". */
export function rowsFromWords(text: string): PlanRow[] {
  const after = text.includes(":") ? text.slice(text.indexOf(":") + 1) : text;
  const names = (after.split(/[.\n]/)[0] ?? "").split(/,|;|\band\b/i).map((p) => p.trim().replace(/^(an?|the|some)\s+/i, "")).filter((p) => p.length > 1);
  return unique(names.slice(0, 24).map((n) => readRow({ name: n, prompt: `${n}. ${text.trim()}` })));
}

/** Point rows at the sprites the Library already has, and leave those unticked. */
export function matchRows(rows: PlanRow[], slots: Pick<GameSlot, "id" | "name">[]): PlanRow[] {
  const have = new Map(slots.map((s) => [s.name.toLowerCase(), s.id]));
  return rows.map(({ slotId: _old, ...row }) => {
    const id = have.get(row.name.toLowerCase());
    return id ? { ...row, include: false, slotId: id } : row;
  });
}

export function rowProblem(row: PlanRow, rows: PlanRow[]): string | undefined {
  if (!row.name.trim()) return "Give it a name.";
  if (rows.some((r) => r !== row && r.include && r.name === row.name)) return "Two sprites have this name.";
  if (row.width < 1 || row.height < 1) return "It needs a size.";
  return undefined;
}

export const tooBig = (row: PlanRow) => row.width > MAX_DRAW_SIDE || row.height > MAX_DRAW_SIDE || row.width * row.height > MAX_DRAW_PIXELS;
