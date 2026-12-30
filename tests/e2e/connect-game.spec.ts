/** Connect your game: one folder, and Atelier works out the rest. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fakeDesktop } from "./fake-desktop";

const DEMO = readFileSync("public/learn/demo-game/atelier-handshake.json", "utf8");

/** Write files into the browser's private folder; "a/b.txt" makes folder a. */
const write = (page: Page, files: Record<string, string>) =>
  page.evaluate(async (all) => {
    for (const [path, text] of Object.entries(all)) {
      const parts = path.split("/");
      let dir = await navigator.storage.getDirectory();
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const w = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    }
  }, files);

async function start(page: Page, folder: string, files: Record<string, string>) {
  await page.addInitScript((name) => {
    (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(name);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as unknown as Record<string, unknown>).copied = t; } } });
  }, folder);
  await page.goto("/studio");
  await write(page, files);
  await page.getByLabel("New project name").fill("My Game");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
}
const choose = (page: Page) => page.getByRole("button", { name: "Choose game folder" }).click();

test("the whole project folder connects in one click, and stays connected", async ({ page }) => {
  await start(page, "brick-pop", {
    "brick-pop/App.xcodeproj/project.pbxproj": "x",
    "brick-pop/.git/config": '[remote "origin"]\n\turl = https://github.com/someone/brick-pop.git\n',
    "brick-pop/node_modules/copy/atelier-handshake.json": DEMO,
    "brick-pop/Game/Art/Atelier/atelier-handshake.json": DEMO,
  });
  await expect(page.getByText("Game connected", { exact: true })).toHaveCount(0);
  await choose(page);
  await expect(page.getByRole("status", { name: "Connecting your game" })).toBeVisible();
  await expect(page.getByText("Found in Game/Art/Atelier")).toBeVisible();
  const card = page.getByRole("region", { name: "Your game" });
  await expect(card.getByText("7 sprites from Brick Pop")).toBeVisible();
  await expect(card.getByText("This folder comes from someone/brick-pop.")).toBeVisible();
  await expect(page.getByText("Game connected", { exact: true })).toBeVisible();
  await page.reload();
  await expect(card.getByText("Game/Art/Atelier")).toBeVisible();
  await card.getByRole("link", { name: "Open the Library" }).click();
  await expect(page.locator("main article")).toHaveCount(7);
});

test("a game that isn't set up gets AI instructions, then connects by itself", async ({ page }) => {
  await start(page, "new-game", { "new-game/New.xcodeproj/project.pbxproj": "x" });
  await choose(page);
  await expect(page.getByText("new-game needs a one-time setup")).toBeVisible();
  await page.getByRole("button", { name: "Copy for Claude Code" }).click();
  await expect(page.getByText("Copied. Paste it into Claude Code")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toContain("Read Art/Atelier/ATELIER.md");
  const md = await page.evaluate(async () => {
    let dir = await navigator.storage.getDirectory();
    for (const p of ["new-game", "Art", "Atelier"]) dir = await dir.getDirectoryHandle(p);
    return (await (await dir.getFileHandle("ATELIER.md")).getFile()).text();
  });
  expect(md).toContain("# Connect My Game to Atelier");
  // The AI writes the file, first half-finished, then whole. Nothing is clicked.
  await write(page, { "new-game/Art/Atelier/atelier-handshake.json": DEMO.slice(0, 200) });
  await page.waitForTimeout(3500);
  await expect(page.getByText("Watching the folder")).toBeVisible();
  await write(page, { "new-game/Art/Atelier/atelier-handshake.json": DEMO });
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible({ timeout: 15_000 });
});

test("a Unity game is told the truth, and can go back", async ({ page }) => {
  await start(page, "uni", { "uni/Assets/a.txt": "x", "uni/ProjectSettings/p.txt": "x" });
  await choose(page);
  await expect(page.getByText("This looks like a Unity game.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy for Claude Code" })).toHaveCount(0);
  await page.getByRole("button", { name: "Choose a different folder" }).click();
  await expect(page.getByRole("button", { name: "Choose game folder" })).toBeVisible();
});

test("a Unity game from GitHub is linked, follows GitHub, and says art goes in by hand", async ({ page }) => {
  await fakeDesktop(page, true);
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("My Game");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: /^From GitHub/ }).click();
  await page.getByRole("button", { name: /^you\/brick-pop/ }).click();
  await page.getByRole("button", { name: "Choose where to put it" }).click();
  const card = page.getByRole("region", { name: "Your game" });
  await expect(card.getByText("Linked", { exact: true })).toBeVisible();
  await expect(card.getByText("1 of the game's own documents, ready")).toBeVisible();
  await expect(card.getByText("This is a Unity game")).toBeVisible();
  await expect(card.getByRole("button", { name: "Send art to GitHub" })).toHaveCount(0);
  await card.getByRole("button", { name: "Get latest" }).click();
  await expect(card.getByText("Your copy has the latest files.")).toBeVisible();
  await page.reload();
  await expect(card.getByText("Linked", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Choose a different game" }).click();
  await expect(page.getByRole("button", { name: /^From GitHub/ })).toBeVisible();
});

test("a folder of games, or a broken file, says what is wrong and changes nothing", async ({ page }) => {
  await start(page, "games", { "games/one/atelier-handshake.json": DEMO, "games/two/atelier-handshake.json": DEMO });
  await choose(page);
  await expect(page.getByRole("alert").filter({ hasText: "more than one game" })).toBeVisible();
  await page.evaluate(async () => (await navigator.storage.getDirectory()).getDirectoryHandle("games").then((d) => d.removeEntry("two", { recursive: true })));
  await write(page, { "games/one/atelier-handshake.json": '{"format":"something-else"}' });
  await choose(page);
  await expect(page.getByRole("alert").filter({ hasText: "atelier-handshake" })).toBeVisible();
  await expect(page.getByText("Game connected", { exact: true })).toHaveCount(0);
});
