// Upgrade looks (Slice 5): one sprite, many looks. A look is keyed by
// animation, state, tier and skin. The art of every look is an ordinary sprite
// in the project, so the editor, Review, AI and export need nothing special;
// a line only says which sprite is which look, and which levels show it.
//
// Framework-agnostic: no React, DOM or storage here. The store is state/upgrades.ts.

import type { PixelImage } from "../file-io/pixel-ops";
import { hexToRgba32 } from "./pixels";
import type { SlotFrames } from "./redraw";

export interface UpgradeTier {
  id: string;
  name: string;
  /** The tier it grows from. Null only for the first. Several children: the player picks. */
  parent: string | null;
  /** The level it starts at. The first tier starts at 0: tracks start before their first upgrade. */
  from: number;
  /** What it should look like, in a line. */
  look?: string;
}

export type LookMethod = "recolor" | "add-on" | "ai" | "hand";

export interface UpgradeLook {
  /** Id of the sprite holding this look's art. */
  slot: string;
  tier: string;
  animation: string;
  state?: string;
  /** Missing means the default skin. */
  skin?: string;
  /** Room for whole-game themes later. Nothing sets it yet. */
  theme?: string;
  method?: LookMethod;
  /** The art this was made from, all the way up: sprite id to fingerprint. */
  madeFrom?: Record<string, string>;
}

export interface UpgradeRow {
  animation: string;
  state?: string;
}

export interface UpgradeLine {
  id: string;
  name: string;
  /** Lines shown together: "Fire" holds Flame trail, Sparks and Blast size. */
  group?: string;
  /** The game stat whose level sets the tier. */
  drivenBy: string;
  /** The stat's highest level, when it has one. */
  max?: number;
  tiers: UpgradeTier[];
  rows: UpgradeRow[];
  skins: { id: string; name: string }[];
  looks: UpgradeLook[];
}

/** The rules the checks can read. The written ones are in the Game Guide. */
export interface UpgradeRules {
  sameSize: boolean;
  sameFrames: boolean;
}
export const DEFAULT_RULES: UpgradeRules = { sameSize: true, sameFrames: true };

export const STARTER_RULES = [
  "Every tier keeps the same size and place on the canvas.",
  "Each tier adds one new idea (a color, a longer trail, more sparks), not three.",
  "Icons for things you pick up look the same at every tier.",
  "Every piece looks right next to any tier of the other pieces.",
  "Each tier stays readable with effects turned down.",
].join("\n");

export interface LookKey {
  tier: string;
  animation: string;
  state?: string;
  skin?: string;
}

const same = (a: string | undefined, b: string | undefined) => (a ?? "") === (b ?? "");

export function findLook(line: Pick<UpgradeLine, "looks">, key: LookKey): UpgradeLook | undefined {
  return line.looks.find((l) => l.tier === key.tier && l.animation === key.animation && same(l.state, key.state) && same(l.skin, key.skin));
}

/** A tier, then its parent, up to the first. */
export function tierPath(line: Pick<UpgradeLine, "tiers">, id: string): UpgradeTier[] {
  const out: UpgradeTier[] = [];
  for (let t = line.tiers.find((x) => x.id === id); t && !out.includes(t); t = line.tiers.find((x) => x.id === t!.parent)) out.push(t);
  return out;
}

/**
 * The look the game shows when it asks for one, or null for the game's own
 * code drawing. At each tier the skin is tried first, then the default skin;
 * then the same at the parent tier. `has` says whether a look has art.
 */
export function resolveLook(line: UpgradeLine, want: LookKey, has: (look: UpgradeLook) => boolean = () => true): UpgradeLook | null {
  for (const tier of tierPath(line, want.tier)) {
    for (const skin of want.skin ? [want.skin, undefined] : [undefined]) {
      const look = findLook(line, { ...want, tier: tier.id, skin });
      if (look && has(look)) return look;
    }
  }
  return null;
}

export const childrenOf = (line: Pick<UpgradeLine, "tiers">, id: string | null) => line.tiers.filter((t) => t.parent === id);
export const depthOf = (line: Pick<UpgradeLine, "tiers">, id: string) => tierPath(line, id).length;

