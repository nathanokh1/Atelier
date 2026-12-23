import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { SetGameMetaCommand } from "../core/commands";
import { createImage, isPixelBitmap, loadProject, parseHex, putPixel, RasterCodec, saveProject } from "../core/file-io";
import type { PixelImage } from "../core/file-io/pixel-ops";
import { LayerGraph, RasterSource } from "../core/layer-graph";
import {
  ART_JSON_FILE,
  ART_SWIFT_FILE,
  Handshake,
  HandshakeError,
  MANIFEST_FILE,
  TRANSPARENT_INDEX,
  buildArtSprite,
  buildExportBatch,
  SlotSpec,
  sharedBy,
  sharedPartImage,
  spriteFingerprint,
  widthLabel,
  bytesToBase64,
  codedParts,
  developerInstructions,
  generateArtJson,
  generateSwift,
  mergeSlots,
  readHandshake,
  slotSpec,
  quantize,
  renderNineSlice,
  rlePack,
  rleUnpack,
  statusForFingerprint,
  statusesAfterExport,
} from "../core/game";

const read = (source: RasterSource): PixelImage => {
  assert.ok(isPixelBitmap(source.bitmap));
  return { width: source.width, height: source.height, data: source.bitmap.data };
};

const PALETTE = { name: "Test", colors: ["#000000", "#ff0000", "#00ff00", "#0000ff", "#ffffff"], ramps: [{ name: "row", indexes: [1, 2, 3] }] };

function image(w: number, h: number, paint: (x: number, y: number) => string | null): PixelImage {
  const img = createImage(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = paint(x, y);
    if (c) putPixel(img, x, y, parseHex(c));
  }
  return img;
}

function src(img: PixelImage): RasterSource {
  return { width: img.width, height: img.height, bitmap: { kind: "pixels", data: img.data } };
}

function sprite(w: number, h: number, layers: { name: string; frames: PixelImage[] }[]): LayerGraph {
  const g = new LayerGraph({ width: w, height: h }, "s");
  g.setKind("sprite");
  const frameCount = Math.max(...layers.map((l) => l.frames.length));
  for (let i = 1; i < frameCount; i++) g.addFrame();
  const frames = g.getFrames();
  for (const l of layers) {
    const layer = g.createRasterLayer(l.name, src(l.frames[0]));
    g.addLayer(layer);
    l.frames.forEach((f, i) => {
      g.setActiveFrame(frames[i].id);
      g.replaceLayerSource(layer.id, src(f));
    });
  }
  g.setActiveFrame(frames[0].id);
  return g;
}

test("RLE packs runs and splits runs longer than 255", () => {
  const values = [...Array(300).fill(1), 2, 2, TRANSPARENT_INDEX];
  const packed = rlePack(values);
  assert.deepEqual(packed, [255, 1, 45, 1, 2, 2, 1, 255]);
  assert.deepEqual([...rleUnpack(packed, values.length)], values);
});

test("quantize keeps exact colors, snaps the rest and clears low alpha", () => {
  const pal = [0x000000ff, 0xff0000ff];
  const { indexes, offPalette } = quantize([255, 0, 0, 255, 250, 10, 0, 255, 9, 9, 9, 10], pal);
  assert.deepEqual([...indexes], [1, 1, TRANSPARENT_INDEX]);
  assert.equal(offPalette, 1);
});

const handshake: Handshake = {
  format: "atelier-handshake",
  version: 1,
  game: { name: "Bap", engine: "spritekit", language: "swift" },
  palette: PALETTE,
  sprites: [
    { name: "paddle", type: "nineSlice", width: 12, height: 3, widths: [22, 32, 48] },
    { name: "brick.tough", type: "states", width: 4, height: 2, states: ["intact", "damage1", "damage2"], recolor: "row" },
    { name: "pill.shell.good", type: "fixed", width: 4, height: 2, frames: [{ durationMs: 100, rgba: bytesToBase64(image(4, 2, () => "#00ff00").data) }] },
    { name: "pill.icon.slow", type: "parts", width: 4, height: 2, parts: [{ name: "shell", shared: "pill.shell.good" }, { name: "icon" }], motion: "roll" },
    { name: "coin", type: "frames", width: 2, height: 2 },
    { name: "danger.line", type: "code", width: 1, height: 1 },
  ],
};

