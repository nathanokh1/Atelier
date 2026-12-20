import { ToolId } from "./tool";

export type WorkspaceId = "photo" | "pixel";

/** Photo keeps the keys the editor already shipped with. */
export const photoKeymap: Record<string, ToolId> = {
  v: "move",
  t: "transform",
  m: "select",
  l: "lasso",
  w: "wand",
  c: "crop",
  b: "brush",
  p: "pencil",
  e: "eraser",
  n: "pen",
  k: "clone",
  j: "heal",
  h: "hand",
};

/** Pixel uses the Aseprite letters. Shared keys (move, hand) stay shared. */
export const pixelKeymap: Record<string, ToolId> = {
  v: "move",
  m: "select",
  q: "lasso",
  b: "pencil",
  e: "eraser",
  l: "line",
  u: "rect",
  o: "ellipse",
  g: "bucket",
  i: "eyedropper",
  w: "wand",
  h: "hand",
};

export function toolForKey(workspace: WorkspaceId, key: string): ToolId | null {
  const map = workspace === "pixel" ? pixelKeymap : photoKeymap;
  return map[key.toLowerCase()] ?? null;
}

export const PIXEL_RAIL: ToolId[] = [
  "pencil", "eraser", "eyedropper", "bucket", "line", "rect", "ellipse", "select", "ellipse-select", "lasso", "wand", "move", "hand",
];
