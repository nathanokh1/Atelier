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

type Asked = { kind: string; context: string; request: string };
/** Answers for the text calls, one after another. A string is an answer that can't be read. */
async function fakeAsk(page: Page, answers: (Record<string, unknown> | string)[]): Promise<Asked[]> {
  const asked: Asked[] = [];
  await page.route("**/api/ask", async (route) => {
    asked.push(route.request().postDataJSON() as Asked);
    const answer = answers.shift() ?? "nothing left";
    await route.fulfill(typeof answer === "string" ? { status: 422, json: { error: answer, inputTokens: 1000, outputTokens: 100 } } : { json: { answer, inputTokens: 1000, outputTokens: 100 } });
  });
  await page.addInitScript(() => { if (!localStorage.getItem("atelier-ai")) localStorage.setItem("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", openaiKey: "", model: "haiku", monthlyCap: 10 })); });
  return asked;
}
const IDEAS = { ideas: [
  { name: "Coin", group: "Money", sprite: "coin", stat: "Coin value", tiers: [{ from: 0, look: "as it is" }, { from: 10, look: "silver" }, { from: 25, look: "gold" }] },
  { name: "Comet trail", group: "Ball", sprite: "comet", stat: "Ball speed", tiers: [{ from: 0, look: "short" }, { from: 10, look: "longer" }] },
] };

