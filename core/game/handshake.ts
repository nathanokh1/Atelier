import type { PixelImage } from "../file-io/pixel-ops";
import { base64ToBytes, hexToRgba32 } from "./pixels";
import {
  GameSlot,
  Handshake,
  HandshakeSprite,
  SPRITE_TYPES,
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

/** Parse and check atelier-handshake.json. Throws HandshakeError with a readable message. */
export function parseHandshake(text: string): Handshake {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    fail("atelier-handshake.json is not valid JSON");
  }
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
  return h as Handshake;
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

/**
 * Merge a fresh handshake into the slots a project already has. New sprites
 * arrive "In game code"; known ones keep their status and document but take the
 * game's current sizes and lists.
 */
export function mergeSlots(existing: GameSlot[], handshake: Handshake): GameSlot[] {
  const byName = new Map(existing.map((s) => [s.name, s]));
  return handshake.sprites.map((s) => {
    const prior = byName.get(s.name);
    const spec = specFromHandshake(s);
    if (prior?.spec.slice && spec.type === "nineSlice" && !s.slice) spec.slice = prior.spec.slice;
    return {
      name: s.name,
      category: s.category,
      spec,
      status: s.type === "code" ? "inGameCode" : prior?.status ?? "inGameCode",
      docId: prior?.docId,
      exportedFingerprint: prior?.exportedFingerprint,
    };
  });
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
