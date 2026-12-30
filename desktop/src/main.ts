/**
 * Atelier as a desktop app (NOK-170). It runs the same Next.js build as the
 * website on this computer and shows it in a window, and starts the agent
 * server so Claude Code can draw without a terminal.
 *
 * The port is fixed on purpose: projects are stored per address, so a
 * different port would open an empty Atelier.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, screen, session, shell, utilityProcess, type IpcMainEvent, type MenuItemConstructorOptions, type UtilityProcess } from "electron";
import type { EditCommand, MenuCommand } from "../../core/desktop";
import { ClaudeSetup, findClaude } from "./claude-setup";
import { Games, gameFiles, type Game } from "./games";
import { GitHub, validRepo } from "./github";
import { KeyStore } from "./keys";
import { LivePreview } from "./preview";
import { Updater } from "./update";

const PORT = Number(process.env.ATELIER_PORT ?? 4320);
/** Not 4319: a browser copy on the same agent server would mix its projects into the app's. */
const AGENT_PORT = Number(process.env.ATELIER_AGENT_PORT ?? 4321);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const RESOURCES = app.isPackaged ? process.resourcesPath : __dirname;

// Tests use their own folder and a pretend keychain.
if (process.env.ATELIER_DATA_DIR) {
  app.setPath("userData", process.env.ATELIER_DATA_DIR);
  app.commandLine.appendSwitch("use-mock-keychain");
}
const data = (name: string) => path.join(app.getPath("userData"), name);

let web: UtilityProcess | undefined;
let agent: UtilityProcess | undefined;
let quitting = false;

const isOurs = (url: string) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

function portBusy(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}

function fail(message: string, detail: string): void {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox(message, detail);
  app.quit();
}

async function startWeb(): Promise<void> {
  // Never show whatever else is on the port: that page would be given the saved keys.
  if (await portBusy(PORT)) throw new Error(`Another program is using port ${PORT}. Quit it, then open Atelier again.`);
  const cwd = path.join(RESOURCES, "web");
  web = utilityProcess.fork(path.join(cwd, "server.js"), [], {
    cwd,
    serviceName: "Atelier Web",
    env: { ...process.env, NODE_ENV: "production", PORT: String(PORT), ATELIER_AGENT_PORT: String(AGENT_PORT), HOSTNAME: "127.0.0.1" },
  });
  let exited = false;
  web.once("exit", () => {
    exited = true;
    fail("Atelier stopped", "Its built-in server closed. Your saved work is safe. Open Atelier again.");
  });
  for (let i = 0; i < 150 && !exited; i++) {
    try {
      if ((await fetch(`${ORIGIN}/icon.svg`)).ok) return;
    } catch {
      /* still starting */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Its built-in server did not start.");
}

/** Started again if it ever stops. */
function startAgent(): void {
  if (quitting) return;
  agent = utilityProcess.fork(path.join(RESOURCES, "agent.cjs"), [], {
    serviceName: "Atelier Agents",
    env: { ...process.env, ATELIER_AGENT_HOME: data("agent"), ATELIER_AGENT_PORT: String(AGENT_PORT) },
  });
  agent.once("exit", () => setTimeout(startAgent, 10_000));
}

interface Bounds { x?: number; y?: number; width: number; height: number; maximized?: boolean; fullscreen?: boolean }

function savedBounds(): Bounds {
  const fallback = { width: 1440, height: 920 };
  try {
    const b = JSON.parse(readFileSync(data("window.json"), "utf8")) as Bounds;
    const area = screen.getDisplayMatching({ x: b.x ?? 0, y: b.y ?? 0, width: b.width, height: b.height }).workArea;
    const onScreen = b.x !== undefined && b.y !== undefined && b.x < area.x + area.width - 80 && b.x + b.width > area.x + 80 && b.y >= area.y && b.y < area.y + area.height - 80;
    return onScreen ? b : { ...fallback, maximized: b.maximized, fullscreen: b.fullscreen };
  } catch {
    return fallback;
  }
}

const webPreferences = { preload: path.join(__dirname, "preload.cjs"), additionalArguments: [`--atelier-agent-port=${AGENT_PORT}`], contextIsolation: true, nodeIntegration: false, sandbox: true };

function openMain(): BrowserWindow {
  const { maximized, fullscreen, ...bounds } = savedBounds();
  const win = new BrowserWindow({ ...bounds, minWidth: 900, minHeight: 600, backgroundColor: "#101216", title: "Atelier", show: false, webPreferences });
  if (maximized) win.maximize();
  if (fullscreen) win.setFullScreen(true);
  // Pages set a title written for browser tabs.
  win.on("page-title-updated", (event) => event.preventDefault());
  win.once("ready-to-show", () => win.show());
  win.on("close", () => writeFileSync(data("window.json"), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() })));
  void win.loadURL(`${ORIGIN}/home`);
  return win;
}