test("Suggest: a thin guide, ideas that are saved, a bad answer, and none at all", async ({ page }) => {
  const asked = await fakeAsk(page, [{ upgrades: "Each tier adds one spark.", colors: "Bright on dark.", style: "Not asked for." }, IDEAS, "Couldn't read the ideas. Try again.", { ideas: [{ odd: true }] }, { ideas: [] }]);
  const project = await demo(page);
  await page.goto(`${project}/upgrades`);
  await page.getByRole("link", { name: "Guided upgrades" }).click();
  await page.waitForURL("**/upgrades/guided");
  await expect(page.getByText("This month: $10.00 left of $10")).toBeVisible();
  await expect(page.getByText("7 sprites: sizes, animations, tiers you already have")).toBeVisible();

  // Rules first: they go into the Game Guide only when approved.
  await page.getByRole("button", { name: "Draft Upgrades rules first" }).click();
  await expect(page.getByText("Each tier adds one spark.")).toBeVisible();
  await expect(page.getByText("Not asked for.")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve Upgrades" }).click();
  await page.getByRole("button", { name: "Approve Colors and light" }).click();
  await expect(page.getByRole("region", { name: "Thin Game Guide" })).toHaveCount(0);
  await expect(page.getByText("Style, colors and Upgrades rules")).toBeVisible();

  await page.getByLabel("A note for the AI (optional)").fill("Coins first");
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  await expect(page.getByText("2 ideas for Brick Pop")).toBeVisible();
  expect(asked[1].kind).toBe("upgrades");
  expect(asked[1].request).toContain("Coins first");
  for (const part of ["Each tier adds one spark.", "- coin (", "Stats that level up", "Game notes"]) expect(asked[1].context).toContain(part);
  await expect(page.getByRole("checkbox", { name: "Coin" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Comet trail" })).not.toBeChecked();
  await expect(page.getByText("No starting art")).toBeVisible();
  await page.getByRole("checkbox", { name: "Comet trail" }).check();
  await expect(page.getByText("2 of 2 picked")).toBeVisible();
  await page.reload();
  await expect(page.getByText("2 of 2 picked")).toBeVisible();
  await expect(page.getByLabel("A note for the AI (optional)")).toHaveValue("Coins first");
  expect((await stored(page)).guided.picks[1].noArt).toBe("park");

  // Unreadable, twice: it says so, asks once each time, and the ideas stay.
  for (const calls of [3, 4]) {
    await page.getByRole("button", { name: /^Suggest again/ }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("Couldn't read the ideas. Try again.");
    await expect(page.getByText("2 of 2 picked")).toBeVisible();
    expect(asked.length).toBe(calls);
  }
  await page.getByRole("button", { name: /^Suggest again/ }).click();
  await expect(page.getByText("No new ideas")).toBeVisible();
  await page.getByRole("button", { name: "Suggest with a note" }).click();
  await expect(page.getByLabel("A note for the AI (optional)")).toBeFocused();
});

test("Choose: AI's picks, prices, the limit, and Start makes the lines", async ({ page }) => {
  await fakeAsk(page, [{ ideas: [
    { name: "Coin", group: "Money", sprite: "coin", stat: "Coin value", tiers: [{ from: 0, look: "as it is" }, { from: 10, look: "silver" }, { from: 25, look: "add a frost ring" }] },
    { name: "Ball", group: "Ball", sprite: "ball", stat: "Ball speed", tiers: [{ from: 0, look: "as it is" }, { from: 10, look: "forked tail" }] },
    IDEAS.ideas[1],
  ] }]);
  const project = await demo(page);
  await page.goto(`${project}/upgrades/guided`);
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  await page.getByRole("button", { name: "Next: choose and see cost" }).click();
  await expect(page.getByRole("heading", { name: "2 lines, 3 steps" })).toBeVisible();
  const coin = page.getByRole("region", { name: "Coin", exact: true }), ball = page.getByRole("region", { name: "Ball", exact: true });
  await expect(coin.getByLabel("T2 method")).toHaveValue("recolor");
  await expect(coin.getByLabel("T3 method")).toHaveValue("add-on");
  await expect(coin.getByLabel("T3 method").locator("option:checked")).toHaveText("Add-on (AI pick)");
  // Off by default: AI doesn't pick Redraw by itself.
  await expect(ball).toContainText("T2 Recolor");
  await page.getByLabel("AI may pick Redraw by itself").check();
  await expect(ball).toContainText("T2 Redraw with AI");

  // A sprite from the Library makes the add-on free.
  await expect(coin.getByText(/3 steps|2 steps · under/)).toBeVisible();
  await coin.getByLabel("T3 add-on").selectOption({ label: "ball, free" });
  await expect(coin.getByText("2 steps · free")).toBeVisible();
  await expect(coin.getByLabel("T3 method").locator("option:checked")).toHaveText("Add-on");

  // Levels that can't work hold Start back.
  await coin.getByLabel("T3 level").fill("5");
  await expect(page.getByText("T3 has to start after level 10, where T2 starts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await coin.getByLabel("T3 level").fill("30");
  await coin.getByLabel("T2 look").fill("cold silver");

  // Nothing left this month: it says so, and offers a way out.
  await page.evaluate(() => { const ai = JSON.parse(localStorage.getItem("atelier-ai")!); localStorage.setItem("atelier-ai", JSON.stringify({ ...ai, spentCents: 1000 })); });
  await page.reload();
  await expect(page.getByText(/more than you have left this month/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start anyway" })).toBeEnabled();
  await page.getByRole("button", { name: /^Switch 1 tier to Recolor/ }).click();
  await expect(page.getByText(/more than you have left this month/)).toHaveCount(0);

  // No starting art: parked, unless you add it.
  const comet = page.getByRole("region", { name: "Comet trail" });
  await comet.getByRole("button", { name: "Add, draw T1 first" }).click();
  await expect(comet.getByText("Drawn with AI first")).toBeVisible();
  await comet.getByRole("button", { name: "Park until the game has art" }).click();
  await expect(comet.getByText(/^Parked: it has no starting art/)).toBeVisible();

  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("region", { name: "The list" })).toContainText("0 of 3 done");
  await expect(page.getByRole("listitem").filter({ hasText: "Parked until the game has art" })).toHaveCount(2);
  const saved = await stored(page);
  expect(saved.upgrades.map((l: { name: string }) => l.name)).toEqual(["Coin", "Ball"]);
  expect(saved.upgrades[0].tiers.map((t: { from: number; look?: string }) => [t.from, t.look])).toEqual([[0, "as it is"], [10, "cold silver"], [30, "add a frost ring"]]);
  await page.reload();
  await expect(page.getByRole("region", { name: "The list" })).toContainText("0 of 3 done");
});