/** "T3", or "T4a" and "T4b" where the line splits. */
export function tierLabel(line: Pick<UpgradeLine, "tiers">, id: string): string {
  const split = /^t\d+$/.test(id) && line.tiers.some((t) => t.id !== id && t.id.startsWith(id) && /^[a-z]$/.test(t.id.slice(id.length)));
  return `T${id.replace(/^t/, "")}${split ? "a" : ""}`;
}

/** The tier at a level. Where the line splits, a tier in `picks` wins over the first. */
export function tierAt(line: Pick<UpgradeLine, "tiers">, level: number, picks: string[] = []): UpgradeTier {
  let now = line.tiers[0];
  for (;;) {
    const open = childrenOf(line, now.id).filter((t) => t.from <= level);
    if (!open.length) return now;
    now = open.find((t) => picks.includes(t.id)) ?? open[0];
  }
}

/** Levels to tiers. More than one tier in a step means the player picks. `to` is null when it never ends. */
export function levelTable(line: Pick<UpgradeLine, "tiers">): { from: number; to: number | null; tiers: string[] }[] {
  const starts = [...new Set(line.tiers.map((t) => t.from))].sort((a, b) => a - b);
  return starts.map((from, i) => ({
    from,
    to: i + 1 < starts.length ? starts[i + 1] - 1 : null,
    // Showing at this level: started, and nothing below it has.
    tiers: line.tiers.filter((t) => t.from <= from && !childrenOf(line, t.id).some((c) => c.from <= from)).map((t) => t.id),
  }));
}

export const levelsLabel = (line: UpgradeLine, tier: UpgradeTier): string => {
  const next = childrenOf(line, tier.id).map((c) => c.from);
  if (!next.length) return line.max !== undefined && line.max <= tier.from ? `Lv ${tier.from}` : `Lv ${tier.from}+`;
  const last = Math.max(...next) - 1;
  return last <= tier.from ? `Lv ${tier.from}` : `Lv ${tier.from}–${last}`;
};

/** Where a tier may start: after its parent, before its children, within the stat's levels. */
export function startLimits(line: UpgradeLine, id: string): { min: number; max: number } {
  const tier = line.tiers.find((t) => t.id === id)!;
  if (tier.parent === null) return { min: 0, max: 0 };
  const min = line.tiers.find((t) => t.id === tier.parent)!.from + 1;
  const kids = childrenOf(line, id).map((c) => c.from - 1);
  return { min, max: Math.max(min, Math.min(line.max ?? 9999, 9999, ...kids)) };
}

/** Starts that players reach. Few levels: one tier each. */
const STARTS = [0, 10, 25, 40, 60, 80, 100];
export function suggestStart(line: UpgradeLine, parent: string): number {
  const at = line.tiers.find((t) => t.id === parent)!.from;
  const beside = childrenOf(line, parent)[0]?.from;
  if (beside !== undefined) return beside;
  if (line.max !== undefined && line.max < 10) return at + 1;
  return STARTS.find((n) => n > at) ?? at + 25;
}

/** Null when the stat has no levels left for another tier. */
export function addTier(line: UpgradeLine, parent: string, name = ""): { line: UpgradeLine; tier: UpgradeTier } | null {
  if (!line.tiers.some((t) => t.id === parent)) return null;
  const from = suggestStart(line, parent);
  const at = line.max !== undefined ? Math.min(from, line.max) : from;
  if (at <= line.tiers.find((t) => t.id === parent)!.from) return null;
  const base = `t${depthOf(line, parent) + 1}`;
  const id = [base, ..."bcdefghijklmnopqrstuvwxyz"].map((x, i) => (i ? base + x : x)).find((x) => !line.tiers.some((t) => t.id === x));
  if (!id) return null;
  const tier: UpgradeTier = { id, name: name.trim() || `Tier ${id.slice(1).toUpperCase()}`, parent, from: at };
  return { line: { ...line, tiers: [...line.tiers, tier] }, tier };
}

