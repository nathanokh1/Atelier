// Choose: which way each tier is made, what it costs, and Start with the real prices.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { newRun, pickMethod, pickProblem, switchesToFit, toRecolor, togglePick, editPick, withIdeas, withMethods, type GuidedIdea, type GuidedStep } from "../core/game";
import { normalizeProject } from "../core/project/model";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };

const idea = (id: string, looks: string[], patch: Partial<GuidedIdea> = {}): GuidedIdea => ({ id, name: id, group: id, sprite: id, drivenBy: "Level", hasArt: true, tiers: looks.map((look, i) => ({ from: [0, 10, 25, 40][i], look })), ...patch });

test("AI picks the cheapest way that fits", () => {
  const pick = (look: string, may = true) => pickMethod({ look }, may);
  for (const look of ["silver", "brighter red", "Darker, richer colors", "gold"]) assert.equal(pick(look), "recolor", look);
  for (const look of ["add a frost ring", "Gold with extra sparks", "wears a crown", "soft glow"]) assert.equal(pick(look), "add-on", look);
  for (const look of ["longer flicker", "forked arcs", "crystal facets", "a whole other creature", "blue flame, bigger glow"]) assert.equal(pick(look), "ai", look);
});

test("while AI may not pick Redraw, it never does", () => {
  for (const look of ["longer flicker", "forked arcs", "a whole other creature", ""]) assert.equal(pickMethod({ look }, false), "recolor", look);
  assert.equal(pickMethod({ look: "blue flame, bigger glow" }, false), "add-on");
  assert.equal(pickMethod({ look: "forked arcs", extra: "s1" }, true), "add-on");
  assert.equal(pickMethod({ look: "nicer", colors: { "#000000": "#ffffff" } }, true), "recolor");
});

test("the switch changes AI's picks and leaves the user's alone", () => {
  let run = withIdeas(newRun("r", ""), [idea("a", ["", "longer flicker", "bigger", "silver"])]);
  run = withMethods(run, false);
  assert.deepEqual(run.picks[0].tiers.map((t) => t.method), [undefined, "recolor", "recolor", "recolor"]);
  run = editPick(run, "a", { tiers: run.picks[0].tiers.map((t, i) => (i === 2 ? { from: t.from, look: t.look, method: "hand" as const } : t)) });
  run = withMethods(run, true);
  assert.deepEqual(run.picks[0].tiers.map((t) => [t.method, t.by]), [[undefined, undefined], ["ai", "ai"], ["hand", undefined], ["recolor", "ai"]]);
  assert.equal(withMethods(run, false).picks[0].tiers[1].method, "recolor");
});

test("levels that can't work are said before Start", () => {
  const p = (from: number[], max?: number) => pickProblem({ drivenBy: "Speed", max, tiers: from.map((n) => ({ from: n, look: "" })) });
  assert.equal(p([0, 10, 25]), null);
  assert.match(p([0, 10, 10])!, /T3 has to start after level 10/);
  assert.match(p([0, 0])!, /T2 has to start after level 0/);
  assert.match(p([0, 10, 25], 20)!, /Speed stops at level 20, so T3/);
});

test("switching to Recolor takes the dearest tiers, and only as many as it needs", () => {
  const step = (id: string, depth: number, cents: number, state: GuidedStep["state"] = "waiting"): GuidedStep => ({ id: `${id}${depth}${cents}`, idea: id, tier: `t${depth}`, depth, row: { animation: "x" }, state, method: "ai", cents, spent: 0, notes: [] });
  const steps = [step("a", 1, 90), step("a", 2, 10), step("a", 2, 15), step("a", 3, 20), step("b", 2, 40), step("b", 3, 0), step("c", 2, 500, "parked")];
  assert.deepEqual(switchesToFit(steps, 30), { tiers: [{ idea: "b", depth: 2 }], saves: 40 });
  assert.deepEqual(switchesToFit(steps, 50), { tiers: [{ idea: "b", depth: 2 }, { idea: "a", depth: 2 }], saves: 65 });
  assert.equal(switchesToFit(steps, 999).saves, 85);
  const run = toRecolor(withMethods(withIdeas(newRun("r", ""), [idea("b", ["", "forked", "forked"])]), true), [{ idea: "b", depth: 2 }]);
  assert.deepEqual(run.picks[0].tiers.map((t) => [t.method, t.by]), [[undefined, undefined], ["recolor", undefined], ["ai", "ai"]]);
});

test("the plan before Start is the list after it, at the app's own drawing prices", async () => {
  const { getProject, saveProject } = await import("../state/projects");
  const { changeRun, peekRun, startRun } = await import("../state/guided");
  const { pieceAsk, previewSteps, readForPlan } = await import("../state/guided-plan");
  const { asksFor, guessCents } = await import("../state/redraw");
  const slot = (id: string, name: string) => ({ id, name, category: "Item", width: 2, height: 2, plan: "new" as const, status: "ready" as const, sequence: "still" as const, grid: [[0, 0], [0, 1]], palette: ["#ff0000", "#00ff00"], pendingGrid: true as const });
  saveProject(normalizeProject({ id: "p1", name: "Pop", slots: [slot("s1", "coin"), slot("s2", "star")] }, () => "x"));
  changeRun("p1", (r) => {
    const ideas = [idea("coin", ["", "silver", "add a ring", "add a star"]), idea("comet", ["a comet", "forked"], { hasArt: false }), idea("ghost", ["", "red"], { hasArt: false })];
    ideas[0].tiers[3].extra = "s2";
    return withMethods(editPick(togglePick(togglePick(withIdeas(r, ideas), "comet"), "ghost"), "comet", { noArt: "draw" }), true);
  });
  const plan = previewSteps((await readForPlan("p1"))!, peekRun("p1")!);
  const short = (steps: GuidedStep[]) => steps.map((s) => `${s.idea} ${s.tier} ${s.method} ${s.state} ${s.cents > 0 ? "paid" : "free"}`);
  assert.deepEqual(short(plan), ["coin t2 recolor waiting free", "coin t3 add-on waiting paid", "coin t4 add-on waiting free", "comet t1 ai waiting paid", "comet t2 ai waiting paid", "ghost t1 ai parked free", "ghost t2 recolor parked free"]);
  // The same code prices it as prices any other drawing.
  const [ask] = await asksFor("p1", [getProject("p1")!.slots[0]], { source: "x" });
  assert.equal(plan[1].cents, guessCents(pieceAsk((await readForPlan("p1"))!, ask.slot, ask.art!, "add a ring"), "anthropic"));
  assert.equal(getProject("p1")!.upgrades, undefined);

  const run = (await startRun("p1"))!;
  assert.deepEqual(short(run.steps), short(plan));
  // Starting fills an empty Upgrades section in the Game Guide, which is a few words more to send.
  run.steps.forEach((s, i) => assert.ok(Math.abs(s.cents - plan[i].cents) < 0.05));
  const made = getProject("p1")!;
  assert.deepEqual(made.upgrades!.map((l) => l.name), ["coin", "comet"]);
  assert.ok(made.slots.some((s) => s.name === "comet"));
  assert.equal(made.slots.some((s) => s.name === "ghost"), false);
});
