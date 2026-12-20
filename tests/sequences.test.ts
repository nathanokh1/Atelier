import assert from "node:assert/strict";
import test from "node:test";
import { EditorEngine } from "../core/editor-engine";
import { createImage, exportCells, frameStates, getPixel, loadProject, parseHex, putPixel, saveProject, stepCaption, type RasterCodec } from "../core/file-io";
import { isPixelBitmap } from "../core/file-io/pixel-ops";
import { writePixelSource } from "../core/tools/pixel-draw-tool";
import { LayerGraph, type RasterSource } from "../core/layer-graph";

const RED = parseHex("#ff0000");

const codec: RasterCodec = {
  async encode(source) {
    assert.ok(isPixelBitmap(source.bitmap));
    const out = new Uint8Array(8 + source.bitmap.data.length);
    new DataView(out.buffer).setUint32(0, source.width, true);
    new DataView(out.buffer).setUint32(4, source.height, true);
    out.set(source.bitmap.data, 8);
    return out;
  },
  async decode(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(0, true), height: view.getUint32(4, true), bitmap: { kind: "pixels", data: new Uint8ClampedArray(bytes.subarray(8)) } };
  },
};

function red(source: RasterSource): RasterSource {
  const img = createImage(source.width, source.height);
  putPixel(img, 0, 0, RED);
  return writePixelSource(img);
}

/** The paddle from the mockup: one "base" layer, 4 idle frames. */
function paddle() {
  const engine = new EditorEngine({ width: 16, height: 8 }, "paddle");
  engine.graph.setKind("sprite");
  const base = engine.graph.createRasterLayer("base", red({ width: 16, height: 8, bitmap: null }), { x: 0, y: 0 });
  engine.graph.addLayer(base);
  for (let i = 0; i < 3; i++) engine.addFrame();
  return { engine, base: base.id };
}

test("Lv1 to Lv4 build on each other, and export writes 16 textures", () => {
  const { engine, base } = paddle();
  const seqId = engine.addSequence("upgrade", "Paddle upgrades")!;
  let steps = () => engine.graph.getSequences()[0].steps;
  for (let i = 0; i < 3; i++) engine.buildOnStep(seqId, steps()[steps().length - 1].id);
  assert.deepEqual(steps().map((s) => s.name), ["Lv1", "Lv2", "Lv3", "Lv4"]);
  assert.deepEqual(steps().map((s) => s.layerIds.length), [1, 2, 3, 4]);
  assert.equal(steps()[3].layerIds[0], base);
  const seq = engine.graph.getSequences()[0];
  const name = (id: string) => engine.graph.getLayer(id)?.name ?? "?";
  assert.equal(stepCaption(seq, steps()[0], name), "base");
  assert.equal(stepCaption(seq, steps()[1], name), "builds on Lv1 · + Lv2 layer");
  assert.equal(exportCells(engine.graph.getSequences(), engine.graph.getFrames(), null).length, 16);
  // One undo takes back Lv4 and its layer together.
  engine.undo();
  steps = () => engine.graph.getSequences()[0].steps;
  assert.equal(steps().length, 3);
  assert.equal(engine.graph.getLayers().length, 3);
});

test("Duplicate copies the step's pixels into its own layer on every frame", () => {
  const { engine } = paddle();
  const seqId = engine.addSequence("upgrade")!;
  const lv1 = engine.graph.getSequences()[0].steps[0].id;
  const copy = engine.duplicateStep(seqId, lv1)!;
  const step = engine.graph.getSequences()[0].steps[1];
  assert.deepEqual(step.layerIds, [copy]);
  const baseIds = engine.graph.getSequences()[0].steps[0].layerIds;
  for (const f of engine.graph.getFrames()) {
    assert.deepEqual(engine.readFramePixels(f.id, [copy]).data, engine.readFramePixels(f.id, baseIds).data, `frame ${f.id}`);
  }
  assert.equal(getPixel(engine.readFramePixels(engine.graph.getFrames()[0].id, [copy]), 0, 0)?.r, 255);
  engine.undo();
  assert.equal(engine.graph.getLayer(copy), undefined);
  assert.equal(engine.graph.getSequences()[0].steps.length, 1);
});

test("states × upgrades × frames, and frame-based game states", () => {
  const { engine } = paddle();
  const up = engine.addSequence("upgrade")!;
  engine.buildOnStep(up, engine.graph.getSequences()[0].steps[0].id);
  const st = engine.addSequence("state", "Damage")!;
  engine.buildOnStep(st, engine.graph.getSequences()[1].steps[0].id);
  // 2 upgrades × 2 states × 4 frames
  assert.equal(exportCells(engine.graph.getSequences(), engine.graph.getFrames(), null).length, 16);
  const frames = engine.graph.getFrames();
  assert.deepEqual(frameStates(["intact", "damage1", "damage2"], frames).map((s) => s.name), ["intact", "damage1", "damage2"]);
  assert.deepEqual(frameStates(undefined, frames), []);
});

test("show a step's layers in the workspace, one undo", () => {
  const { engine, base } = paddle();
  const seqId = engine.addSequence("upgrade")!;
  const added = engine.buildOnStep(seqId, engine.graph.getSequences()[0].steps[0].id)!;
  engine.showStepLayers([base]);
  assert.equal(engine.graph.getLayer(added)?.visible, false);
  engine.undo();
  assert.equal(engine.graph.getLayer(added)?.visible, true);
});

test("sequences survive save and reopen", async () => {
  const { engine } = paddle();
  const seqId = engine.addSequence("upgrade", "Paddle upgrades")!;
  engine.buildOnStep(seqId, engine.graph.getSequences()[0].steps[0].id);
  const opened = new LayerGraph();
  await loadProject(await saveProject(engine.graph, codec), opened, codec);
  const seq = opened.getSequences()[0];
  assert.equal(seq.name, "Paddle upgrades");
  assert.deepEqual(seq.steps.map((s) => [s.name, s.layerIds.length]), [["Lv1", 1], ["Lv2", 2]]);
});
