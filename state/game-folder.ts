"use client";

/**
 * The linked game folder on the web, through the File System Access API
 * (Chrome, Edge). Desktop builds will swap this for fs (NOK-231).
 *
 * Writes are staged: every file goes into a hidden staging folder first. If any
 * staged write fails, the staging folder is removed and the game folder is
 * untouched. Only then are files copied into place, so a failed export never
 * leaves a half-written AtelierArt.swift next to an old atelier-art.json.
 */

type Dir = FileSystemDirectoryHandle;

interface PickerWindow {
  showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite"; id?: string }) => Promise<Dir>;
}

interface PermissionHandle {
  queryPermission?: (d: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: "readwrite" }) => Promise<PermissionState>;
}

export function canLinkFolders(): boolean {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

export async function pickGameFolder(): Promise<Dir> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) throw new Error("This browser can't link folders. Use Chrome or Edge, or download the export as a zip.");
  return picker({ mode: "readwrite", id: "atelier-game" });
}

/** The folder in a drop, or null when something else was dropped. Call it before any await. */
export async function droppedFolder(data: DataTransfer): Promise<Dir | null> {
  const item = [...data.items].find((i) => i.kind === "file") as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
  const handle = await item?.getAsFileSystemHandle?.();
  return handle?.kind === "directory" ? (handle as Dir) : null;
}

/** Ask again for write access after a reload. Must run from a click. */
export async function ensureWritable(dir: Dir): Promise<boolean> {
  const h = dir as unknown as PermissionHandle;
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: "readwrite" })) === "granted") return true;
  return (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
}

export async function hasWritePermission(dir: Dir): Promise<boolean> {
  const h = dir as unknown as PermissionHandle;
  if (!h.queryPermission) return true;
  return (await h.queryPermission({ mode: "readwrite" })) === "granted";
}

async function subdir(root: Dir, parts: string[], create: boolean): Promise<Dir> {
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return dir;
}

function split(path: string): { dirs: string[]; name: string } {
  const parts = path.split("/").filter(Boolean);
  return { dirs: parts.slice(0, -1), name: parts[parts.length - 1] };
}

export async function readFolderFile(root: Dir, path: string): Promise<{ text: string; lastModified: number } | null> {
  try {
    const { dirs, name } = split(path);
    const file = await (await (await subdir(root, dirs, false)).getFileHandle(name)).getFile();
    return { text: await file.text(), lastModified: file.lastModified };
  } catch {
    return null;
  }
}

export async function writeFile(root: Dir, path: string, contents: string | Uint8Array): Promise<void> {
  const { dirs, name } = split(path);
  const handle = await (await subdir(root, dirs, true)).getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(contents as unknown as FileSystemWriteChunkType);
  await writable.close();
}

const STAGING = ".atelier-staging";

/** Write one export batch: all files or, if staging fails, none. */
export async function writeBatch(root: Dir, files: Map<string, string | Uint8Array>): Promise<string[]> {
  try {
    await root.removeEntry(STAGING, { recursive: true });
  } catch {
    // no leftover staging folder
  }
  const staging = await root.getDirectoryHandle(STAGING, { create: true });
  try {
    for (const [path, contents] of files) await writeFile(staging, path, contents);
  } catch (err) {
    await root.removeEntry(STAGING, { recursive: true }).catch(() => undefined);
    throw new Error(`Nothing was written: ${(err as Error).message}`);
  }
  // Staged copies are complete; put them in place. Source files first, the
  // Swift and json last, so a game never sees new data pointing at missing sources.
  const order = [...files.keys()].sort((a, b) => Number(!a.includes("/")) - Number(!b.includes("/")));
  for (const path of order) await writeFile(root, path, files.get(path)!);
  await root.removeEntry(STAGING, { recursive: true }).catch(() => undefined);
  return order;
}

/** Download the batch as one zip when no folder is linked. */
export async function downloadBatch(game: string, files: Map<string, string | Uint8Array>): Promise<void> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const [path, contents] of files) zip.file(path, contents);
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${game}-atelier-art.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
