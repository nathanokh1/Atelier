// Guided upgrades: the list's order, what a tier builds on, interrupted
// drawings, totals, and a run that survives being stored.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addTier, applyPick, buildSteps, builtOn, copyRun, editPick, endDrawing, findLook, isDone, markInterrupted, newRun, nextStep, normalizeRun, settle, startDrawing, togglePick, totals, trunk, withIdeas,
  type GuidedIdea, type GuidedRun, type GuidedStep, type UpgradeLine, type UpgradeLook,
} from "../core/game";
import { normalizeProject } from "../core/project/model";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };

const idea = (id: string, group: string, patch: Partial<GuidedIdea> = {}): GuidedIdea => ({
  id, name: id, group, sprite: id, drivenBy: "Level", hasArt: true,
  tiers: [{ from: 0, look: "as it is" }, { from: 10, look: "brighter", method: "recolor", by: "ai" }, { from: 25, look: "add sparks", method: "add-on", by: "ai" }], ...patch,
});
const base = (id: string, rows = ["idle"]): UpgradeLine => ({
  id: `line-${id}`, name: id, drivenBy: "Level", tiers: [{ id: "t1", name: "Base", parent: null, from: 0 }], rows: rows.map((animation) => ({ animation })), skins: [], looks: rows.map((animation) => ({ slot: `${id}.${animation}`, tier: "t1", animation })),
});
const drawn = (look: UpgradeLook) => look.tier === "t1";
let n = 0;
const makeId = () => `step${++n}`;
/** A started run, one line for each idea. */
function started(ideas: GuidedIdea[], rows: Record<string, string[]> = {}): { run: GuidedRun; lines: UpgradeLine[] } {
  const run = withIdeas(newRun("r", "2026-12-25T00:00:00Z"), ideas);
  const items = run.picks.map((pick) => ({ pick, line: applyPick(base(pick.idea, rows[pick.idea]), pick) }));
  return { run: { ...run, stage: "steps", steps: buildSteps(run, items, { has: drawn, cents: (_, t) => (t.method === "add-on" ? 30 : 0), makeId }) }, lines: items.map((i) => i.line) };
}
const names = (run: GuidedRun) => run.steps.map((s) => `${s.idea} ${s.tier} ${s.row.animation}`);
const at = (run: GuidedRun, name: string): GuidedStep => run.steps[names(run).indexOf(name)];

test("the list goes one group at a time, every T2 before any T3", () => {
  const { run } = started([idea("fire", "Fire"), idea("ice", "Ice"), idea("trail", "Fire")], { fire: ["idle", "hit"] });
  assert.deepEqual(names(run), [
    "fire t2 idle", "fire t2 hit", "trail t2 idle", "fire t3 idle", "fire t3 hit", "trail t3 idle",
    "ice t2 idle", "ice t3 idle",
  ]);
  assert.deepEqual([at(run, "fire t2 idle").method, at(run, "fire t3 hit").method, at(run, "fire t3 hit").cents], ["recolor", "add-on", 30]);
});

test("looks that exist are left out, and ideas without a group stand alone", () => {
  const run = withIdeas(newRun("r", ""), [idea("a", ""), idea("b", "")]);
  const items = run.picks.map((pick) => ({ pick, line: applyPick(base(pick.idea), pick) }));
  items[0].line.looks.push({ slot: "a2", tier: "t2", animation: "idle" });
  const steps = buildSteps(run, items, { has: () => true, cents: () => 0, makeId });
  assert.deepEqual(names({ ...run, steps }), ["a t3 idle", "b t2 idle", "b t3 idle"]);
});

