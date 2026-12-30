/** The Update button. What it runs is tested in tests/update.test.ts; here the answers are made up. */
import { expect, test, type Page } from "@playwright/test";
import type { UpdateStatus } from "../../core/update";

// The offline helper makes its own requests, which page.route can't answer.
test.use({ serviceWorkers: "block" });

async function server(page: Page, status: () => UpdateStatus | null, post: object = { id: "u1" }) {
  await page.route("**/api/update*", (route) => {
    if (route.request().method() === "POST") return route.fulfill({ status: "error" in post ? 409 : 200, json: post });
    const now = status();
    return now ? route.fulfill({ json: now }) : route.abort();
  });
}
const button = (page: Page) => page.getByRole("button", { name: "Update Atelier" });

test("it's at the top of every page when there's an update, and nowhere when there isn't", async ({ page }) => {
  let available = true;
  await server(page, () => ({ kind: "local", available, version: "0.9.0" }));
  for (const path of ["/", "/home", "/studio", "/studio/sandbox", "/editor", "/settings", "/help"]) {
    await page.goto(path);
    await expect(button(page), path).toHaveCount(1);
    await expect(button(page), path).toBeInViewport();
  }
  available = false;
  await page.goto("/home");
  await page.waitForResponse("**/api/update");
  await expect(button(page)).toHaveCount(0);
});

test("with nothing to install, it says the version, which copy this is, and that it's up to date", async ({ page }) => {
  let checked = true;
  await page.route("**/api/update*", (route) => route.fulfill({ json: { kind: "local", available: false, checked } }));
  await page.goto("/home");
  const version = page.getByRole("button", { name: /^Atelier version/ });
  await expect(version).toHaveText(/^v\d+\.\d+\.\d+ · This computer.*Up to date$/);
  await version.click();
  await expect(page.getByRole("dialog", { name: "Atelier version" })).toContainText("You have the latest version.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  checked = false; // offline: it mustn't claim to be up to date
  await version.click();
  await expect(page.getByRole("dialog", { name: "Atelier version" })).toContainText("couldn't check");
  await expect(version).not.toContainText("Up to date");
});

test("it updates, waits while Atelier is off, and comes back without the button", async ({ page }) => {
  let polls = -1;
  await server(page, () => {
    if (polls < 0) return { kind: "local", available: true, version: "0.9.0" };
    polls++;
    if (polls === 1) return { kind: "local", available: false, run: { id: "u1", state: "running", message: "Installing it" } };
    if (polls === 2) return null;
    return { kind: "local", available: false, run: { id: "u1", state: "done", message: "" } };
  });
  await page.goto("/home");
  await button(page).click();
  polls = 0;
  await expect(page.getByRole("dialog")).toContainText("Installing it");
  await page.waitForEvent("load");
  await expect(page.getByText("What are you making?")).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test("it says why when it can't update", async ({ page }) => {
  await server(page, () => ({ kind: "local", available: true }), { error: "The update changes files you've also changed: notes.md." });
  await page.goto("/home");
  await button(page).click();
  await expect(page.getByRole("dialog")).toContainText("notes.md");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page)).toBeEnabled();
});

test("the Mac app's own updater is used there", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).atelierDesktop = { agentUrl: "http://127.0.0.1:4399", keys: { load: () => ({ anthropicKey: "", openaiKey: "" }), save: () => undefined }, update: { check: async () => ({ available: true, version: "0.9.0" }), install: async () => ({ ok: false, message: "It didn't build." }) } };
  });
  await page.goto("/home");
  await button(page).click();
  await expect(page.getByRole("dialog")).toContainText("It didn't build.");
});

test("another site can't press the button", async ({ request }) => {
  expect((await request.post("/api/update", { headers: { origin: "https://example.com" } })).status()).toBe(403);
  expect((await request.post("/api/update")).status()).toBe(403);
});

test.describe("with the offline helper", () => {
  test.use({ serviceWorkers: "allow" });
  test("an old answer about updates is never kept", async ({ page }) => {
    await page.goto("/home");
await page.evaluate(() => navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => undefined));
    await page.reload();
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await page.evaluate(() => fetch("/api/update").then((r) => r.text()));
    await page.waitForTimeout(500);
    expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => u.includes("/api/")))).toEqual([]);
  });
});
