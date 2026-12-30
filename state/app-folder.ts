"use client";

// A game's folder that the desktop app or this computer's helper found or downloaded, wearing the same
// clothes as a folder the user picked. The page never sees a path: it names the
// project and a place inside its folder, and the app does the reading and writing.

import { bridge } from "./local-bridge";
import { loadGameValue, saveGameValue } from "./persistence";

type Dir = FileSystemDirectoryHandle;

const FOLDER_KEY = "folder:";
const join = (at: string, name: string) => (at ? `${at}/${name}` : name);
const missing = () => new DOMException("It isn't there.", "NotFoundError");
const games = () => {
  const app = bridge();
  if (!app) throw new Error("This folder only opens in Atelier on the computer it's on.");
  return app.games;
};

class AppFile {
  readonly kind = "file";
  constructor(private id: string, private at: string, readonly name: string) {}

  async getFile(): Promise<File> {
    const { data, lastModified } = await games().read(this.id, this.at);
    return new File([data as unknown as BlobPart], this.name, { lastModified });
  }

  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      write: async (part: BlobPart) => { parts.push(part); },
      close: async () => games().write(this.id, this.at, new Uint8Array(await new Blob(parts).arrayBuffer())),
    };
  }
}

class AppFolder {
  readonly kind = "directory";
  constructor(readonly projectId: string, readonly at: string, readonly name: string) {}

  async queryPermission(): Promise<PermissionState> {
    return (await games().known(this.projectId)) ? "granted" : "denied";
  }
  requestPermission = () => this.queryPermission();

  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<AppFolder> {
    const at = join(this.at, name);
    const kind = await games().kind(this.projectId, at);
    if (!kind && o.create) await games().mkdir(this.projectId, at);
    else if (kind !== "folder") throw missing();
    return new AppFolder(this.projectId, at, name);
  }

  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<AppFile> {
    const at = join(this.at, name);
    if (!o.create && (await games().kind(this.projectId, at)) !== "file") throw missing();
    return new AppFile(this.projectId, at, name);
  }

  async removeEntry(name: string): Promise<void> {
    const at = join(this.at, name);
    if (!(await games().kind(this.projectId, at))) throw missing();
    await games().remove(this.projectId, at);
  }

  async *entries(): AsyncGenerator<[string, AppFolder | AppFile]> {
    for (const { name, folder } of await games().list(this.projectId, this.at)) {
      const at = join(this.at, name);
      yield [name, folder ? new AppFolder(this.projectId, at, name) : new AppFile(this.projectId, at, name)];
    }
  }
}

/** The whole game's folder, when the desktop app knows where it is. */
export async function appGameFolder(projectId: string): Promise<Dir | null> {
  const name = await bridge()?.games.known(projectId).catch(() => null);
  return name ? (new AppFolder(projectId, "", name) as unknown as Dir) : null;
}

/** Folders the user picked are kept as they are; one of ours is kept as where it was. */
export async function saveFolder(projectId: string, dir: Dir | null): Promise<void> {
  const ours = dir as unknown;
  await saveGameValue(FOLDER_KEY + projectId, ours instanceof AppFolder ? { app: ours.projectId, at: ours.at, name: ours.name } : dir);
}

export async function loadFolder(projectId: string): Promise<Dir | null> {
  const kept = await loadGameValue<Dir | { app: string; at: string; name: string }>(FOLDER_KEY + projectId).catch(() => null);
  if (!kept) return null;
  if (!("app" in kept)) return kept;
  return bridge() ? (new AppFolder(kept.app, kept.at, kept.name) as unknown as Dir) : null;
}

/** Tell the desktop app which folder this project's game is in, so it can use Git and Xcode there. */
export async function rememberFolder(projectId: string, dir: Dir, art: string): Promise<void> {
  // Asking about a folder is what tells the app where it is.
  await (dir as unknown as { queryPermission?: (d: { mode: "readwrite" }) => Promise<unknown> }).queryPermission?.({ mode: "readwrite" });
  const app = bridge();
  // Only the desktop app can tell where a folder picked in the browser is.
  if (app?.games.forget && !((dir as unknown) instanceof AppFolder)) await app.games.forget(projectId).catch(() => undefined);
  else await app?.games.remember(projectId, dir.name, art).catch(() => false);
}
