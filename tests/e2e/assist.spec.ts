/** The Game Guide, the Plan page and Ask Atelier. AI answers come from here, with a made-up key. */
import { expect, test, type Page } from "@playwright/test";
import { fakeDesktop } from "./fake-desktop";

test.describe.configure({ mode: "parallel", timeout: 120_000 });

type Asked = { kind: string; context: string; request: string };
type Drawn = { prompt: string; guide: string; frames: number; width: number };

async function create(page: Page, name = "Cave Run"): Promise<string> {
  await page.goto("/studio");
  await page.getByLabel("New project name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(name);
  return new URL(page.url()).pathname;
}

async function fakeAi(page: Page, answer: (asked: Asked) => unknown) {
  const asked: Asked[] = [];
  const drawn: Drawn[] = [];
  await page.route("**/api/ask", (route) => {
    const body = route.request().postDataJSON() as Asked;
    asked.push(body);
    return route.fulfill({ json: { answer: answer(body), inputTokens: 1000, outputTokens: 100 } });
  });
  await page.route("**/api/sprite-draft", (route) => {
    const body = route.request().postDataJSON() as Drawn & { height: number };
    drawn.push(body);
    const rows = Array.from({ length: body.height }, () => "0".repeat(body.width));
    return route.fulfill({ json: { grid: { palette: ["#ff00ff"], rows }, frames: Array.from({ length: body.frames }, () => rows), inputTokens: 1000, outputTokens: 1000 } });
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("atelier-ai")) localStorage.setItem("atelier-ai", JSON.stringify({ anthropicKey: "sk-ant-fake", openaiKey: "", model: "haiku", monthlyCap: 10 }));
  });
  return { asked, drawn };
}

const ask = (page: Page) => page.getByRole("dialog", { name: "Ask Atelier" });
async function say(page: Page, words: string) {
  if (!(await ask(page).isVisible())) await page.getByRole("button", { name: "Ask Atelier", exact: true }).click();
  await ask(page).getByRole("textbox").fill(words);
  await page.keyboard.press("Enter");
}

