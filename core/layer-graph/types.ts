// Canonical data types for the LayerGraph — the in-house scene-graph abstraction
// that is the single source of truth for a Document. See TAXONOMY.md.
//
// This module is framework-agnostic on purpose: it must survive a future Tauri /
// mobile wrap and must not import React, Next.js, or pixi.js.

export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion";

export interface Transform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // radians
}

export function identityTransform(): Transform {
  return { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };
}

/** Raster pixel source for a layer. Kept as an ImageBitmap-friendly source. */
export interface RasterSource {
  width: number;
  height: number;
  bitmap: unknown;
}

export type LayerType = "raster" | "text" | "group";

export interface Layer {
  id: string;
  name: string;
  type: LayerType;
  transform: Transform;
  opacity: number; // 0..1
  blendMode: BlendMode;
  visible: boolean;
  locked: boolean;
  /** Raster / text bitmap. Groups have a 1×1 transparent placeholder. */
  source: RasterSource;
  /**
   * Optional layer mask (same dimensions as `source`). Stored as RGBA where the
   * alpha channel is the coverage (255 = fully visible, 0 = hidden). Applied
   * non-destructively at render time.
   */
  mask?: RasterSource | null;
  /** When false, the mask is ignored (kept but disabled). Defaults to true. */
  maskEnabled?: boolean;
  /** Clip this layer to the alpha of the layer directly below it. */
  clip?: boolean;
  /** For type === "text" */
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fillColor?: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  /** For type === "group" — child layer ids (paint order bottom→top). */
  childIds?: string[];
  /** If set, this layer belongs to a group. */
  parentId?: string | null;
}

export interface CanvasSize {
  width: number;
  height: number;
}

export type CanvasBackground = "transparent" | string;

export interface DocumentMeta {
  name: string;
  createdAt: number;
  modifiedAt: number;
  background?: CanvasBackground;
  /**
   * Set when this sprite is a slot in a connected game (NOK-310). Plain data
   * so the layer graph stays independent of core/game.
   */
  game?: GameSpriteMetaData | null;
}

/** Mirror of core/game GameSpriteMeta, kept structural to avoid an import cycle. */
export interface GameSpriteMetaData {
  projectId: string;
  slot: string;
  spec: {
    type: "fixed" | "frames" | "nineSlice" | "states" | "parts" | "code";
    width: number;
    height: number;
    widths?: number[];
    slice?: { x: number; y: number; width: number; height: number };
    middle?: "repeat" | "stretch";
    states?: string[];
    parts?: { name: string; shared?: string }[];
    recolor?: string;
    motion?: "roll" | "spin" | "none";
  };
}

/** Photo documents stay single-frame. Sprites can have many. */
export type DocumentKind = "photo" | "sprite";

export interface Frame {
  id: string;
  /** How long this frame shows, in milliseconds. Photos use a single frame. */
  durationMs: number;
}

/** How a Tag plays its frame range (TAXONOMY: Tag / Animation). */
export type TagDirection = "forward" | "reverse" | "pingpong";

/** A named Frame range with a loop direction, e.g. idle or walk. */
export interface FrameTag {
  id: string;
  name: string;
  fromFrameId: string;
  toFrameId: string;
  direction: TagDirection;
}

/** Upgrade: ordered steps that build on each other. State: named looks that swap in (TAXONOMY: Sequences). */
export type SequenceKind = "upgrade" | "state";

/** One slot in a Sequence: a saved list of visible layers (DECISIONS §2). */
export interface SequenceStep {
  id: string;
  name: string;
  /** Layers shown for this step, bottom to top as in the document. */
  layerIds: string[];
  /** The step this one was built from (Build on this / Branch from parent). */
  parentId?: string | null;
}

export interface Sequence {
  id: string;
  kind: SequenceKind;
  name: string;
  steps: SequenceStep[];
}

/** Another cel whose pixels this one displays and edits. */
export interface CelLink {
  layerId: string;
  frameId: string;
}

/**
 * Pixels for one Layer at one Frame. Photo code keeps reading `Layer.source`;
 * that field mirrors the active frame's resolved cel.
 */
export interface Cel {
  layerId: string;
  frameId: string;
  /** null = empty cel (nothing drawn on this frame). */
  source: RasterSource | null;
  offsetX: number;
  offsetY: number;
  opacity: number;
  linkedTo?: CelLink;
}

export interface PaletteRamp {
  name: string;
  indexes: number[];
}

export interface Palette {
  id: string;
  name: string;
  /** "#RRGGBB" or "#RRGGBBAA". */
  colors: string[];
  ramps: PaletteRamp[];
  /** Slice 2. Stored so a later palette swap does not change the file shape. */
  swaps?: { name: string; colors: string[] }[];
}

export interface PixelGridSettings {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  visible: boolean;
}

export interface PixelSettings {
  colorMode: "rgb";
  paletteOnly: boolean;
  pixelGrid: boolean;
  grid: PixelGridSettings;
}

/** Events emitted by the LayerGraph so the renderer + UI store can react. */
export type LayerGraphEvent =
  | { type: "layer-added"; layerId: string }
  | { type: "layer-removed"; layerId: string }
  | { type: "layer-updated"; layerId: string }
  | { type: "layer-reordered" }
  | { type: "active-changed"; layerId: string | null }
  | { type: "canvas-resized" }
  | { type: "graph-replaced" }
  | { type: "frame-changed"; frameId: string };

export type LayerGraphListener = (event: LayerGraphEvent) => void;
