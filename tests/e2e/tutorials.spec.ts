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
import { fakeDesktop } from "./fake-desktop";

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
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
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
  await page.getByRole("button", { name: /^New game/ }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Skip this step" }).click();
  const starter = page.getByRole("button", { name: /^Make a list/ });
  await shot(page, "plan-setup", starter);
  await starter.click();
  await page.waitForURL("**/plan");
  await page.getByRole("button", { name: /^Platformer/ }).click();
  await shot(page, "plan-starter", page.getByRole("button", { name: /^Platformer/ }));
  const add = page.getByRole("button", { name: "Add 8 to the Library only" });
  await expect(page.getByRole("button", { name: "Draw 8 with AI" })).toBeEnabled();
  await shot(page, "plan-draw", page.getByRole("button", { name: "Draw 8 with AI" }));
  await add.click();
  await page.getByRole("link", { name: "Library", exact: true }).first().click();
  await page.waitForURL("**/library**");
  await expect(page.locator("main article")).toHaveCount(8);
  await shot(page, "plan-library");
});

test("game-guide", async ({ page }) => {
  await connectDemo(page);
  await page.getByRole("button", { name: "Skip setup" }).click();
  const guide = page.getByRole("region", { name: "Game Guide" });
  const free = guide.getByRole("button", { name: "Start from my sprites, no AI" });
  await shot(page, "guide-start", guide.getByRole("button", { name: /^Write it with AI/ }));
  await free.click();
  await expect(guide.getByRole("button", { name: "Approve Colors and light" })).toBeVisible();
  await shot(page, "guide-suggest", guide.getByRole("button", { name: "Approve all" }));
  await guide.getByRole("button", { name: "Approve all" }).click();
  await expect(guide.getByRole("region", { name: "Suggestions" })).toHaveCount(0);
  await guide.getByRole("button", { name: "Edit Art style" }).click();
  await guide.getByLabel("Art style", { exact: true }).fill("Chunky pixel art with a dark outline.");
  await guide.getByRole("button", { name: "Save", exact: true }).click();
  await guide.getByRole("button", { name: "Lock Art style" }).click();
  await expect(guide.getByRole("button", { name: "Unlock Art style" })).toBeVisible();
  await expect(guide.getByRole("button", { name: "Use in another project" })).toBeVisible();
  await shot(page, "guide-done", guide.getByText("Chunky pixel art with a dark outline."));
});

