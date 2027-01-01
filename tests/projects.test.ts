// One project model (NOK-390): one store, one handshake reader, migration, schemas.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import {
  buildExportBatch,
  mergeSlots,
  paletteToRgba32,
  readHandshake,
  slotSpec,
  type ArtSprite,
  type GameSlot,
} from "../core/game";
import { planFromHandshake, readSource } from "../core/game/plan-source";
import { fromLegacyGameProject, fromLegacyPlanProject, type LegacyGameProject } from "../core/project/model";

// A tiny in-memory localStorage so the browser store runs under node.
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  get length() { return this.data.size; }
}
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();

const example = JSON.parse(readFileSync("spec/examples/atelier-handshake.example.json", "utf8"));
let n = 0;
const ids = () => `id-${++n}`;

// ---------------------------------------------------------------------------

test("one reader: the full handshake and the short form both come back full", () => {
  const full = readHandshake(JSON.stringify(example));
  assert.equal(full.format, "atelier-handshake");
  assert.equal(full.sprites.length, 7);

  const short = readHandshake({ version: 1, name: "Tiny", palette: ["#000000", "ff0000"], sprites: [{ name: "dot", width: 2, height: 1, pixels: [[1, -1]] }] });
  assert.equal(short.format, "atelier-handshake");
  assert.equal(short.game.name, "Tiny");
  assert.deepEqual(short.palette.colors, ["#000000", "#ff0000"]);
  assert.equal(short.sprites[0].type, "fixed");
  // Round trip through the plan view keeps the pixels.
  assert.deepEqual(planFromHandshake(short).sprites[0].grid, [[1, -1]]);

  assert.throws(() => readHandshake({ format: "something-else" }), /atelier-handshake/);
  assert.throws(() => readHandshake({ version: 2, name: "x", palette: ["#000000"] }), /version 2/);
});

test("readSource gives the plan view and the full handshake from one read", () => {
  const read = readSource(JSON.stringify(example));
  assert.equal(read.kind, "handshake");
  if (read.kind !== "handshake") return;
  assert.equal(read.full.game.name, "Example Breaker");
  assert.equal(read.handshake.sprites.length, 7);
  assert.equal(read.handshake.sprites[0].grid[1][1], 4, "white pixel maps to palette index 4");
});

test("connecting a game to a planned project keeps the plan and adds the coded sprites", () => {
  const planned: GameSlot[] = [
    { id: "p1", name: "paddle", category: "Item", width: 12, height: 3, plan: "replace-empty", status: "planned", sequence: "still" },
    { id: "p2", name: "laser", category: "Effect", width: 8, height: 8, plan: "new", status: "in-progress", sequence: "animation", grid: [[1]] },
    { id: "p3", name: "old.coded", category: "Item", width: 4, height: 4, plan: "keep", status: "in-game-code", sequence: "still" },
  ];
  const slots = mergeSlots(planned, readHandshake(example), ids);
  const paddle = slots.find((s) => s.name === "paddle")!;
  assert.equal(paddle.id, "p1", "the planned slot keeps its id");
  assert.equal(paddle.plan, "replace-empty");
  assert.equal(paddle.status, "planned");
  assert.equal(slotSpec(paddle).type, "nineSlice", "and gains the game's type");
  assert.ok(slots.find((s) => s.name === "laser"), "Atelier-only sprites stay");
  assert.equal(slots.find((s) => s.name === "old.coded"), undefined, "a coded sprite the game dropped goes away");
  const ball = slots.find((s) => s.name === "ball")!;
  assert.deepEqual([ball.plan, ball.status, ball.sequence], ["keep", "in-game-code", "still"]);
  assert.equal(slots.find((s) => s.name === "coin")!.sequence, "animation");
});

