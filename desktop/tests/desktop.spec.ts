/**
 * The desktop app itself (NOK-170): the real Electron shell and built-in
 * servers, with a throwaway data folder and a pretend keychain.
 *   npm --prefix desktop run build && npm --prefix desktop test
 * ATELIER_APP=/path/to/Atelier.app/Contents/MacOS/Atelier tests a packed app.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { KeyStore } from "../src/keys";

const root = path.resolve(__dirname, "..");
const PORT = "4390";
// Never the real ones: an open copy of Atelier shares its projects with whatever is there.
const AGENT_PORT = "4391";
const AGENT = `http://127.0.0.1:${AGENT_PORT}`;
let dir = "";
let app: ElectronApplication | undefined;

async function open(extra: Record<string, string> = {}): Promise<Page> {
  const packed = process.env.ATELIER_APP;
  app = await _electron.launch({
    ...(packed ? { executablePath: packed, args: [] } : { args: [root] }),
    env: { ...(process.env as Record<string, string>), ATELIER_DATA_DIR: dir, ATELIER_PORT: PORT, ATELIER_AGENT_PORT: AGENT_PORT, ...extra },
  });
  const page = await app.firstWindow();
  await page.waitForURL("**/home");
  return page;
}
const close = async () => { await app?.close(); app = undefined; };

test.beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "atelier-desktop-")); });
test.afterEach(async () => {
  await close();
  rmSync(dir, { recursive: true, force: true });
});

const files = (at = dir): string[] => readdirSync(at, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(at, f.name)) : f.isFile() ? [path.join(at, f.name)] : []));

test("the key survives a restart and is never on disk in plain text", async () => {
  test.skip(process.platform === "linux", "The pretend keychain is Mac only, and a Linux test machine may have none.");
  let page = await open();
  await page.route("**/api/ai-test", (route) => route.fulfill({ json: { ok: true, inputTokens: 1, outputTokens: 1 } }));
  await page.goto(`http://127.0.0.1:${PORT}/settings`);
  await expect(page.getByText("locked by the system keychain")).toBeVisible();
  await page.getByLabel("Anthropic API key").fill("sk-ant-desktop-example");
  await page.getByRole("button", { name: "Test and save" }).first().click();
  await expect(page.getByText("Key saved on this computer.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("atelier-ai"))).not.toContain("sk-ant-desktop-example");
  await close();
  for (const file of files()) expect(readFileSync(file).includes("sk-ant-desktop-example"), file).toBe(false);
  expect(statSync(path.join(dir, "ai-keys.bin")).mode & 0o077).toBe(0);

  page = await open();
  await page.goto(`http://127.0.0.1:${PORT}/settings`);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).first().click();
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);
  expect(files().some((f) => f.endsWith("ai-keys.bin"))).toBe(false);
});

test("a sprite drawn in the app is still there after a restart", async () => {
  let page = await open();
  await page.getByRole("button", { name: /^Sprite/ }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("gem");
  await page.getByRole("dialog").getByRole("button", { name: "Item", exact: true }).click();
  await page.getByRole("button", { name: "Create sprite" }).click();
  await page.waitForURL("**/sprite/gem");
  await page.waitForTimeout(1500);
  const box = (await page.locator("main canvas.touch-none").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  await page.waitForTimeout(2500); // autosave
  await close();
  page = await open();
  await expect(page.getByRole("button", { name: /gem/ }).first()).toBeVisible();
});

test("a guided run is still there after a restart", async () => {
  let page = await open();
  const guided = { id: "r1", createdAt: "2026-12-25T00:00:00.000Z", stage: "suggest", note: "Power-ups only", ideas: [], picks: [], steps: [] };
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("atelier-projects-v2") ?? "[]").find((p: { guided?: unknown }) => p.guided)?.guided);
  await page.evaluate((run) => {
    const all = JSON.parse(localStorage.getItem("atelier-projects-v2") ?? "[]");
    localStorage.setItem("atelier-projects-v2", JSON.stringify([{ id: "guided", name: "Guided", slots: [], palette: [], game: null, guided: run }, ...all]));
  }, guided);
  await page.waitForTimeout(1500);
  await close();
  page = await open();
  expect(await read()).toEqual(guided);
});

