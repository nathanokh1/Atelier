import { expect, test } from "@playwright/test";
import { fakeDesktop } from "./fake-desktop";

test("Settings goes back to the page it was opened from", async ({ page }) => {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/);
  const project = page.url();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const back = page.getByRole("link", { name: "Back to Brick Pop" });
  await expect(back).toBeVisible();
  await page.getByRole("button", { name: "Connections", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText("HomeSettingsConnections");
  await page.reload();
  await back.click();
  await expect(page).toHaveURL(project);
});

test("Settings opened by its address goes back to Home", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Back to Home" }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test("Connections shows GitHub, linked games and AI providers", async ({ page }) => {
  await fakeDesktop(page);
  await page.addInitScript(() => localStorage.setItem("atelier-projects-v2", JSON.stringify([
    { id: "p1", name: "Brick Pop", palette: [], slots: [], game: { format: "swift", folderLabel: "Art/Atelier", paletteChoice: "game", exportOnSave: false, connected: true, repo: "you/brick-pop", github: true, lastExport: null } },
  ])));
  await page.goto("/settings?section=connections");
  await expect(page.getByRole("region", { name: "GitHub" })).toContainText("Signed in as you");
  const row = page.getByRole("region", { name: "Game folders" }).getByRole("row", { name: /Brick Pop/ });
  await expect(row).toContainText("brick-pop");
  await expect(row.getByRole("link", { name: "you/brick-pop" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible();
  await page.screenshot({ path: "/tmp/connections.png", fullPage: true });
  await page.getByRole("button", { name: "Manage AI keys" }).click();
  await expect(page.getByRole("heading", { name: "Anthropic (Claude)" })).toBeVisible();
});
