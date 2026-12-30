/**
 * Upgrade looks on a real page: a tier made each way, the checks, skins, old
 * upgrade steps, and what an export writes. AI answers come from here.
 */
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "parallel", timeout: 60_000 });

async function demo(page: Page): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  const project = new URL(page.url()).pathname;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles("public/learn/demo-game/atelier-handshake.json");
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  return project;
}

/** Start a line on a sprite and open it. */
async function line(page: Page, project: string, sprite: string, o: { stat?: string; max?: string; group?: string } = {}) {
  await page.goto(`${project}/upgrades`);
  await page.getByRole("button", { name: "New line by hand" }).click();
  const form = page.getByRole("dialog", { name: "New upgrade line" });
  await form.getByLabel("What gets better").selectOption({ label: sprite });
  await form.getByLabel("Which stat upgrades it").fill(o.stat ?? "Level");
  if (o.max) await form.getByLabel(/^Highest level/).fill(o.max);
  if (o.group) await form.getByLabel("Group (optional)").fill(o.group);
  await form.getByRole("button", { name: "Make upgradable" }).click();
  await page.waitForURL("**/upgrades/*");
  await expect(page.getByRole("region", { name: "Levels" })).toBeVisible();
}
const make = (page: Page) => page.getByRole("region", { name: "Make this tier" });
const after = (page: Page, tier: string) => page.getByRole("button", { name: `Tier after ${tier}` }).click();
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("atelier-projects-v2")!)[0]);

test("recolor, keep, edit the first tier, and the second may be out of date", async ({ page }) => {
  const project = await demo(page);
  await line(page, project, "coin");
  const url = page.url();
  await after(page, "T1");
  // Nothing to send until a color changes, and picking a way to make it makes nothing.
  await expect(make(page).getByRole("button", { name: "Send T2 to Review" })).toBeDisabled();
  await make(page).getByRole("radio", { name: /Redraw with AI/ }).click();
  await expect(make(page).getByLabel("Cost")).toContainText("1 drawing, 4 frames");
  expect((await stored(page)).slots).toHaveLength(7);
  await make(page).getByRole("radio", { name: /Recolor/ }).click();
  await make(page).getByRole("button", { name: "darker" }).click();
  await make(page).getByRole("button", { name: "Send T2 to Review" }).click();
  await make(page).getByRole("link", { name: "Open Review" }).click();
  await page.getByRole("button", { name: "Keep coin.t2" }).click();
  await page.goto(url);
  const cell = page.getByRole("button", { name: "default at T2: open in the editor" });
  await expect(cell).toBeVisible();
  // The frames and their timing reach the editor.
  const before = (await stored(page)).slots.find((s: { name: string }) => s.name === "coin.t2").pendingFrames[0];
  expect(before.frames).toHaveLength(4);
  await cell.click();
  await page.waitForURL("**/sprite/coin.t2");
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Sequences", exact: true }).click();
  await expect(page.getByText(`${before.durations[0]} ms`, { exact: true })).toHaveCount(4);
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  await page.getByRole("button", { name: "Upgrades", exact: true }).click();
  await page.waitForURL("**/upgrades/*?tier=t2");
  await expect(page.getByText(/May be out of date/)).toHaveCount(0);
  // Kept pixels on T1 change it, the way a redraw does.
  await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("atelier-projects-v2")!);
    const coin = all[0].slots.find((s: { name: string }) => s.name === "coin");
    Object.assign(coin, { plan: "replace-pixels", status: "in-progress", pendingFrames: [{ mode: "replace", width: coin.width, height: coin.height, palette: ["#ff00ff"], frames: Array(4).fill(Array.from({ length: coin.height }, () => Array(coin.width).fill(0))) }] });
    localStorage.setItem("atelier-projects-v2", JSON.stringify(all));
  });
  await page.reload();
  const tier = page.getByRole("region", { name: "This tier" });
  await expect(tier.getByText(/May be out of date/)).toBeVisible();
  await page.goto(`${project}/library`);
  await expect(page.getByRole("img", { name: /^Check: May be out of date/ })).toHaveCount(1);
  await page.goto(url + "?tier=t2");
  await tier.getByRole("button", { name: "Keep it as it is" }).click();
  await expect(tier.getByText(/May be out of date/)).toHaveCount(0);
});