test("legacy planning projects migrate with their slots and folder", () => {
  const p = fromLegacyPlanProject(
    {
      id: "a",
      name: "Planner",
      connected: true,
      format: "png-json",
      linkedFolder: "C:\\games\\planner",
      palette: ["#000000"],
      slots: [{ id: "s1", name: "hero", category: "Character", width: 16, height: 16, plan: "new", status: "planned", sequence: "still" }],
    },
    ids,
  );
  assert.equal(p.game?.format, "pngJson");
  assert.equal(p.game?.folderLabel, "C:\\games\\planner");
  assert.equal(p.game?.connected, true);
  assert.equal(p.slots[0].id, "s1");

  const notes = fromLegacyPlanProject({ id: "b", name: "Notes only", slots: [] }, ids);
  assert.equal(notes.game, null, "a project with no folder and no handshake has no game link");
});

test("legacy gamepad projects migrate with statuses, documents and export history", () => {
  const legacy: LegacyGameProject = {
    id: "g",
    name: "Bap",
    format: "swift",
    folderLabel: "Art/Atelier",
    paletteChoice: "game",
    exportOnSave: true,
    handshake: {},
    lastExport: { at: "2026-12-17T00:00:00Z", files: ["AtelierArt.swift"] },
    slots: [
      { name: "ball", spec: { type: "fixed", width: 3, height: 3 }, status: "inGameCode" },
      { name: "paddle", spec: { type: "nineSlice", width: 12, height: 3, widths: [22, 32, 48] }, status: "draft", docId: "doc-1" },
      { name: "coin", spec: { type: "frames", width: 2, height: 2 }, status: "exported", exportedFingerprint: "abc" },
    ],
  };
  const p = fromLegacyGameProject(legacy, ["#000000"], ids);
  assert.equal(p.id, "g");
  assert.deepEqual(p.slots.map((s) => [s.name, s.status, s.plan]), [
    ["ball", "in-game-code", "keep"],
    ["paddle", "in-progress", "replace-pixels"],
    ["coin", "exported", "replace-pixels"],
  ]);
  assert.equal(p.slots[1].docId, "doc-1");
  assert.equal(p.slots[2].exportedFingerprint, "abc");
  assert.equal(p.slots[2].sequence, "animation");
  assert.equal(p.game?.exportOnSave, true);
  assert.equal(p.game?.lastExport?.files[0], "AtelierArt.swift");
});

test("a browser with both old stores keeps every project after the update, once", async () => {
  const store = await import("../state/projects");
  const { saveGameValue } = await import("../state/persistence");
  localStorage.setItem("atelier-sprite-projects", JSON.stringify([
    { id: "plan-1", name: "Castled", blurb: "", connected: false, format: "unity", linkedFolder: "", palette: [], brief: "towers", slots: [{ id: "t", name: "tower", category: "Tile", width: 16, height: 16, plan: "new", status: "planned", sequence: "still" }] },
  ]));
  const handshake = readHandshake(example);
  await saveGameValue("active-project", {
    id: "game-1",
    name: "Example Breaker",
    format: "swift",
    folderLabel: "Art/Atelier",
    paletteChoice: "game",
    exportOnSave: false,
    lastExport: null,
    handshake,
    slots: mergeSlots([], handshake, ids).map((s) => ({ name: s.name, category: s.category, spec: s.spec!, status: s.name === "paddle" ? "ready" : "inGameCode" })),
  });

  await store.ensureProjectsMigrated();
  const projects = store.loadProjects();
  assert.deepEqual(projects.map((p) => p.name).sort(), ["Castled", "Example Breaker"]);
  const game = store.getProject("game-1")!;
  assert.equal(game.game?.connected, true);
  assert.equal(game.slots.find((s) => s.name === "paddle")?.status, "ready");
  assert.equal(game.palette[1], "#ff0000");
  assert.equal(store.getActiveProjectId(), "game-1");
  assert.equal((await store.loadHandshake("game-1"))?.sprites.length, 7, "the handshake moved next to the project");
  assert.equal(store.getProject("plan-1")?.brief, "towers");

  // Running again (another screen, another page load) adds nothing.
  await store.ensureProjectsMigrated();
  assert.equal(store.loadProjects().length, 2);
  // The old records stay as a backup.
  assert.ok(localStorage.getItem("atelier-sprite-projects"));
});

