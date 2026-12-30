import assert from "node:assert/strict";
import test from "node:test";
import { shortcut } from "../core/shortcut";
import { MoveTool } from "../core/tools/move-tool";

test("shortcuts are written the way each computer writes them", () => {
  assert.equal(shortcut("mod+S", true), "⌘S");
  assert.equal(shortcut("mod+shift+Z", true), "⇧⌘Z");
  assert.equal(shortcut("mod+S", false), "Ctrl+S");
  assert.equal(shortcut("mod+click", false), "Ctrl+click");
  assert.equal(shortcut("alt+N", false), "Alt+N");
});

/** Drags a 10x10 layer from (0.5, 0) and says where it lands. */
function move(to: { x: number; y: number }, edges: boolean, pixels: boolean): { x: number; y: number } {
  const layer = { id: "a", type: "raster", locked: false, source: { width: 10, height: 10 }, transform: { x: 200.5, y: 200, scaleX: 1, scaleY: 1, rotation: 0 } };
  let landed = { x: layer.transform.x, y: layer.transform.y };
  const ctx = {
    graph: { getActiveLayer: () => layer, getLayer: () => layer, setActiveLayer: () => undefined, getKind: () => "photo", getCanvasSize: () => ({ width: 1000, height: 1000 }) },
    renderer: { hitTestLayer: () => true, hitTest: () => "a", screenToDocument: (x: number, y: number) => ({ x, y }), getViewport: () => ({ zoom: 1 }), setSnapLines: () => undefined, setPreviewOffset: () => undefined, clearPreview: () => undefined },
    bus: { dispatch: (c: { dx?: number; dy?: number }) => { const m = c as unknown as Record<string, number>; landed = { x: layer.transform.x + (m.dx ?? 0), y: layer.transform.y + (m.dy ?? 0) }; } },
  };
  const tool = new MoveTool(() => edges, () => pixels);
  const at = (x: number, y: number) => ({ canvasX: x, canvasY: y, shiftKey: false, altKey: false });
  tool.onPointerDown(at(0, 0) as never, ctx as never);
  tool.onPointerMove(at(to.x, to.y) as never, ctx as never);
  tool.onPointerUp(at(to.x, to.y) as never, ctx as never);
  return landed;
}

test("Snap to pixels and Snap to edges do something, and only when on", () => {
  assert.deepEqual(move({ x: 30.3, y: 0 }, false, true), { x: 231, y: 200 });
  assert.deepEqual(move({ x: 30.25, y: 0 }, false, false), { x: 230.75, y: 200 });
  assert.deepEqual(move({ x: -198, y: 50 }, true, false), { x: 0, y: 250 });
  assert.deepEqual(move({ x: -198, y: 50 }, false, false), { x: 2.5, y: 250 });
});
