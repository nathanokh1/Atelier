// Upgrade looks: tiers, levels, which look shows, the checks, and what the game gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addOn, addTier, buildExportBatch, flatten, gridImage, isStale, levelProblems, levelTable, levelsLabel, lineProblems, linesForGame, lookName, madeFromNow, nearestColor, normalizeLines, readHandshake, removeTier, resolveLook, setStart,
  shiftColors, sourceOf, startLimits, tierAt, tierLabel, withPending, guideForDrawing, readGuide, type GameSlot, type LookFacts, type UpgradeLine,
} from "../core/game";
import { normalizeProject } from "../core/project/model";

const base = (patch: Partial<UpgradeLine> = {}): UpgradeLine => ({ id: "l", name: "Flame trail", group: "Fire", drivenBy: "Duration", tiers: [{ id: "t1", name: "Small", parent: null, from: 0 }], rows: [{ animation: "default" }], skins: [], looks: [{ slot: "s1", tier: "t1", animation: "default" }], ...patch });
const grow = (line: UpgradeLine, ...parents: string[]) => parents.reduce((l, p) => addTier(l, p)!.line, line);
/** The archer tower: T1 to T3, then the player picks T4a or T4b. */
const tower = (): UpgradeLine => {
  const line = grow(base({ name: "Archer tower", drivenBy: "Level", rows: [{ animation: "idle" }, { animation: "attack" }], looks: [] }), "t1", "t2", "t3", "t3");
  return { ...line, looks: line.tiers.flatMap((t) => line.rows.map((r) => ({ slot: `${t.id}.${r.animation}`, tier: t.id, animation: r.animation }))) };
};
const facts = (ids: string[], patch: Record<string, Partial<LookFacts>> = {}) => new Map(ids.map((id) => [id, { print: id, width: 8, height: 8, frames: 4, ...patch[id] }]));
const all = (line: UpgradeLine) => line.looks.map((l) => l.slot);

test("tiers start at levels players reach, and every level has one", () => {
  const line = grow(base(), "t1", "t2", "t3");
  assert.deepEqual(line.tiers.map((t) => t.from), [0, 10, 25, 40]);
  assert.deepEqual([0, 9, 10, 24, 25, 39, 40, 500].map((n) => tierAt(line, n).id), ["t1", "t1", "t2", "t2", "t3", "t3", "t4", "t4"]);
  assert.deepEqual(levelTable(line).map((s) => [s.from, s.to]), [[0, 9], [10, 24], [25, 39], [40, null]]);
  assert.deepEqual(line.tiers.map((t) => levelsLabel(line, t)), ["Lv 0–9", "Lv 10–24", "Lv 25–39", "Lv 40+"]);
});

test("a stat with two levels gets a look for 0, 1 and 2, and no more", () => {
  const line = grow(base({ name: "Blast size", max: 2 }), "t1", "t2");
  assert.deepEqual(line.tiers.map((t) => t.from), [0, 1, 2]);
  assert.equal(addTier(line, "t3"), null);
  assert.deepEqual(line.tiers.map((t) => levelsLabel(line, t)), ["Lv 0", "Lv 1", "Lv 2"]);
  assert.deepEqual(levelProblems({ ...line, tiers: line.tiers.map((t) => (t.id === "t3" ? { ...t, from: 25 } : t)) }).map((p) => [p.kind, p.error]), [["unreachable", undefined]]);
});

test("a line can split, and the player's pick decides", () => {
  const line = tower();
  assert.deepEqual(line.tiers.map((t) => tierLabel(line, t.id)), ["T1", "T2", "T3", "T4a", "T4b"]);
  assert.equal(tierAt(line, 40).id, "t4");
  assert.equal(tierAt(line, 40, ["t4b"]).id, "t4b");
  assert.deepEqual(levelTable(line).at(-1), { from: 40, to: null, tiers: ["t4", "t4b"] });
  const cut = removeTier(line, "t3");
  assert.deepEqual(cut.tiers.map((t) => t.id), ["t1", "t2"]);
  assert.equal(cut.looks.length, 4);
  assert.equal(removeTier(line, "t1"), line);
});

test("a boundary can't pass its neighbours", () => {
  const line = grow(base(), "t1", "t2");
  assert.deepEqual(startLimits(line, "t2"), { min: 1, max: 24 });
  assert.equal(setStart(line, "t2", 99).tiers[1].from, 24);
  assert.equal(setStart(line, "t2", 0).tiers[1].from, 1);
  assert.equal(setStart(line, "t1", 5).tiers[0].from, 0);
  assert.equal(setStart(line, "t2", NaN), line);
});

