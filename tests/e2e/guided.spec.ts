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

/** Drawings, each a full square in its own color. */
async function fakeDraw(page: Page) {
  const drawn: { prompt: string; frames: number }[] = [];
  await page.route("**/api/sprite-draft", async (route) => {
    const body = route.request().postDataJSON() as { prompt: string; frames: number; width: number; height: number };
    drawn.push(body);
    const rows = Array.from({ length: body.height }, () => "0".repeat(body.width));
    await route.fulfill({ json: { grid: { palette: [`#ff00${(16 + drawn.length).toString(16)}`], rows }, frames: Array.from({ length: body.frames }, () => rows), inputTokens: 1000, outputTokens: 1000 } });
  });
  return drawn;
}

test("One at a time: keep, redo with a note, skip, fix by hand, and come back later", async ({ page }) => {
  await fakeAsk(page, [{ ideas: [{ name: "Coin", group: "Money", sprite: "coin", stat: "Coin value", tiers: [{ from: 0, look: "as it is" }, { from: 10, look: "silver" }, { from: 25, look: "taller" }, { from: 40, look: "taller again" }, { from: 60, look: "giant" }] }] }]);
  const drawn = await fakeDraw(page);
  const project = await demo(page);
  await page.goto(`${project}/upgrades/guided`);
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  await page.getByRole("button", { name: "Next: choose and see cost" }).click();
  await page.getByLabel("AI may pick Redraw by itself").check();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const list = page.getByRole("region", { name: "The list" }), step = page.getByRole("region", { name: "This step" });

  // T2 is a recolor: made straight away, free, and still waits for Keep.
  await expect(step.getByRole("group", { name: /beside T1$/ })).toBeVisible();
  await expect(step.getByRole("list", { name: "Checks" })).toContainText("4 frames, same as T1");
  await expect(step.getByRole("region", { name: "Colors" })).toBeVisible();
  expect(drawn.length).toBe(0);
  await step.getByLabel(/^New color for/).first().fill("#ff0000");
  await expect.poll(async () => Object.keys((await stored(page)).guided.picks[0].tiers[1].colors ?? {}).length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Keep and go to next" }).click();

  // T3 costs, and Keep started it. Then a redo with a note.
  await expect(step.getByRole("heading", { name: "Coin T3" })).toBeVisible();
  await expect(step.getByRole("group", { name: /beside T2$/ })).toBeVisible();
  expect(drawn.length).toBe(1);
  await expect(page.getByText("Skip: T4 will build on T2 instead, and the game shows T2 for T3's levels.")).toBeVisible();
  await page.getByLabel("Redo with a note").fill("less tall");
  await page.getByRole("button", { name: /^Redo · / }).click();
  await expect(step.getByText("You asked: less tall")).toBeVisible();
  await expect.poll(() => drawn.length).toBe(2);
  expect(drawn[1].prompt).toContain("less tall");

  // It waits here, not on Review.
  await expect(step.getByRole("group", { name: /beside T2$/ })).toBeVisible();
  await page.goto(`${project}/review`);
  await expect(page.getByText("coin.t3")).toHaveCount(0);
  await page.goto(`${project}/upgrades/guided`);
  await expect(step.getByRole("group", { name: /beside T2$/ })).toBeVisible();
  await page.getByRole("button", { name: "Keep and go to next" }).click();
  await expect(list).toContainText("Coin T3 · kept after 1 redo");

  // Skip T4: T5 builds on T3.
  await expect(step.getByRole("heading", { name: "Coin T4" })).toBeVisible();
  await expect(step.getByRole("group", { name: /beside T3$/ })).toBeVisible();
  await page.getByRole("button", { name: "Skip this tier" }).click();
  await expect(step.getByRole("heading", { name: "Coin T5" })).toBeVisible();
  await expect(step.getByRole("group", { name: /beside T3$/ })).toBeVisible();
  expect(drawn.length).toBe(4);

  // Fix it by hand, and back.
  await page.getByRole("button", { name: "Fix by hand in the Sprite editor" }).click();
  await page.waitForURL("**/sprite/coin.t5");
  await page.getByRole("link", { name: "Done with Coin T5: back to Guided upgrades" }).click();
  const done = page.getByRole("region", { name: "All done" });
  await expect(done).toContainText("2 kept, 1 fixed by hand, 1 skipped");
  await expect(list).toContainText("Coin T4 · skipped");
  const saved = await stored(page);
  expect(saved.guided.steps.map((s: { state: string; builtOn?: string }) => [s.state, s.builtOn])).toEqual([["kept", "t1"], ["kept", "t2"], ["skipped", "t3"], ["fixed", "t3"]]);
  expect(saved.upgrades[0].looks.map((l: { tier: string }) => l.tier)).toEqual(["t1", "t2", "t3", "t5"]);
  await page.goto(`${project}/upgrades`);
  await expect(page.getByRole("region", { name: "Coin" })).toBeVisible();
});

/** Coin with the given tiers, started and on the One at a time screen. "taller" is a drawing, a color is free. */
async function begin(page: Page, looks: string[]): Promise<string> {
  await fakeAsk(page, [{ ideas: [{ name: "Coin", group: "Money", sprite: "coin", stat: "Coin value", tiers: [{ from: 0, look: "as it is" }, ...looks.map((look, i) => ({ from: (i + 1) * 10, look }))] }] }]);
  const project = await demo(page);
  await page.goto(`${project}/upgrades/guided`);
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  await page.getByRole("button", { name: "Next: choose and see cost" }).click();
  await page.getByLabel("AI may pick Redraw by itself").check();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("region", { name: "The list" })).toBeVisible();
  return project;
}
const spend = (page: Page, cents: number) => page.evaluate((n) => { const ai = JSON.parse(localStorage.getItem("atelier-ai")!); localStorage.setItem("atelier-ai", JSON.stringify({ ...ai, spentCents: n })); }, cents);

