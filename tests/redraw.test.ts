// Redrawing a sprite: what is asked for, how answers are read, and how kept frames land on the sprite.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorEngine } from "../core/editor-engine";
import { createImage, parseHex, putPixel } from "../core/file-io";
import type { PixelImage } from "../core/file-io/pixel-ops";
import { describeSprite, drawMessage, drawSystem, gridImage, indexFrames, planRedraw, readDrawing, readOrder, sizeInPrompt, withPending, type DrawOrder, type SlotSpec } from "../core/game";

const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
const events = new EventTarget();
g.window = { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) };

const dot = (hex: string, size = 4): PixelImage => {
  const img = createImage(size, size);
  putPixel(img, 1, 1, parseHex(hex));
  return img;
};
const at = (img: PixelImage, x = 1, y = 1) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], CLEAR = [0, 0, 0, 0];

function sprite(type: SlotSpec["type"] = "fixed") {
  const engine = new EditorEngine({ width: 4, height: 4 }, "ball");
  engine.loadGameSprite({ name: "ball", width: 4, height: 4, durations: [80], layers: [{ name: "Sprite", frames: [dot("#ff0000")] }], palette: null, game: { projectId: "p", slot: "ball", spec: { type, width: 4, height: 4 } } });
  return engine;
}
const pictures = (e: EditorEngine) => e.graph.getFrames().map((f) => at(e.readFramePixels(f.id)));

test("a size in the words counts, the last one wins, and colors and versions aren't sizes", () => {
  assert.deepEqual(sizeInPrompt("a ball, 32x32"), { width: 32, height: 32 });
  assert.deepEqual(sizeInPrompt("was 16×16\nmake it 24 by 12"), { width: 24, height: 12 });
  for (const text of ["a ball", "#102x304", "2x2 checker", "v1.5x20", "at 4x speed"]) assert.equal(sizeInPrompt(text), null, text);
});

test("a redraw keeps the size unless told, and a game's size always", () => {
  const slot = { name: "ball", width: 16, height: 16 };
  const plan = (over: Partial<Parameters<typeof planRedraw>[0]>) => planRedraw({ slot, text: "a ball", frames: 1, now: 1, ...over });
  assert.deepEqual(plan({}), { width: 16, height: 16, frames: 1 });
  const bigger = plan({ text: "a ball 32x32" });
  assert.deepEqual([bigger.width, bigger.height], [32, 32]);
  assert.match(bigger.note!, /from 16×16 to 32×32/);
  const inGame = plan({ text: "a ball 32x32", gameName: "Bricks" });
  assert.equal(inGame.width, 16);
  assert.match(inGame.note!, /Bricks expects 16×16/);
  assert.equal(plan({ text: "32x32", append: true }).width, 16, "new frames match the ones it has");
  assert.match(plan({ text: "a ball 128x128" }).problem!, /up to 96×96/);
  assert.equal(plan({ text: "a boss 96x80" }).problem, undefined, "a big boss fits one frame at a time");
  assert.match(plan({ text: "96x80", frames: 2 }).problem!, /up to 1 frame at a time/);
  assert.match(plan({ text: "a boss 96x96" }).problem!, /too many pixels/i);
  assert.match(plan({ text: "64x64", frames: 8 }).problem!, /up to 2 frames/);
  assert.match(plan({ slot: { ...slot, spec: { type: "parts", width: 16, height: 16 } } }).problem!, /parts/);
  assert.match(plan({ slot: { ...slot, spec: { type: "code", width: 16, height: 16 } } }).problem!, /code/);
  const states = { ...slot, spec: { type: "states" as const, width: 16, height: 16, states: ["ok", "cracked"] } };
  assert.equal(plan({ slot: states, frames: 9 }).frames, 2, "one per state");
  assert.ok(plan({ slot: states, append: true }).problem);
});

test("the written prompt comes from the sprite's pixels and the game", () => {
  const text = describeSprite({ name: "coin.gold", category: "Item", width: 4, height: 4, spec: { type: "frames", width: 4, height: 4 } }, { images: [dot("#ff0000"), dot("#ff0000")], durations: [80, 80] }, { motion: "spin" });
  assert.equal(text, "coin gold: an animated item sprite. 2 frames that loop, 80 ms each. The game makes it spin. Main colors: #ff0000. See-through background.");
  assert.equal(sizeInPrompt(text), null, "never changes the size by itself");
});

