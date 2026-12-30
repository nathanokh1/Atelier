/**
 * The photo editor's menus and buttons do what they say, checked by what
 * happened to the art and not just by the page changing. Also the routes that
 * lead to the Sprite Studio from everywhere a sprite can be started.
 */
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "parallel", timeout: 90_000 });

const layers = (page: Page) => page.locator("li[draggable]");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function editor(page: Page, settings: Record<string, unknown> = {}) {
  await page.addInitScript((state) => {
    if (!localStorage.getItem("cpe-settings")) localStorage.setItem("cpe-settings", JSON.stringify({ state: { showTooltips: false, ...state }, version: 0 }));
  }, settings);
  await page.goto("/editor");
  await expect(page.locator("canvas.touch-none")).toBeVisible();
  await expect(page.getByText("Untitled", { exact: true })).toHaveCount(2); // the tab is there once the canvas is ready
}

/** Every step so far, oldest first. */
async function history(page: Page): Promise<string[]> {
  await button(page, "History").click();
  const steps = await page.locator("ul button", { hasText: /./ }).allInnerTexts();
  await button(page, "History").press("Escape");
  return steps.map((s) => s.trim()).slice(steps.findIndex((s) => s.trim() === "Base state") + 1);
}
const lastStep = async (page: Page) => (await history(page)).at(-1);

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.locator("canvas.touch-none").boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
  await page.mouse.move(...at(to));
  await page.mouse.up();
}

test("every way to make a sprite opens the Sprite Studio", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "New Sprite" });
  await page.goto("/");
  await page.getByRole("link", { name: "Make a sprite" }).click();
  await page.waitForURL("**/studio?new=sprite");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/studio$/);
  await button(page, "New sprite").click();
  await expect(dialog).toBeVisible();

  await page.goto("/home");
  await page.getByRole("button", { name: /^Sprite/ }).click();
  await page.waitForURL("**/studio?new=sprite");
  await expect(dialog.getByLabel("Project", { exact: true }).locator("option", { hasText: "Sandbox" })).toHaveCount(1); // it was listed twice

  await editor(page);
  await button(page, "New document").click();
  await page.getByRole("button", { name: /^Sprite/ }).click();
  await page.waitForURL("**/studio?new=sprite");
  await dialog.getByLabel("Name", { exact: true }).fill("gem");
  await dialog.getByRole("button", { name: "Create sprite" }).click();
  await page.waitForURL("**/studio/sandbox/sprite/gem");
  await expect(button(page, "Pencil")).toBeVisible({ timeout: 30_000 });
});

test("the Sprite editor's tool options work", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/studio?new=sprite");
  await page.getByRole("button", { name: "Create sprite" }).click();
  await page.getByLabel("Brush size").fill("3", { timeout: 30_000 });
  await page.getByLabel("Ink", { exact: true }).selectOption("alpha");
  await page.getByLabel("Symmetry", { exact: true }).selectOption("both");
  await page.getByLabel("Opacity", { exact: true }).fill("50");
  const perfect = page.getByLabel("Pixel-perfect");
  const was = await perfect.isChecked();
  await perfect.click();
  expect(await perfect.isChecked()).toBe(!was);
  await expect(page.getByLabel("Brush size")).toHaveValue("3");
  await expect(page.getByLabel("Ink", { exact: true })).toHaveValue("alpha");
  await expect(page.getByLabel("Symmetry", { exact: true })).toHaveValue("both");
  await expect(page.getByLabel("Opacity", { exact: true })).toHaveValue("50");
  expect(errors).toEqual([]);
});

test("layer buttons and the right-click menu", async ({ page }) => {
  await editor(page);
  await expect(button(page, "Group layers")).toBeDisabled();
  await button(page, "Rectangle").click();
  await expect(layers(page)).toHaveCount(1);
  await button(page, "Duplicate layer").click();
  await expect(layers(page)).toHaveCount(2);
  await button(page, "Group layers").click();
  await expect(layers(page)).toHaveCount(3);
  await expect(button(page, "Group layers")).toBeDisabled(); // a folder can't go in a folder

  const menu = async (row: number, name: string) => {
    await layers(page).nth(row).click({ button: "right" });
    await button(page, name).last().click();
  };
  const names = () => layers(page).allInnerTexts();
  await menu(0, "Duplicate");
  await expect.poll(async () => (await names()).join()).toContain("Group copy");
  await expect(layers(page)).toHaveCount(5);
  await menu((await names()).indexOf("Group copy"), "Ungroup");
  await expect(layers(page)).toHaveCount(4);
  await menu((await names()).indexOf("Rectangle"), "Hide");
  expect(await lastStep(page)).toBe("Hide layer");
  await menu((await names()).indexOf("Rectangle"), "Lock");
  expect(await lastStep(page)).toBe("Lock layer");
  await menu((await names()).indexOf("Rectangle"), "Add mask");
  await expect.poll(() => lastStep(page)).toBe("Add mask");
  await menu((await names()).indexOf("Rectangle"), "Delete mask");
  expect(await lastStep(page)).toBe("Delete mask");
  await menu((await names()).indexOf("Rectangle"), "Bring to front");
  await expect.poll(async () => (await names())[0]).toBe("Rectangle");
  await menu(0, "Send to back");
  await expect.poll(async () => (await names()).at(-1)).toBe("Rectangle");
  await menu(3, "Copy");
  await menu(3, "Paste");
  await expect(layers(page)).toHaveCount(5);
  await menu(0, "Delete");
  await expect(layers(page)).toHaveCount(4);
});