test("the monthly limit stops before a drawing it can't pay for, and free steps still work", async ({ page }) => {
  const drawn = await fakeDraw(page);
  const project = await begin(page, ["taller", "silver"]);
  await expect(page.getByRole("button", { name: /^Make it/ })).toBeVisible();
  await spend(page, 999.99);
  await page.reload();
  const bar = page.getByRole("region", { name: "Paused: $10.00 of $10 used" });
  await expect(bar).toContainText("2 steps left");
  await expect(bar.getByRole("link", { name: "Raise limit" })).toBeVisible();
  // The free tier would be built on the one that isn't decided, so it isn't offered yet.
  await expect(bar.getByRole("button", { name: "Do free steps" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Make it/ })).toHaveCount(0);
  await page.goto(`${project}/upgrades`);
  await expect(page.getByRole("region", { name: "Guided run" })).toContainText("Continue: 0 of 2 done");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("Guided · waiting")).toBeVisible();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Skip this tier" }).click();
  await expect(page.getByRole("group", { name: /beside T1$/ })).toBeVisible();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(page.getByRole("region", { name: "All done" })).toContainText("1 kept, 0 fixed by hand, 1 skipped");
  expect(drawn.length).toBe(0);
});

test("offline: nothing is sent, and what was asked for goes when the internet is back", async ({ page, context }) => {
  const drawn = await fakeDraw(page);
  await begin(page, ["silver", "taller"]);
  await expect(page.getByRole("group", { name: /beside T1$/ })).toBeVisible();
  await context.setOffline(true);
  const bar = page.getByRole("region", { name: "Offline. Drawing is paused." });
  await expect(bar).toBeVisible();
  await page.getByRole("button", { name: "Keep and go to next" }).click();
  await expect(page.getByRole("region", { name: "The list" })).toContainText("Coin T2 · kept");
  expect(drawn.length).toBe(0);
  await context.setOffline(false);
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("group", { name: /beside T2$/ })).toBeVisible();
  expect(drawn.length).toBe(1);
});