test("a missing look falls back step by step, for that animation only", () => {
  const line: UpgradeLine = { ...tower(), skins: [{ id: "gold", name: "Gold" }] };
  line.looks.push({ slot: "gold1", tier: "t1", animation: "idle", skin: "gold" }, { slot: "lit", tier: "t2", animation: "idle", state: "lit" });
  const show = (want: Parameters<typeof resolveLook>[1], gone: string[] = []) => resolveLook(line, want, (l) => !gone.includes(l.slot))?.slot ?? null;
  assert.equal(show({ tier: "t1", animation: "idle", skin: "gold" }), "gold1");
  assert.equal(show({ tier: "t3", animation: "idle", skin: "gold" }), "t3.idle");
  // At the parent tier the skin comes first again.
  assert.equal(show({ tier: "t2", animation: "idle", skin: "gold" }, ["t2.idle"]), "gold1");
  assert.equal(show({ tier: "t3", animation: "attack" }, ["t3.attack"]), "t2.attack");
  assert.equal(show({ tier: "t3", animation: "idle" }, ["t3.attack"]), "t3.idle");
  assert.equal(show({ tier: "t4b", animation: "idle" }, ["t4b.idle"]), "t3.idle");
  assert.equal(show({ tier: "t4b", animation: "idle", state: "lit" }), "lit");
  assert.equal(show({ tier: "t1", animation: "idle", state: "lit" }), null);
  assert.equal(show({ tier: "t4", animation: "idle" }, all(line)), null);
});

test("a skin drawn at one tier leaves the others as they were", () => {
  const line = { ...grow(base({ name: "Ball" }), "t1", "t2", "t3"), skins: [{ id: "frost", name: "Frost" }] };
  line.looks = [...["t1", "t2", "t3", "t4"].map((t) => ({ slot: t, tier: t, animation: "default" })), { slot: "frost", tier: "t1", animation: "default", skin: "frost" }];
  assert.deepEqual(line.tiers.map((t) => resolveLook(line, { tier: t.id, animation: "default", skin: "frost" })!.slot), ["frost", "t2", "t3", "t4"]);
  assert.equal(sourceOf(line, { tier: "t2", animation: "default", skin: "frost" })!.slot, "frost");
  assert.equal(sourceOf(line, { tier: "t2", animation: "default" })!.slot, "t1");
});

test("changing the first tier marks all that grew from it, and keeping one clears only that one", () => {
  const line = tower();
  let now = facts(all(line));
  for (const look of line.looks) { const from = sourceOf(line, look); if (from) look.madeFrom = madeFromNow(from, now); }
  const stale = () => lineProblems(line, now).filter((p) => p.kind === "stale").map((p) => p.slot);
  assert.deepEqual(stale(), []);
  now = facts(all(line), { "t1.idle": { print: "new" } });
  assert.deepEqual(stale(), ["t2.idle", "t3.idle", "t4.idle", "t4b.idle"]);
  const t3 = line.looks.find((l) => l.slot === "t3.idle")!;
  t3.madeFrom = { ...t3.madeFrom, "t1.idle": "new" };
  assert.deepEqual(stale(), ["t2.idle", "t4.idle", "t4b.idle"]);
  assert.equal(isStale(line.looks[0], now), false);
});

test("the checks say what differs, and only broken levels stop an export", () => {
  const line = tower();
  const now = facts(all(line).filter((s) => s !== "t3.attack" && !s.startsWith("t4")), { "t2.idle": { width: 9 }, "t2.attack": { frames: 5 } });
  assert.deepEqual(lineProblems(line, now).map((p) => p.kind).sort(), ["frames", "missing", "size", "size"]);
  assert.ok(lineProblems(line, now).some((p) => p.text === "Falls back to T2 for attack"));
  assert.deepEqual(lineProblems(line, now, { sameSize: false, sameFrames: false }).map((p) => p.kind), ["missing"]);
  assert.ok(lineProblems(line, now).every((p) => !p.error));
  const bad = { ...line, tiers: line.tiers.map((t) => ({ ...t, from: t.id === "t1" ? 3 : t.id === "t3" ? 5 : t.from })) };
  assert.deepEqual(levelProblems(bad).map((p) => p.error), [true, true]);
});

test("the game gets the written looks and the whole level table", () => {
  const line = { ...grow(base(), "t1", "t2", "t3") };
  line.looks = ["t1", "t2"].map((t) => ({ slot: t, tier: t, animation: "default", madeFrom: { x: "y" } }));
  const slot = (id: string, name: string): GameSlot => ({ id, name, category: "Effect", width: 1, height: 1, plan: "new", status: "ready", sequence: "still" });
  const entry = (s: GameSlot) => ({ slot: s, sprite: { type: "fixed" as const, width: 1, height: 1, frames: [{ durationMs: 100, pixels: [1, 0] }] }, source: new Uint8Array() });
  const batch = buildExportBatch({ game: "G", palette: [255], entries: [entry(slot("t1", "fire.trail")), entry(slot("t2", "fire.trail.t2"))], upgrades: [line, base({ id: "z", looks: [] })] });
  const [got, ...rest] = batch.manifest.upgradeLines!;
  assert.equal(rest.length, 0);
  assert.deepEqual(got.looks, [{ sprite: "fire.trail", tier: "t1", animation: "default" }, { sprite: "fire.trail.t2", tier: "t2", animation: "default" }]);
  assert.equal(got.levelTable.length, 4);
  assert.equal(got.levelTable.at(-1)!.to, null);
  // Reading it back as a game would: level 60 is T4, which shows T2's art.
  const wanted = got.levelTable.find((s) => 60 >= s.from && (s.to === null || 60 <= s.to))!.tiers[0];
  let tier: string | null = wanted;
  while (tier && !got.looks.some((l) => l.tier === tier)) tier = got.tiers.find((t) => t.id === tier)!.parent;
  assert.equal(tier, "t2");
  assert.equal("upgradeLines" in buildExportBatch({ game: "G", palette: [255], entries: [entry(slot("a", "a"))] }).manifest, false);
  assert.deepEqual(linesForGame([line], new Map()), []);
});

