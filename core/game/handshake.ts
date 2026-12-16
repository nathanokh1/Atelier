/** Engine-neutral shapes. Engine names stay out of this file. */

export type SlotPlan = "keep" | "replace-pixels" | "replace-empty" | "new";
export type SlotStatus = "in-game-code" | "planned" | "in-progress" | "ready" | "exported" | "changed";
export type SlotSequence = "still" | "animation" | "upgrade" | "state" | "slices";

export interface HandshakeSprite {
  name: string;
  width: number;
  height: number;
  category: string;
  /** Palette indexes. -1 is transparent. */
  grid: number[][];
}

export interface Handshake {
  version: 1;
  name: string;
  palette: string[];
  baseWidth: number;
  baseHeight: number;
  /** Free label from the file, such as an adapter id. */
  adapter?: string;
  sprites: HandshakeSprite[];
}

export interface GameBrief {
  name: string;
  description: string;
}

export type SourceRead =
  | { kind: "handshake"; handshake: Handshake }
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
      return { kind: "handshake", handshake: parseHandshake(JSON.parse(candidate)) };
    } catch (err) {
      return { kind: "error", message: err instanceof Error ? err.message : "That file is not a handshake." };
    }
  }
  const heading = trimmed.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return { kind: "brief", brief: { name: heading || "Untitled game", description: trimmed.slice(0, 2000) } };
}

export function parseHandshake(value: unknown): Handshake {
  if (!value || typeof value !== "object") throw new Error("Handshake must be a JSON object.");
  const raw = value as Record<string, unknown>;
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

function readSprite(value: unknown, index: number, paletteLength: number, baseWidth: number, baseHeight: number): HandshakeSprite {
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
