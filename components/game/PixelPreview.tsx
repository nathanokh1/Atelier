"use client";

import { useEffect, useRef } from "react";
import type { PixelImage } from "@/core/file-io/pixel-ops";
import { cn } from "@/components/ui/cn";

/** Draw RGBA pixels crisp at an integer scale on the near-black of an empty card. The editor canvas has the see-through squares. */
export function PixelPreview({
  image,
  scale,
  className,
  title,
}: {
  image: PixelImage | null;
  scale: number;
  className?: string;
  title?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !image) return;
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const copy = new Uint8ClampedArray(image.data.length);
    copy.set(image.data);
    ctx.putImageData(new ImageData(copy, image.width, image.height), 0, 0);
  }, [image]);
  if (!image) return <div className={cn("rounded bg-panel-sunken", className)} style={{ width: 16 * scale, height: 16 * scale }} />;
  return (
    <canvas
      ref={ref}
      title={title}
      className={cn("rounded-sm bg-panel-sunken", className)}
      style={{ width: image.width * scale, height: image.height * scale, imageRendering: "pixelated" }}
    />
  );
}

/** Largest integer scale that fits `max` px. */
export function fitScale(width: number, height: number, maxW: number, maxH = maxW): number {
  return Math.max(1, Math.floor(Math.min(maxW / Math.max(1, width), maxH / Math.max(1, height))));
}