test("add-on and by hand, a split, animations, and removing a tier", async ({ page }) => {
  const project = await demo(page);
  await line(page, project, "ball");
  await after(page, "T1");
  await after(page, "T2");
  await page.getByRole("button", { name: "Split beside T3" }).click();
  await expect(page.getByText("Player picks one")).toBeVisible();
  await expect(page.getByRole("button", { name: /^ball T3b/ })).toHaveAttribute("aria-pressed", "true");
  await make(page).getByRole("radio", { name: /Add-on/ }).click();
  await make(page).getByLabel("Sprite to put on it").selectOption({ label: "coin" });
  await make(page).getByLabel("Pixels across").fill("2");
  await make(page).getByRole("button", { name: "Send T3b to Review" }).click();
  await expect(make(page).getByRole("status")).toContainText("1 drawing is waiting on Review.");
  await expect(page.getByRole("button", { name: /^ball T3b/ }).getByRole("img", { name: "Waiting on Review" })).toBeVisible();
  // A second animation is a warning only where a tier has been started.
  await page.getByRole("button", { name: "Add an animation" }).click();
  await page.getByLabel("Animation", { exact: true }).fill("attack");
  await page.getByLabel("Its first sprite").selectOption({ label: "coin" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^ball T2/ }).click();
  await make(page).getByLabel("default").check();
  await make(page).getByLabel("attack").uncheck();
  await make(page).getByRole("radio", { name: /Draw by hand/ }).click();
  await make(page).getByRole("button", { name: "Copy and open T2" }).click();
  await page.waitForURL("**/sprite/ball.t2");
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Upgrades", exact: true }).click();
  await page.waitForURL("**/upgrades/*?tier=t2");
  await expect(page.getByText("Falls back to T1 for attack")).toBeVisible();
  await page.getByRole("button", { name: "Remove T2" }).click();
  const ask = page.getByRole("alertdialog", { name: "Remove tier" });
  await expect(ask).toContainText("Remove T2, T3a, T3b?");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /^ball T2/ })).toBeVisible();
  await page.getByRole("button", { name: "Remove T2" }).click();
  await ask.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("button", { name: /^ball T2/ })).toHaveCount(0);
  const { slots } = await stored(page);
  expect(slots.filter((s: { archived?: boolean }) => s.archived).map((s: { name: string }) => s.name).sort()).toEqual(["ball.t2", "ball.t3b"]);
});

test("AI draws from the tier before, with the rules, and only after the button", async ({ page }) => {
  const asked: { guide?: string; prompt: string; frames: number; start?: { frames: string[][] } }[] = [];
  await page.route("**/api/sprite-draft", async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const rows = Array.from({ length: body.height }, () => "0".repeat(body.width));
    await route.fulfill({ json: { grid: { palette: ["#ff00ff"], rows }, frames: Array.from({ length: body.frames }, () => rows), inputTokens: 1000, outputTokens: 1000 } });
  });
  await page.addInitScript(() => localStorage.setItem("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", openaiKey: "", model: "haiku", monthlyCap: 10 })));
  const project = await demo(page);
  await line(page, project, "coin");
  await after(page, "T1");
  await make(page).getByRole("radio", { name: /Redraw with AI/ }).click();
  await make(page).getByLabel("What changes at this tier").fill("a red gem in the middle");
  await expect(make(page).getByLabel("Cost")).toContainText("$");
  expect(asked).toHaveLength(0);
  await make(page).getByRole("button", { name: "Draw T2" }).click();
  await expect(make(page).getByRole("status")).toContainText("waiting on Review");
  expect(asked).toHaveLength(1);
  expect(asked[0].prompt).toContain("a red gem in the middle");
  expect(asked[0].guide).toContain("Each tier adds one new idea");
  expect(asked[0].frames).toBe(4);
  expect(asked[0].start!.frames).toHaveLength(4);
  await page.goto(`${project}/review`);
  await page.getByRole("button", { name: "Keep and fix by hand" }).click();
  await page.waitForURL("**/sprite/coin.t2");
});

