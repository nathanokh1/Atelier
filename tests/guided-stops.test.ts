// What stops a guided run or changes under it: failures, no internet, art that changed, and ideas with no art.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptRedraws, editPick, isPaused, lineProgress, nextFree, nextStep, normalizeRun, removeIdea, seenUnfinished, togglePick, totals, withIdeas, type GuidedIdea, type LookMethod } from "../core/game";
import { normalizeProject } from "../core/project/model";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
(globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { localStorage: (globalThis as unknown as { localStorage: unknown }).localStorage });

let calls = 0, answer: "good" | "error" | "dropped" = "good";
globalThis.fetch = (async (_: string, init: { body: string }) => {
  calls++;
  if (answer === "dropped") throw new Error("gone");
  if (answer === "error") return { ok: false, json: async () => ({ error: "Overloaded." }) };
  const { width, height, frames } = JSON.parse(init.body) as { width: number; height: number; frames: number };
  const rows = Array.from({ length: height }, () => "0".repeat(width));
  return { ok: true, json: async () => ({ grid: { palette: [`#0000${(0x10 + calls).toString(16)}`], rows }, frames: Array.from({ length: frames }, () => rows), inputTokens: 1000, outputTokens: 1000 }) };
}) as unknown as typeof fetch;

const idea = (id: string, sprite: string, hasArt: boolean, methods: LookMethod[]): GuidedIdea => ({ id, name: sprite, group: "Fire", sprite, drivenBy: "Level", hasArt, tiers: [{ from: 0, look: "small" }, ...methods.map((method, i) => ({ from: (i + 1) * 10, look: `look ${i + 2}`, method }))] });
const pixels = (color: string) => ({ status: "ready" as const, pendingFrames: [{ mode: "replace" as const, width: 2, height: 2, palette: [color], frames: [[[0, 0], [0, -1]]], durations: [100] }] });

async function begin(id: string, ideas: GuidedIdea[], also: (r: import("../core/game").GuidedRun) => import("../core/game").GuidedRun = (r) => r) {
  const { saveProject, getProject } = await import("../state/projects");
  const { changeRun, startRun, peekRun } = await import("../state/guided");
  store.set("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", model: "haiku", monthlyCap: 10, spentCents: 0 }));
  calls = 0;
  answer = "good";
  saveProject(normalizeProject({ id, name: "Pop", palette: ["#800000", "#004000", "#ff0000"], slots: [{ id: `${id}-s`, name: "spark", category: "Item", width: 2, height: 2, plan: "new", sequence: "still", ...pixels("#800000") }] }, () => "x"));
  changeRun(id, (r) => also(withIdeas(r, ideas)));
  await startRun(id);
  const run = () => peekRun(id)!;
  const recolor = (name: string, color: string) => { const p = getProject(id)!; saveProject({ ...p, slots: p.slots.map((s) => (s.name === name ? { ...s, ...pixels(color) } : s)) }); };
  return { run, recolor, project: () => getProject(id)!, states: () => run().steps.map((s) => `${s.idea}${s.depth} ${s.optional ? "redraw?" : s.state}`) };
}

test("a failed drawing says whether it cost anything; two in a row pause the run until one works", async () => {
  const { makeStep } = await import("../state/guided-draw");
  const { run } = await begin("a", [idea("i", "spark", true, ["ai"])]);
  const id = run().steps[0].id;
  answer = "error";
  await makeStep("a", id);
  assert.deepEqual([run().steps[0].error, run().steps[0].charged, isPaused(run())], ["Overloaded.", "no", false]);
  answer = "dropped";
  await makeStep("a", id);
  assert.deepEqual([run().steps[0].charged, isPaused(run()), run().failures], ["unknown", true, 2]);
  assert.deepEqual(normalizeRun(JSON.parse(JSON.stringify(run()))), run());
  answer = "good";
  await makeStep("a", id);
  assert.deepEqual([run().steps[0].charged, isPaused(run())], [undefined, false]);
});

test("with no internet a paid drawing isn't sent, and free ones still work", async () => {
  const { makeStep } = await import("../state/guided-draw");
  const { run } = await begin("b", [idea("i", "spark", true, ["ai", "recolor"])]);
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  try {
    assert.deepEqual(await makeStep("b", run().steps[0].id), { ok: false, why: "offline" });
    assert.deepEqual([calls, run().steps[0].state], [0, "waiting"]);
    assert.deepEqual(await makeStep("b", run().steps[1].id), { ok: true });
  } finally {
    if (was) Object.defineProperty(globalThis, "navigator", was);
  }
});

test("free steps can go first, but never past an earlier tier that isn't decided", async () => {
  const { run } = await begin("c", [idea("i", "spark", true, ["ai", "recolor"]), { ...idea("j", "spark", true, ["recolor"]), group: "Other" }]);
  // Both ideas are on one sprite, so give the second its own line for this.
  const steps = run().steps.map((s) => ({ ...s, line: s.idea }));
  assert.equal(nextFree({ ...run(), steps })?.idea, "j");
  assert.equal(nextFree({ ...run(), steps: steps.filter((s) => s.idea === "i") }), null);
  assert.equal(nextFree({ ...run(), steps: steps.filter((s) => s.idea === "i").map((s) => (s.depth === 2 ? { ...s, state: "skipped" as const } : s)) })?.depth, 3);
});

