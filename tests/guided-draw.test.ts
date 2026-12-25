// One at a time, start to finish, with a stub AI provider: keep, redo, skip, fix by hand, and what each builds on.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { flatten, nextStep, swapsFor, totals, withIdeas, editPick, type GuidedIdea, type GuidedStep, type LookMethod } from "../core/game";
import { normalizeProject } from "../core/project/model";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
(globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { localStorage: (globalThis as unknown as { localStorage: unknown }).localStorage });

type Sent = { prompt: string; frames: number; width: number; guide: string };
const sent: Sent[] = [];
let answer: "good" | "bad" | "offline" = "good";
let during: (() => void) | null = null;
globalThis.fetch = (async (url: string, init: { body: string }) => {
  assert.equal(url, "/api/sprite-draft");
  const body = JSON.parse(init.body) as Sent & { height: number };
  sent.push(body);
  during?.();
  if (answer === "offline") throw new Error("offline");
  if (answer === "bad") return { ok: false, json: async () => ({ error: "Unreadable drawing.", inputTokens: 1000, outputTokens: 1000 }) };
  // One pixel, in a color that says which drawing this is.
  const rows = Array.from({ length: body.height }, (_, y) => (y ? "." : "0").padEnd(body.width, "."));
  return { ok: true, json: async () => ({ grid: { palette: [`#0000${(0x10 + sent.length).toString(16)}`], rows }, frames: Array.from({ length: body.frames }, () => rows), inputTokens: 1000, outputTokens: 1000 }) };
}) as unknown as typeof fetch;

