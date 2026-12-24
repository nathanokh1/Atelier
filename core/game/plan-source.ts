/**
 * The plan view of a game (New Project wizard, agents): a project name, a hex
 * palette and sprites as palette-index grids. It is derived from the one
 * handshake reader in ./handshake (readHandshake), or from a plain description.
 * Engine names stay out of this file.
 */
import { readHandshake } from "./handshake";
import { base64ToBytes, hexToRgba32 } from "./pixels";
import type { Handshake, SlotPlan, SlotSequence, SlotStatus } from "./types";

export type { SlotPlan, SlotSequence, SlotStatus };

export interface PlanSprite {
  name: string;
  width: number;
  height: number;
  category: string;
  /** Palette indexes. -1 is transparent. */
  grid: number[][];
}

export interface PlanHandshake {
  version: 1;
  name: string;
  palette: string[];
  baseWidth: number;
  baseHeight: number;
  /** Free label from the file, such as an adapter id. */
  adapter?: string;
  sprites: PlanSprite[];
}

export interface GameBrief {
  name: string;
  description: string;
}

export type SourceRead =
  | { kind: "handshake"; handshake: PlanHandshake; full: Handshake }
  | { kind: "brief"; brief: GameBrief };

const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

export function ownedPlans(plans: SlotPlan[]): number {
  return plans.filter((plan) => plan !== "keep").length;
}

export function readSource(text: string): SourceRead | { kind: "error"; message: string } {
  const trimmed = text.trim();
  if (!trimmed) return { kind: "error", message: "Paste a sprite list or a short description." };
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1]?.trim() ?? (trimmed.startsWith("{") ? trimmed : "");
  if (candidate) {
    try {
      const full = readHandshake(candidate);
      return { kind: "handshake", handshake: planFromHandshake(full), full };
    } catch (err) {
      return { kind: "error", message: err instanceof Error ? err.message : "That file is not a sprite list from a game." };
    }
  }
  const heading = trimmed.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return { kind: "brief", brief: { name: heading || "Untitled game", description: trimmed.slice(0, 2000) } };
}

/**
 * The plan view of a handshake: first frame (or first part) of each sprite as
 * palette indexes. Pixels whose color is not in the palette become transparent.
 */
export function planFromHandshake(full: Handshake): PlanHandshake {
  const palette = full.palette.colors.map((c) => (c.startsWith("#") ? c : `#${c}`));
  const lookup = new Map<number, number>();
  palette.forEach((c, i) => {
    const v = hexToRgba32(c);
    if (!lookup.has(v)) lookup.set(v, i);
  });
  const sprites: PlanSprite[] = full.sprites.map((s) => {
    const rgba = s.frames?.[0]?.rgba ?? s.partImages?.[0]?.rgba;
    const grid: number[][] = [];
    if (rgba) {
      const bytes = base64ToBytes(rgba);
      for (let y = 0; y < s.height; y++) {
        const row: number[] = [];
        for (let x = 0; x < s.width; x++) {
          const o = (y * s.width + x) * 4;
          if (bytes[o + 3] === 0) { row.push(-1); continue; }
          const v = ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
          row.push(lookup.get(v) ?? -1);
        }
        grid.push(row);
      }
    }
    const category = s.category && CATEGORIES.includes(s.category) ? s.category : "Item";
    return { name: s.name, width: s.width, height: s.height, category, grid };
  });
  const base = sprites[0] ?? { width: 16, height: 16 };
  return { version: 1, name: full.game.name, palette, baseWidth: base.width, baseHeight: base.height, adapter: full.game.engine, sprites };
}
