"use client";

import { useEffect, useState } from "react";
import { nearestPaletteColor } from "@/core/file-io/pixel-ops";
import { presetByName } from "@/core/tools/palettes";
import type { SpriteProject } from "@/state/projects";

export function FromImage({
  projects,
  onCreate,
}: {
  projects: SpriteProject[];
  onCreate: (draft: { name: string; width: number; height: number; category: string; projectId?: string; palette?: string[]; grid?: number[][] }) => void;
}) {
  const [name, setName] = useState("sprite");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [width, setWidth] = useState(32);
  const [height, setHeight] = useState(32);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [grid, setGrid] = useState<number[][]>([]);
  const [palette, setPalette] = useState<string[]>([]);
  const [error, setError] = useState("");
  const project = projects.find((item) => item.id === projectId);

  useEffect(() => {
    if (!file) return;
    let cancel = false;
    void snap(file, width, height, project?.palette?.length ? project.palette : presetByName("DB16").colors).then((result) => {
      if (cancel) return;
      setGrid(result.grid);
      setPalette(result.palette);
      setPreview(result.preview);
      setName(file.name.replace(/\.[^.]+$/, "").slice(0, 32) || "sprite");
    }).catch(() => setError("That image could not be read."));
    return () => { cancel = true; };
  }, [file, width, height, project?.palette]);

  return (
    <div className="flex flex-col gap-4">
      <label className="text-xs text-ink-faint">Image
        <input aria-label="Image file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="mt-1 block w-full text-xs" onChange={(e) => {
          setError("");
          setFile(e.target.files?.[0] ?? null);
        }} />
      </label>
      <p className="text-[11px] text-ink-faint">The picture is shrunk to whole pixels and snapped to the project palette. DB16 is used when the project has no palette yet.</p>
      <label className="text-xs text-ink-faint">Name
        <input aria-label="Sprite name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink" />
      </label>
      <label className="text-xs text-ink-faint">Project
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1 w-full rounded-lg border border-panel-border bg-panel-sunken px-3 py-2 text-sm text-ink">
          <option value="">None</option>
          {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <fieldset>
        <legend className="text-xs text-ink-faint">Size</legend>
        <div className="mt-2 flex gap-2">
          {[16, 32, 64].map((size) => (
            <button key={size} type="button" className={`rounded-md border px-2 py-1 text-xs ${width === size && height === size ? "border-[#ffb38a]" : "border-panel-border"}`} onClick={() => { setWidth(size); setHeight(size); }}>{size}×{size}</button>
          ))}
        </div>
      </fieldset>
      {preview && <img src={preview} alt="Snapped sprite preview" className="h-32 w-32 [image-rendering:pixelated]" />}
      {error && <p className="text-sm text-red-300">{error}</p>}
      <div className="flex justify-end">
        <button type="button" disabled={!grid.length} className="rounded-lg bg-[#ffb38a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40" onClick={() => onCreate({ name: name || "sprite", width, height, category: "Item", projectId: projectId || undefined, palette, grid })}>Create sprite</button>
      </div>
    </div>
  );
}

async function snap(file: File, width: number, height: number, colors: string[]): Promise<{ grid: number[][]; palette: string[]; preview: string }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height);
  const grid: number[][] = [];
  const out = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = data.data[i + 3];
      if (alpha < 32) {
        row.push(-1);
        continue;
      }
      const hex = `#${[data.data[i], data.data[i + 1], data.data[i + 2]].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
      const nearest = nearestPaletteColor(hex, colors);
      const index = colors.findIndex((color) => color.toLowerCase().startsWith(nearest.toLowerCase()));
      const n = index >= 0 ? index : 0;
      row.push(n);
      const rgb = Number.parseInt(nearest.replace("#", "").slice(0, 6), 16);
      out.data[i] = (rgb >> 16) & 255;
      out.data[i + 1] = (rgb >> 8) & 255;
      out.data[i + 2] = rgb & 255;
      out.data[i + 3] = 255;
    }
    grid.push(row);
  }
  ctx.putImageData(out, 0, 0);
  return { grid, palette: colors, preview: canvas.toDataURL("image/png") };
}
