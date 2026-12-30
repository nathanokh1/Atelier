"use client";

// A project's GitHub connection. The desktop app does this, or the helper
// next to a browser copy. It uses the GitHub sign-in already on the computer,
// and this page never sees it.

import { create } from "zustand";
import type { GitHubState, GitHubStatus } from "@/core/desktop";
import { bridge } from "./local-bridge";
import { appGameFolder } from "./app-folder";
import { useGame } from "./game-store";
import { getProject, setGameLink } from "./projects";

type Busy = "" | "checking" | "getting" | "sending" | "signing-in" | "downloading";

interface GitHubStore {
  status: GitHubStatus | null;
  busy: Busy;
  /** The one-time code to type on GitHub, while signing in. */
  code: string;
  line: string;
  /** What GitHub last said about each project. */
  games: Record<string, GitHubState>;
  message: { projectId: string; ok: boolean; text: string; url?: string } | null;
  readStatus: () => Promise<GitHubStatus | null>;
  signIn: () => Promise<boolean>;
  check: (projectId: string) => Promise<GitHubState | null>;
  /** The user chose to connect this project's folder to GitHub. */
  connect: (projectId: string) => Promise<void>;
  download: (projectId: string, repo: string, parent?: string) => Promise<void>;
  getLatest: (projectId: string) => Promise<string>;
  send: (projectId: string) => Promise<string>;
}

export const hasGitHub = () => Boolean(bridge()?.github);

export const useGitHub = create<GitHubStore>((set, get) => {
  const during = async <T,>(busy: Busy, otherwise: T, job: () => Promise<T>): Promise<T> => {
    if (get().busy || !bridge()) return otherwise;
    set({ busy, message: null, line: "" });
    try {
      return await job();
    } finally {
      set({ busy: "", code: "", line: "" });
    }
  };
  const tell = (projectId: string, ok: boolean, text: string, url?: string) => {
    if (text) set({ message: { projectId, ok, text, url } });
    return text;
  };
  const look = async (projectId: string) => {
    const state = await bridge()!.github.check(projectId);
    set({ games: { ...get().games, [projectId]: state } });
    return state;
  };
  return {
    status: null,
    busy: "",
    code: "",
    line: "",
    games: {},
    message: null,

    readStatus: async () => {
      const status = (await bridge()?.github.status()) ?? null;
      set({ status });
      return status;
    },

    signIn: () => during("signing-in", false, async () => {
      const app = bridge()!;
      const off = app.github.onCode((code) => set({ code }));
      try {
        const { ok, message } = await app.github.signIn();
        const status = await get().readStatus();
        if (!ok) tell("", false, message);
        return Boolean(ok && status?.signedIn);
      } finally {
        off();
      }
    }),

    check: (projectId) => during("checking", null, () => look(projectId)),

    connect: (projectId) => during("checking", undefined, async () => {
      const state = await look(projectId);
      if (state.ok) setGameLink(projectId, { repo: state.repo, github: true });
      else tell(projectId, false, state.message ?? "Atelier couldn't connect to GitHub.");
    }),

    download: (projectId, repo, parent) => during("downloading", undefined, async () => {
      const app = bridge()!;
      const off = app.github.onProgress((line) => set({ line }));
      try {
        const got = await app.github.download(projectId, repo, parent);
        if (got.cancelled) return;
        if (!got.ok) return void tell(projectId, false, got.message);
        const root = await appGameFolder(projectId);
        if (!root) return void tell(projectId, false, "The game downloaded, but Atelier couldn't open its folder.");
        // Before the setup, so a game that still needs one is connected to GitHub too.
        setGameLink(projectId, { repo, github: true });
        await useGame.getState().connectFolder(projectId, root);
        // The screen's own check can't run while this is busy.
        if (onGitHub(projectId)) await look(projectId);
      } finally {
        off();
      }
    }),

    getLatest: (projectId) => during("getting", "GitHub is busy. Try again in a moment.", async () => {
      const { ok, message } = await bridge()!.github.getLatest(projectId);
      if (ok) {
        const game = useGame.getState().project;
        if (game?.id === projectId && game.game.connected) await useGame.getState().checkHandshake();
        await look(projectId);
      }
      return tell(projectId, ok, message);
    }),

    send: (projectId) => during("sending", "GitHub is busy. Try again in a moment.", async () => {
      const { ok, message, url, cancelled } = await bridge()!.github.send(projectId);
      return cancelled ? "Nothing was sent." : tell(projectId, ok, message, url);
    }),
  };
});

/** Connected through Atelier, not just a repo's name found in the folder. */
export const onGitHub = (projectId: string) => Boolean(getProject(projectId)?.game?.github);