test("a handshake creates slots with the right types", () => {
  const parsed = readHandshake(JSON.stringify(handshake));
  const slots = mergeSlots([], parsed);
  assert.deepEqual(slots.map((s) => [s.name, slotSpec(s).type, s.status, s.plan]), [
    ["paddle", "nineSlice", "in-game-code", "keep"],
    ["brick.tough", "states", "in-game-code", "keep"],
    ["pill.shell.good", "fixed", "in-game-code", "keep"],
    ["pill.icon.slow", "parts", "in-game-code", "keep"],
    ["coin", "frames", "in-game-code", "keep"],
    ["danger.line", "code", "in-game-code", "keep"],
  ]);
  assert.deepEqual(slots[0].spec!.widths, [22, 32, 48]);
  assert.ok(slots[0].spec!.slice, "9-Slice gets a starting slice");
  assert.equal(slots[1].spec!.states?.length, 3);
  assert.ok(slots.every((s) => s.id), "every slot gets an id");

  // Re-reading keeps status and document.
  const again = mergeSlots([{ ...slots[0], status: "ready", docId: "d1" }], parsed);
  assert.equal(again[0].status, "ready");
  assert.equal(again[0].docId, "d1");
  const stretched = mergeSlots([{ ...slots[0], spec: { ...slots[0].spec!, middle: "stretch" } }], parsed);
  assert.equal(stretched[0].spec!.middle, "stretch", "a new handshake keeps the Middle choice");
});

test("bad handshakes fail with a readable message", () => {
  assert.throws(() => readHandshake("{"), HandshakeError);
  assert.throws(() => readHandshake(JSON.stringify({ ...handshake, version: 2 })), /version 2/);
  const badType = { ...handshake, sprites: [{ name: "x", type: "blob", width: 1, height: 1 }] };
  assert.throws(() => readHandshake(JSON.stringify(badType)), /unknown type/);
  const badShare = { ...handshake, sprites: [{ name: "p", type: "parts", width: 1, height: 1, parts: [{ name: "a", shared: "nope" }] }] };
  assert.throws(() => readHandshake(JSON.stringify(badShare)), /unknown sprite "nope"/);
});

test("the paddle previews at 22, 32 and 48 with its caps intact", () => {
  // 12×3: red 3 px caps, blue middle.
  const paddle = image(12, 3, (x) => (x < 3 || x >= 9 ? "#ff0000" : "#0000ff"));
  const slice = { x: 3, y: 0, width: 6, height: 3 };
  for (const w of [22, 32, 48]) {
    const out = renderNineSlice(paddle, slice, w);
    assert.equal(out.width, w);
    const at = (x: number) => [...out.data.slice(x * 4, x * 4 + 3)];
    assert.deepEqual(at(0), [255, 0, 0]);
    assert.deepEqual(at(2), [255, 0, 0]);
    assert.deepEqual(at(3), [0, 0, 255]);
    assert.deepEqual(at(w - 4), [0, 0, 255]);
    assert.deepEqual(at(w - 1), [255, 0, 0]);
  }
});

test("Middle: stretch spreads the middle, keeps the caps, and warns that the game still repeats", () => {
  // 6 wide: 1 px caps, middle red red blue blue.
  const row = ["#ffffff", "#ff0000", "#ff0000", "#0000ff", "#0000ff", "#ffffff"];
  const img = image(6, 1, (x) => row[x]);
  const slice = { x: 1, y: 0, width: 4, height: 1 };
  const reds = (out: PixelImage) => Array.from({ length: out.width }, (_, x) => (out.data[x * 4] === 255 && out.data[x * 4 + 2] === 0 ? "r" : out.data[x * 4] === 0 ? "b" : "w")).join("");
  assert.equal(reds(renderNineSlice(img, slice, 10)), "wrrbbrrbbw");
  assert.equal(reds(renderNineSlice(img, slice, 10, 1, "stretch")), "wrrrrbbbbw");
  assert.equal(reds(renderNineSlice(img, slice, 4, 1, "stretch")), "wrbw");
  assert.deepEqual([22, 32, 48].map((w) => widthLabel(w, 32)), ["Shrink", "Normal", "Wide"]);

  const doc = sprite(6, 1, [{ name: "Sprite", frames: [img] }]);
  const base: SlotSpec = { type: "nineSlice", width: 6, height: 1, slice };
  const repeat = buildArtSprite(doc, { ...base, middle: "repeat" }, PALETTE, read);
  const plain = buildArtSprite(doc, base, PALETTE, read);
  const stretch = buildArtSprite(doc, { ...base, middle: "stretch" }, PALETTE, read);
  assert.equal(spriteFingerprint(repeat.sprite!, []), spriteFingerprint(plain.sprite!, []), "repeat keeps old fingerprints");
  assert.notEqual(spriteFingerprint(stretch.sprite!, []), spriteFingerprint(plain.sprite!, []));
  assert.match(stretch.warnings.join(), /AtelierKit still repeats/);
  const swift = generateSwift({ format: "atelier-art", version: 1, game: "g", palette: [], sprites: { p: stretch.sprite! } });
  assert.doesNotMatch(swift, /middle/, "AtelierKit has no such argument yet, so the game must still build");
});

