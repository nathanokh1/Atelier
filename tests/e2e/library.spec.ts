/**
 * The Library up close: details, redrawing, Animator, the List view, and acting
 * on several sprites at once. AI answers come from here, with a made-up key.
 */
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "parallel", timeout: 120_000 });

const DEMO = "public/learn/demo-game/atelier-handshake.json";
type Asked = { prompt: string; width: number; height: number; frames: number; mode?: string; start?: { frames: string[][] } };

async function demo(page: Page): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  const project = new URL(page.url()).pathname;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles(DEMO);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await page.goto(`${project}/library`);
  await expect(page.locator("main article")).toHaveCount(7);
  return project;
}

/** Every drawing is a solid block of one color, so what was kept can be told from what was there. */
async function fakeAi(page: Page, fail: (asked: Asked, n: number) => boolean = () => false) {
  const asked: Asked[] = [];
  await page.route("**/api/sprite-draft", async (route) => {
    const body = route.request().postDataJSON() as Asked;
    asked.push(body);
    if (fail(body, asked.length)) return route.fulfill({ status: 502, json: { error: "The model is busy." } });
    const rows = Array.from({ length: body.height }, () => "0".repeat(body.width));
    return route.fulfill({ json: { grid: { palette: ["#ff00ff"], rows }, frames: Array.from({ length: body.frames }, () => rows), inputTokens: 1000, outputTokens: 1000 } });
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("atelier-ai")) localStorage.setItem("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", openaiKey: "", model: "haiku", monthlyCap: 10 }));
  });
  return asked;
}

const card = (page: Page, name: string) => page.locator("main article").filter({ has: page.getByRole("heading", { name, exact: true }) });
const details = (page: Page, name: string) => page.getByRole("dialog", { name: `${name} details` });
const opened = (page: Page) => expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
/** The middle pixel of the first canvas inside. */
const middle = (page: Page, selector: string) => page.locator(selector).first().evaluate((c: HTMLCanvasElement) => [...c.getContext("2d")!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data]);

test("one click shows the sprite, a double-click opens the editor", async ({ page }) => {
  await demo(page);
  await page.getByRole("button", { name: "Details for coin" }).click();
  const panel = details(page, "coin");
  await expect(panel).toContainText("4 · ");
  await expect(panel.getByRole("button", { name: /^Show frame/ })).toHaveCount(4);
  await panel.getByRole("button", { name: "Show frame 3" }).click();
  await expect(panel.getByRole("button", { name: "Play" })).toBeVisible();
  await panel.getByRole("button", { name: "Play" }).click();
  await expect(panel.getByRole("button", { name: "Pause" })).toBeVisible();
  // The prompt is written from the sprite, and an edit is saved.
  const prompt = panel.getByLabel("Prompt", { exact: true });
  await expect(prompt).toHaveValue(/^coin: an animated .*4 frames that loop.*Main colors: #/);
  await prompt.fill("A shiny coin");
  await prompt.blur();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Details for coin" }).click();
  await expect(details(page, "coin").getByLabel("Prompt", { exact: true })).toHaveValue("A shiny coin");
  await details(page, "coin").getByRole("button", { name: "Write it from the sprite instead" }).click();
  await expect(prompt).toHaveValue(/^coin: an animated/);
  await page.keyboard.press("Escape");
  // The card furthest right is under the panel once it opens.
  const names = await page.locator("main article h2").allTextContents();
  await page.getByRole("button", { name: `Details for ${names[2]}`, exact: true }).dblclick();
  await page.waitForURL(`**/sprite/${encodeURIComponent(names[2])}`);
});

test("Regenerate starts from the sprite, keeps its size, and Keep reaches the editor", async ({ page }) => {
  const asked = await fakeAi(page);
  const project = await demo(page);
  await page.getByRole("button", { name: "Details for coin" }).click();
  const panel = details(page, "coin");
  await panel.getByLabel("What to change").fill("make it pink, 32x32");
  await expect(panel.getByText(/Brick Pop expects \d+×\d+, so it stays that size/)).toBeVisible();
  await panel.getByRole("button", { name: "Regenerate" }).click();
  await panel.getByRole("button", { name: "Keep" }).click();
  await expect(panel.getByText("Kept.")).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(asked[0].frames).toBe(4);
  expect(asked[0].start!.frames).toHaveLength(4);
  expect(asked[0].start!.frames[0]).toHaveLength(asked[0].height);
  expect(asked[0].prompt).toContain("make it pink");
  // Shown in the Library before it is ever opened, then on the sprite as one undo step.
  await expect.poll(() => middle(page, "main article:has(h2[title='coin']) canvas")).toEqual([255, 0, 255, 255]);
  await panel.getByRole("button", { name: "Open in editor" }).click();
  await opened(page);
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline.locator("button[aria-label^='Frame '] canvas")).toHaveCount(4);
  await expect.poll(() => middle(page, "section[aria-label=Timeline] canvas")).toEqual([255, 0, 255, 255]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => middle(page, "section[aria-label=Timeline] canvas")).not.toEqual([255, 0, 255, 255]);
  await page.goto(`${project}/review`);
  await expect(page.getByText("0 waiting")).toBeVisible();
});