test("an earlier tier changes: later ones are offered as Redraw?, and nothing is drawn", async () => {
  const { keepStep, makeStep, skipStep } = await import("../state/guided-draw");
  const { changeRun, keepAsTheyAre, syncRun } = await import("../state/guided");
  const { run, recolor, states, project } = await begin("d", [idea("i", "spark", true, ["ai", "ai", "ai"])]);
  for (const s of run().steps) { await makeStep("d", s.id); keepStep("d", s.id); }
  await syncRun("d");
  assert.deepEqual(states(), ["i2 kept", "i3 kept", "i4 kept"]);
  const before = calls;

  recolor("spark.t2", "#ff0000");
  await syncRun("d");
  await syncRun("d");
  assert.deepEqual(states(), ["i2 kept", "i3 kept", "i4 kept", "i3 redraw?", "i4 redraw?"]);
  assert.deepEqual([calls, nextStep(run()), totals(run()).steps], [before, null, 3]);
  assert.ok(run().steps.at(-1)!.cents > 0);

  await keepAsTheyAre("d");
  await syncRun("d");
  assert.deepEqual(states(), ["i2 kept", "i3 kept", "i4 kept"]);

  // Yes this time: one is drawn again, one is skipped and stays as it was.
  recolor("spark.t2", "#004000");
  await syncRun("d");
  changeRun("d", acceptRedraws);
  await syncRun("d");
  const [t3, t4] = run().steps.slice(3);
  assert.equal(nextStep(run())?.id, t3.id);
  await makeStep("d", t3.id);
  assert.equal(run().steps[3].builtOn, "t2");
  keepStep("d", t3.id);
  await skipStep("d", t4.id);
  assert.ok(project().slots.some((s) => s.name === "spark.t4"));
  await syncRun("d");
  assert.deepEqual(states(), ["i2 kept", "i3 kept", "i4 kept", "i3 kept", "i4 skipped"]);
});

test("no starting art: parked, back when the sprite has some, drawn on request, or removed", async () => {
  const { makeStep, keepStep } = await import("../state/guided-draw");
  const { changeRun, syncRun, unpark } = await import("../state/guided");
  const { createStudioSprite } = await import("../state/studio");
  const both = [idea("i", "spark", true, ["recolor"]), idea("trail", "trail", false, ["recolor"]), idea("ring", "ring", false, ["ai"])];
  const { run, recolor, states } = await begin("e", both, (r) => togglePick(togglePick(r, "trail"), "ring"));
  const parked = ["trail1 parked", "ring1 parked", "i2 waiting", "trail2 parked", "ring2 parked"];
  assert.deepEqual(states(), parked);
  assert.equal(nextStep(run())?.idea, "i");
  assert.equal(totals(run()).steps, 1);

  // An empty sprite with the right name isn't art yet.
  createStudioSprite({ name: "trail", width: 2, height: 2, category: "Effect", projectId: "e" });
  await syncRun("e");
  assert.deepEqual(states(), parked);
  recolor("trail", "#800000");
  await syncRun("e");
  assert.deepEqual(states(), ["trail2 waiting", "ring1 parked", "i2 waiting", "ring2 parked"]);

  await unpark("e", "ring", true);
  const first = run().steps.find((s) => s.idea === "ring")!;
  assert.deepEqual([first.depth, first.state, first.method], [1, "waiting", "ai"]);
  assert.deepEqual(await makeStep("e", first.id), { ok: true });
  assert.equal(keepStep("e", first.id), undefined);
  const second = run().steps.find((s) => s.idea === "ring" && s.depth === 2)!;
  await makeStep("e", second.id);
  assert.equal(run().steps.find((s) => s.id === second.id)!.builtOn, "t1");

  changeRun("e", (r) => removeIdea(r, "ring"));
  assert.ok(run().steps.every((s) => s.idea !== "ring") && run().picks.length === 2);
});

test("what the Upgrades page says about a line, and a note that shows once", async () => {
  const { run } = await begin("f", [idea("i", "spark", true, ["recolor", "recolor"])]);
  const line = run().steps[0].line!, as = (...states: ("waiting" | "kept" | "skipped")[]) => lineProgress({ steps: run().steps.map((s, i) => ({ ...s, state: states[i] })) }, line);
  assert.deepEqual([as("waiting", "waiting"), as("kept", "waiting"), as("kept", "skipped"), lineProgress(run(), "other")], ["Guided · waiting", "Guided · 1 of 2", "Guided · done (1 skipped)", null]);
  const cut = { ...run(), steps: run().steps.map((s) => ({ ...s, unfinished: true })) };
  assert.ok(seenUnfinished(cut).steps.every((s) => !s.unfinished));
  const same = run();
  assert.equal(seenUnfinished(same), same);
  assert.equal(editPick(run(), "nope", {}).picks.length, 1);
});