test("Paste, Fill and masks say why when there is nothing to work on", async ({ page }) => {
  await editor(page);
  await button(page, "Rectangle").click();
  await layers(page).first().click({ button: "right" });
  await button(page, "Paste").click();
  await expect(page.getByRole("status")).toContainText("Nothing to paste yet");
  const select = page.getByRole("status").filter({ hasText: "Select something first" });
  await button(page, "From selection").click();
  await expect(select).toBeVisible();
  expect(await lastStep(page)).not.toBe("Add mask");
  await button(page, "Magic wand").click();
  for (const name of ["Fill", "Delete"]) {
    await button(page, name).click();
    await expect(select).toBeVisible();
  }
});

test("a rectangle from Select can be deleted, filled, inverted, masked and let go", async ({ page }) => {
  await editor(page);
  await button(page, "Empty layer").click();
  await expect(layers(page)).toHaveCount(1);
  const pick = async () => { await button(page, "Select").click(); await drag(page, [0.4, 0.4], [0.6, 0.6]); };
  await pick();
  await page.keyboard.press("Delete");
  await expect.poll(() => lastStep(page)).toBe("Delete selection");
  await expect(layers(page)).toHaveCount(1); // the layer stays
  await button(page, "Magic wand").click();
  await button(page, "Fill").click();
  await expect.poll(() => lastStep(page)).toBe("Fill selection");
  await button(page, "Invert").click();
  await button(page, "Fill").click();
  await expect.poll(async () => (await history(page)).filter((s) => s === "Fill selection").length).toBe(2);
  await button(page, "Deselect").click();
  await pick();
  await button(page, "From selection").click();
  await expect.poll(() => lastStep(page)).toBe("Add mask");
  await pick();
  await page.keyboard.press("Control+d");
  await page.keyboard.press("Delete");
  await expect(layers(page)).toHaveCount(0); // nothing selected, so Delete is the layer again
});

test("filters, adjustments and smart tools", async ({ page }) => {
  await page.route(/esm\.sh/, (route) => route.abort());
  await editor(page);
  await button(page, "Rectangle").click();
  await page.getByRole("button", { name: "Adjust & Filters" }).click();
  for (const [name, step] of [["B&W", "grayscale"], ["Sepia", "sepia"], ["Invert", "invert"], ["Blur", "blur"], ["Sharpen", "sharpen"], ["Vignette", "vignette"]]) {
    await button(page, name).click();
    await expect.poll(() => lastStep(page)).toBe(`Filter: ${step}`);
  }
  await button(page, "Apply to layer").click();
  await expect.poll(() => lastStep(page)).toBe("Adjustments");
  await page.getByRole("button", { name: "Smart tools" }).click();
  for (const name of ["Remove background", "Select subject"]) {
    await button(page, name).click();
    await expect(page.getByRole("status").filter({ hasText: "check your internet connection" })).toBeVisible();
    await expect(button(page, name)).toBeEnabled();
  }
});

test("the shortcuts the tooltips show, in this computer's words", async ({ page }) => {
  await editor(page, { showTooltips: true, tooltipDelay: 0 });
  await button(page, "Save project").hover();
  await expect(page.getByRole("tooltip")).toContainText(process.platform === "darwin" ? "⌘S" : "Ctrl+S");
  await page.keyboard.press("Alt+n");
  await expect(page.getByRole("heading", { name: "New document" })).toBeVisible();
  await button(page, "Cancel").click();
  let file = { name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a picture") };
  page.on("filechooser", (chooser) => void chooser.setFiles(file));
  await page.waitForTimeout(300); // the listener takes a moment to reach the browser
  await page.keyboard.press("i");
  await expect(page.getByRole("status")).toContainText("isn't a picture");
  file = { name: "bad.atelier", mimeType: "application/zip", buffer: Buffer.from("nope") };
  await button(page, "Open project").click();
  await expect(page.getByRole("status")).toContainText("isn't an Atelier project");
  await expect(button(page, "Close Untitled")).toHaveCount(0); // no empty tab left behind
});

test("the pencil key can be moved, and back", async ({ page }) => {
  await editor(page);
  await button(page, "Settings").click();
  const key = page.getByLabel("Pixel pencil key");
  await expect(key).toHaveValue("B");
  await key.press("n");
  await expect(key).toHaveValue("N");
  await key.press("x");
  await expect(key).toHaveValue("N");
  await key.press("b");
  await expect(key).toHaveValue("B");
});

test("typing in the Sprite editor's prompt never draws or deletes", async ({ page }) => {
  await page.goto("/studio?new=sprite");
  await page.getByRole("button", { name: "Create sprite" }).click();
  await button(page, "Draft from a prompt").click({ timeout: 30_000 });
  const box = page.getByLabel("Sprite prompt");
  if (!(await box.isVisible())) test.skip(true, "needs an AI key");
  await box.fill("");
  await box.pressSequentially("eager");
  await box.press("Backspace");
  await expect(box).toHaveValue("eage");
  await expect(button(page, "Pencil")).toHaveAttribute("aria-pressed", "true");
  await expect(layers(page)).toHaveCount(1);
});

test("Fit brings the whole document back into view", async ({ page }) => {
  await editor(page);
  await expect(button(page, "Fit")).toBeEnabled();
  const zoom = page.getByText(/^\d+%$/).first();
  const fitted = await zoom.innerText();
  await button(page, "Zoom in").click();
  await button(page, "Zoom in").click();
  await expect(zoom).not.toHaveText(fitted);
  await button(page, "Fit").click();
  await expect(zoom).toHaveText(fitted);
});