test("the photo editor opens, and pages load their pictures and fonts", async () => {
  const page = await open();
  const failed: string[] = [];
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  await page.getByRole("button", { name: /^Photo/ }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator("canvas.touch-none")).toBeVisible();
  await page.goto(`http://127.0.0.1:${PORT}/help/animate`);
  await expect(page.getByRole("heading", { level: 1, name: "Animate a sprite" })).toBeVisible();
  await expect.poll(() => page.locator("article img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(failed).toEqual([]);
});

/** Picks a menu bar item, as a click on it does. */
const menu = (id: string) => app!.evaluate(({ BrowserWindow, Menu }, wanted) => {
  const item = Menu.getApplicationMenu()!.getMenuItemById(wanted)!;
  if (!item.enabled) throw new Error(`${wanted} is gray`);
  BrowserWindow.getAllWindows()[0].focus();
  item.click(undefined, BrowserWindow.getAllWindows()[0]);
}, id);
const enabled = (id: string) => app!.evaluate(({ Menu }, wanted) => Menu.getApplicationMenu()!.getMenuItemById(wanted)!.enabled, id);

test("the menu bar works on the art, and on text in a text box", async () => {
  const page = await open();
  for (const id of ["open", "import", "save", "export", "deselect"]) expect(await enabled(id), id).toBe(false);
  await menu("new");
  await expect(page.getByRole("heading", { name: "New document" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Name").fill("Poster");
  await page.getByLabel("Name").press("End");
  await menu("selectAll");
  await expect.poll(() => page.evaluate(() => { const i = document.activeElement as HTMLInputElement; return i.value.slice(i.selectionStart ?? 0, i.selectionEnd ?? 0); })).toBe("Poster");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect.poll(() => enabled("save")).toBe(true);
  expect(await enabled("import")).toBe(true);

  const layers = page.locator("li[draggable]");
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  await expect(layers).toHaveCount(1);
  await menu("undo");
  await expect(layers).toHaveCount(0);
  await menu("redo");
  await expect(layers).toHaveCount(1);
  await menu("copy");
  await menu("paste");
  await expect(layers).toHaveCount(2);
  await menu("cut");
  await expect(layers).toHaveCount(1);
  await menu("export");
  await expect(page.getByRole("heading", { name: "Export" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.waitForTimeout(300);
  await menu("import");
  await chooser;

  // Making a sprite goes to the Sprite Studio from here too.
  await app!.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.label === "New Sprite…")!.click());
  await expect(page.getByRole("dialog", { name: "New Sprite" })).toBeVisible();
  await page.getByRole("button", { name: "Create sprite" }).click();
  await expect(page.getByRole("button", { name: "Flip horizontal" })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => enabled("save")).toBe(true);
  expect(await enabled("import")).toBe(false);
});

test("the agent server starts by itself and Settings shows it running", async () => {
  const page = await open();
  await page.goto(`http://127.0.0.1:${PORT}/settings?section=connections`);
  await expect(page.getByText("Running", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("pre")).toContainText(`${AGENT}/mcp`);
  await close();
  await expect.poll(() => fetch(`${AGENT}/health`).then(() => "up", () => "down")).toBe("down");
});

test("the app never talks to a browser copy's agent server", async () => {
  const page = await open();
  const calls = new Set<string>();
  page.on("request", (r) => calls.add(new URL(r.url()).host));
  for (const to of ["/home", "/settings?section=connections", "/studio"]) {
    await page.goto(`http://127.0.0.1:${PORT}${to}`);
    await page.waitForTimeout(1500);
  }
  expect([...calls].sort()).toEqual([`127.0.0.1:${PORT}`, `127.0.0.1:${AGENT_PORT}`]);
});

test("help opens in the app, websites open in the browser", async () => {
  const page = await open();
  await app!.evaluate(({ shell }) => {
    const g = globalThis as unknown as { opened: string[] };
    g.opened = [];
    shell.openExternal = async (url: string) => { g.opened.push(url); };
  });
  await page.goto(`http://127.0.0.1:${PORT}/settings`);
  const help = app!.waitForEvent("window");
  await page.getByRole("link", { name: "Help with this page" }).click();
  await expect((await help).getByRole("heading", { level: 1, name: "Add your Anthropic key" })).toBeVisible();
  await page.getByRole("link", { name: "Claude API keys" }).click();
  await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(["https://console.anthropic.com/settings/keys"]);
  expect(app!.windows()).toHaveLength(2);
});

test("the window comes back the size it was", async () => {
  await open();
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 60, y: 60, width: 1000, height: 700 }));
  await close();
  await open();
  expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())).toMatchObject({ width: 1000, height: 700 });
});

test("a real game folder connects, and Atelier can still save there after a restart", async () => {
  // Not in the temp folder: that's a system folder, which can't be linked.
  const home = mkdtempSync(path.join(root, "../TestResults/game-"));
  const game = path.join(home, "brick-pop");
  mkdirSync(path.join(game, "Art/Atelier"), { recursive: true });
  mkdirSync(path.join(game, "App.xcodeproj"));
  copyFileSync(path.join(root, "../public/learn/demo-game/atelier-handshake.json"), path.join(game, "Art/Atelier/atelier-handshake.json"));
  let page = await open();
  await app!.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { said: string[] };
    g.said = [];
    dialog.showMessageBox = (async (o: { message: string }) => { g.said.push(o.message); return { response: 0, checkboxChecked: false }; }) as never;
  });
  await page.goto(`http://127.0.0.1:${PORT}/studio`);
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("region", { name: "Your game" }).getByText("Connect your game")).toBeVisible();
  // The Mac's folder window needs a person. Dropping the folder gives the page the same thing.
  const box = (await page.getByRole("region", { name: "Your game" }).getByText("Connect your game").boundingBox())!;
  const cdp = await app!.context().newCDPSession(page);
  const drop = async (folder: string) => {
    const data = { items: [], files: [folder], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"] as const) await cdp.send("Input.dispatchDragEvent", { type, x: box.x + 20, y: box.y + 10, data });
  };
  await drop(dir);
  await expect(page.getByRole("alert").filter({ hasText: "isn't allowed to use that folder" })).toBeVisible();
  expect(await app!.evaluate(() => (globalThis as unknown as { said: string[] }).said[0])).toContain("Atelier can't use");
  await drop(game);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow saving" })).toHaveCount(0);
  const project = page.url();
  await page.goto(`${project}/library`);
  await page.getByLabel("Draw paddle", { exact: true }).click();
  await page.getByRole("button", { name: "Mark Ready" }).click({ timeout: 30_000 });
  await page.waitForTimeout(2500); // autosave
  await close();

  page = await open();
  expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).toBe("Atelier");
  await page.goto(`${project}/export`);
  await page.getByRole("button", { name: /^Export 1 sprite/ }).click();
  await expect.poll(() => existsSync(path.join(game, "Art/Atelier/AtelierArt.swift"))).toBe(true);
  expect(readFileSync(path.join(game, "Art/Atelier/AtelierArt.swift"), "utf8")).toContain("paddle");
  await close(); // the export may still be writing its last file
  rmSync(home, { recursive: true, force: true });
});

