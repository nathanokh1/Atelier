/**
 * The Learning Center's tutorials, done for real (NOK-224). One test per
 * tutorial: it follows the article's steps and checks what the article says you
 * should see. With LEARN_SHOTS=1 it also retakes the article's screenshots:
 *
 *   npm run learn:shots
 *
 * Uses the public demo game, never a private one, because the shots are
 * committed. AI replies and the key check are answered here, so no key is
 * needed and nothing is spent. The folder picker is the browser's own private
 * file system: the real link, export and "Simulator watching" code runs on it.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

const DEMO = "public/learn/demo-game/atelier-handshake.json";
const SHOTS = "public/learn/shots";
const shoot = !!process.env.LEARN_SHOTS;

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shoot ? 2 : 1 });
test.describe.configure({ mode: "parallel", timeout: 120_000 });

/** Screenshot for an article, with a ring round the thing the step is about. */
async function shot(page: Page, name: string, focus?: Locator) {
  if (focus) await expect(focus.first()).toBeVisible();
  if (!shoot) return;
  mkdirSync(SHOTS, { recursive: true });
  if (focus) await focus.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const box = focus ? await focus.first().boundingBox() : null;
  if (box) {
    await page.evaluate((b) => {
      const ring = document.createElement("div");
      ring.id = "learn-ring";
      ring.style.cssText = `position:fixed;z-index:9999;pointer-events:none;left:${b.x - 5}px;top:${b.y - 5}px;width:${b.width + 10}px;height:${b.height + 10}px;border:3px solid #ff5d73;border-radius:10px;box-shadow:0 0 0 3px rgba(255,93,115,.3)`;
      document.body.append(ring);
    }, box);
  }
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80 });
  await page.evaluate(() => document.getElementById("learn-ring")?.remove());
}

async function newProject(page: Page, name = "Brick Pop"): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  return new URL(page.url()).pathname;
}

async function connectDemo(page: Page): Promise<string> {
  const project = await newProject(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a handshake file instead" }).click();
  await (await chooser).setFiles(DEMO);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  return project;
}

async function openSprite(page: Page, project: string, name: string) {
  await page.goto(`${project}/library`);
  await page.getByLabel(`Draw ${name}`, { exact: true }).click();
  await page.waitForURL(`**/sprite/${encodeURIComponent(name)}`);
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const tip = page.getByRole("button", { name: "Dismiss", exact: true });
  if (await tip.isVisible()) await tip.click();
}

/** The color on screen at a point, read from a real screenshot. */
async function pixelAt(page: Page, x: number, y: number): Promise<number[]> {
  const png = (await page.screenshot({ clip: { x: Math.round(x) + 3, y: Math.round(y) + 3, width: 1, height: 1 } })).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, png);
}

/** A shaded ball, any size: stands in for the model's drawing. */
function sample(width: number, height: number) {
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const dx = (x + 0.5 - width / 2) / (width / 2), dy = (y + 0.5 - height / 2) / (height / 2);
      const d = Math.hypot(dx, dy);
      if (d > 1) return "-";
      if (d > 0.78) return "0";
      return Math.hypot(dx + 0.35, dy + 0.35) < 0.3 ? "3" : dx + dy > 0.5 ? "1" : "2";
    }).join(""));
  return { palette: ["#1b1b2f", "#2f8f73", "#5ad1a0", "#ffffff"], rows };
}

async function fakeAi(page: Page, withKey: boolean) {
  await page.route("**/api/ai-test", (route) => route.fulfill({ json: { ok: true, inputTokens: 14, outputTokens: 4 } }));
  await page.route("**/api/sprite-draft", (route) => {
    const body = route.request().postDataJSON() as { width: number; height: number; frames?: number };
    const grid = sample(body.width, body.height);
    return route.fulfill({ json: { grid, frames: Array.from({ length: body.frames ?? 1 }, () => grid.rows), inputTokens: 220, outputTokens: 400 } });
  });
  if (withKey) await page.addInitScript(() => {
    if (!localStorage.getItem("atelier-ai")) localStorage.setItem("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-example", openaiKey: "", model: "sonnet", monthlyCap: 10 }));
  });
}

/** showDirectoryPicker answers with a private game folder that has the demo handshake in Art/Atelier. */
async function fakeFolder(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle("my-game", { create: true });
  });
  await page.goto("/home");
  await writeInFolder(page, "atelier-handshake.json", readFileSync(DEMO, "utf8"));
}
const writeInFolder = (page: Page, name: string, text: string) =>
  page.evaluate(async ([n, t]) => {
    let dir = await navigator.storage.getDirectory();
    for (const part of ["my-game", "Art", "Atelier"]) dir = await dir.getDirectoryHandle(part, { create: true });
    const w = await (await dir.getFileHandle(n, { create: true })).createWritable();
    await w.write(t);
    await w.close();
  }, [name, text]);
