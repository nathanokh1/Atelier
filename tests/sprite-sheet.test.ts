import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import JSZip from "jszip";
import { importSpriteSheet, sharedStrings, worksheetToRows } from "../core/game/sprite-sheet";

// The filled-in Bap workbook lived in a Downloads folder on the wiped PC.
// Put a copy at this path to run the test; it is skipped until then.
const BAP_WORKBOOK = "tests/fixtures/bap-atelier-sprite-sheet.xlsx";

test("the blank handoff workbook imports without errors", async () => {
  const zip = await JSZip.loadAsync(readFileSync("public/handoff/atelier-sprite-sheet.xlsx"));
  const sharedFile = zip.file("xl/sharedStrings.xml");
  const shared = sharedFile ? sharedStrings(await sharedFile.async("string")) : [];
  const sheet = zip.file("xl/worksheets/sheet1.xml");
  assert.ok(sheet);
  const imported = importSpriteSheet(worksheetToRows(await sheet.async("string"), shared));
  assert.ok(imported.name);
});

test("the Bap workbook becomes one slot per sprite", { skip: !existsSync(BAP_WORKBOOK) && "Bap workbook not in tests/fixtures" }, async () => {
  const zip = await JSZip.loadAsync(readFileSync(BAP_WORKBOOK));
  const sharedFile = zip.file("xl/sharedStrings.xml");
  const shared = sharedFile ? sharedStrings(await sharedFile.async("string")) : [];
  const sheet = zip.file("xl/worksheets/sheet1.xml");
  assert.ok(sheet);
  const imported = importSpriteSheet(worksheetToRows(await sheet.async("string"), shared));
  assert.equal(imported.name, "Bap");
  const ball = imported.slots.find((slot) => slot.spriteId === "bap/gameplay/ball");
  const pill = imported.slots.find((slot) => slot.spriteId === "bap/powerups/fireball");
  const paddle = imported.slots.find((slot) => slot.spriteId === "bap/gameplay/paddle");
  const contrast = imported.slots.find((slot) => slot.spriteId === "bap/bricks/normal_hc");
  const kabam = imported.slots.find((slot) => slot.spriteId === "bap/popups/kabam");
  const coinIcon = imported.slots.find((slot) => slot.spriteId === "bap/ui/coin");
  assert.equal(ball?.width, 6);
  assert.equal(ball?.height, 6);
  assert.equal(ball?.plan, "replace-pixels");
  assert.equal(ball?.sequence, "still");
  assert.equal(pill?.width, 36);
  assert.equal(pill?.height, 16);
  assert.match(pill?.prompt ?? "", /Shown at: 18 x 8/);
  assert.equal(paddle?.sequence, "slices");
  assert.equal(contrast?.width, 16);
  assert.equal(contrast?.height, 8);
  assert.equal(kabam?.plan, "keep");
  assert.equal(kabam?.width, 0);
  assert.equal(coinIcon?.width, 0);
  assert.ok(imported.slots.length > 70);
});