test("Animator adds frames in the editor, and the Timeline shows them", async ({ page }) => {
  const asked = await fakeAi(page);
  await demo(page);
  await page.getByLabel("Draw coin", { exact: true }).click();
  await opened(page);
  const timeline = page.getByRole("region", { name: "Timeline" });
  const pictures = timeline.locator("button[aria-label^='Frame '] canvas");
  await expect(pictures).toHaveCount(4);
  await timeline.getByRole("button", { name: "Animator" }).click();
  const animator = page.getByRole("region", { name: "Animator" });
  await expect(animator.getByRole("button", { name: "Make frames" })).toBeDisabled();
  await animator.getByLabel("What should it do?").fill("spin again");
  await animator.getByLabel("New frames").fill("2");
  await animator.getByRole("button", { name: "Make frames" }).click();
  await animator.getByRole("button", { name: "Keep" }).click();
  await expect(pictures).toHaveCount(6);
  expect(asked[0]).toMatchObject({ frames: 2, mode: "append" });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pictures).toHaveCount(4);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(pictures).toHaveCount(6);
  // Closed again, the Library has every frame: four in the list, the rest behind +2.
  await page.waitForTimeout(2200); // autosave
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(card(page, "coin").locator("[data-frame]")).toHaveCount(4);
  await page.reload();
  await expect(card(page, "coin").locator("[data-frame]")).toHaveCount(4);
  await card(page, "coin").getByRole("button", { name: "Show all 6 frames of coin" }).click();
  await expect(details(page, "coin").getByRole("button", { name: /^Show frame/ })).toHaveCount(6);
});

test("selecting: Shift-click takes a range, and each change can be undone", async ({ page }) => {
  await demo(page);
  const names = await page.locator("main article h2").allTextContents();
  const tick = (i: number) => page.getByRole("checkbox", { name: `Select ${names[i]}`, exact: true });
  const bar = page.getByRole("region", { name: "Selected sprites" });
  await tick(0).click();
  await tick(3).click({ modifiers: ["Shift"] });
  await expect(bar).toContainText("4 selected");
  await bar.getByRole("button", { name: "Add label" }).click();
  await bar.getByLabel("Label for the selected sprites").fill("Launch Day");
  await page.keyboard.press("Enter");
  await expect(page.getByText("“launch-day” added to 4 sprites.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove label launch-day", exact: false })).toHaveCount(4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove label launch-day", exact: false })).toHaveCount(0);
  await bar.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.locator("main article")).toHaveCount(3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("main article")).toHaveCount(7);
  // Nothing drawn in Atelier yet, so nothing can be Ready.
  await bar.getByRole("button", { name: "Mark Ready" }).click();
  await expect(page.getByText(/^0 sprites marked Ready\. 4 skipped/)).toBeVisible();
  await page.getByRole("button", { name: "Select all 7" }).click();
  await expect(bar).toContainText("7 selected");
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(bar).toHaveCount(0);
});

