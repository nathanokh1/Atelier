import assert from "node:assert/strict";
import test from "node:test";
import {
  AddFrameCommand,
  CommandBus,
  DeleteFrameCommand,
  DuplicateFrameCommand,
  History,
  ReplaceLayerSourceCommand,
  SetActiveFrameCommand,
  SetCelLinkCommand,
  SetFrameDurationCommand,
  SetTagsCommand,
} from "../core/commands";
import {
  RasterCodec,
  celMark,
  createImage,
  getPixel,
  isPixelBitmap,
  loadProject,
  onionNeighbors,
  parseHex,
  playOrder,
  putPixel,
  saveProject,
} from "../core/file-io";
import { FrameTag, LayerGraph, RasterSource } from "../core/layer-graph";

const RED = parseHex("#ff0000");
const BLUE = parseHex("#0000ff");

function pixels(width: number, height: number, color?: typeof RED, x = 0, y = 0): RasterSource {
  const image = createImage(width, height);
  if (color) putPixel(image, x, y, color);
  return { width, height, bitmap: { kind: "pixels", data: image.data } };
}

function read(source: RasterSource, x: number, y: number) {
  assert.ok(isPixelBitmap(source.bitmap));
  return getPixel({ width: source.width, height: source.height, data: source.bitmap.data }, x, y);
}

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

/** A 4x4 sprite with one layer and `frames` frames, frame 1 painted red at 0,0. */
function anim(frames = 4) {
  const graph = new LayerGraph({ width: 4, height: 4 }, "Idle");
  graph.setKind("sprite");
  graph.addLayer(graph.createRasterLayer("Body", pixels(4, 4, RED)));
  const bus = new CommandBus(graph, new History());
  for (let i = 1; i < frames; i++) {
    bus.dispatch(new SetActiveFrameCommand(graph.getFrames()[i - 1].id));
    bus.dispatch(new AddFrameCommand());
  }
  bus.dispatch(new SetActiveFrameCommand(graph.getFrames()[0].id));
  return { graph, bus, layer: graph.getActiveLayer()!.id, ids: () => graph.getFrames().map((f) => f.id) };
}

test("a 4-frame idle at 120 ms, and undo puts the old durations back", () => {
  const { graph, bus, ids } = anim(4);
  assert.equal(graph.getFrames().length, 4);
  bus.dispatch(new SetFrameDurationCommand(ids(), 120));
  assert.deepEqual(graph.getFrames().map((f) => f.durationMs), [120, 120, 120, 120]);
  bus.undo();
  assert.deepEqual(graph.getFrames().map((f) => f.durationMs), [100, 100, 100, 100]);
});

test("duplicate frame copies its pixels after it, and undo removes the copy", () => {
  const { graph, bus, ids } = anim(2);
  const [first] = ids();
  bus.dispatch(new DuplicateFrameCommand(first));
  assert.equal(graph.getFrames().length, 3);
  const copy = ids()[1];
  bus.dispatch(new SetActiveFrameCommand(copy));
  assert.equal(read(graph.getActiveLayer()!.source, 0, 0)?.r, 255);
  bus.undo(); // back to the first frame
  bus.undo(); // the copy goes
  assert.equal(graph.getFrames().length, 2);
  bus.redo();
  assert.equal(graph.getFrames()[1].id, copy);
});

test("link a cel across frames: edits show on both, unlink keeps a copy, undo restores", () => {
  const { graph, bus, layer, ids } = anim(3);
  const [f1, f2] = ids();
  bus.dispatch(new SetCelLinkCommand(layer, f2, { layerId: layer, frameId: f1 }));
  assert.equal(celMark(graph.getCels().find((c) => c.layerId === layer && c.frameId === f2)), "linked");
  // Paint blue on frame 2: frame 1 changes too.
  bus.dispatch(new SetActiveFrameCommand(f2));
  bus.dispatch(new ReplaceLayerSourceCommand(layer, pixels(4, 4, BLUE, 1, 1)));
  bus.dispatch(new SetActiveFrameCommand(f1));
  assert.equal(read(graph.getActiveLayer()!.source, 1, 1)?.b, 255);
  // Unlink frame 2: it keeps the blue pixel, then edits stop sharing.
  bus.dispatch(new SetCelLinkCommand(layer, f2, null));
  assert.equal(celMark(graph.getCels().find((c) => c.layerId === layer && c.frameId === f2)), "filled");
  bus.undo();
  assert.equal(celMark(graph.getCels().find((c) => c.layerId === layer && c.frameId === f2)), "linked");
});