test("few levels, a dragged edge, a skin at one tier, and the list", async ({ page }) => {
  const project = await demo(page);
  await line(page, project, "ball", { stat: "Blast size", max: "2", group: "Fire" });
  await after(page, "T1");
  await after(page, "T2");
  await expect(page.getByRole("button", { name: "Tier after T3" })).toBeDisabled();
  await expect(page.getByRole("slider", { name: "T3 starts at level" })).toHaveAttribute("aria-valuenow", "2");
  await page.getByLabel("Highest level").fill("100");
  await page.getByLabel("Highest level").blur();
  const edge = page.getByRole("slider", { name: "T3 starts at level" });
  await expect(edge).toHaveAttribute("aria-valuemax", "100"); // the bar has redrawn with the new end
  const bar = (await page.getByRole("group", { name: "Levels of Blast size" }).boundingBox())!;
  const from = (await edge.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, from.y + 10, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await edge.getAttribute("aria-valuenow")) - 50)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Add a skin" }).click();
  await page.getByLabel("Skin name").fill("Frost");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // This palette has no cooler blue, and the page says so instead of doing nothing.
  await make(page).getByRole("button", { name: "cooler" }).click();
  await expect(make(page).getByRole("status")).toContainText("nothing cooler");
  await make(page).getByRole("button", { name: "darker" }).click();
  await make(page).getByRole("button", { name: "Send T1 Frost to Review" }).click();
  await make(page).getByRole("link", { name: "Open Review" }).click();
  await page.getByRole("button", { name: "Keep ball.frost" }).click();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Frost at T1" })).not.toContainText("Shows");
  await expect(page.getByRole("button", { name: "Frost at T2" })).toContainText("Shows T1");
  await page.goto(`${project}/upgrades`);
  await page.getByRole("button", { name: "List" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.reload();
  await page.getByRole("button", { name: /^T3/ }).click();
  await page.waitForURL("**/upgrades/*?tier=t3");
});

test("export writes the drawn tiers and the levels", async ({ page }) => {
  const project = await demo(page);
  await line(page, project, "coin", { stat: "Duration" });
  for (const t of ["T1", "T2", "T3"]) await after(page, t);
  await page.getByRole("button", { name: /^coin T2/ }).click();
  await make(page).getByRole("button", { name: "darker" }).click();
  await make(page).getByRole("button", { name: "Send T2 to Review" }).click();
  await make(page).getByRole("link", { name: "Open Review" }).click();
  await page.getByRole("button", { name: "Keep coin.t2" }).click();
  await page.goto(`${project}/library`);
  await page.getByLabel("Stage for coin.t2").or(page.getByLabel("Plan for coin.t2")).selectOption("ready");
  await page.goto(`${project}/export`);
  const upgrades = page.getByRole("region", { name: "Upgrades" });
  await expect(upgrades).toContainText("T3 shows T2");
  await upgrades.getByLabel("Send all of coin").uncheck();
  await expect(page.getByLabel("Send coin.t2")).not.toBeChecked();
  await upgrades.getByLabel("Send all of coin").check();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download 1 sprite/ }).click();
  const zip = await JSZip.loadAsync(readFileSync(await (await download).path()));
  const file = Object.keys(zip.files).find((n) => n.endsWith("atelier-manifest.json"))!;
  const [got] = JSON.parse(await zip.file(file)!.async("string")).upgradeLines;
  expect(got.drivenBy).toBe("Duration");
  expect(got.looks).toEqual([{ sprite: "coin.t2", tier: "t2", animation: "default" }]);
  expect(got.levelTable.map((s: { from: number }) => s.from)).toEqual([0, 10, 25, 40]);
});

test("upgrade steps from the Sequences view become tiers, and a copy of the project keeps them", async ({ page }) => {
  const project = await demo(page);
  await page.goto(`${project}/sprite/ball`);
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Sequences", exact: true }).click();
  await page.getByRole("button", { name: "New sequence" }).click();
  await page.getByRole("menuitem", { name: /^Upgrade/ }).click();
  await page.getByRole("button", { name: "New upgrade" }).click();
  await expect(page.getByRole("button", { name: "Try Lv2" })).toBeVisible();
  await page.waitForTimeout(1500); // autosave
  await line(page, project, "ball");
  await expect(page.getByRole("button", { name: "ball T2 Lv2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "default at T2: open in the editor" })).toBeVisible();
  // The copy's tiers point at the copy's own sprites.
  await page.goto("/studio");
  await page.getByRole("button", { name: "More for Brick Pop" }).click();
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(page.getByRole("button", { name: "More for Brick Pop copy" })).toBeVisible();
  const all = await page.evaluate(() => JSON.parse(localStorage.getItem("atelier-projects-v2")!));
  const [first, copy] = ["Brick Pop", "Brick Pop copy"].map((name) => all.find((p: { name: string }) => p.name === name));
  const names = (p: { slots: { id: string; name: string }[]; upgrades: { looks: { slot: string }[] }[] }) => p.upgrades[0].looks.map((l) => p.slots.find((s) => s.id === l.slot)?.name);
  expect(names(copy)).toEqual(["ball", "ball.t2"]);
  expect(copy.upgrades[0].looks[0].slot).not.toBe(first.upgrades[0].looks[0].slot);
});