test("closed while drawing: it says so once, and doesn't draw again by itself", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/sprite-draft", () => { sent++; });
  const project = await begin(page, ["taller"]);
  await page.getByRole("button", { name: /^Make it/ }).click();
  await expect(page.getByRole("region", { name: "This step" })).toContainText("Drawing Coin T2");
  await expect.poll(() => sent).toBe(1);
  await page.goto(`${project}/upgrades`);
  const bar = page.getByRole("region", { name: "1 drawing didn't finish" });
  await expect(bar).toContainText("Your key may have been charged");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(bar.getByRole("button", { name: /^Try again · / })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Skip it" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Try again · / })).toBeVisible();
  await expect(bar).toHaveCount(0);
  expect(sent).toBe(1);
});

test("a drawing that fails twice pauses the run; an earlier change offers Redraw?", async ({ page }) => {
  let bad = 2, sent = 0;
  await page.route("**/api/sprite-draft", async (route) => {
    sent++;
    const { width, height, frames } = route.request().postDataJSON() as { width: number; height: number; frames: number };
    const rows = Array.from({ length: height }, () => "0".repeat(width));
    await route.fulfill(bad-- > 0 ? { status: 500, json: { error: "Overloaded." } } : { json: { grid: { palette: [`#ff00${(16 + sent).toString(16)}`], rows }, frames: Array.from({ length: frames }, () => rows), inputTokens: 1000, outputTokens: 1000 } });
  });
  const project = await begin(page, ["taller", "taller again"]);
  await page.getByRole("button", { name: /^Make it/ }).click();
  const failed = page.getByRole("region", { name: "The drawing failed" });
  await expect(failed).toContainText("Overloaded. You weren't charged.");
  await failed.getByRole("button", { name: /^Try again/ }).click();
  const paused = page.getByRole("region", { name: "Paused: 2 drawings failed in a row" });
  await expect(paused).toBeVisible();
  await expect(page.getByRole("button", { name: "Fix by hand in the Sprite editor" })).toBeEnabled();
  await paused.getByRole("button", { name: /^Try again/ }).click();
  await expect(page.getByRole("group", { name: /beside T1$/ })).toBeVisible();
  await page.getByRole("button", { name: "Keep and go to next" }).click();
  await expect(page.getByRole("group", { name: /beside T2$/ })).toBeVisible();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(page.getByRole("region", { name: "All done" })).toBeVisible();
  expect(sent).toBe(4);

  // T2 is recolored on its own page, so T3 is out of date.
  await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("atelier-projects-v2")!);
    const slot = all[0].slots.find((s: { name: string }) => s.name === "coin.t2");
    slot.pendingFrames = [{ mode: "replace", width: 16, height: 16, palette: ["#00ff00"], frames: [Array.from({ length: 16 }, () => Array(16).fill(0))], durations: [100] }];
    localStorage.setItem("atelier-projects-v2", JSON.stringify(all));
  });
  await page.goto(`${project}/upgrades`);
  const changed = page.getByRole("region", { name: "1 look may be out of date" });
  await expect(changed).toBeVisible();
  await page.goto(`${project}/upgrades/guided`);
  await expect(page.getByRole("region", { name: "The list" })).toContainText("Coin T3 · Redraw?");
  expect(sent).toBe(4);
  await changed.getByRole("button", { name: "Keep as it is" }).click();
  await expect(changed).toHaveCount(0);
  await expect(page.getByRole("region", { name: "The list" })).not.toContainText("Redraw?");
});

test("an idea with no art is parked, and T1 can be drawn or the idea removed", async ({ page }) => {
  await fakeAsk(page, [IDEAS]);
  const drawn = await fakeDraw(page);
  const project = await demo(page);
  await page.goto(`${project}/upgrades`);
  await expect(page.getByText("No upgrade lines yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "New line by hand" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the Game Guide" })).toBeVisible();
  await page.getByRole("link", { name: "Suggest upgrade ideas" }).click();
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  await page.getByLabel("Comet trail").check();
  await page.getByRole("button", { name: "Next: choose and see cost" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const parked = page.getByRole("region", { name: "Comet trail is parked" });
  await expect(parked).toContainText("Waiting on Brick Pop");
  await parked.getByRole("button", { name: "Draw T1 now" }).click();
  await expect(parked).toHaveCount(0);
  await expect(page.getByRole("region", { name: "The list" })).toContainText("Comet trail T1");
  expect(drawn.length).toBe(0);
});
