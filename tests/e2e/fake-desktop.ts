import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/** What the Mac app gives a page, made up: a game on GitHub, already set up for Atelier. The real thing is tested in desktop/tests. */
export async function fakeDesktop(page: Page, unity = false) {
  await page.addInitScript(({ demo, unity }) => {
    const files: Record<string, string> = { ".git/config": "[remote \"origin\"]\n\turl = https://github.com/you/brick-pop.git\n", "App.xcodeproj/project.pbxproj": "x", "README.md": "Brick Pop is a brick breaker with a candy look.", "Art/Atelier/atelier-handshake.json": demo };
    if (unity) {
      for (const f of ["App.xcodeproj/project.pbxproj", "Art/Atelier/atelier-handshake.json"]) delete files[f];
      Object.assign(files, { "Assets/a.txt": "x", "ProjectSettings/p.txt": "x" });
    }
    let behind = 2;
    let keys = { anthropicKey: "", openaiKey: "" };
    const off = () => () => undefined;
    const kind = (at: string) => (files[at] !== undefined ? "file" : !at || Object.keys(files).some((f) => f.startsWith(`${at}/`)) ? "folder" : null);
    const state = () => ({ ok: true, repo: "you/brick-pop", branch: "main", behind, ahead: 0, unsaved: 0 });
    (window as unknown as Record<string, unknown>).atelierDesktop = {
      platform: "darwin",
      agentUrl: "http://127.0.0.1:4399",
      keys: { load: () => keys, save: (next: typeof keys) => { keys = next; } },
      setup: { available: async () => false, start: async () => ({ ok: false, message: "" }), stop: () => undefined, onProgress: off, writeGuide: async () => ({ ok: false, message: "" }) },
      games: {
        known: async () => "brick-pop",
        remember: async () => true,
        kind: async (_id: string, at: string) => kind(at),
        list: async (_id: string, at: string) => {
          const under = Object.keys(files).filter((f) => !at || f.startsWith(`${at}/`)).map((f) => (at ? f.slice(at.length + 1) : f).split("/")[0]);
          return [...new Set(under)].map((name) => ({ name, folder: kind(at ? `${at}/${name}` : name) === "folder" }));
        },
        read: async (_id: string, at: string) => {
          if (files[at] === undefined) throw new Error("no file");
          return { data: new TextEncoder().encode(files[at]), lastModified: 1 };
        },
        write: async (_id: string, at: string, data: string) => { files[at] = String(data); },
        mkdir: async () => undefined,
        remove: async (_id: string, at: string) => { delete files[at]; },
      },
      github: {
        status: async () => ({ installed: true, signedIn: true, login: "you" }),
        signIn: async () => ({ ok: true, message: "" }),
        onCode: off,
        stop: () => undefined,
        repos: async () => ({ repos: ["brick-pop", "cave-run", "space-farm"].map((name, i) => ({ name: `you/${name}`, private: i === 0, language: "Swift", updated: "" })) }),
        download: async () => ({ ok: true, message: "", folder: "brick-pop" }),
        onProgress: off,
        check: async () => state(),
        getLatest: async () => { behind = 0; return { ok: true, message: "Your copy has the latest files." }; },
        send: async () => ({ ok: true, message: 'Sent 4 files to the "atelier-art" branch. Your game doesn\'t change until you merge it.', url: "https://github.com/you/brick-pop/compare/main...atelier-art?expand=1" }),
      },
      preview: { available: async () => ({ ok: true, reason: "" }), start: async () => ({ ok: true, message: "App is running on iPhone 17." }), stop: () => undefined, onProgress: off },
    };
  }, { demo: readFileSync("public/learn/demo-game/atelier-handshake.json", "utf8"), unity });
}
