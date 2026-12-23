/** The Learning Center itself (NOK-224): search, reading, progress, and the ? on each page. */
import { expect, test } from "@playwright/test";

test("search finds an article, and finishing it is remembered", async ({ page }) => {
  await page.goto("/home");
  await page.getByRole("link", { name: "Learn", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Learning Center" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Search help").fill("api key");
  const results = page.getByRole("region", { name: "Search results" });
  await results.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Add your Anthropic key" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Mark as done" }).click();
  await page.getByRole("link", { name: "← All articles" }).click();
  await expect(page.getByText(/^1 of \d+ tutorials done/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^1 of \d+ tutorials done/)).toBeVisible();
  await page.getByLabel("Search help").fill("zebra unicycle");
  await expect(page.getByText("Nothing matches")).toBeVisible();
});

test("every article opens and all its pictures load", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/help");
  const links = await page.locator('main li a[href^="/help/"]').evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  expect(links.length).toBeGreaterThanOrEqual(18);
  for (const href of links) {
    await page.goto(href);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const broken = await page.locator("article img").evaluateAll((all) => Promise.all((all as HTMLImageElement[]).map(async (img) => {
      img.loading = "eager";
      await img.decode().catch(() => {});
      return img.naturalWidth ? null : img.src;
    })));
    expect(broken.filter(Boolean), href).toEqual([]);
  }
});

test("the ? on a Studio page opens that page's article", async ({ page, context }) => {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Help test");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  const project = new URL(page.url()).pathname;
  for (const [path, title] of [["library", "Find and organize sprites"], ["export", "Export your art"]]) {
    await page.goto(`${project}/${path}`);
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: "Help with this page" }).click();
    const help = await opened;
    await expect(help.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
    await help.close();
  }
});

test("reads well on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/help", "/help/sprite-types", "/help/shortcuts"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
});

test("Settings says which address holds the key", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText(/on the local app, localhost:\d+/)).toBeVisible();
});
