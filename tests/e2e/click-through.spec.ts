/**
 * Click-through (NOK-396, decision 27): every visible button, link, tab and
 * menu item on Home, each Studio page and the Sprite editor must do something
 * real. A click fails the test if it throws a page or console error, leads to
 * a 404, or changes nothing (no navigation, dialog, download, file chooser,
 * new tab or change to the page).
 *
 * Seeds a game project from a handshake: the private Bap fixture when it is on
 * disk (git-ignored, never committed), else the public example in spec/.
 *
 * Runs as one test per page, in parallel, each with its own browser and seeded
 * project. Pages with many controls are split into parts by a hash of the
 * control's key, so every control lands in exactly one part.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const PRIVATE_FIXTURE = "tests/fixtures/private/bap-atelier-handshake.json";
const PUBLIC_FIXTURE = "spec/examples/atelier-handshake.example.json";
const FIXTURE = existsSync(PRIVATE_FIXTURE) ? PRIVATE_FIXTURE : PUBLIC_FIXTURE;
const SHOTS = "TestResults/studio";

/**
 * Controls the test doesn't click, each with the reason. Match on the
 * control's accessible name (exact, or a RegExp).
 */
const EXCEPTIONS: { name: string | RegExp; reason: string }[] = [
  { name: "Disconnect game", reason: "Destructive: unlinks the game for the rest of the run. The seed step proves the link works." },
  { name: /^Archive /, reason: "Hides the sprite for the rest of the run; Library archive/restore is checked on its own below." },
  { name: "Open file", reason: "Opens the OS file picker, which a headless browser can't show. Same picker as Load a sprite list file." },
  { name: /^Choose /, reason: "Link folder opens the OS folder picker (showDirectoryPicker), which a headless browser can't show. Seeded with a handshake file instead. The folder flow has its own tests in connect-game.spec.ts." },
  { name: /^Move (Sprite|Preview|Palette|Layers|Animator|Draft from a prompt)$/, reason: "A drag handle: a plain click has nothing to do. Dragging and its arrow keys are tested in panels.spec.ts." },
  { name: /^What is /, reason: "A hint: it opens as soon as you point at it, so the click has nothing left to do. Tested in assist.spec.ts." },
  { name: "Update Atelier", reason: "Would update this very folder. Tested in update.spec.ts." },
  { name: "GitHub", reason: "Leaves for github.com, which a test shouldn't depend on. Its address is checked below." },
  { name: "Fit", reason: "A page that just opened is already fitted. Tested in photo-editor.spec.ts." },
  { name: "Reset to default", reason: "Already the default here. Tested in panels.spec.ts." },
];

type Target = { key: string; name: string; index: number };

test.describe.configure({ mode: "parallel" });

const handshake = JSON.parse(readFileSync(FIXTURE, "utf8")) as { sprites: { name: string; type: string }[] };
const spriteNames = handshake.sprites.map((s) => s.name);
const drawable = handshake.sprites.find((s) => s.type !== "code")!.name;
const editor = (name: string) => (project: string) => `${project}/sprite/${encodeURIComponent(name)}`;

/** `within` limits a page to its type-aware controls (NOK-310): the rest of the editor is covered by sprite-editor. */
const PAGES: { name: string; path: (project: string) => string; parts?: number; within?: string }[] = [
  { name: "landing", path: () => "/" },
  { name: "home", path: () => "/home", parts: 2 },
  { name: "settings", path: () => "/settings" },
  { name: "help", path: () => "/help" },
  { name: "photo-editor", path: () => "/editor", parts: 3 },
  { name: "studio", path: () => "/studio" },
  { name: "overview", path: (p) => p, parts: 2 },
  { name: "library", path: (p) => `${p}/library`, parts: 3 },
  { name: "plan", path: (p) => `${p}/plan`, parts: 2 },
  { name: "export", path: (p) => `${p}/export` },
  { name: "review", path: (p) => `${p}/review` },
  { name: "guided-upgrades", path: (p) => `${p}/upgrades/guided` },
  { name: "sprite-editor", path: editor(drawable), parts: 6 },
  ...(["nineSlice", "states", "parts"] as const).flatMap((type) => {
    const name = handshake.sprites.find((s) => s.type === type)?.name;
    return name ? [{ name: `sprite-editor-${type}`, path: editor(name), within: "[data-type-editor]" }] : [];
  }),
];