/** A tier and everything that grows from it. */
export function tierAndBelow(line: Pick<UpgradeLine, "tiers">, id: string): string[] {
  return [id, ...childrenOf(line, id).flatMap((c) => tierAndBelow(line, c.id))];
}

export function removeTier(line: UpgradeLine, id: string): UpgradeLine {
  if (line.tiers[0].id === id) return line;
  const gone = tierAndBelow(line, id);
  return { ...line, tiers: line.tiers.filter((t) => !gone.includes(t.id)), looks: line.looks.filter((l) => !gone.includes(l.tier)) };
}

export function setStart(line: UpgradeLine, id: string, from: number): UpgradeLine {
  const { min, max } = startLimits(line, id);
  if (!Number.isFinite(from)) return line;
  const at = Math.max(min, Math.min(max, Math.round(from)));
  return { ...line, tiers: line.tiers.map((t) => (t.id === id ? { ...t, from: at } : t)) };
}

export const rowLabel = (row: UpgradeRow) => (row.state ? `${row.animation} · ${row.state}` : row.animation);

/** `sprite.skin.state.tier.animation`, leaving out what is default. */
export function lookName(base: string, key: LookKey, firstAnimation: string): string {
  const part = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return [base, key.skin, key.state, key.tier === "t1" ? "" : key.tier, key.animation === firstAnimation ? "" : key.animation].filter((s): s is string => Boolean(s)).map((s, i) => (i ? part(s) : s)).filter(Boolean).join(".");
}

