/**
 * Type-aware editors (NOK-310): drag the paddle's caps and see every width
 * update live, switch and draw each state, and edit a shared part's source.
 * Uses the same fixture rule as click-through.spec.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

const PRIVATE_FIXTURE = "tests/fixtures/private/bap-atelier-handshake.json";
const FIXTURE = existsSync(PRIVATE_FIXTURE) ? PRIVATE_FIXTURE : "spec/examples/atelier-handshake.example.json";
type Sprite = { name: string; type: string; widths?: number[]; states?: string[]; parts?: { shared?: string }[] };
const sprites = (JSON.parse(readFileSync(FIXTURE, "utf8")) as { sprites: Sprite[] }).sprites;

const pixels = (canvas: Locator) => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());

async function seed(page: Page): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Type editors");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 120_000 });
  const path = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Connect a game" }).click();
  await page.getByRole("button", { name: "Link game to project" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Load handshake file").click();
  await (await chooser).setFiles(FIXTURE);
  await expect(page.getByText(/sprites from/).first()).toBeVisible();
  return path;
}

test("9-Slice caps, states and shared parts", async ({ page }) => {
  test.setTimeout(120_000);
  const project = await seed(page);
  const open = async (name: string) => {
    await page.goto(`${project}/sprite/${encodeURIComponent(name)}`);
    await expect(page.locator("aside").getByText(name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1000);
  };
  // Paint on the middle of the sprite with whatever color the tool holds.
  const paint = async (reach = 20) => {
    const box = (await page.locator("main canvas.touch-none").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x - reach, y);
    await page.mouse.down();
    await page.mouse.move(x + reach, y, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(400);
  };

  // ---- 9-Slice ---------------------------------------------------------------
  const paddle = sprites.find((s) => s.type === "nineSlice")!;
  await open(paddle.name);
  // A plain middle looks the same wherever the caps are, so mark it first.
  await page.keyboard.press("e");
  await paint();
  const strip = page.getByRole("region", { name: "9-Slice" });
  await expect(strip.locator("[data-width]")).toHaveCount(paddle.widths!.length);
  const cap = page.getByRole("slider", { name: "Left cap" });
  const start = Number(await cap.getAttribute("aria-valuenow"));
  const widest = strip.locator(`[data-width="${Math.max(...paddle.widths!)}"] canvas`);
  const before = await pixels(widest);
  const line = (await cap.boundingBox())!;
  const right = (await page.getByRole("slider", { name: "Right cap" }).boundingBox())!;
  const y = line.y + line.height / 2;
  await page.mouse.move(line.x + line.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(line.x + (right.x - line.x) * 0.6, y, { steps: 5 });
  // Still dragging: the previews already show it.
  await expect.poll(() => pixels(widest)).not.toBe(before);
  await page.mouse.up();
  const moved = Number(await cap.getAttribute("aria-valuenow"));
  expect(moved).toBeGreaterThan(start);
  // One drag is one undo step; the arrow keys move a cap too.
  await page.keyboard.press("Control+z");
  await expect(cap).toHaveAttribute("aria-valuenow", String(start));
  await cap.focus();
  await page.keyboard.press("ArrowRight");
  await expect(cap).toHaveAttribute("aria-valuenow", String(start + 1));
  await page.getByRole("button", { name: "Middle: stretch" }).click();
  await expect(page.getByRole("button", { name: "Middle: stretch" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("middle · stretches")).toBeVisible();

  // ---- States ----------------------------------------------------------------
  const brick = sprites.find((s) => s.type === "states")!;
  await open(brick.name);
  const picker = page.getByRole("group", { name: "State" });
  const cels = page.locator("aside [data-type-editor] .grid canvas");
  for (const [i, state] of brick.states!.entries()) {
    const button = picker.getByRole("button", { name: state, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const all = async () => Promise.all(brick.states!.map((_, k) => pixels(cels.nth(k))));
    const was = await all();
    await page.keyboard.press("e");
    await paint();
    const now = await all();
    expect(now.map((v, k) => v !== was[k]), `only ${state} changes`).toEqual(brick.states!.map((_, k) => k === i));
  }

  // ---- Parts -----------------------------------------------------------------
  const pill = sprites.find((s) => s.type === "parts" && s.parts?.some((p) => p.shared))!;
  const shell = pill.parts!.find((p) => p.shared)!.shared!;
  const users = sprites.filter((s) => s.parts?.some((p) => p.shared === shell)).length;
  const reach = new RegExp(`changes ${users} sprites?\\.`);
  await open(pill.name);
  const combined = page.getByRole("region", { name: "Preview" }).locator("canvas").first();
  const pillBefore = await pixels(combined);
  await expect(page.getByText("shared", { exact: true })).toBeVisible();
  await page.locator("li", { hasText: "shell" }).getByLabel("Toggle lock").click();
  const notice = page.getByRole("status").filter({ hasText: shell });
  await expect(notice).toHaveText(reach);
  await notice.getByRole("button", { name: `Edit ${shell}` }).click();
  await page.waitForURL(`**/sprite/${encodeURIComponent(shell)}`);
  await expect(page.locator("main").getByText(reach)).toBeVisible();
  await page.waitForTimeout(800);
  await page.keyboard.press("e");
  await paint(200); // past the icon, which covers the middle of the shell
  await page.waitForTimeout(2200); // autosave
  await open(pill.name);
  await expect.poll(() => pixels(combined)).not.toBe(pillBefore);
});
