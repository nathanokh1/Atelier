import type { PixelImage } from "@/core/file-io/pixel-ops";
import { base64ToBytes, codedParts, type HandshakeSprite } from "@/core/game";

/** The game's own pixels for a coded sprite (first frame, or its parts stacked). */
export function codedThumb(s: HandshakeSprite | undefined, all: HandshakeSprite[]): PixelImage | null {
  if (!s) return null;
  if (s.frames?.[0]?.rgba) return { width: s.width, height: s.height, data: new Uint8ClampedArray(base64ToBytes(s.frames[0].rgba)) };
  if (s.type === "parts") {
    const parts = codedParts(s, all);
    if (!parts.length) return null;
    const data = new Uint8ClampedArray(s.width * s.height * 4);
    for (const p of parts) for (let i = 0; i < data.length; i += 4) if (p.image.data[i + 3] > 127) data.set(p.image.data.subarray(i, i + 4), i);
    return { width: s.width, height: s.height, data };
  }
  return null;
}
