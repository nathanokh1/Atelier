import type { PixelImage } from "../file-io/pixel-ops";
import type { SliceMiddle, SliceRect } from "./types";

/**
 * Stretch a 9-Slice image to `width` × `height`: corners stay as drawn, edges
 * repeat along one axis, the center repeats along both. Repeating (not
 * scaling) keeps pixel art crisp. AtelierKit uses the same rule. "stretch"
 * spreads the middle's pixels over the space instead (nearest pixel); AtelierKit
 * doesn't do that yet, so exports warn about it.
 */
export function renderNineSlice(image: PixelImage, slice: SliceRect, width: number, height = image.height, middle: SliceMiddle = "repeat"): PixelImage {
  const out = new Uint8ClampedArray(width * height * 4);
  const left = slice.x, right = image.width - slice.x - slice.width;
  const top = slice.y, bottom = image.height - slice.y - slice.height;
  const mapAxis = (t: number, size: number, start: number, mid: number, end: number, srcSize: number): number => {
    if (t < start) return t;
    if (t >= size - end) return srcSize - (size - t);
    if (mid <= 0) return Math.min(srcSize - 1, start);
    if (middle === "stretch") return start + Math.floor(((t - start) * mid) / (size - start - end));
    return start + ((t - start) % mid);
  };
  for (let y = 0; y < height; y++) {
    const sy = height >= top + bottom ? mapAxis(y, height, top, slice.height, bottom, image.height) : Math.floor((y * image.height) / height);
    for (let x = 0; x < width; x++) {
      const sx = width >= left + right ? mapAxis(x, width, left, slice.width, right, image.width) : Math.floor((x * image.width) / width);
      const s = (sy * image.width + sx) * 4, d = (y * width + x) * 4;
      out[d] = image.data[s];
      out[d + 1] = image.data[s + 1];
      out[d + 2] = image.data[s + 2];
      out[d + 3] = image.data[s + 3];
    }
  }
  return { width, height, data: out };
}

/** Names for the widths a game asks for, next to the size it's drawn at. */
export function widthLabel(width: number, drawn: number): string {
  return width < drawn ? "Shrink" : width > drawn ? "Wide" : "Normal";
}