/** A project with the game linked by its handshake, and one sprite open and Ready. Returns its path. */
async function seed(page: Page): Promise<string> {
  // A tooltip that closes on press changes the page, which would hide a button that does nothing.
  await page.addInitScript(() => localStorage.setItem("cpe-settings", JSON.stringify({ state: { showTooltips: false }, version: 0 })));
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Clickthrough");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 120_000 });
  const projectPath = new URL(page.url()).pathname;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Load a sprite list file instead" }).click();
  await (await chooser).setFiles(FIXTURE);
  await expect(page.getByText(/sprites from/).first()).toBeVisible();
  await page.getByRole("button", { name: "Skip setup" }).click(); // the setup steps have their own tests in projects.spec.ts
  // Open one sprite so the editor has a tab, and make it Ready so Export has something to send.
  await page.goto(`${projectPath}/library`);
  await page.getByLabel(`Plan for ${drawable}`, { exact: true }).selectOption("ready");
  await page.getByLabel(`Draw ${drawable}`, { exact: true }).click();
  await page.waitForURL(`**/sprite/${encodeURIComponent(drawable)}`);
  await page.waitForTimeout(2500);
  return projectPath;
}

function partOf(key: string, parts: number): number {
  return createHash("sha1").update(key).digest().readUInt32BE(0) % parts;
}

for (const target of PAGES) {
  const parts = target.parts ?? 1;
  for (let part = 0; part < parts; part++) {
    test(`every control on ${target.name} does something${parts > 1 ? ` (${part + 1}/${parts})` : ""}`, async ({ page }) => {
      mkdirSync(SHOTS, { recursive: true });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        const text = m.text();
        // Network noise from the sandbox (fonts, analytics) is not an app error.
        if (/Failed to load resource|ERR_CONNECTION_REFUSED|ERR_TUNNEL|accounts\.google/.test(text)) return;
        errors.push(`console: ${text}`);
      });
      let notFound = "";
      page.on("response", (r) => {
        if (r.request().resourceType() === "document" && r.status() === 404) notFound = r.url();
      });

      const project = await seed(page);
      const path = target.path(project);
      // The project id is new in every test: leave it out so all parts agree on who takes which control.
      const id = project.split("/").pop()!;
      const failures: string[] = [];
      await open(page, path);
      if (part === 0) await page.screenshot({ path: `${SHOTS}/${target.name}.png` });
      const all = await collect(page, spriteNames, target.within);
      expect(all.length, `${target.name} has controls`).toBeGreaterThan(0);
      const targets = all.filter((t) => partOf(t.key.split(id).join("<project>"), parts) === part);
      console.log(`${target.name} ${part + 1}/${parts}: ${targets.length} of ${all.length} controls`);
      for (const t of targets) {
        const skip = EXCEPTIONS.find((e) => (typeof e.name === "string" ? e.name === t.name : e.name.test(t.name)));
        if (skip) continue;
        errors.length = 0;
        notFound = "";
        const result = await clickAndJudge(page, t, spriteNames);
        if (process.env.E2E_VERBOSE) console.log(`${target.name}: ${t.name} -> ${result}`);
        if (result === "skipped") continue;
        if (result === "current") continue;
        if (result === "blocked") failures.push(`${target.name}: "${t.name}" is visible but can't be clicked (something covers it)`);
        else if (notFound) failures.push(`${target.name}: "${t.name}" led to a 404 (${notFound})`);
        else if (errors.length) failures.push(`${target.name}: "${t.name}" raised ${errors.join(" | ")}`);
        else if (result === "nothing") failures.push(`${target.name}: "${t.name}" did nothing visible`);
        // Start every click from the page as it loads, so one click can't hide the next control.
        if (result !== "nothing") await open(page, path);
      }
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
}

test("the landing page links to Atelier on GitHub", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/nathanokh1/Atelier");
});

// The one skipped Library action that changes state.
test("a sprite archives and restores from the Library", async ({ page }) => {
  await open(page, `${await seed(page)}/library`);
  const before = await page.locator("main article").count();
  await page.getByLabel(`Archive ${drawable}`, { exact: true }).click();
  await expect(page.locator("main article")).toHaveCount(before - 1);
  await page.getByRole("button", { name: /^Archived/ }).click();
  await page.getByRole("button", { name: `Restore ${drawable}`, exact: true }).click();
  await page.getByRole("button", { name: /^Archived/ }).click();
  await expect(page.locator("main article")).toHaveCount(before);
});

async function open(page: Page, path: string) {
  // A panel folded or a view switched by the last click must not hide the next control.
  await page.evaluate(() => { localStorage.removeItem("atelier-panels"); localStorage.removeItem("atelier-library-layout"); }).catch(() => undefined);
  await page.goto(path);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (path === "/editor") await expect(page.getByRole("button", { name: "Text layer" })).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(path.includes("/sprite/") ? 2500 : 600);
}