test("no starting art: parked unless its first tier is drawn", () => {
  let run = togglePick(withIdeas(newRun("r", ""), [idea("trail", "Fire", { hasArt: false })]), "trail");
  assert.equal(run.picks[0].noArt, "park");
  const parked = buildSteps(run, [{ pick: run.picks[0] }], { has: () => false, cents: () => 5, makeId });
  assert.deepEqual(parked.map((s) => [s.tier, s.state, s.line]), [["t1", "parked", undefined], ["t2", "parked", undefined], ["t3", "parked", undefined]]);
  assert.equal(nextStep({ steps: parked }), null);
  assert.deepEqual([totals({ steps: parked }).steps, totals({ steps: parked }).parked, totals({ steps: parked }).estimated], [0, 3, 0]);
  run = editPick(run, "trail", { noArt: "draw" });
  const steps = buildSteps(run, [{ pick: run.picks[0], line: applyPick(base("trail"), run.picks[0]) }], { has: () => false, cents: () => 5, makeId });
  assert.deepEqual(steps.map((s) => [s.tier, s.state, s.method]), [["t1", "waiting", "ai"], ["t2", "waiting", "recolor"], ["t3", "waiting", "add-on"]]);
});

test("a pick gives its line levels and descriptions, and keeps tiers already there", () => {
  const pick = { drivenBy: "Duration", max: undefined, tiers: [0, 5, 60, 90].map((from, i) => ({ from, look: `look ${i + 1}` })) };
  const line = applyPick(base("a"), pick);
  assert.deepEqual(line.tiers.map((t) => [t.id, t.from, t.look]), [["t1", 0, "look 1"], ["t2", 5, "look 2"], ["t3", 60, "look 3"], ["t4", 90, "look 4"]]);
  assert.equal(line.drivenBy, "Duration");
  // Moving every tier past where its neighbour was still lands on the picked levels.
  assert.deepEqual(applyPick(line, { ...pick, tiers: [0, 70, 95, 200].map((from) => ({ from, look: "" })) }).tiers.map((t) => [t.from, t.look]), [[0, "look 1"], [70, "look 2"], [95, "look 3"], [200, "look 4"]]);
  assert.deepEqual(applyPick(line, { ...pick, tiers: [0, 1, 2, 3].map((from) => ({ from, look: "" })) }).tiers.map((t) => t.from), [0, 1, 2, 3]);
  // A stat that stops at 2 has room for three looks.
  assert.deepEqual(applyPick(base("b"), { ...pick, max: 2 }).tiers.length, 3);
  const split = addTier(line, "t3")!.line;
  assert.deepEqual(trunk(split), ["t1", "t2", "t3", "t4"]);
  assert.deepEqual(applyPick(split, pick).tiers.length, 5);
});

test("the next step is the first that isn't done, whatever happened to it", () => {
  let { run } = started([idea("fire", "Fire")]);
  const [t2, t3] = run.steps;
  assert.equal(nextStep(run)!.id, t2.id);
  run = startDrawing(run, t2.id, "t1");
  assert.equal(nextStep(run)!.id, t2.id);
  run = endDrawing(run, t2.id, { ok: true, cents: 0 });
  assert.deepEqual([nextStep(run)!.id, nextStep(run)!.state], [t2.id, "ready"]);
  run = settle(run, t2.id, "kept");
  assert.equal(nextStep(run)!.id, t3.id);
  run = settle(run, t3.id, "skipped");
  assert.equal(nextStep(run), null);
  assert.ok(run.steps.every(isDone));
});