/** A Swift game in Git that has never met Atelier, dropped on a new project. */
async function dropNewGame(mode: string, answer: number) {
  const home = mkdtempSync(path.join(root, "../TestResults/game-"));
  const game = path.join(home, "new-game");
  mkdirSync(path.join(game, "New.xcodeproj"), { recursive: true });
  writeFileSync(path.join(game, "New.xcodeproj/project.pbxproj"), "x");
  writeFileSync(path.join(game, "Game.swift"), "// game\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", game, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("add", "-A");
  git("commit", "-qm", "start");
  const page = await open({ ATELIER_CLAUDE: path.join(root, "tests/fake-claude.cjs"), FAKE_CLAUDE: mode });
  await app!.evaluate(({ dialog }, response) => {
    const g = globalThis as unknown as { said: string[] };
    g.said = [];
    dialog.showMessageBox = (async (o: { message: string; detail: string }) => { g.said.push(`${o.message} ${o.detail}`); return { response, checkboxChecked: false }; }) as never;
  }, answer);
  const said = () => app!.evaluate(() => (globalThis as unknown as { said: string[] }).said);
  await page.goto(`http://127.0.0.1:${PORT}/studio`);
  await page.getByLabel("New project name").fill("New Game");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("region", { name: "Your game" }).getByText("Connect your game")).toBeVisible();
  const box = (await page.getByRole("region", { name: "Your game" }).getByText("Connect your game").boundingBox())!;
  const cdp = await app!.context().newCDPSession(page);
  for (const type of ["dragEnter", "dragOver", "drop"] as const) await cdp.send("Input.dispatchDragEvent", { type, x: box.x + 20, y: box.y + 10, data: { items: [], files: [game], dragOperationsMask: 1 } });
  await expect(page.getByText("new-game needs a one-time setup")).toBeVisible();
  return { page, game, git, said, start: page.getByRole("button", { name: /with Claude Code$/ }), done: () => rmSync(home, { recursive: true, force: true }) };
}

