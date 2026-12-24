import { ReplaceLayerSourceCommand } from "../commands/raster-commands";
import { RasterSource } from "../layer-graph";
import {
  PixelImage,
  PixelInk,
  RGBA,
  drawEllipse,
  drawLine,
  drawRect,
  floodFill,
  isPixelBitmap,
  parseHex,
  strokePixels,
  toHex,
} from "../file-io/pixel-ops";
import { PointerSample, Tool, ToolContext, ToolId } from "./tool";

export type PixelToolMode = "pencil" | "eraser" | "bucket" | "line" | "rect" | "ellipse" | "eyedropper";

export interface PixelStyle {
  size: number;
  ink: PixelInk;
  symmetry: "none" | "h" | "v" | "both";
  pixelPerfect: boolean;
  opacity: number;
}

export const DEFAULT_PIXEL_STYLE: PixelStyle = {
  size: 1,
  ink: "simple",
  symmetry: "none",
  pixelPerfect: false,
  opacity: 1,
};

/** Read pixels from a canvas, an image, or a test bitmap. */
export function readPixelImage(source: RasterSource): PixelImage {
  if (isPixelBitmap(source.bitmap)) {
    return { width: source.width, height: source.height, data: source.bitmap.data };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, source.width);
  canvas.height = Math.max(1, source.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { width: canvas.width, height: canvas.height, data: new Uint8ClampedArray(canvas.width * canvas.height * 4) };
  if (source.bitmap) ctx.drawImage(source.bitmap as CanvasImageSource, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data };
}

export function writePixelSource(image: PixelImage): RasterSource {
  if (typeof document === "undefined") {
    return { width: image.width, height: image.height, bitmap: { kind: "pixels", data: image.data } };
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const copy = new Uint8ClampedArray(image.data.length);
    copy.set(image.data);
    ctx.putImageData(new ImageData(copy, image.width, image.height), 0, 0);
  }
  return { width: image.width, height: image.height, bitmap: canvas };
}

/**
 * Sprite drawing. Every stroke, fill, or shape is one Command. Photo brushes
 * are a different tool and are left alone.
 */
export class PixelDrawTool implements Tool {
  readonly id: ToolId = "pencil";
  readonly cursor = "crosshair";
  private mode: PixelToolMode = "pencil";
  private points: { x: number; y: number }[] = [];
  private before: RasterSource | null = null;
  private layerId: string | null = null;
  private drawing = false;

  constructor(
    private readonly getColor: () => string,
    private readonly setColor: (hex: string) => void,
    private readonly getStyle: () => PixelStyle = () => DEFAULT_PIXEL_STYLE,
  ) {}

  setMode(mode: PixelToolMode): void {
    this.mode = mode;
  }

  get label(): string {
    return this.mode;
  }

  get hint(): string {
    return "Draw on whole pixels. One undo step per stroke.";
  }

  onPointerDown(pt: PointerSample, ctx: ToolContext): void {
    if (ctx.graph.getKind() !== "sprite") return;
    const layer = ctx.graph.getActiveLayer();
    if (!layer || layer.locked || layer.type === "group") return;
    this.layerId = layer.id;
    this.before = layer.source;
    this.drawing = true;
    const local = this.localPixel(pt, layer, ctx);
    this.points = [local];
    if (this.mode === "eyedropper") {
      const image = readPixelImage(layer.source);
      const pixel = image.data;
      const i = (local.y * image.width + local.x) * 4;
      if (i >= 0 && i < pixel.length) {
        const color: RGBA = { r: pixel[i], g: pixel[i + 1], b: pixel[i + 2], a: pixel[i + 3] };
        this.setColor(toHex(color));
      }
      this.drawing = false;
      return;
    }
    if (this.mode === "bucket") {
      const next = floodFill(readPixelImage(layer.source), local.x, local.y, parseHex(this.getColor()), true);
      ctx.bus.dispatch(new ReplaceLayerSourceCommand(layer.id, writePixelSource(next), "Paint bucket"));
      this.drawing = false;
      return;
    }
    this.preview(ctx);
  }

  onPointerMove(pt: PointerSample, ctx: ToolContext): void {
    if (!this.drawing || !this.layerId) return;
    const layer = ctx.graph.getLayer(this.layerId);
    if (!layer) return;
    const local = this.localPixel(pt, layer, ctx);
    const last = this.points[this.points.length - 1];
    if (last && last.x === local.x && last.y === local.y) return;
    this.points.push(local);
    this.preview(ctx);
  }

  onPointerUp(_pt: PointerSample, ctx: ToolContext): void {
    if (!this.drawing || !this.layerId || !this.before) {
      this.drawing = false;
      return;
    }
    const layer = ctx.graph.getLayer(this.layerId);
    const before = this.before;
    this.drawing = false;
    if (!layer) return;
    const next = this.apply(readPixelImage(before));
    layer.source = before;
    ctx.bus.dispatch(new ReplaceLayerSourceCommand(this.layerId, writePixelSource(next), this.labelForMode()));
    this.points = [];
    this.before = null;
  }

  private labelForMode(): string {
    if (this.mode === "eraser") return "Eraser";
    if (this.mode === "line") return "Line";
    if (this.mode === "rect") return "Rectangle";
    if (this.mode === "ellipse") return "Ellipse";
    return "Pencil";
  }

  private localPixel(
    pt: PointerSample,
    layer: { transform: { x: number; y: number; scaleX: number; scaleY: number } },
    ctx: ToolContext,
  ): { x: number; y: number } {
    const doc = ctx.renderer.screenToDocument(pt.canvasX, pt.canvasY);
    const sx = layer.transform.scaleX || 1;
    const sy = layer.transform.scaleY || 1;
    return {
      x: Math.floor((doc.x - layer.transform.x) / sx),
      y: Math.floor((doc.y - layer.transform.y) / sy),
    };
  }

  private apply(base: PixelImage): PixelImage {
    const style = this.getStyle();
    const color = parseHex(this.getColor());
    color.a = Math.round(Math.min(1, Math.max(0, style.opacity)) * 255);
    const points = style.pixelPerfect ? dropCorners(this.points) : this.points;
    const a = points[0];
    const b = points[points.length - 1] ?? a;
    if (!a || !b) return base;
    const shape = (img: PixelImage, p: { x: number; y: number }, q: { x: number; y: number }) => {
      if (this.mode === "line") return drawLine(img, p.x, p.y, q.x, q.y, color, false);
      if (this.mode === "rect") return drawRect(img, p.x, p.y, q.x - p.x, q.y - p.y, color, false);
      return drawEllipse(img, p.x, p.y, q.x - p.x, q.y - p.y, color, false);
    };
    if (this.mode === "line" || this.mode === "rect" || this.mode === "ellipse") {
      let out = base;
      for (const [p, q] of mirrorSegments(a, b, base.width, base.height, style.symmetry)) {
        out = shape(out, p, q);
      }
      return out;
    }
    const stamped = mirrorPoints(points, base.width, base.height, style.symmetry);
    return strokePixels(base, stamped, color, this.mode === "eraser", style.size, style.ink);
  }

  private preview(ctx: ToolContext): void {
    if (!this.before || !this.layerId) return;
    const layer = ctx.graph.getLayer(this.layerId);
    if (!layer) return;
    const next = this.apply(readPixelImage(this.before));
    layer.source = writePixelSource(next);
    ctx.renderer.refreshLayerFromBitmap(layer.id);
  }
}

function dropCorners(points: { x: number; y: number }[]): { x: number; y: number }[] {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const corner = a.x !== c.x && a.y !== c.y && (a.x === b.x || a.y === b.y) && (b.x === c.x || b.y === c.y);
    if (!corner) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

function mirrorPoints(
  points: { x: number; y: number }[],
  width: number,
  height: number,
  symmetry: PixelStyle["symmetry"],
): { x: number; y: number }[] {
  const out = [...points];
  const mx = (p: { x: number; y: number }) => ({ x: width - 1 - p.x, y: p.y });
  const my = (p: { x: number; y: number }) => ({ x: p.x, y: height - 1 - p.y });
  if (symmetry === "h" || symmetry === "both") out.push(...points.map(mx));
  if (symmetry === "v" || symmetry === "both") out.push(...points.map(my));
  if (symmetry === "both") out.push(...points.map((p) => mx(my(p))));
  return out;
}

function mirrorSegments(
  a: { x: number; y: number },
  b: { x: number; y: number },
  width: number,
  height: number,
  symmetry: PixelStyle["symmetry"],
): [{ x: number; y: number }, { x: number; y: number }][] {
  const mx = (p: { x: number; y: number }) => ({ x: width - 1 - p.x, y: p.y });
  const my = (p: { x: number; y: number }) => ({ x: p.x, y: height - 1 - p.y });
  const segs: [{ x: number; y: number }, { x: number; y: number }][] = [[a, b]];
  if (symmetry === "h" || symmetry === "both") segs.push([mx(a), mx(b)]);
  if (symmetry === "v" || symmetry === "both") segs.push([my(a), my(b)]);
  if (symmetry === "both") segs.push([mx(my(a)), mx(my(b))]);
  return segs;
}