test("store helpers work on any project, connected or not", async () => {
  const store = await import("../state/projects");
  const created = store.createGameProject({ name: "Fresh", palette: [], slots: [] });
  assert.equal(created.game, null);
  const slot = store.addSlot(created.id, { name: "hero", category: "Character", width: 8, height: 8 });
  store.setSlotPlan(created.id, slot.id, "replace-pixels");
  assert.equal(store.getProject(created.id)?.slots[0].status, "in-progress");
  store.setGameLink(created.id, { folderLabel: "Assets/Atelier" });
  assert.equal(store.getProject(created.id)?.game?.folderLabel, "Assets/Atelier");
  assert.equal(store.getProject(created.id)?.game?.format, "swift");
  let changes = 0;
  const off = store.onProjectsChange(() => changes++);
  store.updateProjectBrief(created.id, "new brief");
  off();
  assert.equal(changes, 1);
  await store.removeProject(created.id);
  assert.equal(store.getProject(created.id), undefined);
});

// ---------------------------------------------------------------------------
// Schemas (spec/)
// ---------------------------------------------------------------------------

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateHandshake = ajv.compile(JSON.parse(readFileSync("spec/handshake.v1.schema.json", "utf8")));
const validateManifest = ajv.compile(JSON.parse(readFileSync("spec/manifest.v1.schema.json", "utf8")));

test("the example handshake matches its schema, and so does what readHandshake returns", () => {
  assert.ok(validateHandshake(example), JSON.stringify(validateHandshake.errors));
  const short = readHandshake({ version: 1, name: "Tiny", palette: ["#000000"], sprites: [{ name: "a", pixels: [[0]] }] });
  assert.ok(validateHandshake(short), JSON.stringify(validateHandshake.errors));
  assert.equal(validateHandshake({ ...(example as object), sprites: [{ name: "x", type: "blob", width: 1, height: 1 }] }), false);
});

test("a manifest from a real export matches its schema", () => {
  const handshake = readHandshake(example);
  const slots = mergeSlots([], handshake, ids);
  const ball = slots.find((s) => s.name === "ball")!;
  const sprite: ArtSprite = { type: "fixed", width: 3, height: 3, frames: [{ durationMs: 100, pixels: [9, 4] }] };
  const batch = buildExportBatch({ game: "Example Breaker", palette: paletteToRgba32(handshake.palette), entries: [{ slot: { ...ball, status: "ready" }, sprite, source: new Uint8Array([1]) }], now: new Date("2026-12-19T00:00:00Z") });
  assert.ok(validateManifest(batch.manifest), JSON.stringify(validateManifest.errors));
});

const privateBap = "tests/fixtures/private/bap-atelier-handshake.json";
test("Bap's real handshake matches the schema and reads cleanly", { skip: !existsSync(privateBap) && "private Bap fixture not on this machine" }, () => {
  const raw = JSON.parse(readFileSync(privateBap, "utf8"));
  assert.ok(validateHandshake(raw), JSON.stringify(validateHandshake.errors?.slice(0, 3)));
  const bap = readHandshake(raw);
  assert.equal(bap.game.name, "Bap");
  assert.equal(mergeSlots([], bap, ids).length, bap.sprites.length);
});

test("a planned sprite's size can change until something is drawn or the game sets it", async () => {
  const store = await import("../state/projects");
  const made = store.createGameProject({ name: "Sizes", palette: [], slots: [] });
  const size = (id: string) => { const s = store.getProject(made.id)!.slots.find((x) => x.id === id)!; return [s.width, s.height]; };
  const add = (name: string, extra = {}) => store.addSlot(made.id, { name, category: "Character", width: 64, height: 64, ...extra }).id;
  const boss = add("boss"), drawn = add("drawn", { status: "in-progress", grid: [[0]] }), fixed = add("fixed", { spec: { type: "fixed", width: 64, height: 64 } });
  for (const id of [boss, drawn, fixed]) store.setSlotSize(made.id, id, 96, 80);
  assert.deepEqual([size(boss), size(drawn), size(fixed)], [[96, 80], [64, 64], [64, 64]]);
  store.setSlotSize(made.id, boss, 9999, 0);
  assert.deepEqual(size(boss), [512, 1]);
});