test("ask-atelier", async ({ page }) => {
  await fakeAi(page, true);
  await page.route("**/api/ask", (route) => route.fulfill({ json: { answer: { say: "I'll redraw the coin brighter.", do: [{ action: "draw", args: { names: ["coin"], change: "brighter" } }], next: ["Open Review"] }, inputTokens: 900, outputTokens: 60 } }));
  const project = await connectDemo(page);
  await page.getByRole("button", { name: "Skip setup" }).click();
  await page.goto(`${project}/library`);
  for (const name of ["ball", "coin", "paddle"]) await page.getByLabel(`Plan for ${name}`, { exact: true }).selectOption("replace-pixels");
  await page.goto(project);
  await shot(page, "ask-open", page.getByRole("button", { name: "Ask Atelier", exact: true }));
  await page.getByRole("button", { name: "Ask Atelier", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Ask Atelier" });
  await ask.getByRole("textbox").fill("show my unfinished sprites");
  await page.keyboard.press("Enter");
  await page.waitForURL(`**${project}/library?status=unfinished`);
  await expect(ask.getByText("Here they are.")).toBeVisible();
  await expect(page.locator("main article")).toHaveCount(3);
  await shot(page, "ask-done", ask);
  await ask.getByRole("textbox").fill("make the coin brighter");
  await page.keyboard.press("Enter");
  const question = ask.getByRole("alertdialog");
  await expect(question).toContainText("Draw 1 sprite with AI?");
  await expect(question).toContainText("$");
  await shot(page, "ask-confirm", question);
  await question.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(ask.getByText("1 drawn. It's waiting on Review.")).toBeVisible();
});

test("connect-github", async ({ page }) => {
  await fakeDesktop(page);
  await newProject(page);
  await page.getByRole("button", { name: /^From GitHub/ }).click();
  await page.getByRole("button", { name: /^you\/brick-pop/ }).click();
  const put = page.getByRole("button", { name: "Choose where to put it" });
  await shot(page, "github-pick", put);
  await put.click();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  const latest = page.getByRole("button", { name: "Get latest" });
  await expect(page.getByText("2 new changes on GitHub.")).toBeVisible();
  await shot(page, "github-connected", latest);
  await latest.click();
  await expect(page.getByText("Your copy has the latest files.")).toBeVisible();
  await page.getByRole("button", { name: "Send art to GitHub" }).click();
  await expect(page.getByRole("link", { name: "Look it over on GitHub" })).toHaveAttribute("href", /compare/);
});

test("connect-a-game", async ({ page }) => {
  await newProject(page);
  const load = page.getByRole("button", { name: "Load a sprite list file instead" });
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

test("upgrade-tiers", async ({ page }) => {
  const project = await connectDemo(page);
  await page.goto(`${project}/upgrades`);
  await page.getByRole("button", { name: "New line by hand" }).click();
  const form = page.getByRole("dialog", { name: "New upgrade line" });
  await form.getByLabel("What gets better").selectOption({ label: "coin" });
  await form.getByLabel("Which stat upgrades it").fill("Coin value");
  await shot(page, "upgrades-new", form);
  await form.getByRole("button", { name: "Make upgradable" }).click();
  await page.waitForURL("**/upgrades/*");
  await page.getByRole("button", { name: "Tier after T1" }).click();
  await page.getByRole("button", { name: "Tier after T2" }).click();
  const edge = page.getByRole("slider", { name: "T2 starts at level" });
  await expect(edge).toHaveAttribute("aria-valuenow", "10");
  await edge.press("ArrowLeft");
  await expect(edge).toHaveAttribute("aria-valuenow", "9");
  await shot(page, "upgrades-tiers", page.getByRole("region", { name: "Levels" }));
  await page.getByRole("button", { name: /^coin T2/ }).click();
  const make = page.getByRole("region", { name: "Make this tier" });
  await make.getByRole("button", { name: "darker" }).click();
  await shot(page, "upgrades-make", make);
  await make.getByRole("button", { name: "Send T2 to Review" }).click();
  await make.getByRole("link", { name: "Open Review" }).click();
  await page.waitForURL("**/review");
  const card = page.getByRole("article", { name: "Review coin.t2" });
  await expect(card.getByRole("group", { name: "coin.t2 beside T1" })).toBeVisible();
  await shot(page, "upgrades-review", card);
  await card.getByRole("button", { name: "Lay over" }).click();
  await card.getByRole("button", { name: "Keep coin.t2" }).click();
  await page.goto(`${project}/upgrades`);
  await expect(page.getByRole("button", { name: /^coin T2/ }).getByRole("img", { name: "Done" })).toBeVisible();
});

test("guided-upgrades", async ({ page }) => {
  await fakeAi(page, true);
  const answer = { ideas: [
    { name: "Coin", group: "Money", sprite: "coin", stat: "Coin value", tiers: [{ from: 0, look: "plain gold" }, { from: 10, look: "silver", colors: { "#ffe27a": "#8d93a8", "#ffb347": "#4a4f66" } }, { from: 25, look: "bright red", colors: { "#ffe27a": "#ff5d73", "#ffb347": "#b8324f" } }] },
    { name: "Ball", group: "Ball", sprite: "ball", stat: "Ball power", tiers: [{ from: 0, look: "plain" }, { from: 10, look: "darker" }] },
    { name: "Comet trail", group: "Ball", sprite: "comet", stat: "Ball speed", tiers: [{ from: 0, look: "short" }, { from: 10, look: "longer" }] },
  ] };
  await page.route("**/api/ask", (route) => route.fulfill({ json: { answer, inputTokens: 1000, outputTokens: 300 } }));
  const project = await connectDemo(page);
  await page.goto(`${project}/upgrades`);
  await page.getByRole("link", { name: "Suggest upgrade ideas" }).click();
  await page.getByRole("button", { name: /^Suggest ideas/ }).click();
  const ideas = page.getByRole("region", { name: "Ideas" });
  await expect(ideas).toContainText("3 ideas");
  await expect(page.getByLabel("Comet trail")).not.toBeChecked();
  await shot(page, "guided-suggest", ideas);
  await page.getByRole("button", { name: "Next: choose and see cost" }).click();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await shot(page, "guided-choose", start);
  await start.click();
  const step = page.getByRole("region", { name: "This step" });
  await expect(step.getByRole("group", { name: /beside T1$/ })).toBeVisible();
  await expect(step.getByText("Change any of them.", { exact: false })).toBeVisible();
  await shot(page, "guided-step", page.getByRole("button", { name: "Keep and go to next" }));
  await page.getByRole("button", { name: "Keep and go to next" }).click();
  await expect(page.getByRole("region", { name: "The list" })).toContainText("Coin T2 · kept");
  await page.getByRole("link", { name: "Pause and come back" }).click();
  const run = page.getByRole("region", { name: "Guided run" });
  await expect(run).toContainText("Continue: 1 of 3 done");
  await shot(page, "guided-continue", run);
  await run.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(step).toBeVisible();
});