test("the plan: another AI's list is checked, drawn with the Game Guide, and waits on Review", async ({ page }) => {
  const { drawn } = await fakeAi(page, () => ({}));
  const project = await create(page);
  const guide = page.getByRole("region", { name: "Game Guide" });
  await guide.getByRole("button", { name: "Edit Art style" }).click();
  await guide.getByLabel("Art style", { exact: true }).fill("Thick outline, no gradients.");
  await guide.getByRole("button", { name: "Save", exact: true }).click();

  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("button", { name: /^From your game/ })).toBeDisabled();
  await page.getByRole("button", { name: "What is Game notes?" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("design document");
  await page.getByRole("button", { name: /^From another AI/ }).click();
  await page.getByLabel("Paste the answer").fill('Sure!\n```json\n{"sprites":[{"name":"Bat Fly","category":"Character","width":16,"height":16,"frames":3,"prompt":"a purple bat"},{"name":"gem","category":"Item","width":8,"height":8,"frames":1,"prompt":""},{"name":"boss","category":"Character","width":200,"height":200,"frames":1}]}\n```');
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect(page.getByLabel("Name of sprite 1")).toHaveValue("bat_fly");
  await expect(page.getByText("1 can't be drawn by AI")).toBeVisible();

  // Two with one name can't both be made.
  await page.getByLabel("Name of sprite 2").fill("bat_fly");
  await page.getByLabel("Name of sprite 2").blur();
  await expect(page.getByText("Two sprites have this name.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Draw \d+ with AI/ })).toBeDisabled();
  await page.getByLabel("Name of sprite 2").fill("gem");
  await page.getByLabel("Name of sprite 2").blur();
  await page.getByRole("button", { name: "Take boss off the list" }).click();

  // The list is still here after a look at another page.
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.getByLabel("Name of sprite 1")).toHaveValue("bat_fly");
  expect(drawn).toHaveLength(0);
  await page.getByRole("button", { name: "Draw 2 with AI" }).click();
  await expect(page.getByText("2 of 2 drawn.")).toBeVisible();
  expect(drawn.map((d) => d.frames).sort()).toEqual([1, 3]);
  expect(drawn.every((d) => d.guide.includes("Thick outline"))).toBe(true);
  expect(drawn.find((d) => d.frames === 3)!.prompt).toContain("a purple bat");
  await page.getByRole("link", { name: "See them on Review" }).click();
  await expect(page.getByText("2 waiting")).toBeVisible();
  await page.goto(`${project}/library`);
  await expect(page.locator("main article")).toHaveCount(2);
});

test("the plan: AI makes a list from a description and from notes, and a set goes in without drawing", async ({ page }) => {
  const { asked } = await fakeAi(page, (a) => ({ sprites: a.context.includes("dragon") ? [{ name: "dragon", category: "Character", width: 32, height: 32, frames: 4 }] : [{ name: "torch", category: "Item", width: 8, height: 16, frames: 2, prompt: "flickers" }] }));
  const project = await create(page);
  await page.goto(`${project}/plan`);
  await page.getByRole("button", { name: /^Describe it/ }).click();
  await page.getByLabel("What do you need?").fill("a torch");
  await page.getByRole("button", { name: /^Make the list/ }).click();
  await expect(page.getByLabel("Name of sprite 1")).toHaveValue("torch");
  await expect(page.getByLabel("Frames of torch")).toHaveValue("2");
  await page.getByRole("button", { name: /^Game notes/ }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload your notes" }).click();
  await (await chooser).setFiles({ name: "design.md", mimeType: "text/markdown", buffer: Buffer.from("# Design\nThere is a dragon.") });
  await expect(page.getByLabel("Name of sprite 1")).toHaveValue("dragon");
  expect(asked.map((a) => a.kind)).toEqual(["plan", "plan"]);
  await page.getByRole("button", { name: /^Idle defense/ }).click();
  await page.getByRole("button", { name: "Add 4 to the Library only" }).click();
  await expect(page.getByText("Added 4 to the Library.")).toBeVisible();
  // Picked again, they're known to be there already.
  await page.getByRole("button", { name: /^Idle defense/ }).click();
  await expect(page.getByText("In the Library already")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Add 0 to the Library only" })).toBeDisabled();
});

test("the Game Guide: AI only suggests, a lock keeps it out, and it can be copied or shared", async ({ page }) => {
  let style = "Soft pastel shapes.";
  const { asked } = await fakeAi(page, () => ({ style, rules: "No text in sprites." }));
  await create(page, "Second Game");
  const first = await create(page, "First Game");
  const guide = page.getByRole("region", { name: "Game Guide" });
  await guide.getByRole("button", { name: /^Write it with AI/ }).click();
  await expect(guide.getByText("2 suggestions")).toBeVisible();
  await expect(guide.getByRole("button", { name: "Use in another project" })).toHaveCount(0);
  await guide.getByRole("button", { name: "Dismiss Do and don't" }).click();
  await guide.getByRole("button", { name: "Approve Art style" }).click();
  await expect(guide.getByRole("region", { name: "Suggestions" })).toHaveCount(0);
  await guide.getByRole("button", { name: "Lock Art style" }).click();
  style = "Something else entirely.";
  await guide.getByRole("button", { name: /^Suggest improvements/ }).click();
  await expect(guide.getByText("1 suggestion", { exact: true })).toBeVisible();
  expect(asked).toHaveLength(2);
  expect(asked[1].request).toContain("Soft pastel shapes.");

  const use = guide.getByRole("region", { name: "Use this guide in another project" });
  await guide.getByRole("button", { name: "Use in another project" }).click();
  await use.getByLabel("Project").selectOption({ label: "Second Game" });
  await use.getByRole("button", { name: /^Share/ }).click();
  await expect(guide.getByText("Shared with Second Game")).toBeVisible();
  await page.getByRole("combobox").first().selectOption({ label: "Second Game" });
  await expect(page.getByLabel("Project name")).toHaveValue("Second Game");
  await guide.getByRole("button", { name: "Edit Game", exact: true }).click();
  await guide.getByLabel("Game", { exact: true }).fill("A cozy farm.");
  await guide.getByRole("button", { name: "Save", exact: true }).click();
  await page.goto(first);
  await expect(guide.getByText("A cozy farm.")).toBeVisible();
  await guide.getByRole("button", { name: "Use in another project" }).click();
  await use.getByRole("button", { name: "Stop sharing here" }).click();
  await expect(guide.getByText("Shared with")).toHaveCount(0);
  await expect(guide.getByText("A cozy farm.")).toBeVisible();

  // From another AI, as a file.
  await guide.getByRole("button", { name: "Bring one in" }).click();
  const chooser = page.waitForEvent("filechooser");
  await guide.getByRole("button", { name: "Upload a .md file" }).click();
  await (await chooser).setFiles({ name: "GAME_GUIDE.md", mimeType: "text/markdown", buffer: Buffer.from("# Guide\n\n## Animation\n\nFour frames, 120 ms each.\n") });
  await guide.getByRole("button", { name: "Approve Animation" }).click();
  await expect(guide.getByText("Four frames, 120 ms each.")).toBeVisible();
});

test("Ask Atelier: free requests need no key, and the rest asks for one", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/") && !r.url().includes("/api/update")) calls.push(r.url()); });
  const project = await create(page);
  await page.goto(`${project}/plan`);
  await page.getByRole("button", { name: /^Platformer/ }).click();
  await page.getByRole("button", { name: "Add 8 to the Library only" }).click();
  await say(page, "show my unfinished sprites");
  await page.waitForURL("**/library?status=unfinished");
  await expect(page.getByRole("button", { name: "Unfinished 8" })).toBeVisible();
  // On the page already: it filters without loading it again.
  await say(page, "show my ready sprites");
  await expect(page.locator("main article")).toHaveCount(0);
  await expect(ask(page).getByText("No sprites match that right now.")).toBeVisible();
  await say(page, "open the plan");
  await page.waitForURL("**/plan");
  expect(calls).toEqual([]);
  await say(page, "make everything look like candy");
  await expect(ask(page).getByRole("button", { name: "Add an AI key" })).toBeVisible();
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(ask(page)).toHaveCount(0);
});

test("Ask Atelier: works the app, and waits for a yes before drawing, replacing or deleting", async ({ page }) => {
  const script: Record<string, unknown> = {
    "add a bat": { say: "Adding a bat.", do: [{ action: "add_sprites", args: { sprites: [{ name: "bat", category: "Character", width: 16, height: 16, frames: 1 }] } }, { action: "label", args: { names: ["bat"], label: "cave" } }, { action: "draw", args: { names: ["bat"], change: "purple" } }] },
    "keep it": { say: "", do: [{ action: "keep", args: { names: ["all"] } }] },
    "it should always be spooky": { say: "Good rule.", do: [{ action: "suggest_guide", args: { section: "rules", text: "Everything is spooky.", mode: "add" } }] },
    "wipe the disk": { say: "I can't do that.", do: [{ action: "format_disk", args: {} }] },
    "draw a ghost": { say: "", do: [{ action: "draw", args: { names: ["ghost"] } }] },
    "delete this project": { say: "", do: [{ action: "remove_project", args: {} }] },
  };
  const { asked, drawn } = await fakeAi(page, (a) => script[a.request]);
  const project = await create(page);
  await say(page, "add a bat");
  const question = ask(page).getByRole("alertdialog");
  await expect(question).toContainText("Draw 1 sprite with AI?");
  await expect(question).toContainText("$");
  expect(drawn).toHaveLength(0);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(ask(page).getByText("OK, I didn't do that.")).toBeVisible();
  expect(drawn).toHaveLength(0);
  await say(page, "add a bat");
  await expect(ask(page).getByText("Those are already in the Library.")).toBeVisible();
  await page.goto(`${project}/library`);
  await expect(page.locator("main article")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Remove label cave", exact: false })).toHaveCount(1);

  script["add a bat"] = { say: "", do: [{ action: "draw", args: { names: ["bat"], change: "purple" } }] };
  await say(page, "add a bat");
  await question.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(ask(page).getByText("1 drawn. It's waiting on Review.")).toBeVisible();
  expect(drawn).toHaveLength(1);
  expect(drawn[0].prompt).toContain("purple");
  await say(page, "keep it");
  await question.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(ask(page).getByText("Kept 1 drawing.")).toBeVisible();
  expect(asked.at(-1)!.context).toContain("Waiting on Review: bat");

  await say(page, "it should always be spooky");
  await expect(ask(page).getByText("Approve it on Overview.", { exact: false })).toBeVisible();
  await say(page, "draw a ghost");
  await expect(ask(page).getByText("There's no sprite called ghost here.")).toBeVisible();
  // Something it was never given isn't done, whatever the model says.
  await say(page, "wipe the disk");
  await expect(ask(page).getByText("I can't do that.")).toBeVisible();
  await say(page, "delete this project");
  await expect(question).toContainText("Remove Cave Run from Atelier?");
  await question.getByRole("button", { name: "Remove project" }).click();
  await page.waitForURL("**/studio");
  await expect(page.getByRole("button", { name: "More for Cave Run" })).toHaveCount(0);
});

test("Ask Atelier: draws in the open sprite, and typing never sets off the editor's shortcuts", async ({ page }) => {
  await fakeAi(page, (a) => (a.request === "slower" ? { say: "", do: [{ action: "frame_time", args: { ms: 250 } }, { action: "delete_frame", args: { frame: 2 } }] } : {}));
  const project = await create(page);
  await page.goto(`${project}/plan`);
  await page.getByRole("button", { name: /^Platformer/ }).click();
  await page.getByRole("button", { name: "Add 8 to the Library only" }).click();
  await page.goto(`${project}/library`);
  await page.getByLabel("Draw coin", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Pencil", exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const frames = page.getByRole("region", { name: "Timeline" }).locator("button[aria-label^='Frame '] canvas");
  await expect(frames).toHaveCount(1);
  const before = await frames.count();
  await say(page, "add a frame");
  await expect(frames).toHaveCount(before + 1);
  await say(page, "undo");
  await expect(frames).toHaveCount(before);
  await say(page, "add a frame");
  await expect(frames).toHaveCount(before + 1);
  const pencil = page.getByRole("button", { name: "Pencil", exact: true });
  await expect(pencil).toHaveAttribute("aria-pressed", "true");
  await ask(page).getByRole("textbox").pressSequentially("eraser bucket");
  await expect(pencil).toHaveAttribute("aria-pressed", "true");
  await say(page, "slower");
  await expect(ask(page).getByRole("alertdialog")).toContainText("Delete frame 2?");
  await ask(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(frames).toHaveCount(before);
});

test("the Mac app's page: a game from GitHub, live preview, and the game's own notes", async ({ page }) => {
  await fakeDesktop(page);
  await page.goto("/studio");
  await page.getByLabel("New project name").fill("Brick Pop");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: /^From GitHub/ }).click();
  await page.getByLabel("Search your GitHub projects").fill("brick");
  await expect(page.getByRole("list", { name: "Your GitHub projects" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: /^you\/brick-pop/ }).click();
  await page.getByRole("button", { name: "Choose where to put it" }).click();
  await expect(page.getByText("7 sprites from Brick Pop")).toBeVisible();
  await expect(page.getByText("2 new changes on GitHub.")).toBeVisible();
  const project = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page.getByText(/these notes from your game: README\.md/)).toBeVisible();
  await page.getByRole("button", { name: "Set it up", exact: true }).click();
  await expect(page.getByText("App is running on iPhone 17.")).toBeVisible();
  await page.goto("/help/live-preview");
  await expect(page.getByRole("region", { name: "Set up live preview" }).getByRole("button", { name: "Set it up" })).toBeVisible();
  // Opened again later, the game is still linked and saving still works.
  await page.goto(`${project}/plan`);
  await page.getByRole("button", { name: /^From your game/ }).click();
  await expect(page.getByText("In the Library already")).toHaveCount(7);
});