test("editing a shared sprite changes every sprite that uses it", () => {
  const slots = mergeSlots([], handshake);
  assert.deepEqual(sharedBy(slots, "pill.shell.good"), ["pill.icon.slow"]);
  assert.deepEqual(sharedBy(slots, "paddle"), []);
  const old = image(4, 2, () => "#00ff00"), icon = image(4, 2, (x, y) => (x === 1 && y === 0 ? "#000000" : null));
  const doc = sprite(4, 2, [{ name: "shell", frames: [old] }, { name: "icon", frames: [icon] }]);
  const spec = slotSpec(slots.find((s) => s.name === "pill.icon.slow")!);
  const art = buildArtSprite(doc, spec, PALETTE, read, new Map([["shell", image(4, 2, () => "#0000ff")]]));
  assert.deepEqual(art.sprite?.parts?.[0].pixels, [8, 3], "the shared part is the edited shell");
  assert.deepEqual(art.sprite?.frames[0].pixels, [1, 3, 1, 0, 6, 3], "and so is the combined sprite");

  // This pill draws the green shell in red: an edit to the shape arrives in red, new colors as drawn.
  const pill = { ...handshake.sprites[3], partImages: [{ name: "shell", rgba: bytesToBase64(image(4, 2, () => "#ff0000").data) }] };
  const edited = image(4, 2, (x) => (x === 0 ? null : x === 1 ? "#ffffff" : "#00ff00"));
  const mine = sharedPartImage(edited, pill.parts![0], pill, handshake.sprites);
  assert.deepEqual([0, 1, 2].map((x) => [...mine.data.slice(x * 4, x * 4 + 4)]), [[0, 0, 0, 0], [255, 255, 255, 255], [255, 0, 0, 255]]);
  assert.deepEqual(sharedPartImage(edited, pill.parts![0], handshake.sprites[3], handshake.sprites).data, edited.data, "no colors of its own: as drawn");
});

