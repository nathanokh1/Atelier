import type { PixelImage } from "../file-io/pixel-ops";
import { base64ToBytes, bytesToBase64, hexToRgba32 } from "./pixels";
import {
  GameSlot,
  Handshake,
  HandshakeSprite,
  SPRITE_TYPES,
  SlotSequence,
  SlotSpec,
  SpriteType,
} from "./types";

export const HANDSHAKE_FILE = "atelier-handshake.json";
export const ART_JSON_FILE = "atelier-art.json";
export const ART_SWIFT_FILE = "AtelierArt.swift";
export const MANIFEST_FILE = "atelier-manifest.json";
export const HEARTBEAT_FILE = "atelier-heartbeat.json";
export const SOURCE_DIR = "Source";

export class HandshakeError extends Error {}

function fail(message: string): never {
  throw new HandshakeError(message);
}

function isInt(v: unknown, min = 0): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min;
}

/**
 * The one handshake reader. Takes the full atelier-handshake.json a game
 * writes, or the short index-grid form (`version: 1`, `name`, a hex palette
 * list and sprites with pixel rows), and returns the full shape. Throws
 * HandshakeError with a readable message.
 */
export function readHandshake(input: string | unknown): Handshake {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      fail("atelier-handshake.json is not valid JSON");
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("The handshake must be a JSON object");
  const obj = raw as Record<string, unknown>;
  if (obj.format === "atelier-handshake") return checkHandshake(obj);
  if (obj.format !== undefined) fail('Expected "format": "atelier-handshake"');
  return checkHandshake(fromShortForm(obj));
}

function checkHandshake(raw: unknown): Handshake {
  const h = raw as Partial<Handshake>;
  if (h.format !== "atelier-handshake") fail('Expected "format": "atelier-handshake"');
  if (h.version !== 1) fail(`Handshake version ${String(h.version)} is not supported (expected 1)`);
  if (!h.game?.name) fail("The handshake needs game.name");
  const palette = h.palette;
  if (!palette || !Array.isArray(palette.colors)) fail("The handshake needs palette.colors");
  if (palette.colors.length > 255) fail("The palette has more than 255 colors");
  palette.colors.forEach((c) => {
    try {
      hexToRgba32(c);
    } catch {
      fail(`Palette color "${c}" is not #RRGGBB or #RRGGBBAA`);
    }
  });
  palette.ramps = palette.ramps ?? [];
  for (const ramp of palette.ramps) {
    if (!ramp.name || !Array.isArray(ramp.indexes)) fail("Every palette ramp needs a name and indexes");
    for (const i of ramp.indexes) if (!isInt(i) || i >= palette.colors.length) fail(`Ramp "${ramp.name}" points past the palette`);
  }
  if (!Array.isArray(h.sprites)) fail("The handshake needs a sprites list");
  const names = new Set<string>();
  for (const s of h.sprites) {
    if (!s.name) fail("Every sprite needs a name");
    if (names.has(s.name)) fail(`Sprite "${s.name}" is listed twice`);
    names.add(s.name);
    if (!SPRITE_TYPES.includes(s.type as SpriteType)) fail(`Sprite "${s.name}" has unknown type "${String(s.type)}"`);
    if (!isInt(s.width, 1) || !isInt(s.height, 1)) fail(`Sprite "${s.name}" needs a width and height`);
    if (s.type === "nineSlice" && s.widths && !s.widths.every((w) => isInt(w, 1))) fail(`Sprite "${s.name}" has a bad width list`);
    if (s.type === "states" && !(s.states?.length)) fail(`States sprite "${s.name}" lists no states`);
    if (s.type === "parts" && !(s.parts?.length)) fail(`Parts sprite "${s.name}" lists no parts`);
    if (s.recolor && !palette.ramps.some((r) => r.name === s.recolor)) fail(`Sprite "${s.name}" recolors with unknown ramp "${s.recolor}"`);
    const expected = s.width * s.height * 4;
    for (const f of s.frames ?? []) {
      if (f.rgba && base64ToBytes(f.rgba).length !== expected) fail(`Sprite "${s.name}" has a frame of the wrong size`);
    }
    for (const p of s.partImages ?? []) {
      if (base64ToBytes(p.rgba).length !== expected) fail(`Part "${p.name}" of "${s.name}" is the wrong size`);
    }
  }
  for (const s of h.sprites) {
    for (const p of s.parts ?? []) {
      if (p.shared && !names.has(p.shared)) fail(`Part "${p.name}" of "${s.name}" shares unknown sprite "${p.shared}"`);
    }
  }
  if (h.stats !== undefined && !(Array.isArray(h.stats) && h.stats.every((s) => s && typeof s.name === "string" && s.name && (s.max === undefined || isInt(s.max, 1))))) fail("Every stat needs a name, and a highest level of 1 or more if it has one");
  return h as Handshake;
}

