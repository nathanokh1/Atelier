import type { SlotPlan, SlotSequence } from "./plan-source";

export interface SheetSlot {
  name: string;
  category: string;
  width: number;
  height: number;
  plan: SlotPlan;
  sequence: SlotSequence;
  prompt: string;
  spriteId: string;
  gameCategory: string;
  priority: string;
}

export interface SheetImport {
  name: string;
  slots: SheetSlot[];
  notes: string[];
}

const SEQUENCES: SlotSequence[] = ["still", "animation", "upgrade", "state", "slices"];
const KINDS = ["Character", "Tile", "Item", "UI", "Effect"];

/** First worksheet of a sprite workbook, shared strings already decoded. */
export function worksheetToRows(xml: string, shared: string[] = []): string[][] {
  const rows: string[][] = [];
  for (const row of xml.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
    const cells: string[] = [];
    for (const cell of row.match(/<c\b[\s\S]*?<\/c>/g) ?? []) {
      const ref = cell.match(/\br="([A-Z]+)\d+"/);
      const index = ref ? columnIndex(ref[1]) : cells.length;
      const kind = cell.match(/\bt="([^"]+)"/)?.[1] ?? "";
      let text = "";
      if (kind === "s") {
        const at = Number(cell.match(/<v>(\d+)<\/v>/)?.[1] ?? "");
        text = shared[at] ?? "";
      } else if (kind === "inlineStr" || cell.includes("<is>")) {
        text = [...cell.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join("");
      } else {
        text = decodeXml(cell.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "");
      }
      cells[index] = text;
    }
    rows.push(cells.map((cell) => cell ?? ""));
  }
  return rows;
}

export function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[\s\S]*?<\/si>/g)].map((item) =>
    [...item[0].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join(""),
  );
}

export function importSpriteSheet(rows: string[][]): SheetImport {
  const header = (rows[0] ?? []).map((cell) => cell.trim());
  const spriteCol = header.indexOf("Sprite");
  if (spriteCol < 0) throw new Error("This sheet needs a Sprite column.");
  const at = (name: string) => header.indexOf(name);
  const notes: string[] = [];
  const draft: SheetSlot[] = [];
  for (const row of rows.slice(1)) {
    const sprite = cell(row, spriteCol);
    if (!sprite) continue;
    const kind = cell(row, at("Kind"));
    const sequenceCell = cell(row, at("Sequence"));
    const sizeCell = cell(row, at("Size (px)"));
    const drawAt = cell(row, at("Draw at (px)"));
    const planCell = cell(row, at("Plan"));
    const category = KINDS.find((item) => item.toLowerCase() === kind.toLowerCase()) ?? "Item";
    if (kind && category === "Item" && kind.toLowerCase() !== "item") notes.push(`${sprite}: Kind "${kind}" is not one of the five, so it is Item.`);
    const sequences = sequenceCell.split("|").map((part) => part.trim()).filter(Boolean);
    const known = sequences.filter((part): part is SlotSequence => SEQUENCES.includes(part as SlotSequence));
    const sequence = known[0] ?? "still";
    if (sequenceCell && !known.length) notes.push(`${sprite}: Sequence "${sequenceCell}" is not a known word, so it is still.`);
    const plan = readPlan(planCell);
    if (planCell && !plan) notes.push(`${sprite}: Plan "${planCell}" is not a known phrase, so it is New.`);
    const canvas = readSize(drawAt);
    const drawn = canvas ?? (isPixelSize(sizeCell) ? readSize(sizeCell) : null);
    draft.push({
      name: sprite,
      category,
      width: drawn?.width ?? 0,
      height: drawn?.height ?? 0,
      plan: plan ?? "new",
      sequence,
      prompt: "",
      spriteId: cell(row, at("Sprite ID")),
      gameCategory: cell(row, at("Category")),
      priority: cell(row, at("Priority")),
    });
    const extra = [
      ["Details", cell(row, at("Description/Details"))],
      ["Notes", cell(row, at("Notes"))],
      ["Group", cell(row, at("Category"))],
      ["Priority", cell(row, at("Priority"))],
      ["Sprite ID", cell(row, at("Sprite ID"))],
      ["Shown at", canvas && sizeCell && sizeCell !== drawAt ? sizeCell : ""],
      ["Frames", cell(row, at("Frames / states"))],
      ["Also", known.slice(1).join(" | ")],
      ["Anchor", cell(row, at("Anchor"))],
      ["FPS", cell(row, at("FPS"))],
      ["Variant of", cell(row, at("Variant of"))],
      ["Size note", !drawn ? sizeCell : ""],
    ].filter((pair) => pair[1]);
    draft[draft.length - 1].prompt = extra.map((pair) => `${pair[0]}: ${pair[1]}`).join("\n");
    if (!drawn && !sizeCell) notes.push(`${sprite}: no pixel size yet.`);
    else if (!drawn) notes.push(`${sprite}: size "${sizeCell}" is not W x H, so no canvas yet.`);
  }
  resolveBorrowedSizes(draft);
  const project = rows.slice(1).map((row) => cell(row, at("Project"))).find(Boolean) || "Untitled game";
  return { name: project, slots: draft, notes };
}

function resolveBorrowedSizes(slots: SheetSlot[]): void {
  const byId = new Map(slots.filter((slot) => slot.spriteId).map((slot) => [slot.spriteId, slot]));
  for (const slot of slots) {
    if (slot.width > 0) continue;
    const sizeNote = slot.prompt.match(/^Size note: (.+)$/m)?.[1] ?? "";
    if (!/^same as /i.test(sizeNote)) continue;
    const variant = slot.prompt.match(/^Variant of: (.+)$/m)?.[1] ?? "";
    const source = byId.get(variant);
    if (!source || source.width < 1) continue;
    slot.width = source.width;
    slot.height = source.height;
    slot.prompt = slot.prompt.replace(`Size note: ${sizeNote}`, `Size: same as ${source.name}`);
  }
}

function readPlan(value: string): SlotPlan | null {
  const text = value.trim().toLowerCase();
  if (text === "keep in code") return "keep";
  if (text.startsWith("replace (start from code")) return "replace-pixels";
  if (text.startsWith("replace (empty")) return "replace-empty";
  if (text === "new" || text.startsWith("new ")) return "new";
  return null;
}

function readSize(value: string): { width: number; height: number } | null {
  const match = value.trim().match(/^(\d+)\s*x\s*(\d+)$/i);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 1 || height < 1 || width > 512 || height > 512) return null;
  return { width, height };
}

function isPixelSize(value: string): boolean {
  return readSize(value) !== null;
}

function cell(row: string[], index: number): string {
  if (index < 0) return "";
  return (row[index] ?? "").trim();
}

function columnIndex(letters: string): number {
  return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}