test("names leave out what is default", () => {
  assert.equal(lookName("ball", { tier: "t1", animation: "default" }, "default"), "ball");
  assert.equal(lookName("ball", { tier: "t2", animation: "default" }, "default"), "ball.t2");
  assert.equal(lookName("tower", { tier: "t4b", animation: "Attack Up", state: "lit", skin: "gold" }, "idle"), "tower.gold.lit.t4b.attack-up");
});

test("stored lines are cleaned, and old projects open as before", () => {
  const [line] = normalizeLines([{ id: "a", tiers: [{ id: "t1", from: -3 }, { id: "t2", parent: "nope", from: 4 }, { id: "t2" }], looks: [{ slot: "s", tier: "t9", animation: "x" }, { slot: "s", tier: "t2", animation: "x" }] }, { id: "b" }, null, 7]);
  assert.deepEqual(line.tiers.map((t) => [t.id, t.parent, t.from]), [["t1", null, 0], ["t2", "t1", 4]]);
  assert.equal(line.looks.length, 1);
  const old = normalizeProject({ id: "p", slots: [{ name: "ball" } as GameSlot] }, () => "x");
  assert.equal("upgrades" in old, false);
  const full = tower();
  assert.deepEqual(normalizeProject({ id: "p", upgrades: [full] }, () => "x").upgrades, [full]);
});

test("the game can list its stats", () => {
  const file = (stats: unknown) => ({ format: "atelier-handshake", version: 1, game: { name: "G" }, palette: { name: "p", colors: ["#000000"], ramps: [] }, sprites: [], stats });
  assert.deepEqual(readHandshake(file([{ name: "Blast size", max: 2 }])).stats, [{ name: "Blast size", max: 2 }]);
  assert.throws(() => readHandshake(file([{ max: 2 }])), /stat needs a name/);
  assert.equal(readHandshake(file(undefined)).stats, undefined);
});

test("recolors stay in the palette and keep timing, see-through and soft pixels", () => {
  const art = { images: [gridImage([[0, 1], [-1, 0]], ["#ff0000", "#00ff0080"])], durations: [125] };
  const flat = flatten(art);
  assert.deepEqual(flat.palette, ["#ff0000", "#00ff0080"]);
  assert.deepEqual(gridImage(flat.frames[0], flat.palette).data, art.images[0].data);
  assert.equal(nearestColor("#fe0101", ["#ff0000", "#0000ff"]), "#ff0000");
  assert.deepEqual(shiftColors(["#ff0000", "#ff000080"], "darker", ["#aa0000", "#ff0000"]), ["#aa0000", "#aa000080"]);
  const kept = withPending(null, { pendingFrames: [{ mode: "replace", width: 2, height: 2, palette: flat.palette, frames: flat.frames, durations: flat.durations }] })!;
  assert.deepEqual(kept.durations, [125]);
});

test("an add-on lands on every frame, in front or behind", () => {
  const one = (c: string, w = 2) => gridImage([Array.from({ length: w }, (_, x) => (x ? -1 : 0))], [c]);
  const under = { images: [one("#ff0000"), one("#ff0000")], durations: [80, 90] };
  const top = { images: [one("#0000ff", 1)], durations: [1] };
  const at = (behind: boolean, x: number) => addOn(under, top, { x, y: 0, behind }).images.map((i) => [...i.data]);
  assert.deepEqual(at(false, 0), Array(2).fill([0, 0, 255, 255, 0, 0, 0, 0]));
  assert.deepEqual(at(true, 0), Array(2).fill([255, 0, 0, 255, 0, 0, 0, 0]));
  assert.deepEqual(at(false, 1), Array(2).fill([255, 0, 0, 255, 0, 0, 255, 255]));
  assert.deepEqual(at(false, 9)[0], [...under.images[0].data]);
  assert.deepEqual(addOn(under, top, { x: 0, y: 0 }).durations, [80, 90]);
});

test("the guide's upgrade rules go with upgrade drawings only", () => {
  const guide = { id: "g", suggestions: [], sections: { upgrades: { text: "One new idea." } } };
  assert.equal(guideForDrawing(guide), "");
  assert.equal(guideForDrawing(guide, { upgrade: true }), "Upgrades: One new idea.");
  assert.deepEqual(readGuide("## Upgrade tiers\nSame size."), { upgrades: "Same size." });
});
