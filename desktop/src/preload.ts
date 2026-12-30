import { contextBridge, ipcRenderer } from "electron";
import type { DesktopBridge, MenuCommand } from "../../core/desktop";

const listen = (channel: string) => (listener: (line: string) => void) => {
  const on = (_event: unknown, line: string) => listener(line);
  ipcRenderer.on(channel, on);
  return () => { ipcRenderer.off(channel, on); };
};

const bridge: DesktopBridge = {
  platform: process.platform,
  agentUrl: `http://127.0.0.1:${process.argv.find((a) => a.startsWith("--atelier-agent-port="))?.split("=")[1] ?? "4321"}`,
  menu: {
    on: (listener) => listen("menu:run")((command) => listener(command as MenuCommand)),
    native: (command) => ipcRenderer.send("menu:native", command),
    state: (page) => ipcRenderer.send("menu:state", page),
  },
  keys: {
    // Read each time, so a second window sees a key saved in the first.
    load: () => ipcRenderer.sendSync("keys:load"),
    save: ({ anthropicKey, openaiKey }) => ipcRenderer.sendSync("keys:save", { anthropicKey, openaiKey }),
  },
  setup: {
    available: () => ipcRenderer.invoke("setup:available"),
    start: (folderName, game, artFolder) => ipcRenderer.invoke("setup:start", folderName, game, artFolder),
    stop: () => ipcRenderer.send("setup:stop"),
    onProgress: listen("setup:progress"),
    writeGuide: (id) => ipcRenderer.invoke("setup:guide", id),
  },
  games: {
    known: (id) => ipcRenderer.invoke("games:known", id),
    remember: (id, folder, art) => ipcRenderer.invoke("games:remember", id, folder, art),
    list: (id, at) => ipcRenderer.invoke("games:list", id, at),
    kind: (id, at) => ipcRenderer.invoke("games:kind", id, at),
    read: (id, at) => ipcRenderer.invoke("games:read", id, at),
    write: (id, at, data) => ipcRenderer.invoke("games:write", id, at, data),
    mkdir: (id, at) => ipcRenderer.invoke("games:mkdir", id, at),
    remove: (id, at) => ipcRenderer.invoke("games:remove", id, at),
  },
  update: {
    check: (now) => ipcRenderer.invoke("update:check", now),
    install: () => ipcRenderer.invoke("update:install"),
  },
  github: {
    status: () => ipcRenderer.invoke("github:status"),
    signIn: () => ipcRenderer.invoke("github:signIn"),
    onCode: listen("github:code"),
    stop: () => ipcRenderer.send("github:stop"),
    repos: () => ipcRenderer.invoke("github:repos"),
    download: (id, repo) => ipcRenderer.invoke("github:download", id, repo),
    onProgress: listen("github:progress"),
    check: (id) => ipcRenderer.invoke("github:check", id),
    getLatest: (id) => ipcRenderer.invoke("github:getLatest", id),
    send: (id) => ipcRenderer.invoke("github:send", id),
  },
  preview: {
    available: () => ipcRenderer.invoke("preview:available"),
    start: (id) => ipcRenderer.invoke("preview:start", id),
    stop: () => ipcRenderer.send("preview:stop"),
    onProgress: listen("preview:progress"),
  },
};
contextBridge.exposeInMainWorld("atelierDesktop", bridge);