const filesInFolder = (page: Page) =>
  page.evaluate(async () => {
    let dir = await navigator.storage.getDirectory();
    for (const part of ["my-game", "Art", "Atelier"]) dir = await dir.getDirectoryHandle(part);
    const out: string[] = [];
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(name);
    return out.sort();
  });

test("getting-started", async ({ page }) => {
  await page.goto("/home");
  await shot(page, "start-home", page.getByRole("button", { name: /^Sprite/ }));
  await page.getByRole("button", { name: /^Sprite/ }).click();
  const dialog = page.getByRole("dialog", { name: "New Sprite" });
  await dialog.getByLabel("Name", { exact: true }).fill("gem");
  await dialog.getByRole("button", { name: "Item", exact: true }).click();
  await shot(page, "start-new-sprite", dialog.getByRole("button", { name: "Create sprite" }));
  await dialog.getByRole("button", { name: "Create sprite" }).click();
  await page.waitForURL("**/sprite/gem");
  await expect(page.getByRole("button", { name: "Pencil", exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, "start-editor");
});

test("add-your-ai-key", async ({ page }) => {
  await fakeAi(page, false);
  await page.goto("/settings");
  await shot(page, "key-settings", page.getByLabel("Anthropic API key"));
  await page.getByLabel("Anthropic API key").fill("sk-ant-example");
  await page.getByRole("button", { name: "Test and save" }).first().click();
  await expect(page.getByText("Key saved in this browser.")).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await shot(page, "key-connected", page.getByText("Connected", { exact: true }));
  await page.getByLabel("Monthly cap").fill("5");
  await shot(page, "key-cap", page.getByLabel("Monthly cap"));
  await page.reload();
  await expect(page.getByLabel("Monthly cap")).toHaveValue("5");
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
});

test("plan-a-project", async ({ page }) => {
  await page.goto("/home");
  await page.getByRole("button", { name: "+ New Project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Project name").fill("My Platformer");
  await shot(page, "plan-new-project", dialog.getByRole("button", { name: "Create project" }));
  await dialog.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "I don't have a game yet" }).click();
  await page.getByRole("button", { name: "Skip this step" }).click();
  const starter = page.getByRole("button", { name: /^Pick a starter set/ });
  await shot(page, "plan-setup", starter);
  await starter.click();
  await page.waitForURL("**/plan");
  await page.getByRole("button", { name: /^Platformer/ }).click();
  const add = page.getByRole("button", { name: "Add 8 to the Library" });
  await shot(page, "plan-starter", page.getByRole("button", { name: /^Platformer/ }));
  await add.click();
  await page.getByRole("link", { name: "Library", exact: true }).first().click();
  await page.waitForURL("**/library**");
  await expect(page.locator("main article")).toHaveCount(8);
  await shot(page, "plan-library");
});

test("connect-a-game", async ({ page }) => {
  await newProject(page);
  const load = page.getByRole("button", { name: "Load a handshake file instead" });
  await shot(page, "connect-load", load);
  const chooser = page.waitForEvent("filechooser");
  await load.click();
  await (await chooser).setFiles(DEMO);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await shot(page, "connect-done", page.getByText("7 sprites from Brick Pop"));
});

test("connect-a-real-game", async ({ page }) => {
  await fakeFolder(page);
  await newProject(page, "My Game");
  const choose = page.getByRole("button", { name: "Choose game folder" });
  await shot(page, "folder-choose", choose);
  await choose.click();
  await expect(page.getByRole("status", { name: "Connecting your game" })).toBeVisible();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await shot(page, "folder-linked", page.getByRole("region", { name: "Your game" }).getByRole("list").first());
});

test("use-the-library", async ({ page }) => {
  const project = await connectDemo(page);
  await page.goto(`${project}/library`);
  await expect(page.locator("main article")).toHaveCount(7);
  await shot(page, "library-all", page.getByPlaceholder(/search/i).or(page.getByLabel("Search sprites")));
  await page.getByRole("button", { name: /^9-Slice/ }).click();
  await expect(page.locator("main article")).toHaveCount(1);
  await shot(page, "library-filter", page.getByRole("button", { name: /^9-Slice/ }));
  await page.getByRole("button", { name: /^Any/ }).click();
  await page.getByRole("button", { name: "Details for coin" }).click();
  const details = page.getByRole("dialog", { name: "coin details" });
  await details.getByRole("button", { name: "Show frame 1" }).click();
  await shot(page, "library-details", details);
  await details.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await shot(page, "library-list", page.getByRole("group", { name: "Frames of coin" }));
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select ball", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select coin", exact: true }).click({ modifiers: ["Shift"] });
  const bar = page.getByRole("region", { name: "Selected sprites" });
  await shot(page, "library-select", bar);
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await page.getByLabel("Plan for ball", { exact: true }).selectOption("replace-pixels");
  await shot(page, "library-plan", page.getByLabel("Plan for ball", { exact: true }));
});

