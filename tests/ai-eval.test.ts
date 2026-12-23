// The AI eval's grader: a good drawing passes, and each kind of bad one fails its own check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { score, type EvalCase } from "../scripts/ai-eval/score";

const c: EvalCase = { id: "t", prompt: "", width: 4, height: 4, transparent: true, hue: "red" };
const good = { palette: ["#ff0000", "#1b1b2f"], rows: [".00.", "0000", "0110", ".00."] };
const failed = (grid: typeof good, over: Partial<EvalCase> = {}) => score({ ...c, ...over }, grid).filter((k) => !k.pass).map((k) => k.name);

test("a good sprite passes every check", () => assert.deepEqual(failed(good), []));
test("each fault fails its own check", () => {
  assert.deepEqual(failed({ ...good, rows: [".00.", "0000", "011", ".00."] }), ["size"]);
  assert.deepEqual(failed({ ...good, palette: ["#ff0000"] }), ["palette"]);
  assert.deepEqual(failed({ ...good, rows: ["0000", "0000", "0110", "0000"] }), ["background"]);
  assert.deepEqual(failed({ ...good, palette: ["#0000ff", "#1b1b2f"] }), ["color"]);
  assert.deepEqual(failed({ ...good, rows: ["....", ".0..", "....", "...."] }), ["drawn"]);
  assert.deepEqual(failed(good, { transparent: false }), ["background"]);
});