test("one prompt updates several sprites; failures can be tried again; Keep all, then export only one", async ({ page }) => {
  const asked = await fakeAi(page, (_, n) => n === 2);
  const project = await demo(page);
  for (const name of ["ball", "coin", "pill.icon.slow"]) await page.getByRole("checkbox", { name: `Select ${name}`, exact: true }).click();
  await page.getByRole("button", { name: "Update with AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Update sprites with AI" });
  await expect(dialog.getByText("1 can't be redrawn and will be left alone")).toBeVisible();
  await expect(dialog.getByText(/^2 draws, .*\$/)).toBeVisible();
  expect(asked).toHaveLength(0);
  await dialog.getByLabel("What should change on all of them?").fill("icy blue");
  await dialog.getByRole("button", { name: "Update 2 sprites" }).click();
  await expect(dialog.getByText("1 of 2 drawn.")).toBeVisible();
  await dialog.getByRole("button", { name: "Try the 1 that failed again" }).click();
  await expect(dialog.getByText("1 of 1 drawn.")).toBeVisible();
  expect(asked.every((a) => a.prompt.includes("icy blue"))).toBe(true);
  await dialog.getByRole("link", { name: "See them on Review" }).click();
  await page.getByRole("button", { name: "Keep all 2" }).click();
  await expect(page.getByText("0 waiting")).toBeVisible();

  // Never opened since: Ready works, and the export has the new pixels, not the game's old ones.
  await page.goto(`${project}/library`);
  for (const name of ["ball", "coin"]) await page.getByRole("checkbox", { name: `Select ${name}`, exact: true }).click();
  await page.getByRole("button", { name: "Mark Ready" }).click();
  await expect(page.getByText("2 sprites marked Ready.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select coin", exact: true }).click();
  await page.getByRole("link", { name: "Export only these" }).click();
  await expect(page.getByRole("checkbox", { name: "Send ball" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Send coin" })).not.toBeChecked();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download 1 sprite/ }).click();
  const JSZip = (await import("jszip")).default;
  const { readFile } = await import("node:fs/promises");
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  const file = Object.keys(zip.files).find((f) => f.endsWith("atelier-art.json"))!;
  const art = JSON.parse(await zip.files[file].async("string")) as { sprites: Record<string, { width: number; height: number; frames: { pixels: number[] }[] }> };
  expect(Object.keys(art.sprites)).toEqual(["ball"]);
  // A solid block packs into very little: the game's round ball doesn't.
  expect(art.sprites.ball.frames[0].pixels.length).toBeLessThanOrEqual(4);
});

test("a sprite with no pixels yet can change size, and one with art cannot", async ({ page }) => {
  await demo(page);
  await page.evaluate(() => {
    const projects = JSON.parse(localStorage.getItem("atelier-projects-v2")!);
    projects[0].slots.push({ id: "boss-1", name: "boss", category: "Character", width: 64, height: 64, status: "planned" });
    localStorage.setItem("atelier-projects-v2", JSON.stringify(projects));
  });
  await page.reload();
  await page.getByRole("button", { name: "Details for boss" }).click();
  const panel = details(page, "boss");
  await panel.getByLabel("Width").fill("96");
  await panel.getByLabel("Width").blur();
  await panel.getByLabel("Height").fill("80");
  await panel.getByLabel("Height").press("Enter");
  await page.reload();
  await page.getByRole("button", { name: "Details for boss" }).click();
  await expect(panel.getByLabel("Width")).toHaveValue("96");
  await expect(panel.getByLabel("Height")).toHaveValue("80");
  await panel.screenshot({ path: "TestResults/size.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Details for coin" }).click();
  await expect(details(page, "coin")).toContainText("×");
  await expect(details(page, "coin").getByLabel("Width")).toHaveCount(0);
});
