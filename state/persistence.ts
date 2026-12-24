"use client";

/**
 * Minimal IndexedDB-backed session persistence for autosave. Stores each open
 * document as its `.cpe` Blob plus a small session record listing the open tabs
 * and which one is active. No external dependency — a tiny promise wrapper over
 * a single object store keyed by string.
 */

const DB_NAME = "cpe-editor";
const STORE = "kv";
const DB_VERSION = 1;

const SESSION_KEY = "session";
const DOC_PREFIX = "doc:";
const THUMB_PREFIX = "thumb:";

/** One open tab. Everything past the name is for Home's Recent and is missing on older records. */
export interface SessionDoc {
  id: string;
  name: string;
  kind?: "photo" | "sprite";
  width?: number;
  height?: number;
  projectId?: string;
  slot?: string;
}

export interface SessionRecord {
  docs: SessionDoc[];
  activeDocId: string | null;
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveSession(record: SessionRecord): Promise<void> {
  try {
    await idbSet(SESSION_KEY, record);
  } catch {
    // Best-effort; ignore storage failures (private mode, quota, etc.).
  }
}

export async function loadSession(): Promise<SessionRecord | undefined> {
  try {
    return await idbGet<SessionRecord>(SESSION_KEY);
  } catch {
    return undefined;
  }
}

export async function saveDocBlob(id: string, blob: Blob): Promise<void> {
  try {
    await idbSet(DOC_PREFIX + id, blob);
  } catch {
    // ignore
  }
}

export async function loadDocBlob(id: string): Promise<Blob | undefined> {
  try {
    return await idbGet<Blob>(DOC_PREFIX + id);
  } catch {
    return undefined;
  }
}

/** A small picture of an open tab, as a data URL, for Home's Recent. */
export async function saveDocThumb(id: string, url: string): Promise<void> {
  try {
    await idbSet(THUMB_PREFIX + id, url);
  } catch {
    // ignore
  }
}

export async function loadDocThumb(id: string): Promise<string | undefined> {
  try {
    return await idbGet<string>(THUMB_PREFIX + id);
  } catch {
    return undefined;
  }
}

export async function deleteDocBlob(id: string): Promise<void> {
  try {
    await idbDelete(DOC_PREFIX + id);
    await idbDelete(THUMB_PREFIX + id);
  } catch {
    // ignore
  }
}

// ---- game projects (NOK-165 / NOK-197) -------------------------------------
// Stored beside the session. Directory handles from the File System Access API
// are structured-cloneable, so the linked game folder survives a reload (the
// browser asks for permission again on first use).

const GAME_PREFIX = "game:";
const GAME_ART_PREFIX = "gameart:";

export async function saveGameValue(key: string, value: unknown): Promise<void> {
  try {
    await idbSet(GAME_PREFIX + key, value);
  } catch {
    // ignore
  }
}

export async function loadGameValue<T>(key: string): Promise<T | undefined> {
  try {
    return await idbGet<T>(GAME_PREFIX + key);
  } catch {
    return undefined;
  }
}

/** A game slot's art, kept even when its tab is closed. */
export async function saveGameArt(projectId: string, slot: string, blob: Blob): Promise<void> {
  try {
    await idbSet(`${GAME_ART_PREFIX}${projectId}:${slot}`, blob);
  } catch {
    // ignore
  }
}

export async function loadGameArt(projectId: string, slot: string): Promise<Blob | undefined> {
  try {
    return await idbGet<Blob>(`${GAME_ART_PREFIX}${projectId}:${slot}`);
  } catch {
    return undefined;
  }
}

/** Pixels of a slot's saved art, for the Library (NOK-195): the first frame, and every frame of a small sprite. */
export interface GamePreview {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** Every frame's pixels, first one included. Missing on older previews and big sprites. */
  frames?: { data: Uint8ClampedArray; durationMs: number }[];
}

export async function saveGamePreview(projectId: string, slot: string, image: GamePreview): Promise<void> {
  try {
    await idbSet(`${GAME_PREFIX}preview:${projectId}:${slot}`, {
      width: image.width,
      height: image.height,
      data: new Uint8ClampedArray(image.data),
      ...(image.frames ? { frames: image.frames.map((f) => ({ data: new Uint8ClampedArray(f.data), durationMs: f.durationMs })) } : {}),
    });
  } catch {
    // ignore
  }
}

export async function loadGamePreview(projectId: string, slot: string): Promise<GamePreview | undefined> {
  try {
    return await idbGet<GamePreview>(`${GAME_PREFIX}preview:${projectId}:${slot}`);
  } catch {
    return undefined;
  }
}