test("a tier builds on the last one kept, and passes over skipped ones", () => {
  const four = idea("fire", "Fire", { tiers: [0, 10, 25, 40].map((from) => ({ from, look: "x", method: "recolor" as const })) });
  let { run, lines: [line] } = started([four], { fire: ["idle", "hit"] });
  const art = new Set(line.looks.map((l) => l.slot));
  const has = (l: UpgradeLook) => art.has(l.slot);
  const keep = (name: string, state: "kept" | "fixed") => {
    const step = at(run, name);
    line = { ...line, looks: [...line.looks, { slot: name, tier: step.tier, animation: step.row.animation }] };
    art.add(name);
    run = settle(run, step.id, state);
  };
  const on = (name: string) => builtOn(line, run.steps, at(run, name), has);
  assert.equal(on("fire t2 idle"), "t1");
  assert.equal(on("fire t4 idle"), "t1");
  keep("fire t2 idle", "kept");
  assert.equal(on("fire t3 idle"), "t2");
  run = settle(run, at(run, "fire t3 idle").id, "skipped");
  assert.equal(on("fire t4 idle"), "t2");
  // Each animation goes its own way.
  assert.equal(on("fire t4 hit"), "t1");
  keep("fire t2 hit", "fixed");
  keep("fire t3 hit", "kept");
  assert.equal(on("fire t4 hit"), "t3");
  // Art left on a look that was then skipped doesn't count.
  run = settle(run, at(run, "fire t3 hit").id, "skipped");
  assert.ok(findLook(line, { tier: "t3", animation: "hit" }));
  assert.equal(on("fire t4 hit"), "t2");
  assert.equal(builtOn({ ...line, looks: [] }, run.steps, at(run, "fire t2 idle"), has), null);
});

test("a drawing cut off is marked once, and can be tried again", () => {
  let { run } = started([idea("fire", "Fire")]);
  const id = run.steps[0].id;
  assert.equal(markInterrupted(run), run);
  run = markInterrupted(normalizeRun(JSON.parse(JSON.stringify(startDrawing(run, id, "t1"))))!);
  assert.deepEqual([run.steps[0].state, run.steps[0].unfinished, run.drawing], ["failed", true, undefined]);
  assert.equal(markInterrupted(run), run);
  assert.equal(nextStep(run)!.id, id);
  run = startDrawing(run, id, "t1", " thinner ring ");
  assert.deepEqual([run.steps[0].unfinished, run.steps[0].notes, run.steps[0].builtOn, run.drawing], [undefined, ["thinner ring"], "t1", id]);
  assert.equal(settle(markInterrupted(run), id, "skipped").steps[0].unfinished, undefined);
});

test("totals add up estimates, real cost and what is left", () => {
  let { run } = started([idea("fire", "Fire"), idea("ice", "Ice")]);
  assert.deepEqual(totals(run), { steps: 4, done: 0, kept: 0, fixed: 0, skipped: 0, parked: 0, estimated: 60, spent: 0, left: 60, methods: { recolor: 2, "add-on": 2, ai: 0, hand: 0 } });
  const id = at(run, "fire t3 idle").id;
  run = endDrawing(startDrawing(run, id, "t1"), id, { ok: false, cents: 4 });
  run = endDrawing(startDrawing(run, id, "t1", "again"), id, { ok: true, cents: 28 });
  assert.deepEqual([totals(run).spent, totals(run).left, totals(run).done], [32, 30, 0]);
  run = settle(settle(settle(run, id, "kept"), at(run, "ice t2 idle").id, "skipped"), at(run, "ice t3 idle").id, "fixed");
  assert.deepEqual([totals(run).done, totals(run).kept, totals(run).fixed, totals(run).skipped, totals(run).left], [3, 1, 1, 1, 0]);
});

test("ticks and edits: the idea stays as suggested, picks keep its order", () => {
  let run = withIdeas(newRun("r", ""), [idea("a", "A"), idea("b", "B"), idea("c", "C", { hasArt: false })]);
  assert.deepEqual(run.picks.map((p) => p.idea), ["a", "b"]);
  run = togglePick(togglePick(run, "a"), "c");
  run = editPick(togglePick(run, "a"), "a", { tiers: [{ from: 0, look: "mine" }] });
  assert.deepEqual(run.picks.map((p) => p.idea), ["a", "b", "c"]);
  assert.equal(run.ideas[0].tiers.length, 3);
  assert.equal(togglePick(run, "nope"), run);
});