const CONTROLS = 'button, a[href], [role="tab"], [role="menuitem"]';

/**
 * Visible, enabled buttons, links, tabs and menu items, one per distinct name.
 * Sprite names and colors are folded so one card or swatch stands for all.
 * Keys are computed in the page in one pass; clicks find their control again
 * by key, so content that loads late can't shift a click onto another control.
 */
async function collect(page: Page, spriteNames: string[], within = "body"): Promise<Target[]> {
  const rows = await page.evaluate(keysInPage, { selector: CONTROLS, spriteNames, within });
  const seen = new Set<string>();
  const out: Target[] = [];
  for (const r of rows) {
    if (!r.usable || !r.inside || seen.has(r.key)) continue;
    seen.add(r.key);
    out.push({ key: r.key, name: r.name, index: r.index });
  }
  return out;
}

function keysInPage({ selector, spriteNames, within = "body" }: { selector: string; spriteNames: string[]; within?: string }) {
  const fold = (s: string) => spriteNames.reduce((acc, name) => acc.split(name).join("<sprite>"), s).replace(/#[0-9a-f]{6}([0-9a-f]{2})?/gi, "<color>");
  return [...document.querySelectorAll<HTMLElement>(selector)].map((el, index) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    // checkVisibility also rules out controls inside a closed <details>.
    const shown = typeof el.checkVisibility === "function" ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true;
    const usable = shown && rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && !(el as HTMLButtonElement).disabled;
    const name = (el.getAttribute("aria-label") ?? el.innerText ?? "").trim().replace(/\s+/g, " ");
    const role = el.getAttribute("role") ?? el.tagName.toLowerCase();
    const href = el instanceof HTMLAnchorElement ? fold(el.getAttribute("href") ?? "") : "";
    return { index, usable, inside: !!el.closest(within), name: name || `(${role} #${index})`, key: `${role}|${fold(name)}|${href}` };
  });
}

async function locate(page: Page, t: Target, spriteNames: string[]): Promise<Locator | null> {
  const rows = await page.evaluate(keysInPage, { selector: CONTROLS, spriteNames });
  const hit = rows.find((r) => r.usable && r.key === t.key);
  return hit ? page.locator(CONTROLS).nth(hit.index) : null;
}

async function snapshot(page: Page): Promise<string> {
  const html = await page.evaluate(() => document.body.innerHTML);
  return createHash("sha1").update(html).digest("hex");
}

/**
 * "navigated" / "same-page" (something changed) / "nothing" / "current" (it
 * shows where you are: aria-current, aria-pressed, a link to this page) /
 * "blocked" (covered) / "skipped" (gone or disabled after the reload).
 */
async function clickAndJudge(page: Page, t: Target, spriteNames: string[]): Promise<"navigated" | "same-page" | "nothing" | "current" | "skipped" | "blocked"> {
  const el = await locate(page, t, spriteNames);
  if (!el) return "skipped";
  const state = await el.evaluate((node) => ({
    current: node.getAttribute("aria-current") === "page" || node.getAttribute("aria-pressed") === "true" || node.getAttribute("aria-selected") === "true",
    href: node instanceof HTMLAnchorElement ? new URL(node.href).pathname + new URL(node.href).search : null,
  }));
  if (state.current) return "current";
  if (state.href && state.href === new URL(page.url()).pathname + new URL(page.url()).search) return "current";
  // Hover first so a tooltip is already in the "before" picture.
  await el.hover({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const before = await snapshot(page);
  const url = page.url();
  let event = false;
  const onEvent = () => (event = true);
  page.on("download", onEvent);
  page.on("filechooser", onEvent);
  page.on("popup", onEvent);
  page.on("dialog", async (d) => {
    event = true;
    await d.dismiss().catch(() => undefined);
  });
  try {
    await el.click({ timeout: 4000 });
  } catch {
    page.off("download", onEvent);
    page.off("filechooser", onEvent);
    page.off("popup", onEvent);
    page.removeAllListeners("dialog");
    return "blocked";
  }
  // Give a slow machine time: without a graphics card, a new layer takes over a second to show.
  await page.waitForTimeout(600);
  for (let i = 0; i < 12 && !event && page.url() === url && (await snapshot(page).catch(() => "")) === before; i++) await page.waitForTimeout(200);
  page.off("download", onEvent);
  page.off("filechooser", onEvent);
  page.off("popup", onEvent);
  page.removeAllListeners("dialog");
  if (page.url() !== url) return "navigated";
  if (event) return "same-page";
  const after = await snapshot(page).catch(() => before);
  return after !== before ? "same-page" : "nothing";
}