/** Clean lines read from storage or a file. A line that makes no sense is left out. */
export function normalizeLines(raw: unknown): UpgradeLine[] {
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return raw.flatMap((r: Partial<UpgradeLine> | null) => {
    if (!r || !text(r.id) || !Array.isArray(r.tiers)) return [];
    const tiers: UpgradeTier[] = [];
    for (const t of r.tiers) {
      if (!t || !text(t.id) || tiers.some((x) => x.id === t.id)) continue;
      const parent = !tiers.length ? null : tiers.some((x) => x.id === t.parent) ? t.parent : tiers[0].id;
      tiers.push({ id: t.id, name: text(t.name) || t.id, parent, from: Number.isInteger(t.from) && t.from >= 0 ? t.from : 0, ...(text(t.look) ? { look: t.look } : {}) });
    }
    if (!tiers.length) return [];
    const list = <T,>(v: T[] | undefined) => (Array.isArray(v) ? v.filter(Boolean) : []);
    const rows = list(r.rows).filter((x) => text(x.animation));
    const skins = list(r.skins).filter((s) => text(s.id)).map((s) => ({ id: s.id, name: text(s.name) || s.id }));
    const looks = list(r.looks).filter((l) => text(l.slot) && text(l.animation) && tiers.some((t) => t.id === l.tier) && (!l.skin || skins.some((s) => s.id === l.skin)));
    return [{
      id: r.id!, name: text(r.name) || "Upgrades", ...(text(r.group) ? { group: r.group } : {}), drivenBy: text(r.drivenBy) || "Level",
      ...(Number.isInteger(r.max) && r.max! > 0 ? { max: r.max } : {}),
      tiers, rows: rows.length ? rows : [{ animation: "default" }], skins, looks,
    }];
  });
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/** What the checks need to know about a look's art. Missing: no art. */
export interface LookFacts {
  print: string;
  width: number;
  height: number;
  frames: number;
}

export interface UpgradeProblem {
  kind: "levels" | "unreachable" | "missing" | "size" | "frames" | "stale";
  /** Only a level table that makes no sense stops an export. */
  error?: boolean;
  tier: string;
  slot?: string;
  text: string;
}

/** What this look was made from: the same animation and state one step back. */
export function sourceOf(line: UpgradeLine, key: LookKey, has: (look: UpgradeLook) => boolean = () => true): UpgradeLook | null {
  // A skin starts from the default look at its own tier.
  if (key.skin) {
    const mine = tierPath(line, key.tier).slice(1).map((t) => findLook(line, { ...key, tier: t.id })).find((l) => l && has(l));
    return mine ?? resolveLook(line, { ...key, skin: undefined }, has);
  }
  const parent = line.tiers.find((t) => t.id === key.tier)?.parent;
  return parent ? resolveLook(line, { ...key, tier: parent }, has) : null;
}

/** Changed since: anything it was made from, or that was made from. */
export function isStale(look: UpgradeLook, facts: Map<string, LookFacts>): boolean {
  return Object.entries(look.madeFrom ?? {}).some(([slot, print]) => facts.has(slot) && facts.get(slot)!.print !== print);
}

/** What to remember when a look is made from `source` now. */
export function madeFromNow(source: UpgradeLook, facts: Map<string, LookFacts>): Record<string, string> {
  const ids = [source.slot, ...Object.keys(source.madeFrom ?? {})];
  return Object.fromEntries(ids.flatMap((id) => (facts.has(id) ? [[id, facts.get(id)!.print]] : [])));
}

export function levelProblems(line: UpgradeLine): UpgradeProblem[] {
  const out: UpgradeProblem[] = [];
  for (const t of line.tiers) {
    const name = tierLabel(line, t.id);
    const parent = line.tiers.find((x) => x.id === t.parent);
    if (!parent) {
      if (t.from !== 0) out.push({ kind: "levels", error: true, tier: t.id, text: `Levels 0 to ${t.from - 1} have no look` });
    } else if (t.from <= parent.from) out.push({ kind: "levels", error: true, tier: t.id, text: `${name} starts at level ${t.from}, but ${tierLabel(line, parent.id)} starts at ${parent.from}` });
    if (line.max !== undefined && t.from > line.max) out.push({ kind: "unreachable", tier: t.id, text: `${name} never shows: ${line.drivenBy} stops at level ${line.max}` });
  }
  return out;
}

export function lineProblems(line: UpgradeLine, facts: Map<string, LookFacts>, rules: UpgradeRules = DEFAULT_RULES): UpgradeProblem[] {
  const out = levelProblems(line);
  const has = (l: UpgradeLook) => facts.has(l.slot);
  for (const tier of line.tiers) {
    // A tier nobody has started is empty, not wrong.
    const started = line.looks.some((l) => l.tier === tier.id && !l.skin && has(l));
    if (!started || !tier.parent) continue;
    for (const row of line.rows) {
      if (findLook(line, { ...row, tier: tier.id }) && has(findLook(line, { ...row, tier: tier.id })!)) continue;
      const shown = resolveLook(line, { ...row, tier: tier.id }, has);
      if (shown) out.push({ kind: "missing", tier: tier.id, text: `Falls back to ${tierLabel(line, shown.tier)} for ${rowLabel(row)}` });
    }
  }
  for (const look of line.looks) {
    const mine = facts.get(look.slot);
    const source = sourceOf(line, look, has);
    const theirs = source && source !== look ? facts.get(source.slot) : undefined;
    if (!mine) continue;
    const at = { tier: look.tier, slot: look.slot };
    const what = line.rows.length > 1 ? ` for ${rowLabel(look)}` : "";
    if (source && theirs) {
      const from = tierLabel(line, source.tier);
      if (rules.sameSize && (mine.width !== theirs.width || mine.height !== theirs.height)) out.push({ kind: "size", ...at, text: `${mine.width}×${mine.height}${what}, but ${from} is ${theirs.width}×${theirs.height}` });
      if (rules.sameFrames && mine.frames !== theirs.frames) out.push({ kind: "frames", ...at, text: `${mine.frames} ${mine.frames === 1 ? "frame" : "frames"}${what}, but ${from} has ${theirs.frames}` });
    }
    if (isStale(look, facts)) out.push({ kind: "stale", ...at, text: `May be out of date${what}: the art it was made from has changed` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// What the game gets
// ---------------------------------------------------------------------------

export interface ManifestLine {
  name: string;
  group?: string;
  drivenBy: string;
  tiers: { id: string; name: string; parent: string | null }[];
  levelTable: { from: number; to: number | null; tiers: string[] }[];
  /** Only looks whose sprite was written. `sprite` is its name in atelier-art.json. */
  looks: { sprite: string; tier: string; animation: string; state?: string; skin?: string }[];
}

/** `written`: sprite ids to names, for the sprites in this export. Lines with nothing written are left out. */
export function linesForGame(lines: UpgradeLine[], written: Map<string, string>): ManifestLine[] {
  return lines.flatMap((line) => {
    const looks = line.looks.filter((l) => written.has(l.slot)).map((l) => ({
      sprite: written.get(l.slot)!, tier: l.tier, animation: l.animation, ...(l.state ? { state: l.state } : {}), ...(l.skin ? { skin: l.skin } : {}),
    }));
    if (!looks.length) return [];
    return [{ name: line.name, ...(line.group ? { group: line.group } : {}), drivenBy: line.drivenBy, tiers: line.tiers.map(({ id, name, parent }) => ({ id, name, parent })), levelTable: levelTable(line), looks }];
  });
}

// ---------------------------------------------------------------------------
// Making the next tier without AI
// ---------------------------------------------------------------------------

/** Every color kept exactly, unlike the 16 a model gets. */
export interface FlatFrames {
  palette: string[];
  frames: number[][][];
  durations: number[];
}

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** Colors most used first. Opaque ones are "#rrggbb", others carry their alpha. */
export function flatten({ images, durations }: SlotFrames): FlatFrames {
  const counts = new Map<string, number>();
  const keys = images.map(({ data, width, height }) => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => {
    const i = (y * width + x) * 4;
    if (!data[i + 3]) return "";
    const key = `#${hex2(data[i])}${hex2(data[i + 1])}${hex2(data[i + 2])}${data[i + 3] < 255 ? hex2(data[i + 3]) : ""}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return key;
  })));
  const palette = [...counts].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const at = new Map(palette.map((c, i) => [c, i]));
  return { palette, frames: keys.map((rows) => rows.map((row) => row.map((k) => (k ? at.get(k)! : -1)))), durations: [...durations] };
}

const rgb = (color: string) => { const v = hexToRgba32(color); return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255]; };

/** The closest color the game has, or the color itself when it has none. */
export function nearestColor(color: string, palette: string[]): string {
  const [r, g, b] = rgb(color);
  let best = color.slice(0, 7), near = Infinity;
  for (const c of palette) {
    const [pr, pg, pb] = rgb(c);
    const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
    if (d < near) { near = d; best = `#${hex2(pr)}${hex2(pg)}${hex2(pb)}`; }
  }
  return best;
}

export const SHIFTS = {
  warmer: ([r, g, b]: number[]) => [r + 40, g + 5, b - 40],
  cooler: ([r, g, b]: number[]) => [r - 40, g + 5, b + 40],
  brighter: (c: number[]) => c.map((v) => v + (255 - v) * 0.3),
  darker: (c: number[]) => c.map((v) => v * 0.7),
} as const;

export function shiftColors(colors: string[], shift: keyof typeof SHIFTS, palette: string[]): string[] {
  return colors.map((c) => nearestColor(`#${SHIFTS[shift](rgb(c)).map(hex2).join("")}`, palette) + c.slice(7));
}

/** One picture on every frame, in front or behind. */
export function addOn(base: SlotFrames, extra: SlotFrames, at: { x: number; y: number; behind?: boolean }): SlotFrames {
  const images = base.images.map((under, f): PixelImage => {
    const { width, height } = under;
    const top = extra.images[f % extra.images.length];
    const data = new Uint8ClampedArray(under.data);
    for (let y = 0; y < top.height; y++) {
      for (let x = 0; x < top.width; x++) {
        const tx = x + at.x, ty = y + at.y;
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
        const i = (ty * width + tx) * 4, j = (y * top.width + x) * 4;
        const [fd, fi, bd, bi] = at.behind ? [under.data, i, top.data, j] : [top.data, j, under.data, i];
        const fa = fd[fi + 3] / 255, ba = (bd[bi + 3] / 255) * (1 - fa), a = fa + ba;
        for (let c = 0; c < 3; c++) data[i + c] = a ? (fd[fi + c] * fa + bd[bi + c] * ba) / a : 0;
        data[i + 3] = a * 255;
      }
    }
    return { width, height, data };
  });
  return { images, durations: [...base.durations] };
}