// --- The short index-grid form -------------------------------------------

const CATEGORIES = ["Character", "Tile", "Item", "UI", "Effect"];

function numberIn(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function shortPalette(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 255) fail("The handshake needs a palette of 1 to 255 hex colors");
  return value.map((color) => {
    if (typeof color !== "string" || !/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(color)) fail("Each palette color must be hex");
    return color.startsWith("#") ? color : `#${color}`;
  });
}

function shortGrid(value: unknown, width: number, height: number, paletteLength: number): number[][] {
  if (value == null) return [];
  if (!Array.isArray(value)) fail("Sprite pixels must be a list of rows");
  return value.slice(0, height).map((row) => {
    const indexes = Array.isArray(row) ? row : typeof row === "string" ? [...row].map((ch) => Number.parseInt(ch, 16)) : [];
    return Array.from({ length: width }, (_, x) => {
      const n = Number(indexes[x]);
      return Number.isInteger(n) && n >= 0 && n < paletteLength ? n : -1;
    });
  });
}

/** Turn the short form into the full shape: every sprite becomes Fixed with one frame. */
function fromShortForm(raw: Record<string, unknown>): Handshake {
  if (raw.version !== 1) fail(`Handshake version ${String(raw.version)} is not supported (expected 1)`);
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) fail("The handshake needs a name");
  const colors = shortPalette(raw.palette);
  const rgba = colors.map(hexToRgba32);
  const base = raw.baseSize as { width?: unknown; height?: unknown } | undefined;
  const baseWidth = numberIn(base?.width ?? raw.baseWidth, 1, 512) ?? 16;
  const baseHeight = numberIn(base?.height ?? raw.baseHeight, 1, 512) ?? 16;
  const list = Array.isArray(raw.sprites) ? raw.sprites : [];
  const sprites: HandshakeSprite[] = list.map((value, index) => {
    if (!value || typeof value !== "object") fail(`Sprite ${index + 1} is not an object`);
    const sv = value as Record<string, unknown>;
    const sname = typeof sv.name === "string" && sv.name.trim() ? sv.name.trim() : `sprite-${index + 1}`;
    const width = numberIn(sv.width, 1, 512) ?? baseWidth;
    const height = numberIn(sv.height, 1, 512) ?? baseHeight;
    const category = typeof sv.category === "string" && CATEGORIES.includes(sv.category) ? sv.category : "Item";
    const grid = shortGrid(sv.pixels ?? sv.grid ?? sv.rows, width, height, colors.length);
    const sprite: HandshakeSprite = { name: sname, category, type: "fixed", width, height };
    if (grid.length) {
      const bytes = new Uint8Array(width * height * 4);
      grid.forEach((row, y) =>
        row.forEach((i, x) => {
          if (i < 0) return;
          const v = rgba[i];
          const o = (y * width + x) * 4;
          bytes[o] = (v >>> 24) & 255;
          bytes[o + 1] = (v >>> 16) & 255;
          bytes[o + 2] = (v >>> 8) & 255;
          bytes[o + 3] = v & 255;
        }),
      );
      sprite.frames = [{ durationMs: 100, rgba: bytesToBase64(bytes) }];
    }
    return sprite;
  });
  const engine = typeof raw.engine === "string" ? raw.engine : typeof raw.adapter === "string" ? raw.adapter : undefined;
  return {
    format: "atelier-handshake",
    version: 1,
    game: { name, ...(engine ? { engine } : {}) },
    palette: { name: `${name} palette`, colors, ramps: [] },
    sprites,
  };
}