test("Claude Code sets a game up on its own branch, and Atelier connects when it finishes", async () => {
  const { page, game, git, said, start, done } = await dropNewGame("done", 0);
  // Work in progress is never mixed with Claude's.
  writeFileSync(path.join(game, "Game.swift"), "// half done\n");
  await start.click();
  await expect(page.getByRole("alert").filter({ hasText: "aren't committed" })).toBeVisible();
  expect(await said()).toEqual([]);
  git("checkout", "--", ".");

  await start.click();
  await expect(page.getByText("Changing Game.swift")).toBeVisible();
  await expect(page.getByText("Running your game's tests")).toBeVisible();
  await expect.poll(() => existsSync(path.join(game, "Art/Atelier/atelier-handshake.json"))).toBe(true);
  await page.waitForTimeout(3200);
  await expect(page.getByText("Claude is setting up new-game…")).toBeVisible();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("I added AtelierKit and the tests passed.")).toBeVisible();
  expect((await said())[0]).toContain(game);

  expect(git("branch", "--show-current")).toBe("atelier-setup");
  expect(git("status", "--porcelain")).toBe("");
  expect(git("show", "main:Game.swift")).toBe("// game");
  expect(git("show", "HEAD:Game.swift")).toContain("uses Atelier");
  done();
});

test("Claude Code: saying no changes nothing, Stop stops it, and signed out says so", async () => {
  let t = await dropNewGame("slow", 1);
  await t.start.click();
  await expect.poll(async () => (await t.said()).length).toBe(1);
  await expect(t.start).toBeVisible();
  expect(t.git("branch", "--show-current")).toBe("main");
  expect(t.git("status", "--porcelain")).toBe("");
  await app!.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never; });
  await t.start.click();
  await expect(t.page.getByText("Running your game's tests")).toBeVisible();
  await t.page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(t.page.getByRole("alert").filter({ hasText: 'on the "atelier-setup" branch' })).toBeVisible();
  await expect(t.page.getByRole("button", { name: "Try again with Claude Code" })).toBeVisible();
  expect(t.git("show", "main:Game.swift")).toBe("// game");
  t.done();
  await close();

  t = await dropNewGame("signed-out", 0);
  await t.start.click();
  await expect(t.page.getByRole("alert").filter({ hasText: "isn't signed in" })).toBeVisible();
  t.done();
});

