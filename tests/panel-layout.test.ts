import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LAYOUT, LIMITS, PRESETS, SECTIONS, moveBefore, normalizeLayout, sameLayout, snapTools } from "../state/panel-layout";

test("a stored layout is always usable, whatever is in it", () => {
  for (const bad of [null, "x", 4, [], {}]) assert.deepEqual(normalizeLayout(bad), DEFAULT_LAYOUT);
  const fixed = normalizeLayout({ nav: 9999, side: 1, tools: NaN, timeline: 1, hidden: ["nav", "nope"], order: ["layers", "layers", "nope"], collapsed: ["palette"], heights: { preview: 5, nope: 3 } });
  assert.equal(fixed.nav, LIMITS.nav[1]);
  assert.equal(fixed.side, LIMITS.side[0]);
  assert.equal(fixed.tools, DEFAULT_LAYOUT.tools);
  assert.equal(fixed.timeline, LIMITS.timeline[0]);
  assert.deepEqual(fixed.hidden, ["nav"]);
  assert.equal(fixed.order[0], "layers");
  assert.deepEqual([...fixed.order].sort(), [...SECTIONS].sort());
  assert.deepEqual(fixed.collapsed, ["palette"]);
  assert.deepEqual(fixed.heights, { preview: LIMITS.section[0] });
});

test("every ready-made layout is different and already in range", () => {
  for (const p of PRESETS) assert.deepEqual(normalizeLayout(p.layout), { ...p.layout, hidden: normalizeLayout(p.layout).hidden });
  assert.equal(PRESETS.filter((p) => sameLayout(p.layout, DEFAULT_LAYOUT)).length, 1);
});

test("sections move up, down and to the end; tools snap to whole columns", () => {
  assert.deepEqual(moveBefore(["sprite", "preview", "palette"], "palette", "sprite"), ["palette", "sprite", "preview"]);
  assert.deepEqual(moveBefore(["sprite", "preview", "palette"], "sprite", null), ["preview", "palette", "sprite"]);
  assert.deepEqual(moveBefore(["sprite", "preview"], "sprite", "sprite"), ["sprite", "preview"]);
  assert.deepEqual([56, 70, 95, 188].map(snapTools), [56, 56, 100, 188]);
});
