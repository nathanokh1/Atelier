/**
 * Sources for planning a game's sprites (New Project wizard, agents): a
 * handshake (the full atelier-handshake a game writes, or the short index-grid
 * form) or a plain description. Engine names stay out of this file.
 *
 * The full handshake reader used by Connect a game and Export lives in
 * ./handshake; this file converts it into the simpler plan shape.
 */
import { parseHandshake as parseFullHandshake } from "./handshake";
import { base64ToBytes, hexToRgba32 } from "./pixels";

export type SlotPlan = "keep" | "replace-pixels" | "replace-empty" | "new";
export type SlotStatus = "in-game-code" | "planned" | "in-progress" | "ready" | "exported" | "changed";
export type SlotSequence = "still" | "animation" | "upgrade" | "state" | "slices";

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
  | { kind: "handshake"; handshake: PlanHandshake }
  | { kind: "brief"; brief: GameBrief };

const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

export function ownedPlans(plans: SlotPlan[]): number {
  return plans.filter((plan) => plan !== "keep").length;
}

export function readSource(text: string): SourceRead | { kind: "error"; message: string } {
  const trimmed = text.trim();
  if (!trimmed) return { kind: "error", message: "Paste a handshake file or a short description." };
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1]?.trim() ?? (trimmed.startsWith("{") ? trimmed : "");
  if (candidate) {
    try {
      return { kind: "handshake", handshake: parsePlanHandshake(JSON.parse(candidate)) };
    } catch (err) {
      return { kind: "error", message: err instanceof Error ? err.message : "That file is not a handshake." };
    }
  }
  const heading = trimmed.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return { kind: "brief", brief: { name: heading || "Untitled game", description: trimmed.slice(0, 2000) } };
}

export function parsePlanHandshake(value: unknown): PlanHandshake {
  if (!value || typeof value !== "object") throw new Error("Handshake must be a JSON object.");
  const raw = value as Record<string, unknown>;
  if (raw.format === "atelier-handshake") return fromFullHandshake(JSON.stringify(value));
  if (raw.version !== 1) throw new Error("Handshake version must be 1.");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "";
  if (!name) throw new Error("Handshake needs a name.");
  const palette = readPalette(raw.palette);
  const base = raw.baseSize as { width?: unknown; height?: unknown } | undefined;
  const baseWidth = numberIn(base?.width ?? raw.baseWidth, 1, 512) ?? 16;
  const baseHeight = numberIn(base?.height ?? raw.baseHeight, 1, 512) ?? 16;
  const sprites = Array.isArray(raw.sprites) ? raw.sprites.map((sprite, index) => readSprite(sprite, index, palette.length, baseWidth, baseHeight)) : [];
  const adapter = typeof raw.engine === "string" ? raw.engine : typeof raw.adapter === "string" ? raw.adapter : undefined;
  return { version: 1, name, palette, baseWidth, baseHeight, adapter, sprites };
}

function readPalette(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 256) throw new Error("Handshake needs a palette of 1 to 256 hex colors.");
  return value.map((color) => {
    if (typeof color !== "string" || !/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(color)) {
      throw new Error("Each palette color must be hex.");
    }
    return color.startsWith("#") ? color : `#${color}`;
  });
}

function readSprite(value: unknown, index: number, paletteLength: number, baseWidth: number, baseHeight: number): PlanSprite {
  if (!value || typeof value !== "object") throw new Error(`Sprite ${index + 1} is not an object.`);
  const raw = value as Record<string, unknown>;
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `sprite-${index + 1}`;
  const width = numberIn(raw.width, 1, 512) ?? baseWidth;
  const height = numberIn(raw.height, 1, 512) ?? baseHeight;
  const category = typeof raw.category === "string" && CATEGORIES.includes(raw.category) ? raw.category : "Item";
  const grid = readGrid(raw.pixels ?? raw.grid ?? raw.rows, width, height, paletteLength);
  return { name, width, height, category, grid };
}

function readGrid(value: unknown, width: number, height: number, paletteLength: number): number[][] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("Sprite pixels must be a list of rows.");
  return value.slice(0, height).map((row) => {
    const indexes = Array.isArray(row) ? row : typeof row === "string" ? [...row].map((ch) => Number.parseInt(ch, 16)) : [];
    return Array.from({ length: width }, (_, x) => {
      const n = Number(indexes[x]);
      if (!Number.isInteger(n) || n < -1 || n >= paletteLength) return -1;
      return n;
    });
  });
}

function numberIn(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Turn the full handshake a game writes (RGBA frames) into the plan shape
 * (palette indexes). Pixels whose color is not in the palette become
 * transparent; the full reader in ./handshake has already checked sizes.
 */
function fromFullHandshake(text: string): PlanHandshake {
  const full = parseFullHandshake(text);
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
