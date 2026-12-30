"use client";

// Atelier in a browser on this computer, without the desktop app. The helper
// that Claude Code talks to can also run Git and open a game's folder, so
// GitHub works here too. The live site has no helper and gets none of this.

import { agentUrl, desktop, type DesktopBridge, type GitHubState, type GitHubStatus, type StepResult } from "@/core/desktop";

export type Bridge = Pick<DesktopBridge, "games" | "github">;

const OLD = "Atelier's helper is still the one from before the last update. Restart your computer, open Atelier again, then try this again.";
const OFF = "Atelier's helper didn't start. Close Atelier, open it again, then try this again.";

interface Health { local?: boolean; token?: string }

const health = async (): Promise<Health | null> => {
  try {
    const res = await fetch(`${agentUrl()}/health`);
    return res.ok ? ((await res.json()) as Health) : null;
  } catch {
    return null;
  }
};

let starting: Promise<string> | null = null;

/** The helper's token, starting the helper first when it's off. */
function ready(wake: boolean): Promise<string> {
  starting ??= (async () => {
    let now = await health();
    if (!now && wake) {
      await fetch("/api/agent-server", { method: "POST" }).catch(() => undefined);
      for (let i = 0; i < 40 && !now; i++) {
        await new Promise((r) => setTimeout(r, 250));
        now = await health();
      }
    }
    if (!now) throw new Error(OFF);
    if (!now.local || !now.token) throw new Error(OLD);
    return now.token;
  })().finally(() => { starting = null; });
  return starting;
}

let token = "";
const lines = new Set<(line: string) => void>();
const codes = new Set<(code: string) => void>();
const listen = (all: Set<(text: string) => void>) => (listener: (text: string) => void) => {
  all.add(listener);
  return () => { all.delete(listener); };
};

/** `wake`: start the helper when it's off. */
async function ask<T>(job: string, body: Record<string, unknown> = {}, wake = true): Promise<T> {
  const post = () => fetch(`${agentUrl()}/local/${job}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  let res: Response | null = null;
  if (token) res = await post().catch(() => null);
  // Not asked yet, or the helper stopped or changed since.
  if (!res || res.status === 401) {
    token = await ready(wake);
    res = await post();
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    rest += value ?? "";
    const got = rest.split("\n");
    rest = got.pop()!;
    for (const text of got) {
      const event = JSON.parse(text) as { line?: string; code?: string; result?: T; error?: string };
      if (event.error) throw new Error(event.error);
      if ("result" in event) return event.result as T;
      if (event.line) lines.forEach((tell) => tell(event.line!));
      if (event.code) codes.forEach((tell) => tell(event.code!));
    }
    if (done) throw new Error("Atelier's helper stopped before it finished. Try again.");
  }
}

const toBase64 = async (data: string | Uint8Array): Promise<string> => {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("The file couldn't be read."));
    reader.readAsDataURL(new Blob([data as BlobPart]));
  });
  return url.slice(url.indexOf(",") + 1);
};

/** A problem comes back as an answer, the way the desktop app gives it. */
const step = <T extends StepResult>(job: string, body?: Record<string, unknown>) => ask<T>(job, body).catch((err: Error) => ({ ok: false, message: err.message }) as T);

type Sent = StepResult & { cancelled?: boolean; url?: string; ask?: { files: number; branch: string; repo: string } };

const local: Bridge = {
  games: {
    known: (id) => ask("games/known", { id }),
    remember: (id, name, art) => ask("games/remember", { id, name, art }),
    forget: (id) => ask("games/forget", { id }, false),
    list: (id, at) => ask("games/list", { id, at }),
    kind: (id, at) => ask("games/kind", { id, at }),
    read: async (id, at) => {
      const { data, lastModified } = await ask<{ data: string; lastModified: number }>("games/read", { id, at });
      return { data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), lastModified };
    },
    write: async (id, at, data) => ask("games/write", { id, at, data: await toBase64(data) }),
    mkdir: (id, at) => ask("games/mkdir", { id, at }),
    remove: (id, at) => ask("games/remove", { id, at }),
  },
  github: {
    status: () => ask<GitHubStatus>("github/status").catch((err: Error) => ({ installed: true, signedIn: false, problem: err.message })),
    signIn: () => step("github/signIn"),
    onCode: listen(codes),
    stop: () => { void ask("github/stop").catch(() => undefined); },
    repos: () => ask<{ repos: [] }>("github/repos").catch((err: Error) => ({ repos: [], error: err.message })),
    suggestFolder: () => ask<string>("github/suggestFolder").catch(() => ""),
    download: (id, repo, parent) => step("github/download", { id, repo, parent }),
    onProgress: listen(lines),
    check: (id) => ask<Partial<GitHubState>>("github/check", { id }).catch((err: Error): Partial<GitHubState> => ({ message: err.message })).then((s) => ({ ...s, ok: s.ok ?? false, repo: s.repo ?? "", branch: s.branch ?? "", behind: s.behind ?? 0, ahead: s.ahead ?? 0, unsaved: s.unsaved ?? 0 })),
    getLatest: (id) => step("github/getLatest", { id }),
    send: async (id) => {
      const first = await step<Sent>("github/send", { id });
      if (!first.ask) return first;
      const { files, branch, repo } = first.ask;
      const yes = window.confirm(`Send ${files} art ${files === 1 ? "file" : "files"} to GitHub?\n\nThey go to ${repo}, on a separate branch called "${branch}". The game itself doesn't change until you look them over and merge that branch.`);
      return yes ? step<Sent>("github/send", { id, yes: true }) : first;
    },
  },
};

/** The desktop app, or this computer's helper. Undefined on the live site. */
export function bridge(): Bridge | undefined {
  const app = desktop();
  if (app) return app;
  if (typeof window === "undefined") return undefined;
  return ["localhost", "127.0.0.1"].includes(window.location.hostname) ? local : undefined;
}