// Every window, including help windows: our pages stay in the app, the web opens in the browser.
app.on("web-contents-created", (_event, contents) => {
  const outside = (url: string) => { if (/^https?:/.test(url)) void shell.openExternal(url); };
  contents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 1000, height: 860, backgroundColor: "#101216", webPreferences } };
    outside(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event) => {
    if (isOurs(event.url)) return;
    event.preventDefault();
    outside(event.url);
  });
});

function go(to: string): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? openMain();
  void win.loadURL(ORIGIN + to);
}

function buildMenu(): void {
  const mac = process.platform === "darwin";
  // The page does the work, since only it knows whether that's text or art. It also has the keys:
  // the menu only gets a key the page didn't use, and off a Mac it just shows them.
  const item = (command: MenuCommand, label: string, accelerator?: string): MenuItemConstructorOptions => ({
    id: command,
    label,
    accelerator,
    registerAccelerator: mac,
    click: () => BrowserWindow.getFocusedWindow()?.webContents.send("menu:run", command),
  });
  const settings: MenuItemConstructorOptions = { label: "Settings…", accelerator: "CmdOrCtrl+,", click: () => go("/settings") };
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ label: "Atelier", submenu: [{ role: "about" }, { type: "separator" }, settings, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] } as MenuItemConstructorOptions] : []),
    { label: "File", submenu: [
      { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => go("/home") },
      { label: "Sprite Studio", click: () => go("/studio") },
      { type: "separator" },
      { ...item("new", "New Photo…", "CmdOrCtrl+N"), registerAccelerator: true },
      { label: "New Sprite…", accelerator: "CmdOrCtrl+Shift+N", click: () => go("/studio?new=sprite") },
      { type: "separator" },
      item("open", "Open Project…"),
      item("import", "Import Image…"),
      item("save", "Save Project", "CmdOrCtrl+S"),
      item("export", "Export…", "CmdOrCtrl+E"),
      { type: "separator" },
      ...(mac ? [{ role: "close" } as MenuItemConstructorOptions] : [settings, { role: "quit" } as MenuItemConstructorOptions]),
    ] },
    { label: "Edit", submenu: [
      item("undo", "Undo", "CmdOrCtrl+Z"),
      item("redo", "Redo", mac ? "Cmd+Shift+Z" : "Ctrl+Y"),
      { type: "separator" },
      item("cut", "Cut", "CmdOrCtrl+X"),
      item("copy", "Copy", "CmdOrCtrl+C"),
      item("paste", "Paste", "CmdOrCtrl+V"),
      { type: "separator" },
      item("selectAll", "Select All", "CmdOrCtrl+A"),
      item("deselect", "Deselect", "CmdOrCtrl+D"),
    ] },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Learning Center", click: () => go("/help") }, { label: "Keyboard Shortcuts", click: () => go("/help/shortcuts") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  showMenuFor({ editing: false, photo: false });
}

/** Items that need an editor open are gray everywhere else. */
function showMenuFor(page: { editing: boolean; photo: boolean }): void {
  const menu = Menu.getApplicationMenu();
  for (const id of ["open", "save", "export", "deselect"]) menu!.getMenuItemById(id)!.enabled = page.editing;
  menu!.getMenuItemById("import")!.enabled = page.photo;
}

function wireMenu(): void {
  const pages = new Map<number, { editing: boolean; photo: boolean }>();
  ipcMain.on("menu:state", (event, page: { editing?: unknown; photo?: unknown }) => {
    if (!isOurs(event.senderFrame?.url ?? "")) return;
    const id = event.sender.id;
    if (!pages.has(id)) event.sender.once("destroyed", () => pages.delete(id));
    pages.set(id, { editing: page?.editing === true, photo: page?.photo === true });
    if (event.sender.isFocused() || BrowserWindow.getAllWindows().length === 1) showMenuFor(pages.get(id)!);
  });
  app.on("browser-window-focus", (_event, win) => showMenuFor(pages.get(win.webContents.id) ?? { editing: false, photo: false }));
  const native = new Set<EditCommand>(["undo", "redo", "cut", "copy", "paste", "selectAll"]);
  ipcMain.on("menu:native", (event, command: EditCommand) => {
    if (isOurs(event.senderFrame?.url ?? "") && native.has(command)) event.sender[command]();
  });
}

