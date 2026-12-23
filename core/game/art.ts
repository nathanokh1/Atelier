import type { LayerGraph } from "../layer-graph";
import type { PixelImage } from "../file-io/pixel-ops";
import { compositeFrame, fnv1a, hexToRgba32, PixelReader, quantize } from "./pixels";
import { rlePack } from "./rle";
import type { ArtFrame, ArtSprite, GameSlot, HandshakePalette, SlotSpec } from "./types";

export interface BuildResult {
  sprite: ArtSprite | null;
  errors: string[];
  warnings: string[];
}

/** Current art for a sprite's shared parts, by part name, already in this sprite's colors (see sharedPartImage). */
export type SharedArt = Map<string, PixelImage>;

/** The sprites that reuse `name` as a shared part. Editing it changes all of them. */
export function sharedBy(slots: Pick<GameSlot, "name" | "spec" | "archived">[], name: string): string[] {
  return slots.filter((s) => !s.archived && s.spec?.parts?.some((p) => p.shared === name)).map((s) => s.name);
}

export function paletteToRgba32(palette: HandshakePalette): number[] {
  return palette.colors.map(hexToRgba32);
}

function packImage(image: PixelImage, palette: number[], warnings: string[], label: string): number[] {
  const { indexes, offPalette } = quantize(image.data, palette);
  if (offPalette > 0) warnings.push(`${label}: ${offPalette} pixel(s) were not palette colors and snapped to the nearest one`);
  return rlePack(indexes);
}

/**
 * Turn a sprite document into the art the game reads, following its slot type.
 * Returns errors instead of throwing so the export dialog can list them.
 */
export function buildArtSprite(
  graph: LayerGraph,
  spec: SlotSpec,
  palette: HandshakePalette,
  read: PixelReader,
  sharedArt: SharedArt = new Map(),
): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (spec.type === "code") return { sprite: null, errors: ["Code only sprites are never exported"], warnings };

  const colors = paletteToRgba32(palette);
  const size = graph.getCanvasSize();
  if (size.width !== spec.width || size.height !== spec.height) {
    errors.push(`Canvas is ${size.width}×${size.height}, the game expects ${spec.width}×${spec.height}`);
  }
  const frames = graph.getFrames();
  const frameArt = (frameId: string, durationMs: number, label: string): ArtFrame => ({
    durationMs,
    pixels: packImage(compositeFrame(graph, frameId, read), colors, warnings, label),
  });

  const sprite: ArtSprite = { type: spec.type, width: size.width, height: size.height, frames: [] };

  switch (spec.type) {
    case "fixed":
      sprite.frames = [frameArt(frames[0].id, frames[0].durationMs, "Frame 1")];
      break;
    case "frames":
      sprite.frames = frames.map((f, i) => frameArt(f.id, f.durationMs, `Frame ${i + 1}`));
      sprite.tags = [{ name: "default", from: 0, to: frames.length - 1 }];
      break;
    case "nineSlice": {
      sprite.frames = [frameArt(frames[0].id, frames[0].durationMs, "Frame 1")];
      const slice = spec.slice;
      if (!slice) {
        errors.push("Set the 9-Slice guides before exporting");
      } else if (
        slice.width < 1 || slice.height < 1 || slice.x < 0 || slice.y < 0 ||
        slice.x + slice.width > size.width || slice.y + slice.height > size.height
      ) {
        errors.push("The 9-Slice center is outside the sprite");
      } else {
        sprite.slice = { ...slice };
        if (spec.middle === "stretch") {
          sprite.middle = "stretch";
          warnings.push("Middle: stretch shows in Atelier only. AtelierKit still repeats the middle in the game");
        }
      }
      if (spec.widths?.length) sprite.widths = [...spec.widths].sort((a, b) => a - b);
      break;
    }
    case "states": {
      const states = spec.states ?? [];
      if (states.length === 0) errors.push("A States sprite needs at least one state");
      if (frames.length < states.length) {
        errors.push(`${states.length} states but only ${frames.length} frame(s): draw one cel per state`);
      }
      sprite.states = [...states];
      sprite.frames = states
        .map((name, i) => (frames[i] ? frameArt(frames[i].id, frames[i].durationMs, name) : null))
        .filter((f): f is ArtFrame => f !== null);
      break;
    }
    case "parts": {
      const parts = spec.parts ?? [];
      if (parts.length === 0) errors.push("A Parts sprite needs at least one part");
      const layers = graph.getLayersBottomUp().filter((l) => l.type === "raster");
      const frameId = frames[0].id;
      const replace = new Map<string, PixelImage>();
      for (const part of parts) {
        const layer = layers.find((l) => l.name === part.name);
        const image = part.shared ? sharedArt.get(part.name) : undefined;
        if (layer && image && image.width === size.width && image.height === size.height) replace.set(layer.id, image);
      }
      sprite.parts = [];
      for (const part of parts) {
        const layer = layers.find((l) => l.name === part.name);
        if (!layer) {
          errors.push(`No layer named "${part.name}" for that part`);
          continue;
        }
        const image = compositeFrame(graph, frameId, read, [layer.id], replace);
        sprite.parts.push({
          name: part.name,
          ...(part.shared ? { shared: part.shared } : {}),
          pixels: packImage(image, colors, warnings, part.name),
        });
      }
      // The whole sprite too, so a game can draw it without combining parts.
      sprite.frames = [{
        durationMs: frames[0].durationMs,
        pixels: packImage(compositeFrame(graph, frameId, read, undefined, replace), colors, warnings, "Combined"),
      }];
      break;
    }
  }

  if (spec.recolor) {
    const ramp = palette.ramps.find((r) => r.name === spec.recolor);
    if (!ramp) errors.push(`The palette has no ramp named "${spec.recolor}"`);
    else sprite.recolor = [...ramp.indexes];
  }

  return { sprite: errors.length ? null : sprite, errors, warnings };
}

/** Key order is fixed so the same art always gives the same text. */
export function canonicalSprite(sprite: ArtSprite): ArtSprite {
  const out: ArtSprite = { type: sprite.type, width: sprite.width, height: sprite.height, frames: sprite.frames.map((f) => ({ durationMs: f.durationMs, pixels: [...f.pixels] })) };
  if (sprite.tags?.length) out.tags = sprite.tags.map((t) => ({ name: t.name, from: t.from, to: t.to }));
  if (sprite.slice) out.slice = { x: sprite.slice.x, y: sprite.slice.y, width: sprite.slice.width, height: sprite.slice.height };
  if (sprite.middle === "stretch") out.middle = "stretch";
  if (sprite.widths?.length) out.widths = [...sprite.widths];
  if (sprite.states?.length) out.states = [...sprite.states];
  if (sprite.parts?.length) out.parts = sprite.parts.map((p) => ({ name: p.name, ...(p.shared ? { shared: p.shared } : {}), pixels: [...p.pixels] }));
  if (sprite.recolor?.length) out.recolor = [...sprite.recolor];
  return out;
}

export function spriteFingerprint(sprite: ArtSprite, palette: number[]): string {
  return fnv1a(JSON.stringify({ sprite: canonicalSprite(sprite), palette }));
}