test("buildArtSprite follows each type", () => {
  const slots = mergeSlots([], handshake);
  const spec = (n: string) => slotSpec(slots.find((s) => s.name === n)!);

  const paddleSpec = { ...spec("paddle"), slice: { x: 3, y: 0, width: 6, height: 3 } };
  const paddle = buildArtSprite(sprite(12, 3, [{ name: "Sprite", frames: [image(12, 3, () => "#ff0000")] }]), paddleSpec, PALETTE, read);
  assert.deepEqual(paddle.errors, []);
  assert.deepEqual(paddle.sprite?.slice, { x: 3, y: 0, width: 6, height: 3 });
  assert.deepEqual(paddle.sprite?.widths, [22, 32, 48]);
  assert.deepEqual(paddle.sprite?.frames[0].pixels, [36, 1]);

  const states = [image(4, 2, () => "#ff0000"), image(4, 2, (x) => (x === 0 ? null : "#ff0000")), image(4, 2, (x) => (x < 2 ? null : "#ff0000"))];
  const brick = buildArtSprite(sprite(4, 2, [{ name: "Sprite", frames: states }]), spec("brick.tough"), PALETTE, read);
  assert.deepEqual(brick.errors, []);
  assert.deepEqual(brick.sprite?.states, ["intact", "damage1", "damage2"]);
  assert.equal(brick.sprite?.frames.length, 3, "a tough brick has 3 damage states");
  assert.deepEqual(brick.sprite?.recolor, [1, 2, 3]);
  assert.deepEqual(brick.sprite?.frames[2].pixels, [2, 255, 2, 1, 2, 255, 2, 1]);

  const tooFew = buildArtSprite(sprite(4, 2, [{ name: "Sprite", frames: states.slice(0, 2) }]), spec("brick.tough"), PALETTE, read);
  assert.match(tooFew.errors.join(), /3 states but only 2/);

  const shell = codedParts(handshake.sprites[3], handshake.sprites)[0];
  assert.equal(shell.shared, "pill.shell.good");
  const icon = image(4, 2, (x, y) => (x === 1 && y === 0 ? "#000000" : null));
  const pill = buildArtSprite(sprite(4, 2, [{ name: "shell", frames: [shell.image] }, { name: "icon", frames: [icon] }]), spec("pill.icon.slow"), PALETTE, read);
  assert.deepEqual(pill.errors, []);
  assert.deepEqual(pill.sprite?.parts?.map((p) => [p.name, p.shared ?? null]), [["shell", "pill.shell.good"], ["icon", null]]);
  assert.deepEqual(pill.sprite?.parts?.[0].pixels, [8, 2], "pill.icon.slow is drawn on the shared good shell");
  assert.deepEqual(pill.sprite?.frames[0].pixels, [1, 2, 1, 0, 6, 2]);

  const coinFrames = [image(2, 2, () => "#ffffff"), image(2, 2, (x) => (x ? "#ffffff" : null))];
  const coin = buildArtSprite(sprite(2, 2, [{ name: "Sprite", frames: coinFrames }]), spec("coin"), PALETTE, read);
  assert.equal(coin.sprite?.frames.length, 2);
  assert.deepEqual(coin.sprite?.tags, [{ name: "default", from: 0, to: 1 }]);

  const wrongSize = buildArtSprite(sprite(5, 2, [{ name: "Sprite", frames: [image(5, 2, () => null)] }]), spec("coin"), PALETTE, read);
  assert.match(wrongSize.errors.join(), /expects 2×2/);
});

