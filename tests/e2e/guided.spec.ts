/** Guided upgrades on a real page. AI answers come from here, never from a real key. */
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "parallel", timeout: 60_000 });

async function demo(page: Page): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 30_000 });
  const project = new URL(page.url()).pathname;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles("public/learn/demo-game/atelier-handshake.json");
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  return project;
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("atelier-projects-v2")!)[0]);

test("a run survives a reload and changes to the rest of the project", async ({ page }) => {
  const project = await demo(page);
  expect(await stored(page)).not.toHaveProperty("guided");
  const run = {
    id: "r1", createdAt: "2026-12-25T00:00:00.000Z", stage: "steps", note: "Power-ups only",
    ideas: [{ id: "i1", name: "Coin", group: "Money", sprite: "coin", drivenBy: "Coin value", tiers: [{ from: 0, look: "" }, { from: 10, look: "silver" }], hasArt: true }],
    picks: [{ idea: "i1", drivenBy: "Coin value", tiers: [{ from: 0, look: "" }, { from: 12, look: "silver", method: "recolor", by: "ai" }] }],
    steps: [{ id: "s1", idea: "i1", line: "l1", tier: "t2", depth: 2, row: { animation: "default" }, state: "kept", method: "recolor", cents: 0, spent: 0, builtOn: "t1", notes: ["shinier"] }],
  };
  await page.evaluate((guided) => {
    const all = JSON.parse(localStorage.getItem("atelier-projects-v2")!);
    all[0].guided = guided;
    localStorage.setItem("atelier-projects-v2", JSON.stringify(all));
  }, run);
  await page.goto(`${project}/library`);
  await page.getByLabel(/^(Stage|Plan) for coin$/).selectOption("ready");
  await page.reload();
  await expect(page.getByLabel(/^(Stage|Plan) for coin$/)).toHaveValue("ready");
  expect((await stored(page)).guided).toEqual(run);
});
