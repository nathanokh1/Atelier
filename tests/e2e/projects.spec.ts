/** A project's life: its setup steps, its "…" menu, sharing it as a file, and loading states. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const DEMO = "public/learn/demo-game/atelier-handshake.json";

async function create(page: Page, name: string): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  return new URL(page.url()).pathname;
}

async function loadDemo(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles(DEMO);
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
}

const menu = async (page: Page, project: string, item: string) => {
  await page.getByRole("button", { name: `More for ${project}`, exact: true }).click();
  await page.getByRole("button", { name: item, exact: true }).click();
};

test("setup walks through its steps, remembers where it was, and ends in the Library", async ({ page }) => {
  await create(page, "Steps");
  await expect(page.getByRole("heading", { name: "Set up Steps" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Setup steps" }).getByRole("button")).toHaveText([/Your game/, /AI drawing/, /Game Guide/, /Live preview/, /First sprites/]);
  await loadDemo(page);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Add an AI key/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Add an AI key/ })).toBeVisible();
  await page.getByRole("button", { name: "Skip this step" }).click();
  await expect(page.getByRole("region", { name: "Game Guide" })).toBeVisible();
  await page.getByRole("button", { name: "Start from my sprites, no AI" }).click();
  await page.getByRole("button", { name: "Approve all" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("The Mac app can set this up for you")).toBeVisible();
  await page.getByRole("button", { name: "Skip this step" }).click();
  await expect(page.getByRole("heading", { name: "7 sprites are in your Library" })).toBeVisible();
  await page.getByRole("button", { name: "See my sprites" }).click();
  await expect(page.locator("main article")).toHaveCount(7);
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("Steps");
});

test("setup can be skipped, or finished with no game", async ({ page }) => {
  await create(page, "Skipper");
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("Skipper");
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("Skipper");

  await create(page, "No game");
  await page.getByRole("button", { name: /^New game/ }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Skip this step" }).click();
  await page.getByRole("button", { name: /^Make one sprite/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("the … menu renames, duplicates and removes, on Home and in the Studio", async ({ page }) => {
  await create(page, "First");
  await page.goto("/studio");
  await menu(page, "First", "Rename");
  await page.getByLabel("New name").fill("Second");
  await page.getByLabel("New name").press("Enter");
  await menu(page, "Second", "Duplicate");
  await expect(page.getByRole("button", { name: "More for Second copy" })).toBeVisible();

  await page.goto("/home");
  await menu(page, "Second copy", "Remove");
  const ask = page.getByRole("dialog", { name: "Remove project" });
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "More for Second copy" })).toBeVisible();
  await menu(page, "Second copy", "Remove");
  await ask.getByRole("button", { name: "Remove project" }).click();
  await expect(page.getByRole("button", { name: "More for Second copy" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More for Second", exact: true })).toBeVisible();
  // Sandbox is always there.
  await page.goto("/studio");
  await page.getByRole("button", { name: "More for Sandbox" }).click();
  await expect(page.getByRole("button", { name: "Duplicate", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect GitHub", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
});

test("the … menu connects GitHub until it is connected, then opens it", async ({ page }) => {
  // Stands in for this computer's helper, from before it could do this.
  await page.route("http://127.0.0.1:*/health", (route) => route.fulfill({ json: { ok: true, token: "t" } }));
  const project = await create(page, "Brick Pop");
  await loadDemo(page);
  await page.goto("/home");
  await menu(page, "Brick Pop", "Connect GitHub");
  await page.waitForURL("**/studio/*?connect=github");
  await expect(page.getByText("Atelier's helper is still the one from before the last update.")).toBeVisible();
  // A repo's name found in the folder isn't a connection; choosing to connect is.
  await page.evaluate((id) => {
    const all = JSON.parse(localStorage.getItem("atelier-projects-v2") ?? "[]") as { id: string; game: Record<string, unknown> }[];
    Object.assign(all.find((p) => p.id === id)!.game, { repo: "someone/brick-pop", github: true });
    localStorage.setItem("atelier-projects-v2", JSON.stringify(all));
  }, project.split("/").pop()!);
  await page.goto("/home");
  await page.getByRole("button", { name: "More for Brick Pop", exact: true }).click();
  await expect(page.getByRole("button", { name: "View on GitHub", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect GitHub", exact: true })).toHaveCount(0);
});

test("a removed project stays removed when the agent server still has it", async ({ page }) => {
  // The real server's rule: keep every project it has seen, minus the ones it's told are gone.
  let kept: { id: string; name: string }[] = [];
  let honest = true;
  await page.route("**/health", (r) => r.fulfill({ json: { permissions: {} } }));
  await page.route("**/sync", async (r) => {
    const body = r.request().postDataJSON() as { projects: { id: string; name: string }[]; removed: string[] };
    const seen = new Set(body.projects.map((p) => p.id));
    kept = [...body.projects, ...kept.filter((p) => !seen.has(p.id) && !(honest && body.removed.includes(p.id)))];
    await r.fulfill({ json: { projects: kept } });
  });
  await create(page, "Goner");
  await page.goto("/studio");
  await expect.poll(() => kept.some((p) => p.name === "Goner"), { timeout: 10_000 }).toBe(true);
  honest = false; // an older server that ignores the list
  await menu(page, "Goner", "Remove");
  await page.getByRole("dialog").getByRole("button", { name: "Remove project" }).click();
  await page.waitForTimeout(5000);
  await expect(page.getByRole("button", { name: "More for Goner" })).toHaveCount(0);
  honest = true;
  await expect.poll(() => kept.some((p) => p.name === "Goner"), { timeout: 10_000 }).toBe(false);
});

test("a shared file brings back the game's sprites and the drawn art, as a separate project", async ({ page, browser }) => {
  const project = await create(page, "Brick Pop");
  await loadDemo(page);
  await page.goto(`${project}/library`);
  await page.getByLabel("Draw ball", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark Ready" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const box = (await page.locator("main canvas.touch-none").boundingBox())!;
  await page.keyboard.press("b");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole("button", { name: "Mark Ready" }).click();
  await page.waitForTimeout(2500); // autosave
  const art = (p: Page) => p.evaluate(() => new Promise<{ key: string; pixels: string }[]>((resolve) => {
    const open = indexedDB.open("cpe-editor");
    open.onsuccess = () => {
      const out: { key: string; pixels: string }[] = [];
      const cursor = open.result.transaction("kv").objectStore("kv").openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return resolve(out);
        if (String(c.key).startsWith("game:preview:")) out.push({ key: String(c.key), pixels: Array.from((c.value as { data: Uint8ClampedArray }).data).join() });
        c.continue();
      };
    };
  }));
  const [mine] = await art(page);
  await page.goto("/studio");
  const saving = page.waitForEvent("download");
  await menu(page, "Brick Pop", "Save a file to share");
  const file = await saving.then((d) => { expect(d.suggestedFilename()).toBe("Brick Pop.atelier-project"); return d.path(); });

  // Someone else's Atelier, with nothing in it.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/studio");
  const send = async (name: string, buffer: Buffer) => {
    const chooser = other.waitForEvent("filechooser");
    await other.getByRole("button", { name: "Open a project file" }).click();
    await (await chooser).setFiles({ name, mimeType: "application/zip", buffer });
  };
  await send("bad.atelier-project", Buffer.from("nope"));
  await expect(other.getByRole("alert").filter({ hasText: "isn't an Atelier project file" })).toBeVisible();
  await send("Brick Pop.atelier-project", readFileSync(file));
  await other.waitForURL("**/library");
  await expect(other.locator("main article")).toHaveCount(7);
  const [theirs] = await art(other);
  expect(theirs.pixels).toBe(mine.pixels);
  expect(theirs.key).not.toBe(mine.key);
  // The sprite opens as part of the new project, not the old one.
  await other.getByLabel("Draw ball", { exact: true }).click();
  await expect(other.getByRole("button", { name: "Mark Ready" }).or(other.getByRole("button", { name: /Ready/ }).first())).toBeVisible({ timeout: 30_000 });
  await other.waitForTimeout(3000);
  expect(new URL(other.url()).pathname.split("/")[2]).not.toBe(project.split("/")[2]);
  await expect(other.getByText("doesn't exist in this browser")).toHaveCount(0);
  await other.context().close();
});
