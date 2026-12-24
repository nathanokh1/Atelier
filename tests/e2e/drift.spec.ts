/**
 * Studio drift fixes (NOK-397): two AI drafts side by side, New Sprite opens on
 * Blank, Recent shows what each item is. The AI route is answered here, with
 * made-up keys, so nothing reaches a provider.
 */
import { expect, test, type Page } from "@playwright/test";

async function newSprite(page: Page, name: string) {
  await page.goto("/home");
  await page.getByRole("button", { name: /^Sprite/ }).click();
  const dialog = page.getByRole("dialog", { name: "New Sprite" });
  // Blank is the first thing you see.
  await expect(dialog.getByLabel("Name", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Sprite description")).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Tile", exact: true }).click();
  await dialog.getByRole("button", { name: "Create sprite" }).click();
  await page.waitForURL(`**/sprite/${name}`);
  await expect(page.getByRole("button", { name: "Draft from a prompt", exact: true })).toBeVisible({ timeout: 30_000 });
}

/** Answers the draft route. OpenAI waits until `release` is called. */
async function fakeAi(page: Page, keys: { anthropicKey: string; openaiKey: string }) {
  const asked: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  await page.route("**/api/sprite-draft", async (route) => {
    const body = route.request().postDataJSON() as { provider: string; width: number; height: number };
    asked.push(body.provider);
    if (body.provider === "openai") await gate;
    const rows = Array.from({ length: body.height }, () => "0".repeat(body.width));
    await route.fulfill({ json: { grid: { palette: [body.provider === "openai" ? "#00ff00" : "#ff0000"], rows }, inputTokens: 10, outputTokens: 10 } });
  });
  await page.addInitScript((k) => {
    if (!localStorage.getItem("atelier-ai")) localStorage.setItem("atelier-ai", JSON.stringify({ ...k, model: "haiku", monthlyCap: 10 }));
  }, keys);
  return { asked, release };
}

const waiting = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem("atelier-review") ?? "[]") as { source: string }[]).map((i) => i.source).sort());

test("both providers on: two drafts side by side, pick one", async ({ page }) => {
  const ai = await fakeAi(page, { anthropicKey: "sk-ant-fake", openaiKey: "sk-fake" });
  await newSprite(page, "gem");
  await page.getByRole("button", { name: "Draft from a prompt", exact: true }).click();
  await page.getByRole("button", { name: "Draft this sprite" }).click();
  const claude = page.getByRole("button", { name: "Pick Claude" }), openai = page.getByRole("button", { name: "Pick OpenAI" });
  // Claude's shows while OpenAI is still drawing.
  await expect(claude).toBeEnabled();
  await expect(openai).toBeDisabled();
  ai.release();
  await expect(openai).toBeEnabled();
  const a = (await claude.boundingBox())!, b = (await openai.boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  expect(await waiting(page)).toEqual(["Draft · Claude", "Draft · OpenAI"]);
  await openai.click();
  await expect(openai).toHaveAttribute("aria-pressed", "true");
  expect(await waiting(page)).toEqual(["Draft · OpenAI"]);
  // Changing your mind swaps them.
  await claude.click();
  expect(await waiting(page)).toEqual(["Draft · Claude"]);
  expect(ai.asked.sort()).toEqual(["anthropic", "openai"]);
});

test("one key saved: one draft, nothing asked of the other provider", async ({ page }) => {
  const ai = await fakeAi(page, { anthropicKey: "sk-ant-fake", openaiKey: "" });
  await newSprite(page, "gem");
  await page.getByRole("button", { name: "Draft from a prompt", exact: true }).click();
  await page.getByRole("button", { name: "Draft this sprite" }).click();
  await expect(page.getByText("Sent to Review")).toBeVisible();
  await expect(page.getByLabel("Draft preview")).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Pick a draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Draft this sprite" })).toBeEnabled();
  expect(ai.asked).toEqual(["anthropic"]);
  expect(await waiting(page)).toEqual(["Draft"]);
});

test("Generate shows a pair per sprite, and keeping one skips the other", async ({ page }) => {
  const ai = await fakeAi(page, { anthropicKey: "sk-ant-fake", openaiKey: "sk-fake" });
  ai.release();
  await page.goto("/home");
  await page.getByRole("button", { name: /^Sprite/ }).click();
  const dialog = page.getByRole("dialog", { name: "New Sprite" });
  await dialog.getByRole("button", { name: "Generate with AI" }).click();
  await dialog.getByRole("button", { name: "One sprite" }).click();
  await dialog.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(dialog.locator("article")).toHaveCount(2);
  await expect(dialog.getByLabel("Draft preview")).toHaveCount(2);
  await dialog.locator("article", { hasText: "OpenAI" }).getByRole("button", { name: "Keep" }).click();
  await expect(dialog.locator("article", { hasText: "Claude" }).getByText("Skipped")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Keep 1 chosen" })).toBeVisible();
});

test.describe.configure({ mode: "parallel", timeout: 60_000 });

test("Settings has both providers ticked, and Recent shows a thumbnail, name and details", async ({ page }) => {
  await page.goto("/settings");
  const ticks = page.getByRole("checkbox", { name: "Use for AI" });
  await expect(ticks).toHaveCount(2);
  for (const i of [0, 1]) await expect(ticks.nth(i)).toBeChecked();
  await expect(page.getByText("both draw every draft side by side")).toBeVisible();

  await newSprite(page, "brick_gold");
  const box = (await page.locator("main canvas.touch-none").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(2200); // autosave
  await page.goto("/home");
  const card = page.getByRole("button", { name: /brick_gold/ });
  await expect(card).toContainText("Sandbox · Tile · 16×8");
  await expect(card.getByRole("img", { name: "brick_gold thumbnail" })).toHaveCSS("background-image", /^url\("data:image\/png/);

  // A photo gets one too, drawn through the renderer.
  await page.getByRole("button", { name: /^Photo/ }).click();
  await expect(page.getByText("New document", { exact: true })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Poster");
  await page.locator('input[type="color"]').last().fill("#ff0000");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForTimeout(2500); // autosave
  await page.goto("/home");
  const photo = page.getByRole("button", { name: /Poster thumbnail/ });
  await expect(photo).toContainText("Photo · 1280×720");
  const picture = photo.getByRole("img", { name: "Poster thumbnail" });
  await expect(picture).toHaveCSS("background-image", /^url\("data:image\/webp/);
  // The picture is the document, not an empty canvas.
  const middle = await picture.evaluate(async (el) => {
    const img = new Image();
    img.src = getComputedStyle(el).backgroundImage.slice(5, -2);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return { width: img.width, rgba: [...ctx.getImageData(img.width >> 1, img.height >> 1, 1, 1).data] };
  });
  expect(middle.width).toBe(320);
  expect(middle.rgba[0]).toBeGreaterThan(200);
  expect(middle.rgba[1]).toBeLessThan(60);
});
