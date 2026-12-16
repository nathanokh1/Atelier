import { Palette } from "../layer-graph";

function palette(name: string, colors: string[]): Palette {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name,
    colors,
    ramps: [{ name: "All", indexes: colors.map((_, i) => i) }],
    swaps: [],
  };
}

/** DawnBringer 16. A small set that reads well at 16×16. */
export const DB16 = palette("DB16", [
  "#140c1c", "#442434", "#30346d", "#4e4a4e",
  "#854c30", "#346524", "#d04648", "#757161",
  "#597dce", "#d27d2c", "#8595a1", "#6daa2c",
  "#d2aa99", "#6dc2ca", "#dad45e", "#deeed6",
]);

/** DawnBringer 32, stored so a later swap does not change the file. */
export const DB32 = palette("DB32", [
  "#000000", "#222034", "#45283d", "#663931",
  "#8f563b", "#df7126", "#d9a066", "#eec39a",
  "#fbf236", "#99e550", "#6abe30", "#37946e",
  "#4b692f", "#524b24", "#323c39", "#3f3f74",
  "#306082", "#5b6ee1", "#639bff", "#5fcde4",
  "#cbdbfc", "#ffffff", "#9badb7", "#847e87",
  "#696a6a", "#595652", "#76428a", "#ac3232",
  "#d95763", "#d77bba", "#8f974a", "#8a6f30",
]);

export const PICO8 = palette("PICO-8", [
  "#000000", "#1d2b53", "#7e2553", "#008751",
  "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
  "#ff004d", "#ffa300", "#ffec27", "#00e436",
  "#29adff", "#83769c", "#ff77a8", "#ffccaa",
]);

export const PALETTE_PRESETS = [DB16, DB32, PICO8];

export function presetByName(name: string): Palette {
  const found = PALETTE_PRESETS.find((p) => p.name === name);
  return found ? clonePalette(found) : clonePalette(DB16);
}

export function clonePalette(palette: Palette): Palette {
  return {
    ...palette,
    colors: [...palette.colors],
    ramps: palette.ramps.map((r) => ({ ...r, indexes: [...r.indexes] })),
    swaps: palette.swaps?.map((s) => ({ ...s, colors: [...s.colors] })),
  };
}
