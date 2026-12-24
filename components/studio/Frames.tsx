"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { PixelPreview } from "@/components/game/PixelPreview";
import { cn } from "@/components/ui/cn";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import type { SlotFrames } from "@/core/game";

/** Whole-number scale when the picture fits, smaller than life when it doesn't. */
export function boxScale(image: PixelImage, maxW: number, maxH = maxW): number {
  const fit = Math.min(maxW / Math.max(1, image.width), maxH / Math.max(1, image.height));
  return fit >= 1 ? Math.floor(fit) : fit;
}

const stillPreferred = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A sprite playing at its own speed, with a pause button when it has more than one frame. */
export function PlayingSprite({ art, label, maxW, maxH, shown, onPause }: {
  art: SlotFrames;
  label: string;
  maxW: number;
  maxH: number;
  /** Hold on this frame instead of playing. */
  shown?: number | null;
  /** Called with the frame to hold, or null to play. Leave out for a preview that just plays. */
  onPause?: (frame: number | null) => void;
}) {
  const [at, setAt] = useState(0);
  const count = art.images.length;
  const held = shown ?? null;
  const index = Math.min(held ?? at, count - 1);
  useEffect(() => {
    if (held !== null || count < 2 || (!onPause && stillPreferred())) return;
    const t = setTimeout(() => setAt((i) => (i + 1) % count), Math.max(16, art.durations[at % count] ?? 100));
    return () => clearTimeout(t);
  }, [at, held, count, art, onPause]);
  const image = art.images[Math.max(0, index)];
  return (
    <div className="relative flex items-center justify-center rounded-lg bg-panel-sunken p-3" role="img" aria-label={label}>
      <PixelPreview image={image} scale={boxScale(image, maxW, maxH)} />
      {onPause && count > 1 && (
        <button type="button" aria-label={held === null ? "Pause" : "Play"} onClick={() => { if (held !== null) setAt(held); onPause(held === null ? index : null); }} className="absolute bottom-2 right-2 rounded-md border border-panel-border bg-panel p-1.5 text-ink-dim hover:text-ink">
          {held === null ? <Pause size={13} /> : <Play size={13} />}
        </button>
      )}
    </div>
  );
}

/** Frames side by side. With `max`, the rest are a "+N" that opens them all. */
export function FrameStrip({ art, name, size, max, active, onPick, onMore }: {
  art: SlotFrames;
  name: string;
  size: number;
  max?: number;
  active?: number | null;
  onPick?: (frame: number) => void;
  onMore?: () => void;
}) {
  const shown = max ? art.images.slice(0, max) : art.images;
  const more = art.images.length - shown.length;
  const box = "flex shrink-0 items-center justify-center rounded border";
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Frames of ${name}`}>
      {shown.map((image, i) => {
        const picture = <PixelPreview image={image} scale={boxScale(image, size)} />;
        const style = { width: size + 8, height: size + 8 };
        const title = `Frame ${i + 1} · ${art.durations[i]} ms`;
        return onPick ? (
          <button key={i} type="button" aria-label={`Show frame ${i + 1}`} aria-pressed={active === i} title={title} onClick={() => onPick(i)} className={cn(box, active === i ? "border-[#ffb38a]" : "border-panel-border hover:border-ink-faint")} style={style}>{picture}</button>
        ) : (
          <span key={i} title={title} data-frame className={cn(box, "border-panel-border")} style={style}>{picture}</span>
        );
      })}
      {more > 0 && (
        <button type="button" aria-label={`Show all ${art.images.length} frames of ${name}`} onClick={onMore} className={cn(box, "border-dashed border-panel-border text-xs text-ink-dim hover:text-ink")} style={{ width: size + 8, height: size + 8 }}>+{more}</button>
      )}
    </div>
  );
}
