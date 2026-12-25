import { spriteFingerprint } from "./art";
import { ART_JSON_FILE, ART_SWIFT_FILE, MANIFEST_FILE, SOURCE_DIR } from "./handshake";
import { generateArtJson, generateSwift } from "./swift";
import { linesForGame, type UpgradeLine } from "./upgrades";
import { slotSpec, type ArtData, type ArtManifest, type ArtSprite, type GameSlot, type SlotStatus } from "./types";

/** Slots whose art goes into the game folder on the next export. */
export function exportableStatus(status: SlotStatus): boolean {
  return status === "ready" || status === "exported" || status === "changed";
}

export interface ExportEntry {
  slot: GameSlot;
  sprite: ArtSprite;
  /** The .atelier file bytes, written to Source/ so the art can be reopened. */
  source: Uint8Array;
}

export interface ExportBatch {
  /** Path inside the linked folder → contents. */
  files: Map<string, string | Uint8Array>;
  /** New fingerprint per exported slot. */
  fingerprints: Record<string, string>;
  manifest: ArtManifest;
}

/** Keep file names safe on every OS without losing the dots in names like brick.tough. */
export function sourceFileName(slot: string): string {
  return slot.replace(/[^A-Za-z0-9._-]/g, "_") + ".atelier";
}

/**
 * Build every file one export writes. Each export is the full set, so the
 * Swift file always holds every override, not only the ones that changed.
 */
export function buildExportBatch(opts: {
  game: string;
  palette: number[];
  entries: ExportEntry[];
  now?: Date;
  upgrades?: UpgradeLine[];
}): ExportBatch {
  const entries = [...opts.entries].sort((a, b) => a.slot.name.localeCompare(b.slot.name));
  const sprites: Record<string, ArtSprite> = {};
  const fingerprints: Record<string, string> = {};
  const files = new Map<string, string | Uint8Array>();
  for (const e of entries) {
    if (slotSpec(e.slot).type === "code") continue;
    sprites[e.slot.name] = e.sprite;
    fingerprints[e.slot.name] = spriteFingerprint(e.sprite, opts.palette);
    files.set(`${SOURCE_DIR}/${sourceFileName(e.slot.name)}`, e.source);
  }
  const data: ArtData = { format: "atelier-art", version: 1, game: opts.game, palette: [...opts.palette], sprites };
  const names = Object.keys(sprites).sort();
  const upgradeLines = linesForGame(opts.upgrades ?? [], new Map(entries.filter((e) => sprites[e.slot.name]).map((e) => [e.slot.id, e.slot.name])));
  const manifest: ArtManifest = {
    format: "atelier-manifest",
    version: 1,
    game: opts.game,
    generator: "Atelier",
    exportedAt: (opts.now ?? new Date()).toISOString(),
    sprites: names.map((name) => ({
      name,
      type: slotSpec(entries.find((e) => e.slot.name === name)!.slot).type,
      fingerprint: fingerprints[name],
      source: `${SOURCE_DIR}/${sourceFileName(name)}`,
    })),
    overrides: names,
    ...(upgradeLines.length ? { upgradeLines } : {}),
  };
  files.set(ART_SWIFT_FILE, generateSwift(data));
  files.set(ART_JSON_FILE, generateArtJson(data));
  files.set(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");
  return { files, fingerprints, manifest };
}

/** Slot statuses after a successful export: everything written is Exported. */
export function statusesAfterExport(slots: GameSlot[], fingerprints: Record<string, string>): GameSlot[] {
  return slots.map((s) =>
    fingerprints[s.name] ? { ...s, status: "exported" as const, exportedFingerprint: fingerprints[s.name] } : s,
  );
}

/** Exported art that no longer matches what was written shows "Changed since export". */
export function statusForFingerprint(slot: GameSlot, current: string | null): SlotStatus {
  if (slot.status !== "exported" && slot.status !== "changed") return slot.status;
  if (!current || !slot.exportedFingerprint) return slot.status;
  return current === slot.exportedFingerprint ? "exported" : "changed";
}
