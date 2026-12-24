// The Game Guide, the plan's list, and what Ask Atelier may do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, isAction, readAnswer, readPlainly } from "../core/assist/actions";
import { ASK_KINDS, askMessage, askSystem, guidePrompt, planPrompt } from "../core/assist/requests";
import { SECTION_MAX, applySuggestion, guideForDrawing, guideFromSprites, guideIsEmpty, guideMarkdown, learnFrom, newSuggestion, readGuide, type GameGuide } from "../core/game/guide";
import { MAX_ROWS, matchRows, readRows, rowProblem, rowsFromWords } from "../core/game/sprite-list";
import { drawMessage, drawSystem, readOrder, type DrawOrder } from "../core/game/draw-request";

const guide = (sections: GameGuide["sections"] = {}): GameGuide => ({ id: "g", sections, suggestions: [] });

test("a guide survives being written to a file and read back", () => {
  const g = guide({ style: { text: "Thick outline.\nNo gradients." }, rules: { text: "No text." }, ui: { text: "Round buttons." } });
  assert.deepEqual(readGuide(guideMarkdown(g, "Bap")), { style: "Thick outline.\nNo gradients.", rules: "No text.", ui: "Round buttons." });
  assert.equal(guideIsEmpty(guide({ style: { text: "  " } })), true);
});

test("a guide is read from what other AIs send back", () => {
  assert.deepEqual(readGuide('Here you go\n```json\n{"style":"Chunky","colors":["#fff","#000"],"nonsense":"x"}\n```'), { style: "Chunky", colors: "#fff\n#000" });
  assert.deepEqual(readGuide("# G\n## Colours & light\nWarm.\n## Do & Don't\nNo blur.\n## Budget\n$5"), { colors: "Warm.", rules: "No blur." });
  assert.deepEqual(readGuide("no guide here"), {});
  assert.equal(readGuide(`## Art style\n${"x".repeat(5000)}`).style!.length, SECTION_MAX);
});

test("a drawing gets only the sections it needs", () => {
  const g = guide({ style: { text: "Chunky" }, ui: { text: "Round" }, animation: { text: "Bouncy" }, sizes: { text: "16" }, naming: { text: "lower" } });
  assert.equal(guideForDrawing(g, { category: "Item", frames: 1 }), "Art style: Chunky");
  const menu = guideForDrawing(g, { category: "UI", frames: 4 });
  assert.match(menu, /Round/);
  assert.match(menu, /Bouncy/);
  assert.doesNotMatch(menu, /16|lower/);
  const order = readOrder({ prompt: "a coin", width: 8, height: 8, guide: "Art style: Chunky" }) as DrawOrder;
  assert.match(drawSystem(order) + drawMessage(order), /Art style: Chunky/);
});

test("suggestions change nothing until approved, never a locked section, and don't repeat", () => {
  const g = guide({ style: { text: "Chunky." }, rules: { text: "Locked rule.", locked: true } });
  assert.equal(newSuggestion(g, { section: "rules", text: "New rule" }), false);
  assert.equal(newSuggestion(g, { section: "style", text: "chunky" }), false);
  const waiting = { ...g, suggestions: [{ id: "a", section: "style" as const, text: "Warm.", mode: "add" as const, from: "AI" }, { id: "b", section: "rules" as const, text: "X", mode: "replace" as const, from: "AI" }] };
  assert.equal(applySuggestion(waiting, "a").sections.style!.text, "Chunky.\nWarm.");
  assert.equal(applySuggestion(waiting, "b").sections.rules!.text, "Locked rule.");
});

test("the same change kept on two sprites is suggested once", () => {
  let g = learnFrom(guide(), "thicker outline", "ball", "1");
  g = learnFrom(g, "Thicker outline!", "ball", "2");
  assert.equal(g.suggestions.length, 0);
  g = learnFrom(g, "thicker outline", "coin", "3");
  assert.equal(g.suggestions.length, 1);
  g = learnFrom({ ...g, suggestions: [] }, "thicker outline", "bat", "4");
  assert.equal(g.suggestions.length, 0);
});