function wireKeys(): void {
  const store = new KeyStore(data("ai-keys.bin"), safeStorage);
  const trusted = (event: IpcMainEvent) => isOurs(event.senderFrame?.url ?? "");
  ipcMain.on("keys:load", (event) => {
    event.returnValue = trusted(event) ? store.load() : { anthropicKey: "", openaiKey: "" };
  });
  ipcMain.on("keys:save", (event, keys: { anthropicKey?: unknown; openaiKey?: unknown }) => {
    if (trusted(event)) store.save({ anthropicKey: String(keys?.anthropicKey ?? ""), openaiKey: String(keys?.openaiKey ?? "") });
    event.returnValue = null;
  });
}

/** Folders the user gave the page, by name. Pages never see or send a path. */
const folders = new Map<string, string>();

const setup = new ClaudeSetup(async (dir, branch) => {
  const { response } = await dialog.showMessageBox({
    type: "question",
    buttons: ["Set It Up", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    message: `Let Claude Code set up "${path.basename(dir)}"?`,
    detail: `Folder: ${dir}\n\nClaude will change this game's code so it can use art from Atelier, and will build and test the game. The changes go on a new branch called "${branch}", so your current one stays as it is.\n\nThis uses your Claude plan and can take several minutes.`,
  });
  return response === 0;
});

const trusted = (event: { senderFrame: { url: string } | null }) => isOurs(event.senderFrame?.url ?? "");
type Caller = { sender: Electron.WebContents };
const tell = (event: Caller, channel: string) => (line: string) => { if (!event.sender.isDestroyed()) event.sender.send(channel, line); };

const github = new GitHub();
const preview = new LivePreview(data("preview"), async (game, name) => {
  const { response } = await dialog.showMessageBox({
    type: "question",
    buttons: ["Run It", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    message: `Build "${name}" and run it in the Simulator?`,
    detail: `Folder: ${game.root}\n\nAtelier will use Xcode to build this game, install it in the iPhone Simulator and start it with live preview on. Building runs the game's own build steps.\n\nNothing in the game's folder is changed by Atelier, and no password is needed. The first time takes a few minutes.`,
  });
  return response === 0;
});

function wireGames(): void {
  const games = new Games(data("games.json"));
  /** Answers only our own pages, and only about a game the user gave us. */
  const on = <T>(channel: string, job: (event: Caller, game: Game, id: string, ...args: unknown[]) => T | Promise<T>, otherwise?: T) =>
    ipcMain.handle(channel, async (event, id: unknown, ...args: unknown[]) => {
      const game = trusted(event) ? games.get(String(id)) : null;
      if (!game) {
        if (otherwise !== undefined) return otherwise;
        throw new Error("Atelier doesn't know where this game is. Choose its folder again.");
      }
      // Claude's setup finds a folder by its name.
      folders.set(path.basename(game.root), game.root);
      return job(event, game, String(id), ...args);
    });
  const lost = { ok: false, message: "Atelier doesn't know where this game is. Choose its folder again." };

  on("games:known", (_e, game) => path.basename(game.root), null as string | null);
  ipcMain.handle("games:remember", async (event, id: unknown, name: unknown, art: unknown) => {
    const dir = folders.get(String(name));
    if (!trusted(event) || !dir) return false;
    await games.remember(String(id), dir, String(art ?? ""));
    return true;
  });
  on("games:list", (_e, g, _id, at) => gameFiles.list(g.root, String(at)));
  on("games:kind", (_e, g, _id, at) => gameFiles.kind(g.root, String(at)));
  on("games:read", (_e, g, _id, at) => gameFiles.read(g.root, String(at)));
  on("games:write", (_e, g, _id, at, text) => gameFiles.write(g.root, String(at), text instanceof Uint8Array ? text : String(text)));
  on("games:mkdir", (_e, g, _id, at) => gameFiles.mkdir(g.root, String(at)));
  on("games:remove", (_e, g, _id, at) => gameFiles.remove(g.root, String(at)));

  on("setup:guide", async (e, g) => {
    const { response } = await dialog.showMessageBox({
      type: "question",
      buttons: ["Let Claude Read It", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: `Let Claude Code read "${path.basename(g.root)}"?`,
      detail: `Folder: ${g.root}\n\nClaude reads the game and writes a first Game Guide for you to approve. It can't change any files. It uses your Claude plan.`,
    });
    return response === 0 ? setup.guide(g.root, tell(e, "setup:progress")) : { ok: false, cancelled: true, message: "" };
  }, lost);

  ipcMain.handle("github:status", (event) => (trusted(event) ? github.status() : { installed: false, signedIn: false }));
  ipcMain.handle("github:signIn", (event) => (trusted(event) ? github.signIn(tell(event, "github:code")) : lost));
  ipcMain.on("github:stop", (event) => { if (trusted(event)) github.stop(); });
  ipcMain.handle("github:repos", (event) => (trusted(event) ? github.repos() : { repos: [] }));
  ipcMain.handle("github:download", async (event, id: unknown, repo: unknown) => {
    if (!trusted(event) || !validRepo(String(repo))) return { ok: false, message: "That isn't a GitHub project." };
    const name = String(repo).split("/")[1];
    const { canceled, filePaths } = await dialog.showOpenDialog({
      message: `Choose where to keep ${name}. It gets a folder of its own there.`,
      buttonLabel: "Put It Here",
      defaultPath: GitHub.home(),
      properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths[0]) return { ok: false, cancelled: true, message: "" };
    const { root, ...result } = await github.download(String(repo), filePaths[0], tell(event, "github:progress"));
    if (!result.ok || !root) return result;
    games.set(String(id), { root });
    return { ...result, folder: path.basename(root) };
  });
  on("github:check", (_e, g) => github.check(g.root), { ...lost, repo: "", branch: "", behind: 0, ahead: 0, unsaved: 0 });
  on("github:getLatest", (_e, g) => github.getLatest(g.root), lost);
  on("github:send", (_e, g) => github.send(g, async (files, branch, repo) => {
    const { response } = await dialog.showMessageBox({
      type: "question",
      buttons: ["Send", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: `Send ${files} art ${files === 1 ? "file" : "files"} to GitHub?`,
      detail: `They go to ${repo}, on a separate branch called "${branch}". The game itself doesn't change until you look them over and merge that branch.`,
    });
    return response === 0;
  }), lost);

  ipcMain.handle("preview:available", (event) => (trusted(event) ? preview.available() : { ok: false, reason: "" }));
  on("preview:start", (e, g, id) => preview.start(id, g, tell(e, "preview:progress")), lost);
  ipcMain.on("preview:stop", (event) => { if (trusted(event)) preview.stop(); });
}

function wireSetup(): void {
  ipcMain.handle("setup:available", (event) => trusted(event) && findClaude() !== null);
  ipcMain.handle("setup:start", async (event, name: unknown, game: unknown, art: unknown) => {
    const dir = folders.get(String(name));
    if (!trusted(event) || !dir) return { ok: false, message: "Choose the game's folder again." };
    return setup.start(dir, String(game).slice(0, 80), String(art), tell(event, "setup:progress"));
  });
  ipcMain.on("setup:stop", (event) => { if (trusted(event)) setup.stop(); });
}

function wireUpdate(): void {
  const updater = new Updater(data("updates"), app.isPackaged && process.platform === "darwin");
  ipcMain.handle("update:check", (event, now: unknown) => (trusted(event) ? updater.check(now === true) : { available: false }));
  ipcMain.handle("update:install", (event) => (trusted(event) ? updater.install() : { ok: false, message: "" }));
}

function wirePermissions(): void {
  const allowed = new Set(["fileSystem", "clipboard-read", "clipboard-sanitized-write", "fullscreen", "persistent-storage"]);
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) => done(allowed.has(permission) && isOurs(contents.getURL())));
  // Whole-computer folders such as the home folder can't be linked. Without this, choosing one does nothing at all.
  session.defaultSession.on("file-system-access-restricted", (_event, details, done) => {
    done("deny");
    void dialog.showMessageBox({ type: "info", message: `Atelier can't use "${path.basename(details.path)}"`, detail: "That's a system folder or holds too much of your computer. Choose your game's own folder instead." });
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) => {
    const ok = allowed.has(permission) && isOurs(origin);
    const seen = details as { filePath?: string; isDirectory?: boolean };
    if (ok && permission === "fileSystem" && seen.isDirectory && seen.filePath) folders.set(path.basename(seen.filePath), seen.filePath);
    return ok;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on("before-quit", () => { quitting = true; });
  app.on("will-quit", () => { setup.stop(); github.stop(); preview.stop(); web?.kill(); agent?.kill(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  void app.whenReady().then(async () => {
    wireKeys();
    wireSetup();
    wireGames();
    wireUpdate();
    wireMenu();
    wirePermissions();
    buildMenu();
    try {
      await startWeb();
    } catch (error) {
      fail("Atelier could not start", (error as Error).message);
      return;
    }
    startAgent();
    openMain();
    app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) openMain(); });
  });
}
