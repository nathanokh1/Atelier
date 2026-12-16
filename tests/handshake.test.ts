import assert from "node:assert/strict";
import test from "node:test";
import { ownedPlans, readSource } from "../core/game/plan-source";
import { STARTER_SETS } from "../core/game/starters";

test("a handshake file becomes coded sprites that stay in the game until replaced", () => {
  const read = readSource(JSON.stringify({
    version: 1,
    name: "Bap",
    engine: "adapter-a",
    palette: ["#140c1c", "#deeed6"],
    baseSize: { width: 8, height: 8 },
    sprites: [{ name: "ball", width: 2, height: 1, category: "Item", pixels: [[0, -1]] }],
  }));
  assert.equal(read.kind, "handshake");
  if (read.kind !== "handshake") return;
  assert.equal(read.handshake.sprites[0]?.grid[0]?.[1], -1);
  assert.equal(ownedPlans(["keep", "new"]), 1);
});

test("a markdown note without JSON stays a brief", () => {
  const read = readSource("# CastledMe\nA top-down castle.");
  assert.equal(read.kind, "brief");
  if (read.kind !== "brief") return;
  assert.equal(read.brief.name, "CastledMe");
});

test("the brick breaker starter lists 18 slots", () => {
  assert.equal(STARTER_SETS.find((set) => set.id === "brick-breaker")?.slots.length, 18);
});
