"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { gridImage, sourceOf, tierLabel, type SlotFrames, type UpgradeLine } from "@/core/game";
import { getProject } from "@/state/projects";
import { keepInLibrary, removeFromInbox, type InboxItem } from "@/state/review-inbox";
import { studioPath } from "@/state/studio";
import { hasLook, readUpgrades } from "@/state/upgrades";
import { PixelPreview } from "@/components/game/PixelPreview";
import { boxScale } from "../Frames";
import { resultArt } from "../RedrawForm";
import { SMALL } from "./shared";

/** A new tier next to the one it grew from: same frame, same zoom, or one over the other. */
export function BesideParent({ projectId, item, size = 100, from, actions = true }: { projectId: string; item: InboxItem; size?: number; /** The tier it was made from, when that is known. */ from?: string; actions?: boolean }) {
  const router = useRouter();
  const [before, setBefore] = useState<{ art: SlotFrames; label: string; line: UpgradeLine; tier: string } | null>(null);
  const [over, setOver] = useState(false);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    let live = true;
    void readUpgrades(projectId).then((view) => {
      const line = view?.project.upgrades?.find((l) => l.looks.some((k) => k.slot === item.slotId));
      const look = line?.looks.find((k) => k.slot === item.slotId);
      const source = view && line && look && ((from && line.looks.find((l) => l.tier === from && l.animation === look.animation && l.state === look.state && !l.skin)) || sourceOf(line, look, hasLook(view)));
      const art = source && view.arts.get(source.slot);
      if (live && art) setBefore({ art, label: `${tierLabel(line, source.tier)}${look.skin && !source.skin ? " default" : ""}`, line, tier: look.tier });
    });
    return () => { live = false; };
  }, [projectId, item.slotId, from]);
  const after = resultArt(null, item);
  const count = after.images.length;
  const wait = after.durations[frame % count] ?? 100;
  useEffect(() => {
    if (!playing || count < 2) return;
    const t = setTimeout(() => setFrame((f) => (f + 1) % count), Math.max(16, wait));
    return () => clearTimeout(t);
  }, [frame, playing, count, wait]);
  if (!before) return null;
  const was = before.art.images[frame % before.art.images.length], now = after.images[frame % count] ?? gridImage(item.grid, item.palette);
  // One zoom for both, so a change of size shows.
  const scale = Math.min(boxScale(was, size), boxScale(now, size));
  const byHand = () => {
    const kept = keepInLibrary(item);
    if (!kept.name) return;
    removeFromInbox(item.id);
    router.push(studioPath(projectId, "sprite", kept.name));
  };
  const redo = () => { if (getProject(projectId)) router.push(`${studioPath(projectId, "upgrades", before.line.id)}?tier=${before.tier}`); };
  return (
    <div className={`w-full space-y-2 pt-2 ${actions ? "border-t border-panel-border" : ""}`} role="group" aria-label={`${item.name} beside ${before.label}`}>
      <div className="flex items-end justify-center gap-4 text-center text-[11px] text-ink-faint">
        {over ? <div className="relative"><PixelPreview image={now} scale={scale} /><div className="absolute left-0 top-0 opacity-50"><PixelPreview image={was} scale={scale} className="!bg-none" /></div></div> : (
          <><div><PixelPreview image={was} scale={scale} />{before.label}</div><div><PixelPreview image={now} scale={scale} />{tierLabel(before.line, before.tier)}, new</div></>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={over} onClick={() => setOver(!over)} className={SMALL}>{over ? "Side by side" : "Lay over"}</button>
        {count > 1 && <button type="button" onClick={() => { setPlaying(!playing); }} className={SMALL}>{playing ? "Pause" : "Play"}</button>}
        {count > 1 && !playing && <button type="button" onClick={() => setFrame((frame + 1) % count)} className={SMALL}>Frame {frame + 1} of {count}, next</button>}
        {actions && <><button type="button" onClick={byHand} className={SMALL}>Keep and fix by hand</button>
        <button type="button" onClick={redo} className={SMALL}>Make it again</button></>}
      </div>
    </div>
  );
}