test("pixels survive the trip to the model's format; past 16 colors the rest snap to the nearest", () => {
  const { palette, frames } = indexFrames([dot("#ff0000"), dot("#0000ff")]);
  assert.deepEqual(frames[0], ["....", ".0..", "....", "...."]);
  const back = gridImage(frames[1].map((r) => [...r].map((c) => (c === "." ? -1 : parseInt(c, 16)))), palette);
  assert.deepEqual([at(back), at(back, 0, 0)], [BLUE, CLEAR]);
  const many = createImage(20, 1);
  for (let x = 0; x < 20; x++) putPixel(many, x, 0, parseHex(`#${(x * 12).toString(16).padStart(2, "0")}0000`));
  const small = indexFrames([many]);
  assert.equal(small.palette.length, 16);
  assert.match(small.frames[0][0], /^[0-9a-f]{20}$/);
});

const order = (over: Partial<DrawOrder> = {}): DrawOrder => ({ prompt: "x", width: 8, height: 8, frames: 1, mode: "redraw", ...over });
const rows = (n: number, w: number) => Array.from({ length: n }, () => "0".repeat(w));

test("requests are checked: sizes, frame counts and the sprite sent along", () => {
  assert.deepEqual(readOrder({}), { prompt: "A small game sprite.", width: 16, height: 16, frames: 1, mode: "redraw" });
  assert.ok("error" in readOrder({ width: 64, height: 64, frames: 3 }));
  const start = { palette: ["#ff0000"], frames: [["0."]] };
  const ok = readOrder({ width: 2, height: 1, frames: 2, mode: "append", start }) as DrawOrder;
  assert.equal(ok.mode, "append");
  assert.match(drawSystem(ok), /exactly 2 frames.*only the new frames/s);
  assert.match(drawMessage(ok), /2×1, 1 frame/);
  assert.equal((readOrder({ mode: "append", start: { palette: ["red"], frames: [["0"]] } }) as DrawOrder).start, undefined);
  assert.equal((readOrder({ mode: "append" }) as DrawOrder).mode, "redraw", "nothing to continue from");
});

test("answers: a pixel or two off is fixed and counted, anything worse is refused", () => {
  const read = (body: unknown, o = order()) => readDrawing(`Here: ${JSON.stringify(body)}`, o);
  assert.deepEqual(read({ palette: ["#000000"], rows: rows(8, 8) }), { palette: ["#000000"], frames: [rows(8, 8)], repaired: 0 });
  const off = read({ palette: ["#000000"], rows: [...rows(6, 8), "0".repeat(9)] });
  assert.ok(!("error" in off));
  assert.equal(off.repaired, 2);
  assert.ok(off.frames[0].length === 8 && off.frames[0].every((r) => r.length === 8));
  for (const bad of [{ palette: ["#000000"], rows: rows(8, 5) }, { palette: ["#000000"], rows: rows(4, 8) }, { palette: ["red"], rows: rows(8, 8) }, { palette: [], rows: rows(8, 8) }, { palette: ["#000000"] }]) assert.ok("error" in read(bad), JSON.stringify(bad));
  assert.match((read({ palette: ["#000000"], frames: [rows(8, 8)] }, order({ frames: 3 })) as { error: string }).error, /1 of 3 frames/);
  assert.ok("error" in readDrawing("sorry", order()));
});

test("new frames go after the last one as one undo step", () => {
  const e = sprite();
  e.applyFrames({ mode: "append", width: 4, height: 4, images: [dot("#0000ff"), dot("#ff0000")], animate: true });
  assert.deepEqual(pictures(e), [RED, BLUE, RED]);
  assert.deepEqual(e.graph.getFrames().map((f) => f.durationMs), [80, 80, 80]);
  assert.equal(e.graph.getMeta().game!.spec.type, "frames");
  assert.equal(e.graph.getLayers().length, 1);
  e.applyFrames({ mode: "append", width: 4, height: 4, images: [dot("#0000ff")] });
  assert.equal(new Set(e.graph.getFrames().map((f) => f.id)).size, 4, "a second result right behind it");
  e.undo();
  e.undo();
  assert.deepEqual(pictures(e), [RED]);
  assert.equal(e.graph.getMeta().game!.spec.type, "fixed");
  e.redo();
  assert.deepEqual(pictures(e), [RED, BLUE, RED]);
});

