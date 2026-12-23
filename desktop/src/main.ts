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
import { ClaudeSetup, findClaude } from "./claude-setup";
import { KeyStore } from "./keys";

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
  const settings: MenuItemConstructorOptions = { label: "Settings…", accelerator: "CmdOrCtrl+,", click: () => go("/settings") };
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ label: "Atelier", submenu: [{ role: "about" }, { type: "separator" }, settings, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] } as MenuItemConstructorOptions] : []),
    { label: "File", submenu: [
      { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => go("/home") },
      { label: "Sprite Studio", click: () => go("/studio") },
      { type: "separator" },
      ...(mac ? [{ role: "close" } as MenuItemConstructorOptions] : [settings, { role: "quit" } as MenuItemConstructorOptions]),
    ] },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Learning Center", click: () => go("/help") }, { label: "Keyboard Shortcuts", click: () => go("/help/shortcuts") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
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

function wireSetup(): void {
  const trusted = (event: { senderFrame: { url: string } | null }) => isOurs(event.senderFrame?.url ?? "");
  ipcMain.handle("setup:available", (event) => trusted(event) && findClaude() !== null);
  ipcMain.handle("setup:start", async (event, name: unknown, game: unknown, art: unknown) => {
    const dir = folders.get(String(name));
    if (!trusted(event) || !dir) return { ok: false, message: "Choose the game's folder again." };
    return setup.start(dir, String(game).slice(0, 80), String(art), (line) => { if (!event.sender.isDestroyed()) event.sender.send("setup:progress", line); });
  });
  ipcMain.on("setup:stop", (event) => { if (trusted(event)) setup.stop(); });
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
  app.on("will-quit", () => { setup.stop(); web?.kill(); agent?.kill(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  void app.whenReady().then(async () => {
    wireKeys();
    wireSetup();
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
