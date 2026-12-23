// Writes the Learning Center's demo game: a public handshake anyone can load to
// follow the tutorials without owning a connected game. Run: node scripts/make-demo-game.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const colors = ["#1b1b2f", "#ffffff", "#ff5d73", "#b8324f", "#ffb347", "#c9742b", "#ffe27a", "#5ad1a0", "#2f8f73", "#5aa9ff", "#2f5fb8", "#b48cff", "#6d4bb8", "#8d93a8", "#4a4f66", "#ffd1dc"];
const KEY = "0123456789abcdef"; // "." is transparent
const rgba = (rows, w) => {
  const out = [];
  for (const row of rows) {
    if (row.length !== w) throw new Error(`Row "${row}" is ${row.length} wide, expected ${w}`);
    for (const ch of row) {
      const i = KEY.indexOf(ch);
      if (i < 0) out.push(0, 0, 0, 0);
      else out.push(...[1, 3, 5].map((k) => parseInt(colors[i].slice(k, k + 2), 16)), 255);
    }
  }
  return Buffer.from(out).toString("base64");
};
const frame = (rows, w, durationMs = 100) => ({ durationMs, rgba: rgba(rows, w) });

const ball = ["..1111..", ".199991.", "19119999", "1919999a", "1999999a", "199999aa", ".9999aa.", "..aaaa.."];
const cap = ["..0", ".02", "022", "023", "033", ".03", "..0"];
const mid = ["0", "f", "2", "2", "3", "3", "0"];
const paddle = cap.map((c, y) => c + mid[y].repeat(26) + [...c].reverse().join(""));
const brick = [
  "0000000000000000",
  "0444444444444440",
  "0466666666666650",
  "0444444444444450",
  "0444444444444450",
  "0444444444444450",
  "0455555555555550",
  "0000000000000000",
];
const crack = (rows, dots) => rows.map((r, y) => [...r].map((c, x) => (dots.some(([dx, dy]) => dx === x && dy === y) ? "0" : c)).join(""));
const one = [[7, 1], [7, 2], [8, 3], [8, 4], [9, 5]];
const two = [...one, [6, 3], [5, 4], [4, 5], [10, 3], [11, 2], [12, 2], [9, 6], [3, 6]];
const shell = ["..000000000000..", ".07777777777770.", "0711111111111180", "0777777777777780", "0777777777777780", "0777777777777880", ".08888888888880.", "..000000000000.."];
const icon = ["................", "................", ".......00.......", "......0110......", "......0010......", ".......00.......", "................", "................"];
const coin = [
  ["..0000..", ".066660.", "06611660", "06166640", "06166640", "06611640", ".064440.", "..0000.."],
  ["...00...", "..0660..", ".061660.", ".061640.", ".061640.", ".061640.", "..0440..", "...00..."],
  ["...00...", "...06...", "...06...", "...06...", "...04...", "...04...", "...04...", "...00..."],
  ["...00...", "..0660..", ".066160.", ".066140.", ".066140.", ".066140.", "..0440..", "...00..."],
];

const handshake = {
  format: "atelier-handshake",
  version: 1,
  generatedAt: "2026-12-23T00:00:00Z",
  game: { name: "Brick Pop", engine: "demo", language: "any" },
  palette: { name: "Brick Pop 16", colors, ramps: [{ name: "row", indexes: [6, 4, 5] }] },
  sprites: [
    { name: "ball", category: "Item", type: "fixed", width: 8, height: 8, frames: [frame(ball, 8)] },
    { name: "paddle", category: "Item", type: "nineSlice", width: 32, height: 7, widths: [22, 32, 48], slice: { x: 3, y: 0, width: 26, height: 7 }, frames: [frame(paddle, 32)] },
    { name: "brick.tough", category: "Tile", type: "states", width: 16, height: 8, states: ["intact", "damage1", "damage2"], recolor: "row", frames: [brick, crack(brick, one), crack(brick, two)].map((f) => frame(f, 16)) },
    { name: "pill.shell.good", category: "Item", type: "fixed", width: 16, height: 8, frames: [frame(shell, 16)] },
    { name: "pill.icon.slow", category: "Item", type: "parts", width: 16, height: 8, parts: [{ name: "shell", shared: "pill.shell.good" }, { name: "icon" }], motion: "roll", partImages: [{ name: "shell", rgba: rgba(shell, 16) }, { name: "icon", rgba: rgba(icon, 16) }] },
    { name: "coin", category: "Item", type: "frames", width: 8, height: 8, frames: coin.map((f) => frame(f, 8, 120)) },
    { name: "danger.line", category: "Effect", type: "code", width: 1, height: 1 },
  ],
};
mkdirSync("public/learn/demo-game", { recursive: true });
writeFileSync("public/learn/demo-game/atelier-handshake.json", JSON.stringify(handshake, null, 1) + "\n");
console.log(`Brick Pop: ${handshake.sprites.length} sprites, ${colors.length} colors`);