const ai = (patch: object = {}) => store.set("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", model: "haiku", monthlyCap: 10, spentCents: 0, spentMonth: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`, ...patch }));

/** A started run for one two-frame sprite. T2 and up are made the ways given. */
async function begin(id: string, methods: LookMethod[], tier: Partial<GuidedIdea["tiers"][number]>[] = []) {
  const { saveProject, getProject } = await import("../state/projects");
  const { changeRun, startRun, peekRun } = await import("../state/guided");
  ai();
  sent.length = 0;
  answer = "good";
  during = null;
  const grid = [[0, 0], [1, -1]], frames = [grid, [[0, 1], [0, -1]]];
  const slot = (sid: string, name: string) => ({ id: sid, name, category: "Item", width: 2, height: 2, plan: "new" as const, status: "ready" as const, sequence: "animation" as const, palette: ["#800000", "#004000"], pendingFrames: [{ mode: "replace" as const, width: 2, height: 2, palette: ["#800000", "#004000"], frames, durations: [80, 120] }] });
  saveProject(normalizeProject({ id, name: "Pop", palette: ["#800000", "#004000", "#ff0000", "#00ff00", "#0000ff"], slots: [slot(`${id}-s`, "spark"), slot(`${id}-x`, "star")] }, () => "x"));
  const idea: GuidedIdea = { id: "i", name: "Spark", group: "Fire", sprite: "spark", drivenBy: "Level", hasArt: true, tiers: [{ from: 0, look: "" }, ...methods.map((method, i) => ({ from: (i + 1) * 10, look: `look ${i + 2}`, method, ...tier[i] }))] };
  changeRun(id, (r) => editPick(withIdeas(r, [idea]), "i", {}));
  await startRun(id);
  const now = () => peekRun(id)!;
  const states = () => now().steps.map((s) => s.state);
  const art = async (t: string) => {
    const { readUpgrades } = await import("../state/upgrades");
    const view = (await readUpgrades(id))!;
    const look = view.project.upgrades![0].looks.find((l) => l.tier === t);
    return look && view.arts.get(look.slot) ? { ...flatten(view.arts.get(look.slot)!), look } : null;
  };
  return { now, states, art, step: (): GuidedStep => nextStep(now())!, project: () => getProject(id)! };
}

test("a line from T2 to T5: keep, redo, skip, fix by hand; each builds on the last one kept", async () => {
  const { keepStep, makeStep, skipStep, fixStep } = await import("../state/guided-draw");
  const { loadInbox, guidedItem } = await import("../state/review-inbox");
  const { loadAi } = await import("../components/home/ai-settings");
  const run = await begin("a", ["ai", "ai", "ai", "hand"]);
  const [t2, t3, t4, t5] = run.now().steps.map((s) => s.id);

  assert.deepEqual(await makeStep("a", t2), { ok: true });
  assert.equal(run.step().state, "ready");
  assert.match(sent[0].prompt, /look 2/);
  assert.equal(sent[0].frames, 2);
  // It waits here and not on Review.
  assert.equal(loadInbox().length, 0);
  assert.ok(guidedItem("a", t2));
  assert.equal(await run.art("t2"), null);

  assert.deepEqual(await makeStep("a", t2, "thinner"), { ok: true });
  assert.match(sent[1].prompt, /look 2\. thinner/);
  assert.equal(keepStep("a", t2), undefined);
  assert.deepEqual([run.now().steps[0].notes, run.now().steps[0].builtOn, guidedItem("a", t2)], [["thinner"], "t1", undefined]);
  // The redo is what was kept, with the timing of the tier before, exactly as Keep on Review leaves it.
  const kept = (await run.art("t2"))!;
  assert.deepEqual([kept.palette, kept.durations, kept.look.method, Object.keys(kept.look.madeFrom!)], [["#000012"], [80, 120], "ai", ["a-s"]]);

  await makeStep("a", t3);
  await skipStep("a", t3);
  assert.equal(guidedItem("a", t3), undefined);
  // Nothing of the skipped tier is left to finish.
  assert.deepEqual(run.project().slots.map((s) => s.name), ["spark", "star", "spark.t2"]);
  assert.equal(run.project().upgrades![0].tiers.length, 5);

  await makeStep("a", t4);
  assert.equal(run.now().steps[2].builtOn, "t2");
  const fixed = await fixStep("a", t4);
  assert.equal(fixed.sprite, "spark.t4");
  assert.deepEqual(Object.keys((await run.art("t4"))!.look.madeFrom!).length, 2);

  // By hand: a copy of the last one, to draw on.
  assert.equal((await fixStep("a", t5)).sprite, "spark.t5");
  assert.deepEqual((await run.art("t5"))!.palette, (await run.art("t4"))!.palette);
  assert.deepEqual(run.states(), ["kept", "skipped", "fixed", "fixed"]);
  assert.equal(nextStep(run.now()), null);
  const sum = totals(run.now());
  assert.deepEqual([sum.kept, sum.fixed, sum.skipped, sum.done], [1, 2, 1, 4]);
  // Four drawings, really paid for, all counted.
  assert.equal(sent.length, 4);
  assert.ok(Math.abs(sum.spent - loadAi().spentCents) < 1e-9 && sum.spent > 0);
});

test("recolor and a sprite on top are free and ask nobody; a drawn piece is laid over every frame", async () => {
  const { keepStep, makeStep, stepColors, stepPrice } = await import("../state/guided-draw");
  const { changeRun } = await import("../state/guided");
  const { editTier } = await import("../core/game");
  const run = await begin("b", ["recolor", "add-on", "add-on"], [{ colors: { "#800000": "#ff0000" } }, { extra: "b-x" }, {}]);
  const [t2, t3, t4] = run.now().steps.map((s) => s.id);
  ai({ anthropicKey: "", spentCents: 1000 });
  assert.equal(await stepPrice("b", t2), 0);
  await makeStep("b", t2);
  assert.deepEqual((await stepColors("b", t2))!.swaps, { "#800000": "#ff0000" });
  changeRun("b", (r) => editTier(r, r.steps[0], { colors: { "#800000": "#0000ff" } }));
  await makeStep("b", t2);
  keepStep("b", t2);
  assert.deepEqual((await run.art("t2"))!.palette.sort(), ["#0000ff", "#004000"]);
  assert.deepEqual(await makeStep("b", t3), { ok: true });
  keepStep("b", t3);
  assert.equal(sent.length, 0);

  assert.deepEqual(await makeStep("b", t4), { ok: false, why: "key" });
  ai();
  assert.deepEqual(await makeStep("b", t4), { ok: true });
  assert.equal(sent[0].frames, 1);
  assert.match(sent[0].prompt, /Draw only what is added on top: look 4/);
  keepStep("b", t4);
  const done = (await run.art("t4"))!;
  assert.equal(done.frames.length, 2);
  assert.ok(done.palette.includes("#000011"));
  // The rest of the sprite is still there.
  assert.ok(done.palette.includes("#004000"));
});

test("a paid drawing never starts when the month can't cover it; free ones still do", async () => {
  const { makeStep, skipStep, stepPrice } = await import("../state/guided-draw");
  const run = await begin("c", ["ai", "recolor"]);
  const [t2, t3] = run.now().steps.map((s) => s.id);
  const cents = await stepPrice("c", t2);
  // Under the cap, but not by enough.
  ai({ spentCents: 1000 - cents / 2 });
  assert.deepEqual(await makeStep("c", t2), { ok: false, why: "limit" });
  assert.deepEqual([sent.length, run.step().state, run.now().drawing], [0, "waiting", undefined]);
  await skipStep("c", t2);
  assert.deepEqual(await makeStep("c", t3), { ok: true });
  assert.equal(run.now().steps[1].builtOn, "t1");
});

test("a failed drawing keeps its place, says why, and counts what it cost", async () => {
  const { makeStep } = await import("../state/guided-draw");
  const run = await begin("d", ["ai"]);
  const id = run.step().id;
  answer = "bad";
  assert.equal((await makeStep("d", id)).ok, false);
  assert.deepEqual([run.step().state, run.step().error, run.step().spent > 0, run.now().drawing], ["failed", "Unreadable drawing.", true, undefined]);
  answer = "offline";
  const before = run.step().spent;
  await makeStep("d", id);
  assert.equal(run.step().spent, before);
  answer = "good";
  await makeStep("d", id);
  assert.deepEqual([run.step().state, run.step().error], ["ready", undefined]);
});

test("closed in the middle of a drawing: marked once, nothing drawn twice at the same time", async () => {
  const { makeStep } = await import("../state/guided-draw");
  const { openRun } = await import("../state/guided");
  const run = await begin("e", ["ai"]);
  const id = run.step().id;
  let snapshot = "";
  let second: Promise<unknown> | undefined;
  during = () => { during = null; snapshot = store.get("atelier-projects-v2")!; second = makeStep("e", id); };
  await makeStep("e", id);
  assert.deepEqual(await second, { ok: false, why: "busy" });
  assert.equal(sent.length, 1);
  // What was on disk while it was drawing, opened again.
  store.set("atelier-projects-v2", snapshot);
  assert.equal(run.step().state, "drawing");
  assert.equal(openRun("e")!.steps[0].unfinished, true);
  assert.equal(run.now().drawing, undefined);
});

test("suggested colors follow a tier that was recolored in between, and words are enough without any", () => {
  const tiers = [{ from: 0, look: "" }, { from: 1, look: "", colors: { "#800000": "#ff0000" } }, { from: 2, look: "", colors: { "#800000": "#0000ff" } }, { from: 3, look: "darker" }, { from: 4, look: "nicer" }];
  const palette = ["#800000", "#ff0000", "#0000ff", "#400000", "#ffffff"];
  assert.deepEqual(swapsFor(tiers, 2, ["#800000"], palette), { "#800000": "#ff0000" });
  assert.deepEqual(swapsFor(tiers, 3, ["#ff0000"], palette), { "#ff0000": "#0000ff" });
  assert.deepEqual(swapsFor(tiers, 3, ["#800000"], palette), { "#800000": "#0000ff" });
  assert.deepEqual(swapsFor(tiers, 4, ["#800000"], palette), { "#800000": "#400000" });
  assert.deepEqual(swapsFor(tiers, 9, ["#800000"], palette), {});
});

test("a copy of a project never shows or keeps the first one's drawing", async () => {
  const { keepStep, makeStep } = await import("../state/guided-draw");
  const { duplicateProject } = await import("../state/project-actions");
  const { peekRun } = await import("../state/guided");
  const { guidedItem } = await import("../state/review-inbox");
  const run = await begin("g", ["ai"]);
  const id = run.step().id;
  await makeStep("g", id);
  const copy = (await duplicateProject("g"))!;
  assert.equal(peekRun(copy.id)!.steps[0].state, "waiting");
  assert.equal(guidedItem(copy.id, id), undefined);
  assert.ok(keepStep(copy.id, id));
  assert.equal(run.step().state, "ready");
  await makeStep(copy.id, id);
  assert.ok(guidedItem("g", id) && guidedItem(copy.id, id));
});