test("a game comes from GitHub, stays up to date, and its art goes back on a branch of its own", async () => {
  // GitHub is a folder here: git is told to look there for this one address.
  const home = mkdtempSync(path.join(root, "../TestResults/github-"));
  const tools = path.join(home, "tools"), remote = path.join(home, "remote/tester/brick-pop.git"), work = path.join(home, "work"), games = path.join(home, "games");
  for (const d of [tools, remote, work, games]) mkdirSync(d, { recursive: true });
  for (const name of ["gh", "xcodebuild", "xcrun", "plutil", "open"]) symlinkSync(path.join(root, "tests/fake-tools.cjs"), path.join(tools, name));
  writeFileSync(path.join(home, "gitconfig"), `[url "file://${path.join(home, "remote")}/"]\n\tinsteadOf = https://github.com/\n[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n`);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(home, "gitconfig") };
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-C", at, ...args], { encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(remote, "init", "-q", "--bare");
  git(work, "clone", "-q", "https://github.com/tester/brick-pop.git", ".");
  mkdirSync(path.join(work, "Art/Atelier"), { recursive: true });
  mkdirSync(path.join(work, "App.xcodeproj"));
  writeFileSync(path.join(work, "App.xcodeproj/project.pbxproj"), "x");
  copyFileSync(path.join(root, "../public/learn/demo-game/atelier-handshake.json"), path.join(work, "Art/Atelier/atelier-handshake.json"));
  const push = (file: string, text: string) => { writeFileSync(path.join(work, file), text); git(work, "add", "-A"); git(work, "commit", "-qm", file); git(work, "push", "-q", "origin", "main"); };
  push("Game.swift", "// one\n");

  const page = await open({ ATELIER_GH: path.join(tools, "gh"), ATELIER_XCODE: tools, FAKE_TOOLS: tools, GIT_CONFIG_GLOBAL: path.join(home, "gitconfig") });
  await app!.evaluate(({ dialog }, folder) => {
    const g = globalThis as unknown as { said: string[]; answer: number };
    g.said = [];
    g.answer = 0;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never;
    dialog.showMessageBox = (async (o: { message: string; detail: string }) => { g.said.push(`${o.message} ${o.detail}`); return { response: g.answer, checkboxChecked: false }; }) as never;
  }, games);
  const answer = (n: number) => app!.evaluate((_, value) => { (globalThis as unknown as { answer: number }).answer = value; }, n);
  await page.goto(`http://127.0.0.1:${PORT}/studio`);
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: /^From GitHub/ }).click();
  await page.getByRole("button", { name: "Sign in to GitHub" }).click();
  await expect(page.getByText("AB12-CD34")).toBeVisible();
  await page.getByRole("button", { name: /^tester\/brick-pop/ }).click();
  await page.getByRole("button", { name: "Choose where to put it" }).click();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible({ timeout: 30_000 });
  const game = path.join(games, "brick-pop");
  expect(readFileSync(path.join(game, "Game.swift"), "utf8")).toBe("// one\n");
  await expect(page.getByText("Up to date.")).toBeVisible();

  // Something new on GitHub. Unsaved work stops it; without any, it comes down.
  push("Game.swift", "// two\n");
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText("1 new change on GitHub.")).toBeVisible();
  writeFileSync(path.join(game, "Game.swift"), "// mine\n");
  await page.getByRole("button", { name: "Get latest" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "aren't committed (Game.swift)" })).toBeVisible();
  expect(readFileSync(path.join(game, "Game.swift"), "utf8")).toBe("// mine\n");
  git(game, "checkout", "--", ".");
  await page.getByRole("button", { name: "Get latest" }).click();
  await expect(page.getByText("Your copy has the latest files.")).toBeVisible();
  expect(readFileSync(path.join(game, "Game.swift"), "utf8")).toBe("// two\n");

  // Only the art goes, on its own branch, and the user's own work is left as it was.
  writeFileSync(path.join(game, "Art/Atelier/new.json"), "{}");
  writeFileSync(path.join(game, "Game.swift"), "// half done\n");
  git(game, "add", "Game.swift");
  await answer(1);
  await page.getByRole("button", { name: "Send art to GitHub" }).click();
  await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { said: string[] }).said.at(-1) ?? "")).toContain('"atelier-art"');
  await expect(page.getByRole("button", { name: "Send art to GitHub" })).toBeEnabled();
  expect(git(remote, "branch", "--list", "atelier-art")).toBe("");
  await answer(0);
  await page.getByRole("button", { name: "Send art to GitHub" }).click();
  await expect(page.getByText(/^Sent \d+ files? to the "atelier-art" branch/)).toBeVisible();
  expect(git(remote, "diff", "--name-only", "main", "atelier-art").split("\n").every((f) => f.startsWith("Art/Atelier/"))).toBe(true);
  expect(git(remote, "show", "main:Game.swift")).toBe("// two");
  expect(git(game, "branch", "--show-current")).toBe("main");
  expect(git(game, "status", "--porcelain")).toContain("M  Game.swift");
  await page.getByRole("button", { name: "Send art to GitHub" }).click();
  await expect(page.getByText('Your art is already on the "atelier-art" branch.')).toBeVisible();

  // Live preview: no, then a build that fails, then one that runs with the game's own art file.
  const setUp = page.getByRole("button", { name: /^(Set it up|Run it again)$/ });
  await page.getByRole("button", { name: "Skip setup" }).click();
  await answer(1);
  await setUp.click();
  await expect(setUp).toBeEnabled();
  const calls = () => readFileSync(path.join(tools, "calls.log"), "utf8");
  expect(calls()).not.toContain(" build");
  await answer(0);
  writeFileSync(path.join(tools, "broken"), "");
  await setUp.click();
  await expect(page.getByRole("alert").filter({ hasText: "cannot find 'ball' in scope" })).toBeVisible();
  rmSync(path.join(tools, "broken"));
  await setUp.click();
  await expect(page.getByText("Building App.", { exact: false })).toBeVisible();
  await expect(page.getByText("App is running on iPhone 17.")).toBeVisible();
  expect(calls()).toContain(`xcrun simctl launch --terminate-running-process PHONE com.example.app ART=${path.join(realpathSync(game), "Art/Atelier/atelier-art.json")}`);
  expect(readdirSync(game).sort()).toEqual([".git", "App.xcodeproj", "Art", "Game.swift"]);

  // The game's folder is known after a restart, and still can be written to.
  const project = page.url();
  await close();
  const again = await open({ ATELIER_GH: path.join(tools, "gh"), ATELIER_XCODE: tools, FAKE_TOOLS: tools, GIT_CONFIG_GLOBAL: path.join(home, "gitconfig") });
  await again.goto(project);
  await again.getByRole("button", { name: "Start from my sprites, no AI" }).click();
  await again.getByRole("button", { name: "Approve all" }).click();
  await again.getByRole("button", { name: "Save in the game's folder" }).click();
  await expect.poll(() => existsSync(path.join(game, "Art/Atelier/GAME_GUIDE.md"))).toBe(true);
  await close();
  rmSync(home, { recursive: true, force: true });
});

