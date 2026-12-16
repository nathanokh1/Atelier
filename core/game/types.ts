// Game art types shared by the handshake (game → Atelier), the art data
// (Atelier → game) and the manifest. Engine-neutral on purpose: nothing here
// knows about Swift, SpriteKit or Bap. See docs/GAME-ROUND-TRIP.md.
//
// Framework-agnostic: no React, DOM or Next.js imports.

/** How a sprite slot is drawn in Atelier and handed back to the game (NOK-310). */
export type SpriteType = "fixed" | "frames" | "nineSlice" | "states" | "parts" | "code";

export const SPRITE_TYPES: readonly SpriteType[] = ["fixed", "frames", "nineSlice", "states", "parts", "code"];

export const SPRITE_TYPE_LABEL: Record<SpriteType, string> = {
  fixed: "Fixed",
  frames: "Frames",
  nineSlice: "9-Slice",
  states: "States",
  parts: "Parts",
  code: "Code only",
};

/** What the artist draws and what the game's code still does, per type. */
export const SPRITE_TYPE_HELP: Record<SpriteType, { draw: string; game: string }> = {
  fixed: { draw: "One cel", game: "Places it" },
  frames: { draw: "Frames on one Animation Tag", game: "Plays them" },
  nineSlice: { draw: "One image with a Slice (caps + middle)", game: "Asks for any width" },
  states: { draw: "One cel per state, in palette numbers", game: "Picks the state and recolors it" },
  parts: { draw: "Separate layers, one per part", game: "Combines, colors and moves them" },
  code: { draw: "Nothing", game: "Everything" },
};

/** A 9-Slice center rectangle in sprite pixels. Everything outside it is a cap. */
export interface SliceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SlotPart {
  name: string;
  /** Name of another slot whose pixels this part reuses (drawn once, locked here). */
  shared?: string;
}

/** Game motion Atelier can imitate in previews. Unknown values are ignored. */
export type SlotMotion = "roll" | "spin" | "none";

/**
 * The type-specific part of a slot. Stored on the slot and on the sprite
 * document so the editor knows what to ask for.
 */
export interface SlotSpec {
  type: SpriteType;
  width: number;
  height: number;
  /** nineSlice: every width the game asks for. Previews draw each one. */
  widths?: number[];
  /** nineSlice: the stretchable center. */
  slice?: SliceRect;
  /** states: state names, in frame order. */
  states?: string[];
  /** parts: one layer per part, bottom to top. */
  parts?: SlotPart[];
  /** Name of a palette ramp the game swaps at runtime (for example a per-row brick ramp). */
  recolor?: string;
  motion?: SlotMotion;
}

// ---------------------------------------------------------------------------
// Handshake (game → Atelier): atelier-handshake.json
// ---------------------------------------------------------------------------

export interface HandshakeRamp {
  name: string;
  /** Indexes into `palette.colors`. */
  indexes: number[];
}

export interface HandshakePalette {
  name: string;
  /** "#RRGGBB" or "#RRGGBBAA". Index 255 is reserved for transparent, so at most 255 colors. */
  colors: string[];
  ramps: HandshakeRamp[];
}

export interface HandshakeFrame {
  durationMs: number;
  /** Base64 of width × height × 4 RGBA bytes, rows top to bottom. Omitted for Code only. */
  rgba?: string;
}

export interface HandshakeSprite extends SlotSpec {
  name: string;
  category?: string;
  /** What the game draws today, as coded art. Parts sprites list one image per part instead. */
  frames?: HandshakeFrame[];
  /** parts: the coded pixels of each part, same size as the sprite, in `parts` order. */
  partImages?: { name: string; rgba: string }[];
}

export interface Handshake {
  format: "atelier-handshake";
  version: 1;
  game: { name: string; engine?: string; language?: string };
  palette: HandshakePalette;
  sprites: HandshakeSprite[];
  generatedAt?: string;
}

// ---------------------------------------------------------------------------
// Art data (Atelier → game): atelier-art.json, mirrored 1:1 by AtelierArt.swift
// ---------------------------------------------------------------------------

/** Palette index reserved for a transparent pixel. */
export const TRANSPARENT_INDEX = 255;

export interface ArtFrame {
  durationMs: number;
  /** Run-length packed palette indexes: [count, index, count, index, ...], count 1...255. */
  pixels: number[];
}

export interface ArtTag {
  name: string;
  from: number;
  to: number;
}

export interface ArtPart {
  name: string;
  shared?: string;
  pixels: number[];
}

export interface ArtSprite {
  type: Exclude<SpriteType, "code">;
  width: number;
  height: number;
  frames: ArtFrame[];
  tags?: ArtTag[];
  slice?: SliceRect;
  widths?: number[];
  states?: string[];
  parts?: ArtPart[];
  /** Palette indexes the game may swap for its own ramp, in ramp order. */
  recolor?: number[];
}

export interface ArtData {
  format: "atelier-art";
  version: 1;
  game: string;
  /** 0xRRGGBBAA per palette index. */
  palette: number[];
  /** Sorted by name when written. */
  sprites: Record<string, ArtSprite>;
}

// ---------------------------------------------------------------------------
// Manifest: atelier-manifest.json
// ---------------------------------------------------------------------------

export interface ManifestSprite {
  name: string;
  type: SpriteType;
  fingerprint: string;
  source: string;
}

export interface ArtManifest {
  format: "atelier-manifest";
  version: 1;
  game: string;
  generator: string;
  exportedAt: string;
  sprites: ManifestSprite[];
  /** Coded sprites that now come from Atelier. */
  overrides: string[];
}

// ---------------------------------------------------------------------------
// Slots in a connected game project
// ---------------------------------------------------------------------------

/**
 * Draft: not ready to go out. Ready: goes out on the next export.
 * Exported: matches what is in the game folder. Changed: edited since export.
 * InGameCode: the game keeps its coded art (nothing is written).
 */
export type SlotStatus = "inGameCode" | "draft" | "ready" | "exported" | "changed";

export const SLOT_STATUS_LABEL: Record<SlotStatus, string> = {
  inGameCode: "In game code",
  draft: "Draft",
  ready: "Ready",
  exported: "Exported",
  changed: "Changed since export",
};

export interface GameSlot {
  name: string;
  category?: string;
  spec: SlotSpec;
  status: SlotStatus;
  /** The sprite document holding Atelier's art for this slot. */
  docId?: string;
  /** Fingerprint of what was last written to the game folder. */
  exportedFingerprint?: string;
}

/** Stored on a sprite document that belongs to a game slot. */
export interface GameSpriteMeta {
  projectId: string;
  slot: string;
  spec: SlotSpec;
}