test("export writes the Swift file, the json, the manifest and sources, deterministically", () => {
  const slots = mergeSlots([], handshake).map((s) => (s.name === "paddle" || s.name === "coin" ? { ...s, status: "ready" as const } : s));
  const palette = PALETTE.colors.map((c) => (parseInt(c.slice(1), 16) * 256 + 255) >>> 0);
  const entry = (name: string, w: number, h: number) => ({
    slot: slots.find((s) => s.name === name)!,
    sprite: { type: "fixed" as const, width: w, height: h, frames: [{ durationMs: 100, pixels: [w * h, 1] }] },
    source: new Uint8Array([1, 2, 3]),
  });
  const batch = buildExportBatch({ game: "Bap", palette, entries: [entry("paddle", 12, 3), entry("coin", 2, 2)], now: new Date(0) });
  assert.deepEqual([...batch.files.keys()].sort(), [ART_SWIFT_FILE, ART_JSON_FILE, MANIFEST_FILE, "Source/coin.atelier", "Source/paddle.atelier"].sort());
  assert.deepEqual(batch.manifest.overrides, ["coin", "paddle"]);
  const swift = batch.files.get(ART_SWIFT_FILE) as string;
  assert.match(swift, /enum AtelierArt \{/);
  assert.ok(swift.indexOf('"coin"') < swift.indexOf('"paddle"'), "sorted keys");
  assert.match(swift, /static let bundle = AtelierArtBundle\(palette: palette, sprites: sprites\)/);
  assert.match(swift, /0xFF0000FF/);
  const again = buildExportBatch({ game: "Bap", palette, entries: [entry("coin", 2, 2), entry("paddle", 12, 3)], now: new Date(1) });
  assert.equal(again.files.get(ART_SWIFT_FILE), swift, "same art, same Swift file");
  assert.equal(again.files.get(ART_JSON_FILE), batch.files.get(ART_JSON_FILE));
  const json = JSON.parse(batch.files.get(ART_JSON_FILE) as string);
  assert.deepEqual(Object.keys(json.sprites), ["coin", "paddle"]);

  const after = statusesAfterExport(slots, batch.fingerprints);
  assert.equal(after.find((s) => s.name === "paddle")!.status, "exported");
  assert.equal(after.find((s) => s.name === "brick.tough")!.status, "in-game-code");
  const paddle = after.find((s) => s.name === "paddle")!;
  assert.equal(statusForFingerprint(paddle, batch.fingerprints.paddle), "exported");
  assert.equal(statusForFingerprint(paddle, "deadbeef"), "changed");
});

test("Swift output covers every type's fields", () => {
  const swift = generateSwift({
    format: "atelier-art", version: 1, game: "Bap", palette: [0x112233ff],
    sprites: {
      "brick.tough": { type: "states", width: 1, height: 1, frames: [{ durationMs: 100, pixels: [1, 0] }], states: ["intact"], recolor: [0] },
      paddle: { type: "nineSlice", width: 3, height: 1, frames: [{ durationMs: 100, pixels: [3, 0] }], slice: { x: 1, y: 0, width: 1, height: 1 }, widths: [22] },
      pill: { type: "parts", width: 1, height: 1, frames: [{ durationMs: 100, pixels: [1, 0] }], parts: [{ name: "shell", shared: "pill.shell", pixels: [1, 0] }] },
    },
  });
  assert.match(swift, /kind: \.states/);
  assert.match(swift, /states: \["intact"\]/);
  assert.match(swift, /recolor: \[0\]/);
  assert.match(swift, /slice: AtelierSlice\(x: 1, y: 0, width: 1, height: 1\)/);
  assert.match(swift, /AtelierPart\(name: "shell", shared: "pill.shell", pixels:/);
  assert.equal(generateArtJson({ format: "atelier-art", version: 1, game: "g", palette: [], sprites: {} }).endsWith("\n"), true);
});

test("game slot data survives save and reopen", async () => {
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
      const v = new DataView(bytes.buffer, bytes.byteOffset);
      const width = v.getUint32(0, true), height = v.getUint32(4, true);
      return { width, height, bitmap: { kind: "pixels", data: new Uint8ClampedArray(bytes.slice(8)) } };
    },
  };
  const g = sprite(4, 2, [{ name: "Sprite", frames: [image(4, 2, () => "#ff0000")] }]);
  const meta = { projectId: "p1", slot: "brick.tough", spec: { type: "states" as const, width: 4, height: 2, states: ["a", "b"] } };
  const cmd = new SetGameMetaCommand(meta);
  cmd.execute(g);
  const blob = await saveProject(g, codec);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.equal(JSON.parse(await zip.file("manifest.json")!.async("string")).game.slot, "brick.tough");
  const reopened = new LayerGraph();
  await loadProject(new File([blob], "x.atelier"), reopened, codec);
  assert.deepEqual(reopened.getMeta().game, meta);
  cmd.undo(g);
  assert.equal(g.getMeta().game, null);
});

test("ATELIER.md names the folder and the live preview variable", () => {
  const md = developerInstructions({ game: "Bap", folder: "bap/Art/Atelier/" });
  assert.match(md, /bap\/Art\/Atelier\/atelier-handshake\.json/);
  assert.match(md, /ATELIER_ART_PATH/);
  assert.match(md, /Atelier\.texture\("paddle", width: w\) \?\? /);
});

test("a slot's document starts from the coded art, shaped by its type", async () => {
  const { starterLayers } = await import("../core/game");
  const slots = mergeSlots([], handshake);
  const pill = starterLayers(slotSpec(slots[3]), handshake.sprites[3], handshake.sprites);
  assert.deepEqual(pill.layers.map((l) => [l.name, !!l.locked]), [["shell", true], ["icon", false]]);
  assert.equal(pill.layers[0].frames[0].data[1], 255, "shared shell pixels come from pill.shell.good");
  const brick = starterLayers(slotSpec(slots[1]));
  assert.equal(brick.durations.length, 3, "one cel per state");
  const fixed = starterLayers(slotSpec(slots[2]), handshake.sprites[2]);
  assert.equal(fixed.layers[0].frames[0].data[1], 255);
});
