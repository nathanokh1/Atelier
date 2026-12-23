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
};
contextBridge.exposeInMainWorld("atelierDesktop", bridge);