test("a new version replaces every frame, can change the size, and undoes whole", () => {
  const e = sprite("frames");
  e.addFrame();
  e.addFrame();
  e.applyFrames({ mode: "replace", width: 6, height: 6, images: [dot("#0000ff", 6), dot("#0000ff", 6)] });
  assert.deepEqual(pictures(e), [BLUE, BLUE]);
  assert.deepEqual(e.graph.getCanvasSize(), { width: 6, height: 6 });
  assert.deepEqual([e.graph.getMeta().game!.spec.width, e.graph.getMeta().game!.spec.height], [6, 6]);
  e.undo();
  assert.deepEqual(pictures(e), [RED, CLEAR, CLEAR]);
  assert.deepEqual(e.graph.getCanvasSize(), { width: 4, height: 4 });
});

test("a sprite with several layers keeps them: hidden by a new version, untouched by new frames", () => {
  const layered = () => {
    const e = sprite();
    e.graph.addLayer(e.graph.createRasterLayer("shine", { width: 4, height: 4, bitmap: { kind: "pixels", data: dot("#ff0000").data } }, { x: 0, y: 0 }));
    return e;
  };
  const a = layered();
  a.applyFrames({ mode: "replace", width: 4, height: 4, images: [dot("#0000ff")] });
  assert.deepEqual(pictures(a), [BLUE]);
  assert.deepEqual(a.graph.getLayers().map((l) => l.visible).sort(), [false, false, true]);
  a.undo();
  assert.deepEqual([pictures(a), a.graph.getLayers().length], [[RED], 2]);
  const b = layered();
  b.applyFrames({ mode: "append", width: 4, height: 4, images: [dot("#0000ff")] });
  assert.deepEqual(pictures(b), [RED, BLUE]);
  assert.ok(b.graph.getLayers().every((l) => l.visible));
  b.undo();
  assert.deepEqual([pictures(b), b.graph.getLayers().length], [[RED], 2]);
});

test("Keep: results wait on the sprite in order, and the Library shows them already", async () => {
  const [{ createGameProject, getProject }, { keepInLibrary }] = await Promise.all([import("../state/projects"), import("../state/review-inbox")]);
  const p = createGameProject({ name: "K", palette: [], slots: [{ id: "s", name: "ball", category: "Item", width: 4, height: 4, plan: "new", status: "ready", sequence: "still", prompt: "my words" }] });
  const slot = () => getProject(p.id)!.slots[0];
  const cell = (n: number) => Array.from({ length: 4 }, (_, y) => Array.from({ length: 4 }, (_, x) => (x === 1 && y === 1 ? n : -1)));
  const base = { projectId: p.id, slotId: "s", name: "ball", category: "Item", width: 4, height: 4, sequence: "still" as const, prompt: "", palette: ["#ff0000", "#0000ff"] };
  const art = { images: [dot("#ff0000")], durations: [80] };
  keepInLibrary({ ...base, grid: cell(1), frames: [cell(1)], mode: "append", animate: true });
  assert.equal(slot().status, "changed");
  assert.equal(slot().prompt, "my words", "Atelier's own description never replaces the user's");
  assert.equal(slot().spec?.type, "frames");
  assert.deepEqual(withPending(art, slot())!.images.map((i) => at(i)), [RED, BLUE]);
  keepInLibrary({ ...base, grid: cell(1), frames: [cell(1)], mode: "append" });
  assert.deepEqual(withPending(art, slot())!.images.map((i) => at(i)), [RED, BLUE, BLUE]);
  // A plain draft kept on top changes the first picture, not the frames waiting behind it.
  keepInLibrary({ ...base, grid: cell(1) });
  assert.deepEqual(withPending(art, slot())!.images.map((i) => at(i)), [BLUE, BLUE, BLUE]);
  // A new version replaces everything waiting.
  keepInLibrary({ ...base, width: 6, height: 6, grid: cell(0), frames: [cell(0), cell(1)], mode: "replace" });
  assert.equal(slot().pendingFrames!.length, 1);
  assert.deepEqual([slot().width, slot().spec?.width], [6, 6]);
  assert.deepEqual(withPending(art, slot())!.images.map((i) => at(i)), [RED, BLUE]);
});

