// Plan + Review, one AI path (NOK-395): the Review inbox, Keep into the Library, and drawSprite.
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  get length() { return this.data.size; }
}
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = new MemoryStorage();
const events = new EventTarget();
g.window = { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) };

// Loaded after the shims above, so the browser stores see localStorage and window.
const mods = () => Promise.all([import("../state/projects"), import("../state/review-inbox"), import("../components/home/ai-draw"), import("../components/home/ai-settings")]);

const grid = [[0, 1], [-1, 0]];
const draft = (projectId: string, name: string, source = "Generate") => ({
  source, projectId, name, category: "Item", width: 2, height: 2, sequence: "still" as const, prompt: `a ${name}`, palette: ["#000000", "#ffffff"], grid,
});

test("results wait in the inbox per project until kept or discarded", async () => {
  const [{ createGameProject }, { addToInbox, loadInbox, onInboxChange, removeFromInbox }] = await mods();
  const a = createGameProject({ name: "A", palette: [], slots: [] });
  const b = createGameProject({ name: "B", palette: [], slots: [] });
  let changes = 0;
  const off = onInboxChange(() => changes++);
  const one = addToInbox(draft(a.id, "coin"));
  addToInbox(draft(b.id, "gem", "Draft"));
  off();
  assert.equal(changes, 2);
  assert.deepEqual(loadInbox().filter((i) => i.projectId === a.id).map((i) => i.name), ["coin"]);
  removeFromInbox(one.id);
  assert.equal(loadInbox().filter((i) => i.projectId === a.id).length, 0);
  assert.equal(loadInbox().filter((i) => i.projectId === b.id).length, 1);
});

test("Keep puts pixels in the Library as In progress and marks them for the editor", async () => {
  const [{ createGameProject, getProject, saveProject }, { keepInLibrary }] = await mods();
  const p = createGameProject({ name: "Keep", palette: [], slots: [{ id: "s1", name: "paddle", category: "Item", width: 2, height: 2, plan: "new", status: "planned", sequence: "still" }] });
  // An existing slot gets the pixels.
  assert.equal(keepInLibrary(draft(p.id, "paddle")).name, "paddle");
  let slot = getProject(p.id)!.slots.find((s) => s.name === "paddle")!;
  assert.equal(slot.status, "in-progress");
  assert.equal(slot.pendingGrid, true);
  assert.deepEqual(slot.grid, grid);
  assert.deepEqual(getProject(p.id)!.palette, ["#000000", "#ffffff"]);
  // A name the project lacks becomes a new slot.
  keepInLibrary(draft(p.id, "laser"));
  assert.equal(getProject(p.id)!.slots.find((s) => s.name === "laser")?.status, "in-progress");
  // A Ready sprite becomes Changed, never silently Ready with AI pixels.
  const fresh = getProject(p.id)!;
  saveProject({ ...fresh, slots: fresh.slots.map((s) => (s.name === "paddle" ? { ...s, status: "ready" } : s)) });
  keepInLibrary(draft(p.id, "paddle"));
  slot = getProject(p.id)!.slots.find((s) => s.name === "paddle")!;
  assert.equal(slot.status, "changed");
  assert.equal(keepInLibrary(draft("nope", "x")).error, "That project is gone.");
});

test("drawSprite reads the key from Settings: no key means the gate, the key is sent once", async () => {
  const [, , { drawSprite, rowsToGrid }, { saveAi, loadAi }] = await mods();
  saveAi({ ...loadAi(), anthropicKey: "", openaiKey: "", useAnthropic: true, useOpenai: false });
  let calls = 0;
  g.fetch = async () => { calls++; return new Response("{}"); };
  assert.equal((await drawSprite({ prompt: "x", width: 8, height: 8 })).needKey, true);
  assert.equal(calls, 0);

  saveAi({ ...loadAi(), anthropicKey: "sk-ant-test", model: "haiku", monthlyCap: 10, spentCents: 0 });
  let body: Record<string, unknown> = {};
  g.fetch = async (_url: string, init: { body: string }) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ grid: { palette: ["#000"], rows: ["0-", "-0"] }, inputTokens: 1000, outputTokens: 100 }), { status: 200 });
  };
  const done = await drawSprite({ prompt: "a ball", width: 2, height: 2 });
  assert.deepEqual(done.rows, ["0-", "-0"]);
  assert.equal(body.apiKey, "sk-ant-test");
  assert.equal(body.model, "claude-haiku-4-5");
  assert.ok(loadAi().spentCents > 0);
  assert.deepEqual(rowsToGrid(done.rows!), [[0, -1], [-1, 0]]);

  saveAi({ ...loadAi(), monthlyCap: 1, spentCents: 100 });
  assert.match((await drawSprite({ prompt: "x", width: 2, height: 2 })).error ?? "", /cap is used/);
});
