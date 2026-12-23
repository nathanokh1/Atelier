import { contextBridge, ipcRenderer } from "electron";
import type { DesktopBridge } from "../../core/desktop";

const bridge: DesktopBridge = {
  platform: process.platform,
  agentUrl: `http://127.0.0.1:${process.argv.find((a) => a.startsWith("--atelier-agent-port="))?.split("=")[1] ?? "4321"}`,
  keys: {
    // Read each time, so a second window sees a key saved in the first.
    load: () => ipcRenderer.sendSync("keys:load"),
    save: ({ anthropicKey, openaiKey }) => ipcRenderer.sendSync("keys:save", { anthropicKey, openaiKey }),
  },
  setup: {
    available: () => ipcRenderer.invoke("setup:available"),
    start: (folderName, game, artFolder) => ipcRenderer.invoke("setup:start", folderName, game, artFolder),
    stop: () => ipcRenderer.send("setup:stop"),
    onProgress: (listener) => {
      const on = (_event: unknown, line: string) => listener(line);
      ipcRenderer.on("setup:progress", on);
      return () => ipcRenderer.off("setup:progress", on);
    },
  },
};
contextBridge.exposeInMainWorld("atelierDesktop", bridge);