test("bulk changes undo only what they changed", async () => {
  const { addSlotLabel, createGameProject, getProject, updateSlots } = await import("../state/projects");
  const make = (id: string) => ({ id, name: id, category: "Item", width: 4, height: 4, plan: "new" as const, status: "in-progress" as const, sequence: "still" as const });
  const p = createGameProject({ name: "B", palette: [], slots: [make("a"), { ...make("b"), status: "ready" as const }, make("c")] });
  const slots = () => getProject(p.id)!.slots;
  const done = updateSlots(p.id, ["a", "b"], (s) => { s.status = "ready"; });
  assert.equal(done.changed, 1, "b already was");
  addSlotLabel(p.id, "a", "later");
  done.undo();
  assert.deepEqual(slots().map((s) => s.status), ["in-progress", "ready", "in-progress"]);
  assert.deepEqual(slots()[0].labels, ["later"], "what came after stays");
  const archive = updateSlots(p.id, ["a"], (s) => { s.archived = true; });
  archive.undo();
  assert.ok(!("archived" in slots()[0]));
});

test("a failed draw that was paid for counts toward the cap, at the price of the model used", async () => {
  const [{ drawSprite }, { loadAi, saveAi }] = await Promise.all([import("../components/home/ai-draw"), import("../components/home/ai-settings")]);
  saveAi({ ...loadAi(), anthropicKey: "sk-ant-test", useOpenai: false, model: "haiku", monthlyCap: 10, spentCents: 0 });
  g.fetch = async () => new Response(JSON.stringify({ error: "The pixel grid was the wrong size.", inputTokens: 1_000_000, outputTokens: 100_000 }), { status: 422 });
  assert.match((await drawSprite({ prompt: "x", width: 8, height: 8 })).error!, /wrong size/);
  assert.equal(loadAi().spentCents, 150); // Haiku 4.5: $1 in + $0.50 out
});

test("the draft route: several frames, a refusal and a cut-off answer", async () => {
  const [{ POST }, { NextRequest }] = await Promise.all([import("../app/api/sprite-draft/route"), import("next/server")]);
  const real = g.fetch;
  let sent: { max_tokens: number; system: string } | undefined;
  const ask = async (answer: unknown, stop_reason: string, body = {}) => {
    g.fetch = async (_: string, init: { body: string }) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(answer) }], stop_reason, usage: { input_tokens: 5, output_tokens: 7 } })); };
    const res = await POST(new NextRequest("http://localhost/api/sprite-draft", { method: "POST", body: JSON.stringify({ apiKey: "sk-ant-test", prompt: "x", width: 8, height: 8, ...body }) }));
    return { status: res.status, data: await res.json() };
  };
  const two = await ask({ palette: ["#000000"], frames: [rows(8, 8), rows(8, 8)] }, "end_turn", { frames: 2 });
  assert.equal(two.status, 200);
  assert.equal(two.data.frames.length, 2);
  assert.deepEqual(two.data.grid.rows, rows(8, 8), "older callers read the first frame");
  assert.ok(sent!.max_tokens >= 16_000);
  const cut = await ask({}, "max_tokens");
  assert.match(cut.data.error, /too long/);
  assert.equal(cut.data.outputTokens, 7, "still counted");
  assert.match((await ask({}, "refusal")).data.error, /declined/);
  g.fetch = real;
});

test("a kept animation brings its move names, and one undo takes them off", () => {
  const e = sprite();
  const tags = [{ name: "stand", from: 1, to: 1 }, { name: "walk", from: 2, to: 3 }];
  e.applyFrames({ mode: "replace", width: 4, height: 4, animate: true, durations: [200, 110, 90], tags, images: [dot("#ff0000"), dot("#0000ff"), dot("#ff0000")] });
  const ids = e.graph.getFrames().map((f) => f.id);
  assert.deepEqual(e.graph.getFrames().map((f) => f.durationMs), [200, 110, 90]);
  assert.deepEqual(e.graph.getTags().map((t) => [t.name, ids.indexOf(t.fromFrameId) + 1, ids.indexOf(t.toFrameId) + 1]), [["stand", 1, 1], ["walk", 2, 3]]);
  e.undo();
  assert.equal(e.graph.getTags().length, 0);
  assert.equal(e.graph.getFrames().length, 1);
});