test("a stored run comes back the same, a broken one is dropped, and old projects have none", () => {
  const { run } = started([idea("fire", "Fire"), idea("ice", "Ice", { max: 5 })]);
  const full = startDrawing(editPick(run, "ice", { tiers: [{ from: 0, look: "" }, { from: 2, look: "x", method: "recolor", colors: { "#ff0000": "#00ff00" }, extra: "s1" }] }), run.steps[0].id, "t1", "note");
  const project = (guided: unknown) => normalizeProject({ id: "p", guided: guided as GuidedRun }, () => "x");
  assert.deepEqual(project(JSON.parse(JSON.stringify(full))).guided, full);
  assert.equal("guided" in project(undefined), false);
  for (const bad of [null, 7, {}, { id: "" }]) assert.equal(normalizeRun(bad), undefined);
  const odd = normalizeRun({ id: "r", stage: "steps", drawing: "gone", ideas: [idea("a", "A"), { id: "x" }], picks: [{ idea: "x", tiers: [] }], steps: [{ id: "s", idea: "zzz" }, null] })!;
  assert.deepEqual([odd.stage, odd.ideas.length, odd.picks, odd.steps, odd.drawing], ["suggest", 1, [], [], undefined]);
});

test("a copied project's run points at its own sprites and isn't drawing", () => {
  const { run } = started([idea("fire", "Fire", { tiers: [{ from: 0, look: "" }, { from: 10, look: "", extra: "old" }, { from: 20, look: "", extra: "gone" }] })]);
  const copy = copyRun(startDrawing(run, run.steps[0].id, "t1"), new Map([["old", "new"]]));
  assert.deepEqual(copy.picks[0].tiers.map((t) => t.extra), [undefined, "new", undefined]);
  assert.deepEqual([copy.steps[0].state, copy.drawing], ["waiting", undefined]);
});

test("Start makes the lines and the list on the project, and every change is saved", async () => {
  const { saveProject, getProject } = await import("../state/projects");
  const { changeRun, openRun, startRun, drawingHere, removeRun } = await import("../state/guided");
  const slot = (id: string, name: string) => ({ id, name, category: "Item", width: 2, height: 2, plan: "new" as const, status: "ready" as const, sequence: "still" as const, grid: [[0, 0], [0, 0]], palette: ["#ff0000"] });
  saveProject(normalizeProject({ id: "p1", name: "Pop", slots: [slot("s1", "coin"), slot("s2", "ball")] }, () => "x"));
  changeRun("p1", (r) => togglePick(withIdeas(r, [idea("i1", "Money", { name: "Coin", sprite: "coin" }), idea("i2", "Fire", { name: "Trail", sprite: "trail", hasArt: false })]), "i2"));
  const run = (await startRun("p1", () => 3))!;
  const saved = getProject("p1")!;
  assert.deepEqual(saved.guided, run);
  assert.equal(saved.upgrades?.length, 1);
  assert.deepEqual([saved.upgrades![0].name, saved.upgrades![0].group, saved.upgrades![0].tiers.map((t) => t.look)], ["Coin", "Money", ["as it is", "brighter", "add sparks"]]);
  assert.deepEqual(run.steps.map((s) => [s.idea, s.tier, s.state]), [["i1", "t2", "waiting"], ["i1", "t3", "waiting"], ["i2", "t1", "parked"], ["i2", "t2", "parked"], ["i2", "t3", "parked"]]);
  // Pressing Start twice doesn't make a second line.
  await startRun("p1", () => 3);
  assert.equal(getProject("p1")!.upgrades?.length, 1);
  const id = getProject("p1")!.guided!.steps[0].id;
  changeRun("p1", (r) => startDrawing(r, id, "t1"));
  drawingHere("p1", true);
  assert.equal(openRun("p1")!.steps[0].state, "drawing");
  drawingHere("p1", false);
  assert.equal(openRun("p1")!.steps[0].unfinished, true);
  assert.equal(getProject("p1")!.guided!.drawing, undefined);
  removeRun("p1");
  assert.equal("guided" in getProject("p1")!, false);
  assert.equal(getProject("p1")!.upgrades![0].tiers[1].look, "brighter");
});
