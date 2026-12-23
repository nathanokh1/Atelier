import type { LayerGraph, RasterSource } from "../layer-graph";
import type { PixelImage } from "../file-io/pixel-ops";
import { TRANSPARENT_INDEX } from "./types";

/** Reads a layer bitmap into RGBA. The browser passes readPixelImage; tests pass their own. */
export type PixelReader = (source: RasterSource) => PixelImage;

/** "#RGB", "#RRGGBB" or "#RRGGBBAA" → 0xRRGGBBAA. */
export function hexToRgba32(hex: string): number {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (h.length === 6) h += "ff";
  if (!/^[0-9a-fA-F]{8}$/.test(h)) throw new Error(`Bad color "${hex}"`);
  return parseInt(h, 16) >>> 0;
}

export function rgba32ToHex(value: number): string {
  return "#" + (value >>> 0).toString(16).padStart(8, "0");
}

/**
 * Map RGBA pixels to palette indexes. Pixels with alpha below 128 become
 * transparent (255). Exact matches win; anything else snaps to the nearest
 * palette color so off-palette pixels never break an export.
 */
export function quantize(rgba: ArrayLike<number>, palette: number[]): { indexes: Uint8Array; offPalette: number } {
  if (palette.length > 255) throw new Error("A game palette can hold at most 255 colors");
  const count = Math.floor(rgba.length / 4);
  const indexes = new Uint8Array(count);
  const exact = new Map<number, number>();
  palette.forEach((c, i) => {
    const rgb = c >>> 8;
    if (!exact.has(rgb)) exact.set(rgb, i);
  });
  const nearest = new Map<number, number>();
  let offPalette = 0;
  for (let p = 0; p < count; p++) {
    const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2], a = rgba[p * 4 + 3];
    if (a < 128) {
      indexes[p] = TRANSPARENT_INDEX;
      continue;
    }
    const rgb = ((r << 16) | (g << 8) | b) >>> 0;
    const hit = exact.get(rgb);
    if (hit !== undefined) {
      indexes[p] = hit;
      continue;
    }
    offPalette++;
    let best = nearest.get(rgb);
    if (best === undefined) {
      let bestDist = Infinity;
      best = 0;
      palette.forEach((c, i) => {
        const dr = ((c >>> 24) & 255) - r, dg = ((c >>> 16) & 255) - g, db = ((c >>> 8) & 255) - b;
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      nearest.set(rgb, best);
    }
    indexes[p] = best;
  }
  return { indexes, offPalette };
}

export function indexesToRgba(indexes: ArrayLike<number>, palette: number[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(indexes.length * 4);
  for (let p = 0; p < indexes.length; p++) {
    const i = indexes[p];
    if (i === TRANSPARENT_INDEX || i >= palette.length) continue;
    const c = palette[i];
    out[p * 4] = (c >>> 24) & 255;
    out[p * 4 + 1] = (c >>> 16) & 255;
    out[p * 4 + 2] = (c >>> 8) & 255;
    out[p * 4 + 3] = c & 255;
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: ArrayLike<number>): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** Source-over one RGBA image onto another at an integer offset. */
function blendOnto(dst: Uint8ClampedArray, dw: number, dh: number, src: PixelImage, ox: number, oy: number, alpha: number): void {
  for (let y = 0; y < src.height; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= dw) continue;
      const s = (y * src.width + x) * 4;
      const sa = (src.data[s + 3] / 255) * alpha;
      if (sa <= 0) continue;
      const d = (ty * dw + tx) * 4;
      const da = dst[d + 3] / 255;
      const oa = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        dst[d + c] = Math.round((src.data[s + c] * sa + dst[d + c] * da * (1 - sa)) / oa);
      }
      dst[d + 3] = Math.round(oa * 255);
    }
  }
}

/**
 * Flatten visible raster layers for one frame. `onlyLayerIds` limits it to
 * those layers (Parts export one image per layer). `replace` swaps a layer's
 * pixels for a full-canvas image (shared parts use the shared sprite's art).
 */
export function compositeFrame(
  graph: LayerGraph,
  frameId: string,
  read: PixelReader,
  onlyLayerIds?: string[],
  replace?: Map<string, PixelImage>,
): PixelImage {
  const { width, height } = graph.getCanvasSize();
  const data = new Uint8ClampedArray(width * height * 4);
  const activeFrame = graph.getActiveFrameId();
  for (const layer of graph.getLayersBottomUp()) {
    if (layer.type !== "raster" || (!onlyLayerIds && !layer.visible)) continue;
    if (onlyLayerIds && !onlyLayerIds.includes(layer.id)) continue;
    if (layer.parentId) {
      const parent = graph.getLayer(layer.parentId);
      if (parent && !parent.visible && !onlyLayerIds) continue;
    }
    const swapped = replace?.get(layer.id);
    if (swapped) {
      blendOnto(data, width, height, swapped, 0, 0, 1);
      continue;
    }
    const cel = graph.resolveCel(layer.id, frameId);
    // The active frame's newest pixels live on layer.source (see LayerGraph).
    const source = frameId === activeFrame ? layer.source : cel?.source ?? null;
    if (!source || !source.bitmap) continue;
    const img = read(source);
    const ox = Math.round(layer.transform.x + (cel?.offsetX ?? 0));
    const oy = Math.round(layer.transform.y + (cel?.offsetY ?? 0));
    blendOnto(data, width, height, img, ox, oy, layer.opacity * (cel?.opacity ?? 1));
  }
  return { width, height, data };
}

/** 32-bit FNV-1a over a string, as 8 hex digits. Stable across platforms. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