test("it refuses to show another program's page on its port", async () => {
  test.skip(!!process.env.ATELIER_APP, "the packed app shows a real error box, which waits for a click");
  const other = createServer((_req, res) => res.end("not Atelier")).listen(Number(PORT), "127.0.0.1");
  await new Promise((r) => other.once("listening", r));
  try {
    app = await _electron.launch({ args: ["-r", path.join(__dirname, "quiet-dialogs.cjs"), root], env: { ...(process.env as Record<string, string>), ATELIER_DATA_DIR: dir, ATELIER_PORT: PORT, ATELIER_AGENT_PORT: AGENT_PORT } });
    await app.waitForEvent("close", { timeout: 15_000 });
    app = undefined;
  } finally {
    other.close();
  }
});

test("a refused keychain never wipes the saved keys", () => {
  const file = path.join(dir, "k.bin");
  const good = { encryptString: (t: string) => Buffer.from(t).map((b) => b ^ 7) as Buffer, decryptString: (d: Buffer) => Buffer.from(d.map((b) => b ^ 7)).toString() };
  const refused = { ...good, decryptString: () => { throw new Error("denied"); } };
  new KeyStore(file, good).save({ anthropicKey: "sk-ant-a", openaiKey: "" });
  const locked = new KeyStore(file, refused);
  expect(locked.load().anthropicKey).toBe("");
  locked.save({ anthropicKey: "", openaiKey: "" });
  expect(new KeyStore(file, good).load().anthropicKey).toBe("sk-ant-a");
});
