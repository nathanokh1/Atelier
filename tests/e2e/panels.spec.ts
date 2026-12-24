/** The Sprite editor's panels: drag, fold, reorder, hide, ready-made and saved layouts, and the way back. */
import { expect, test, type Locator, type Page } from "@playwright/test";

test.describe.configure({ mode: "parallel" });

const DEMO = "public/learn/demo-game/atelier-handshake.json";

async function openCoin(page: Page) {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Panels");
  await page.getByRole("button", { name: "Create" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles(DEMO);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}/library`);
  await page.getByLabel("Draw coin", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);
}

const side = (page: Page) => page.getByRole("complementary", { name: "Sprite panels" });
const edge = (page: Page, name: string) => page.getByRole("separator", { name, exact: true });
const width = async (l: Locator) => Math.round((await l.boundingBox())!.width);
const height = async (l: Locator) => Math.round((await l.boundingBox())!.height);

async function drag(page: Page, handle: Locator, dx: number, dy: number) {
  const box = (await handle.boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + dx, at[1] + dy, { steps: 8 });
  await page.mouse.up();
}

const titles = (page: Page) => side(page).locator("[data-section]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));

test("every edge drags, a double-click puts one back, and sizes survive a reload", async ({ page }) => {
  await openCoin(page);
  const timeline = page.getByRole("region", { name: "Timeline" });
  const palette = page.getByRole("region", { name: "Palette" });
  const nav = page.getByRole("complementary").filter({ has: page.getByLabel("Switch project") });
  const canvas = page.locator("main canvas.touch-none");
  const was = { side: await width(side(page)), nav: await width(nav), canvas: await width(canvas) };
  await drag(page, edge(page, "Resize sprite panels"), -100, 0);
  await drag(page, edge(page, "Resize project menu"), 40, 0);
  // Until it's dragged the Timeline fits its contents, and its buttons can wrap as the project menu grows.
  const time = await height(timeline);
  await drag(page, edge(page, "Resize Timeline"), 0, -90);
  await drag(page, edge(page, "Resize tools"), 44, 0);
  await drag(page, edge(page, "Resize Palette"), 0, -40);
  const check = async () => {
    expect(await width(side(page))).toBe(was.side + 100);
    expect(await width(nav)).toBe(was.nav + 40);
    expect(await height(timeline)).toBe(time + 90);
    expect(await width(canvas)).toBe(was.canvas - 100 - 40 - 44);
    // Two tools now sit side by side.
    const [a, b] = await Promise.all(["Pencil", "Eraser"].map((name) => page.getByRole("button", { name, exact: true }).boundingBox()));
    expect(a!.y).toBe(b!.y);
  };
  await check();
  const short = await height(palette);
  await page.reload();
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await check();
  expect(await height(palette)).toBe(short);
  await edge(page, "Resize sprite panels").dblclick();
  expect(await width(side(page))).toBe(was.side);
  expect(await width(nav)).toBe(was.nav + 40);
  // The keyboard works too, and doesn't step the animation.
  await edge(page, "Resize sprite panels").focus();
  await page.keyboard.press("ArrowLeft");
  expect(await width(side(page))).toBe(was.side + 44);
  await expect(page.getByRole("button", { name: "Frame 1", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the sprite stays in the middle while panels move", async ({ page }) => {
  await openCoin(page);
  const tip = page.getByRole("button", { name: "Dismiss", exact: true });
  if (await tip.isVisible()) await tip.click();
  const canvas = page.locator("main canvas.touch-none");
  // Where the lit pixels are, against the middle of the canvas.
  const offset = async () => {
    const box = (await canvas.boundingBox())!;
    const png = (await page.screenshot({ clip: box })).toString("base64");
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let [l, r, t, b] = [c.width, 0, c.height, 0];
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (d[i] > 150 && d[i + 1] > 100 && d[i + 2] < 120) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
      }
      return { x: (l + r) / 2 - c.width / 2, y: (t + b) / 2 - c.height / 2, wide: r - l };
    }, png);
  };
  const before = await offset();
  expect(before.wide).toBeGreaterThan(20);
  await drag(page, edge(page, "Resize sprite panels"), -160, 0);
  await drag(page, edge(page, "Resize Timeline"), 0, -80);
  await page.waitForTimeout(300);
  const after = await offset();
  expect(Math.abs(after.x - before.x)).toBeLessThan(4);
  expect(Math.abs(after.y - before.y)).toBeLessThan(4);
  expect(Math.abs(after.wide - before.wide)).toBeLessThan(3);
});

test("sections fold and move, and Reset to default undoes all of it", async ({ page }) => {
  await openCoin(page);
  const start = await titles(page);
  expect(start).toEqual(["Sprite", "Preview", "Palette", "Layers", "Animator", "Draft from a prompt"]);
  await side(page).getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("region", { name: "Preview" }).locator("canvas").first()).toBeHidden();
  const layers = page.getByRole("button", { name: "Move Layers" });
  await layers.scrollIntoViewIfNeeded();
  const from = (await layers.boundingBox())!;
  const top = (await side(page).boundingBox())!;
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(from.x + 5, top.y + 4, { steps: 12 });
  await page.mouse.up();
  expect((await titles(page)).indexOf("Layers")).toBeLessThan(start.indexOf("Layers"));
  const now = await titles(page);
  await page.getByRole("button", { name: `Move ${now[0]}` }).focus();
  await page.keyboard.press("ArrowDown");
  expect((await titles(page)).slice(0, 2)).toEqual([now[1], now[0]]);

  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "Reset to default" }).click();
  expect(await titles(page)).toEqual(start);
  await expect(page.getByRole("region", { name: "Preview" }).locator("canvas").first()).toBeVisible();
});

test("ready-made layouts apply, your own is kept through a reset, and nothing gets stuck hidden", async ({ page }) => {
  await openCoin(page);
  const menu = page.getByRole("dialog", { name: "Panel layout" });
  const pick = (name: RegExp) => menu.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await pick(/^Big canvas/);
  await expect(side(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeHidden();
  await expect(page.getByLabel("Switch project")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await menu.getByLabel("Sprite panels").check();
  await expect(side(page)).toBeVisible();
  await menu.getByLabel("Layout name").fill("Mine");
  await menu.getByRole("button", { name: "Save", exact: true }).click();
  await pick(/^Animation/);
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  expect((await titles(page))[0]).toBe("Preview");
  await pick(/^Reset to default/);
  await expect(page.getByLabel("Switch project")).toBeVisible();
  await pick(/^Mine/);
  await expect(page.getByRole("region", { name: "Timeline" })).toBeHidden();
  await expect(side(page)).toBeVisible();
  // A hidden Timeline still plays the animation.
  await page.keyboard.press("Escape");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Preview" }).getByText(/playing/)).toBeVisible();
  // Other Studio pages always have their menu, even when the editor hides it.
  const editor = page.url();
  await page.goto(editor.replace(/\/sprite\/.*/, "/library"));
  await expect(page.getByLabel("Switch project")).toBeVisible();
  await page.goto(editor);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await menu.getByRole("button", { name: "Delete layout Mine" }).click();
  await expect(menu.getByRole("button", { name: /^Mine/ })).toHaveCount(0);
});