test("a project with no sprites has nothing to say", () => assert.deepEqual(guideFromSprites("X", [], [], null), {}));

test("lists are read from JSON and tables, cleaned and limited", () => {
  const [bat, gem] = readRows('```json\n{"sprites":[{"name":"Bat Fly!","kind":"character","size":"16x24","frames":"3"},{"name":"gem","width":-4,"height":9999,"frames":0},{"name":"gem"},{"name":""},null]}\n```');
  assert.deepEqual([bat.name, bat.category, bat.width, bat.height, bat.frames], ["bat_fly", "Character", 16, 24, 3]);
  assert.deepEqual([gem.width, gem.height, gem.frames], [16, 512, 1]);
  assert.equal(readRows('{"sprites":[{"name":"gem"},{"name":"gem"}]}').length, 1);
  assert.equal(readRows(JSON.stringify({ sprites: Array.from({ length: 200 }, (_, i) => ({ name: `s${i}` })) })).length, MAX_ROWS);
  assert.deepEqual(readRows("| Name | Size |\n| --- | --- |\n| coin | 8x8 |").map((r) => [r.name, r.width]), [["coin", 8]]);
  assert.deepEqual(readRows("just words"), []);
  assert.deepEqual(rowsFromWords("I need: a bat, the big torch and gems.").map((r) => r.name), ["bat", "big_torch", "gems"]);
});

test("sprites the Library has are matched and left unticked", () => {
  const rows = matchRows(readRows('{"sprites":[{"name":"ball"},{"name":"new"}]}'), [{ id: "1", name: "Ball" }]);
  assert.deepEqual(rows.map((r) => [r.include, r.slotId]), [[false, "1"], [true, undefined]]);
  const twice = [rows[1], { ...rows[1] }];
  assert.ok(rowProblem(twice[0], twice));
  assert.equal(rowProblem(rows[1], rows), undefined);
});

test("Ask Atelier only does what's on its list", () => {
  const answer = readAnswer({ say: "ok", do: [{ action: "go", args: { page: "plan" } }, { action: "rm -rf" }, { action: "constructor" }, "x", { action: "undo", args: "bad" }], next: ["a", 3, "b", "c", "d"] })!;
  assert.deepEqual(answer.steps.map((s) => s.action), ["go", "undo"]);
  assert.deepEqual(answer.steps[1].args, {});
  assert.ok(answer.next.length <= 3 && answer.next.every((n) => typeof n === "string"));
  assert.equal(isAction("toString"), false);
});

test("anything that spends, deletes, replaces or sends asks first", () => {
  const asks = Object.entries(ACTIONS).filter(([, a]) => "asks" in a).map(([id]) => id);
  for (const id of ["draw", "add_frames", "keep", "discard", "remove_project", "disconnect_game", "export", "set_monthly_cap", "delete_frame", "delete_layer", "delete_selected"]) assert.ok(asks.includes(id), id);
});

test("plain requests are understood without AI, and others are left alone", () => {
  const plain = (t: string, editing = false) => readPlainly(t, ["coin", "ball"], editing)?.steps[0];
  assert.deepEqual(plain("Show my unfinished sprites"), { action: "show_sprites", args: { status: "unfinished" } });
  assert.deepEqual(plain("please open the library."), { action: "go", args: { page: "library" } });
  assert.deepEqual(plain("open coin"), { action: "open_sprite", args: { name: "coin" } });
  assert.deepEqual(plain("mark ball ready"), { action: "mark", args: { names: ["ball"], status: "ready" } });
  assert.equal(plain("undo", true)?.action, "undo");
  for (const t of ["undo", "make the coin brighter", "show me how to export sprites", "delete everything", "what sprites do I need for a boss fight"]) assert.equal(plain(t), undefined, t);
});

test("the prompts name what they must", () => {
  for (const kind of ASK_KINDS) assert.match(askSystem(kind), /Return only JSON/);
  assert.match(planPrompt("Bap", "# Guide"), /"sprites"/);
  assert.match(guidePrompt("Bap", "GAME_GUIDE.md"), /GAME_GUIDE\.md/);
  assert.ok(askMessage("facts", "do it").endsWith("do it"));
});