test("draw-a-sprite", async ({ page }) => {
  const project = await connectDemo(page);
  await openSprite(page, project, "ball");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await shot(page, "draw-tools", page.getByRole("button", { name: "Pencil", exact: true }));
  const palette = page.getByRole("region", { name: "Palette" });
  await palette.getByRole("button", { name: "#ff5d73", exact: true }).first().click();
  await shot(page, "draw-palette", palette);
  await page.keyboard.press("b");
  const box = (await page.locator("main canvas.touch-none").boundingBox())!;
  const at = (dx: number, dy: number) => [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy] as const;
  await page.mouse.move(...at(-40, 0));
  await page.mouse.down();
  await page.mouse.move(...at(40, 0), { steps: 12 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  // The stroke is on the sprite: pink pixels where there were none, in the middle of the canvas.
  await expect.poll(() => pixelAt(page, ...at(0, 0))).toEqual([255, 93, 115]);
  await shot(page, "draw-stroke", page.getByRole("button", { name: "Undo", exact: true }));
  await page.getByRole("button", { name: "Mark Ready" }).click();
  await expect(page.getByRole("button", { name: "Mark Ready" })).toHaveCount(0);
  await shot(page, "draw-ready");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await shot(page, "draw-layout", page.getByRole("dialog", { name: "Panel layout" }));
});

for (const deviceScaleFactor of [1, 2]) {
  test.describe(`screen scale ${deviceScaleFactor}`, () => {
    test.use({ deviceScaleFactor });
    test("a sprite opens in the middle of the canvas", async ({ page }) => {
      const project = await connectDemo(page);
      await openSprite(page, project, "ball");
      const box = (await page.locator("main canvas.touch-none").boundingBox())!;
      // The ball's body is blue at its center; off-center it would be the empty canvas.
      expect(await pixelAt(page, box.x + box.width / 2, box.y + box.height / 2)).toEqual([90, 169, 255]);
    });
  });
}

test("sprite-types", async ({ page }) => {
  const project = await connectDemo(page);
  await openSprite(page, project, "paddle");
  await expect(page.getByRole("slider", { name: "Left cap" })).toBeVisible();
  await shot(page, "types-nineslice", page.getByRole("region", { name: "9-Slice" }));
  await openSprite(page, project, "brick.tough");
  await expect(page.locator("[data-type-editor]").first()).toBeVisible();
  await shot(page, "types-states", page.locator("[data-type-editor]"));
  await openSprite(page, project, "pill.icon.slow");
  await expect(page.locator("[data-type-editor]").first()).toBeVisible();
  await shot(page, "types-parts", page.locator("[data-type-editor]"));
});

test("animate", async ({ page }) => {
  await fakeAi(page, true);
  const project = await connectDemo(page);
  await openSprite(page, project, "coin");
  const timeline = page.getByRole("region", { name: "Timeline" });
  await shot(page, "animate-timeline", timeline);
  await timeline.getByRole("button", { name: "Onion Skin" }).click();
  await timeline.getByRole("button", { name: "Frame 2", exact: true }).click();
  await shot(page, "animate-onion", timeline.getByRole("button", { name: "Onion Skin" }));
  await timeline.getByRole("button", { name: "Duplicate frame" }).click();
  await expect(timeline.getByRole("button", { name: "Frame 5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(timeline.getByRole("button", { name: "Frame 5", exact: true })).toHaveCount(0);
  await timeline.getByRole("button", { name: "Play (Enter)" }).click();
  await expect(timeline.getByText("Stopped")).toHaveCount(0);
  await timeline.getByRole("button", { name: "Stop (Enter)" }).click();
  await timeline.getByRole("button", { name: "Animator" }).click();
  const animator = page.getByRole("region", { name: "Animator" });
  await animator.getByLabel("What should it do?").fill("Flash bright, then go back to normal");
  await animator.getByLabel("New frames").fill("2");
  await shot(page, "animate-animator", animator);
  await animator.getByRole("button", { name: "Make frames" }).click();
  await animator.getByRole("button", { name: "Keep" }).click();
  await expect(timeline.getByRole("button", { name: "Frame 6", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(timeline.getByRole("button", { name: "Frame 5", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Sequences", exact: true }).click();
  await expect(page.getByLabel("What export writes")).toBeVisible();
  await shot(page, "animate-sequences", page.getByRole("button", { name: "Sequences", exact: true }));
});

test("draw-with-ai", async ({ page }) => {
  await fakeAi(page, true);
  const project = await connectDemo(page);
  await openSprite(page, project, "ball");
  await page.getByRole("button", { name: "Draft from a prompt", exact: true }).click();
  await page.getByLabel("Sprite prompt").fill("A shiny green gem ball, dark outline, transparent background");
  await shot(page, "ai-prompt", page.getByRole("button", { name: "Draft this sprite" }));
  await page.getByRole("button", { name: "Draft this sprite" }).click();
  await expect(page.getByText("Sent to Review")).toBeVisible();
  await page.goto(`${project}/review`);
  await shot(page, "ai-review", page.getByRole("button", { name: "Keep ball" }));
  await page.getByRole("button", { name: "Keep ball" }).click();
  await expect(page.getByText("Kept in the Library")).toBeVisible();
  await shot(page, "ai-kept", page.getByText("Kept in the Library"));
  await page.goto(`${project}/library`);
  await page.getByRole("button", { name: "Details for coin" }).click();
  const details = page.getByRole("dialog", { name: "coin details" });
  await details.getByRole("button", { name: "Show frame 1" }).click();
  await details.getByLabel("What to change").fill("Thicker outline, brighter gold");
  await shot(page, "ai-regenerate", details.getByRole("button", { name: "Regenerate" }));
});

test("export-to-a-game", async ({ page }) => {
  await fakeFolder(page);
  const project = await connectDemo(page);
  await page.goto(`${project}/library`);
  await page.getByLabel("Draw ball", { exact: true }).click();
  await page.getByRole("button", { name: "Mark Ready" }).click({ timeout: 30_000 });
  await page.waitForTimeout(1500);

  // No folder linked: a zip.
  await page.goto(`${project}/export`);
  const zip = page.getByRole("button", { name: /^Download 1 sprite/ });
  await shot(page, "export-zip", zip);
  const download = page.waitForEvent("download");
  await zip.click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

test("live-preview", async ({ page }) => {
  await fakeFolder(page);
  const project = await newProject(page, "My Game");
  await page.getByRole("button", { name: "Choose game folder" }).click();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await page.goto(`${project}/library`);
  await page.getByLabel("Draw paddle", { exact: true }).click();
  await page.getByRole("button", { name: "Mark Ready" }).click({ timeout: 30_000 });
  await page.waitForTimeout(1500);

  // The game's DEBUG build touches the heartbeat file every 2 seconds.
  await writeInFolder(page, "atelier-heartbeat.json", "{}");
  await page.getByRole("link", { name: "Export", exact: true }).click();
  await writeInFolder(page, "atelier-heartbeat.json", "{}");
  const watching = page.getByText("Simulator watching", { exact: true }).last();
  await expect(watching).toBeVisible();
  await writeInFolder(page, "atelier-heartbeat.json", "{}");
  await shot(page, "live-watching", watching);
  const send = page.getByRole("button", { name: /^Export 1 sprite/ });
  await shot(page, "live-export", send);
  await send.click();
  await expect.poll(() => filesInFolder(page)).toEqual(expect.arrayContaining(["AtelierArt.swift", "Source", "atelier-art.json", "atelier-manifest.json"]));
  await expect(page.getByText(/^Last export/)).toBeVisible();
  await shot(page, "live-exported", page.getByText(/^Last export/));
});

test("connect-claude-code", async ({ page }) => {
  // Stands in for the agent server, so the shot never holds this Mac's real token.
  await page.route("http://127.0.0.1:4319/**", (route) =>
    route.fulfill({ json: route.request().url().endsWith("/review") ? { inbox: [] } : { enabled: true, token: "your-token-appears-here", permissions: { createSlots: true, agentDraw: true, atelierDraw: false } } }));
  await page.goto("/settings?section=connections");
  await expect(page.getByText("Running", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Claude Code", exact: true }).click();
  await expect(page.getByText("claude mcp add --transport http atelier")).toBeVisible();
  await shot(page, "agents-claude-code", page.getByRole("button", { name: "Copy setup" }));
});