test("deleting the frame a cel links to keeps that cel's pixels, and undo relinks it", () => {
  const { graph, bus, layer, ids } = anim(2);
  const [f1, f2] = ids();
  bus.dispatch(new SetCelLinkCommand(layer, f2, { layerId: layer, frameId: f1 }));
  bus.dispatch(new DeleteFrameCommand(f1));
  assert.equal(graph.getFrames().length, 1);
  assert.equal(read(graph.getActiveLayer()!.source, 0, 0)?.r, 255);
  bus.undo();
  assert.equal(graph.getFrames().length, 2);
  assert.equal(graph.getCels().find((c) => c.frameId === f2)?.linkedTo?.frameId, f1);
});

test("tags play forward, reverse and ping-pong, and tags are undoable", () => {
  const { graph, bus, ids } = anim(4);
  const [a, b, c, d] = ids();
  const walk: FrameTag = { id: "t1", name: "walk", fromFrameId: a, toFrameId: d, direction: "pingpong" };
  bus.dispatch(new SetTagsCommand([walk]));
  assert.deepEqual(playOrder(graph.getFrames(), walk), [a, b, c, d, c, b]);
  assert.deepEqual(playOrder(graph.getFrames(), { ...walk, direction: "reverse" }), [d, c, b, a]);
  assert.deepEqual(playOrder(graph.getFrames(), { ...walk, fromFrameId: b, toFrameId: c, direction: "forward" }), [b, c]);
  assert.deepEqual(playOrder(graph.getFrames(), null), [a, b, c, d]);
  assert.equal(graph.getTags().length, 1);
  bus.undo();
  assert.equal(graph.getTags().length, 0);
});

test("a tag whose frame is deleted hides, and comes back with undo", () => {
  const { graph, bus, ids } = anim(3);
  const [a, , c] = ids();
  bus.dispatch(new SetTagsCommand([{ id: "t", name: "idle", fromFrameId: a, toFrameId: c, direction: "forward" }]));
  bus.dispatch(new DeleteFrameCommand(c));
  assert.equal(graph.getTags().length, 0);
  bus.undo();
  assert.equal(graph.getTags().length, 1);
});

test("onion skin neighbors stop at the ends", () => {
  const { graph, ids } = anim(3);
  const [a, b, c] = ids();
  assert.deepEqual(onionNeighbors(graph.getFrames(), a), { prev: null, next: b });
  assert.deepEqual(onionNeighbors(graph.getFrames(), b), { prev: a, next: c });
  assert.deepEqual(onionNeighbors(graph.getFrames(), c), { prev: b, next: null });
});

test("tags, durations and linked cels survive save and reopen", async () => {
  const { graph, bus, layer, ids } = anim(3);
  const [a, b, c] = ids();
  bus.dispatch(new SetFrameDurationCommand([b], 250));
  bus.dispatch(new SetCelLinkCommand(layer, c, { layerId: layer, frameId: a }));
  bus.dispatch(new SetTagsCommand([{ id: "t", name: "walk", fromFrameId: a, toFrameId: c, direction: "pingpong" }]));
  const opened = new LayerGraph();
  await loadProject(await saveProject(graph, codec), opened, codec);
  assert.equal(opened.getFrames().length, 3);
  assert.equal(opened.getFrames()[1].durationMs, 250);
  assert.equal(opened.getCels().find((x) => x.frameId === c)?.linkedTo?.frameId, a);
  assert.deepEqual(opened.getTags().map((t) => [t.name, t.direction]), [["walk", "pingpong"]]);
});

test("visiting an empty frame leaves its cel empty; painting it fills it", () => {
  const { graph, bus, layer, ids } = anim(3);
  const [a, b, c] = ids();
  bus.dispatch(new SetActiveFrameCommand(c));
  bus.dispatch(new SetActiveFrameCommand(a));
  assert.equal(celMark(graph.getCels().find((x) => x.layerId === layer && x.frameId === c)), "empty");
  bus.dispatch(new SetActiveFrameCommand(b));
  bus.dispatch(new ReplaceLayerSourceCommand(layer, pixels(4, 4, BLUE)));
  bus.dispatch(new SetActiveFrameCommand(a));
  assert.equal(celMark(graph.getCels().find((x) => x.layerId === layer && x.frameId === b)), "filled");
});