export function specFromHandshake(s: HandshakeSprite): SlotSpec {
  const spec: SlotSpec = { type: s.type, width: s.width, height: s.height };
  if (s.widths?.length) spec.widths = [...s.widths];
  if (s.slice) spec.slice = { ...s.slice };
  else if (s.type === "nineSlice") spec.slice = defaultSlice(s.width, s.height);
  if (s.states?.length) spec.states = [...s.states];
  if (s.parts?.length) spec.parts = s.parts.map((p) => ({ ...p }));
  if (s.recolor) spec.recolor = s.recolor;
  if (s.motion) spec.motion = s.motion;
  return spec;
}

/** A starting 9-Slice: caps a third of the height wide, the full height tall. */
export function defaultSlice(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const cap = Math.max(1, Math.min(Math.floor(width / 3), Math.ceil(height / 2)));
  return { x: cap, y: 0, width: Math.max(1, width - cap * 2), height };
}

/** The sequence kind that goes with a sprite type, for the Library and Plan views. */
export function sequenceForType(type: SpriteType): SlotSequence {
  if (type === "frames") return "animation";
  if (type === "states") return "state";
  if (type === "nineSlice") return "slices";
  return "still";
}

function makeId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `slot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Merge a fresh handshake into the slots a project already has. New coded
 * sprites arrive "In game code" with plan Keep; known ones keep their id,
 * plan, status and document but take the game's current sizes and lists.
 * Slots the game doesn't draw (planned or Atelier-only) are kept as they are.
 */
export function mergeSlots(existing: GameSlot[], handshake: Handshake, newId: () => string = makeId): GameSlot[] {
  const byName = new Map(existing.map((s) => [s.name, s]));
  const merged: GameSlot[] = handshake.sprites.map((s) => {
    const prior = byName.get(s.name);
    const spec = specFromHandshake(s);
    if (prior?.spec?.slice && spec.type === "nineSlice" && !s.slice) spec.slice = prior.spec.slice;
    if (prior?.spec?.middle && spec.type === "nineSlice") spec.middle = prior.spec.middle;
    const code = s.type === "code";
    return {
      ...prior,
      id: prior?.id ?? newId(),
      name: s.name,
      category: s.category ?? prior?.category ?? "Item",
      width: s.width,
      height: s.height,
      plan: code ? "keep" : prior?.plan ?? "keep",
      status: code ? "in-game-code" : prior?.status ?? "in-game-code",
      sequence: prior?.sequence ?? sequenceForType(s.type),
      spec,
    };
  });
  const inGame = new Set(handshake.sprites.map((s) => s.name));
  for (const slot of existing) {
    if (inGame.has(slot.name)) continue;
    // A coded sprite the game no longer lists, with no Atelier work on it, goes away.
    if (slot.plan === "keep" && slot.status === "in-game-code" && !slot.docId && !slot.grid) continue;
    merged.push(slot);
  }
  return merged;
}

function rgbaImage(width: number, height: number, b64?: string): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  if (b64) data.set(base64ToBytes(b64));
  return { width, height, data };
}

/** The game's coded pixels for a sprite, frame by frame (empty for Code only). */
export function codedFrames(s: HandshakeSprite): { durationMs: number; image: PixelImage }[] {
  return (s.frames ?? []).map((f) => ({ durationMs: f.durationMs || 100, image: rgbaImage(s.width, s.height, f.rgba) }));
}

/** The coded pixels of each part, in part order. Shared parts come from the shared sprite. */
export function codedParts(s: HandshakeSprite, all: HandshakeSprite[]): { name: string; shared?: string; image: PixelImage }[] {
  return (s.parts ?? []).map((part) => {
    const own = s.partImages?.find((p) => p.name === part.name);
    if (own) return { name: part.name, shared: part.shared, image: rgbaImage(s.width, s.height, own.rgba) };
    const shared = part.shared ? all.find((x) => x.name === part.shared) : undefined;
    const sharedFrame = shared?.frames?.[0]?.rgba;
    const image = shared && shared.width === s.width && shared.height === s.height
      ? rgbaImage(s.width, s.height, sharedFrame)
      : rgbaImage(s.width, s.height);
    return { name: part.name, shared: part.shared, image };
  });
}

/**
 * A shared sprite's current art, in the colors one sprite uses it with. Games
 * draw one shape in many colors (Bap's good pills are all the green shell,
 * recolored), so the coded pixels of the shared sprite and of this part give
 * the color swap. Colors the coded shell doesn't have stay as drawn.
 */
export function sharedPartImage(art: PixelImage, part: { name: string; shared?: string }, coded?: HandshakeSprite, all: HandshakeSprite[] = []): PixelImage {
  const from = all.find((s) => s.name === part.shared);
  const own = coded?.partImages?.find((p) => p.name === part.name);
  const base = from?.frames?.[0]?.rgba;
  if (!from || !own || !base || !coded || from.width !== coded.width || from.height !== coded.height) return art;
  const a = base64ToBytes(base), b = base64ToBytes(own.rgba);
  const key = (d: ArrayLike<number>, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const swap = new Map<number, number>();
  for (let i = 0; i < a.length; i += 4) if (a[i + 3] && !swap.has(key(a, i))) swap.set(key(a, i), i);
  const data = new Uint8ClampedArray(art.data);
  for (let i = 0; i < data.length; i += 4) {
    const at = data[i + 3] ? swap.get(key(data, i)) : undefined;
    if (at !== undefined) data.set(b.subarray(at, at + 4), i);
  }
  return { width: art.width, height: art.height, data };
}

export interface StarterLayers {
  durations: number[];
  layers: { name: string; locked?: boolean; frames: PixelImage[] }[];
}

/**
 * The layers and frames a slot's sprite document starts with, by type. Uses
 * the game's coded pixels when the handshake has them ("In game code" art is
 * the starting point), blank cels otherwise.
 */
export function starterLayers(spec: SlotSpec, coded?: HandshakeSprite, all: HandshakeSprite[] = []): StarterLayers {
  const blank = (): PixelImage => ({ width: spec.width, height: spec.height, data: new Uint8ClampedArray(spec.width * spec.height * 4) });
  const sameSize = coded && coded.width === spec.width && coded.height === spec.height;
  const frames = sameSize ? codedFrames(coded) : [];
  switch (spec.type) {
    case "parts": {
      const parts = sameSize ? codedParts(coded, all) : [];
      return {
        durations: [100],
        layers: (spec.parts ?? []).map((p) => ({
          name: p.name,
          locked: !!p.shared,
          frames: [parts.find((x) => x.name === p.name)?.image ?? blank()],
        })),
      };
    }
    case "states": {
      const states = spec.states ?? ["default"];
      return {
        durations: states.map((_, i) => frames[i]?.durationMs ?? 100),
        layers: [{ name: "Sprite", frames: states.map((_, i) => frames[i]?.image ?? blank()) }],
      };
    }
    case "frames":
      return frames.length
        ? { durations: frames.map((f) => f.durationMs), layers: [{ name: "Sprite", frames: frames.map((f) => f.image) }] }
        : { durations: [100], layers: [{ name: "Sprite", frames: [blank()] }] };
    default:
      return { durations: [frames[0]?.durationMs ?? 100], layers: [{ name: "Sprite", frames: [frames[0]?.image ?? blank()] }] };
  }
}
