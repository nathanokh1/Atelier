import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { SpriteProject } from "../state/projects";

process.env.ATELIER_AGENT_HOME = mkdtempSync(join(tmpdir(), "atelier-agent-"));

function project(): SpriteProject {
  return {
    id: "bap",
    name: "Bap",
    blurb: "",
    game: null,
    palette: ["#000000", "#ffffff"],
    brief: "",
    slots: [{
      id: "paddle",
      name: "paddle",
      category: "Item",
      width: 2,
      height: 1,
      plan: "keep",
      status: "ready",
      sequence: "still",
    }],
  };
}

test("agent store protects ready sprites and merges new slots", async () => {
  const store = await import("../server/agent/store");
  const client = project();
  const serverCopy = project();
  serverCopy.slots.push({
    id: "freeze",
    name: "power_freeze",
    category: "Item",
    width: 16,
    height: 16,
    plan: "new",
    status: "planned",
    sequence: "still",
  });
  const merged = store.mergeProjects([client], [serverCopy]);
  assert.deepEqual(merged[0]?.slots.map((slot) => slot.name), ["paddle", "power_freeze"]);

  store.syncProjects([project()]);
  const ready = store.writePixels({
    project: "Bap",
    name: "paddle",
    source: "Grok Build · Bap",
    grid: [[0, 1]],
  });
  assert.match(ready.error ?? "", /ready/);

  const created = store.createSlots("Bap", [{ name: "power_freeze", width: 8, height: 8 }], "Claude Code · Bap");
  assert.equal(created.created[0]?.status, "planned");
  const bad = store.writePixels({
    project: "Bap",
    name: "power_freeze",
    source: "Claude Code · Bap",
    grid: Array.from({ length: 8 }, () => [0]),
  });
  assert.match(bad.error ?? "", /8 pixels/);
  assert.match(store.draftAllowed() ?? "", /turned off/);
});

test("a project removed in Atelier is dropped, even though the server had kept it", async () => {
  const store = await import("../server/agent/store");
  const make = (id: string) => ({ id, name: id, blurb: "", brief: "", palette: [], game: null, slots: [] });
  const ids = (list: { id: string }[]) => list.map((p) => p.id);
  store.syncProjects([make("rm-a"), make("rm-b")]);
  assert.ok(ids(store.syncProjects([make("rm-a")])).includes("rm-b"), "one a copy doesn't mention is kept");
  const left = ids(store.syncProjects([make("rm-a")], ["rm-b"]));
  assert.ok(left.includes("rm-a") && !left.includes("rm-b"));
});
