"use client";

import { useEffect, useRef, useState } from "react";
import { ToolId, toolForKey } from "@/core";
import { useEditor } from "@/state/editor-store";
import { useSettings } from "@/state/settings-store";
import { CanvasViewport } from "./CanvasViewport";
import { LayersPanel } from "./LayersPanel";
import { OnboardingHints } from "./OnboardingHints";
import { PaintOptionsBar } from "./PaintOptionsBar";
import { SettingsPanel } from "./SettingsPanel";
import { TextOptionsBar } from "./TextOptionsBar";
import { Toolbar } from "./Toolbar";
import { TopBar } from "./TopBar";
import { TabBar } from "./TabBar";
import { TransformOptionsBar } from "./TransformOptionsBar";
import { WandOptionsBar } from "./WandOptionsBar";
import { PenOptionsBar } from "./PenOptionsBar";
import { OriOpsHandoff } from "./OriOpsHandoff";
import { useRouter } from "next/navigation";
import { SpriteSidebar } from "@/components/studio/SpriteSidebar";
import { LayoutMenu } from "@/components/studio/LayoutMenu";
import { Resizer } from "@/components/ui/Resizer";
import { DEFAULT_LAYOUT, LIMITS, snapTools, toolColumns, usePanels } from "@/state/panel-layout";
import { Timeline } from "@/components/studio/Timeline";
import { SequencesView } from "@/components/studio/SequencesView";
import { useSpriteView } from "@/state/sprite-view-store";
import { useTimeline } from "@/state/timeline-store";
import { useSpriteColors } from "@/state/sprite-colors";
import { useGame } from "@/state/game-store";
import { getActiveProjectId } from "@/state/projects";
import { SANDBOX_ID, createStudioSprite, studioPath } from "@/state/studio";
import { getProject } from "@/state/projects";
import { takeHomeIntent } from "@/state/home-intent";
import { PixelOptionsBar } from "./PixelOptionsBar";
import { SliceOverlay, SliceStrip, SpriteTypeBar, useFitWithStrips } from "@/components/game/TypeEditors";

/**
 * The editor. "photo" is the photo editor at /editor (decision 26: photo only,
 * no game panels). "sprite" is the Sprite editor inside the Sprite Studio
 * (decision 24); the Studio layout supplies the top bar and nav around it.
 */
export function EditorShell({ variant = "photo", projectId }: { variant?: "photo" | "sprite"; projectId?: string } = {}) {
  const sprite = variant === "sprite";
  const router = useRouter();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const spriteView = useSpriteView((s) => s.view);
  const panels = usePanels((s) => s.layout);
  const changePanels = usePanels((s) => s.change);
  const ready = useEditor((s) => s.ready);
  const canvasBox = useRef<HTMLDivElement>(null);
  useFitWithStrips(canvasBox);
  useEffect(() => {
    if (!ready || sprite) return;
    const raw = sessionStorage.getItem("atelier-intent");
    if (!raw) return;
    sessionStorage.removeItem("atelier-intent");
    try {
      const intent = JSON.parse(raw) as { type?: string; name?: string; width?: number; height?: number; category?: string; projectId?: string; palette?: string[]; grid?: number[][] };
      if (intent.type === "sprite") {
        // Sprites live in the Sprite Studio now.
        const made = createStudioSprite({ name: intent.name || "sprite", width: intent.width || 16, height: intent.height || 16, category: intent.category, projectId: intent.projectId, palette: intent.palette, grid: intent.grid });
        router.replace(studioPath(made.projectId, "sprite", made.slot.name));
      } else if (intent.type === "photo" || intent.type === "design") {
        useEditor.getState().setWorkspace("photo");
      }
    } catch {
      // A bad intent should not block the editor.
    }
  }, [ready, sprite, router]);

  // Each page shows its own kind of document. A sprite restored from the last
  // session just steps aside here; one opened here (a .atelier sprite file)
  // goes to the Sprite Studio's Sandbox.
  const activeDocId = useEditor((s) => s.activeDocId);
  const docs = useEditor((s) => s.docs);
  const firstActive = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!ready || sprite || !activeDocId) return;
    if (firstActive.current === undefined) firstActive.current = activeDocId;
    const active = docs.find((d) => d.id === activeDocId);
    if (!active || active.kind !== "sprite") return;
    if (activeDocId !== firstActive.current && !active.projectId) {
      router.push(`${studioPath(SANDBOX_ID, "sprite")}?doc=${encodeURIComponent(active.id)}`);
      return;
    }
    const photoDoc = docs.find((d) => d.kind === "photo");
    if (photoDoc) useEditor.getState().switchTab(photoDoc.id);
    else void useEditor.getState().newTab();
  }, [ready, sprite, activeDocId, docs, router]);

  // The page decides the workspace now that the Photo/Pixel toggle is gone.
  // The Sprite editor starts on the Pencil.
  const pencilFor = useRef(new Set<string>());
  useEffect(() => {
    if (!ready) return;
    const want = sprite ? "pixel" : "photo";
    if (useEditor.getState().workspace !== want) useEditor.getState().setWorkspace(want);
    if (sprite && activeDocId && !pencilFor.current.has(activeDocId) && useEditor.getState().documentKind === "sprite") {
      pencilFor.current.add(activeDocId);
      useEditor.getState().setTool("pencil");
    }
  }, [ready, sprite, activeDocId]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTool = useEditor((s) => s.setTool);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const zoomIn = useEditor((s) => s.zoomIn);
  const zoomOut = useEditor((s) => s.zoomOut);
  const fitToView = useEditor((s) => s.fitToView);
  const saveProject = useEditor((s) => s.saveProject);
  const copy = useEditor((s) => s.copy);
  const cut = useEditor((s) => s.cut);
  const paste = useEditor((s) => s.paste);
  const nudge = useEditor((s) => s.nudge);
  const deleteLayer = useEditor((s) => s.deleteLayer);
  const deselect = useEditor((s) => s.deselect);
  const invertSelection = useEditor((s) => s.invertSelection);
  const deleteSelectionContents = useEditor((s) => s.deleteSelectionContents);

  // Game projects (NOK-165): restore the connected game, then watch for a
  // DEBUG build's heartbeat so the UI can say "Simulator watching".
  const loadGame = useGame((s) => s.load);
  useEffect(() => {
    void loadGame();
  }, [loadGame]);
  // The Studio layout polls the Simulator heartbeat while a game is linked.

  // Home (NOK-183): once this mount's canvas has attached and restored the
  // session, do what Home asked for. The count at mount is from an earlier
  // visit, so wait for it to move.
  const attachCount = useEditor((s) => s.attachCount);
  const attachAtMount = useRef(useEditor.getState().attachCount);
  useEffect(() => {
    if (attachCount <= attachAtMount.current) return;
    const intent = takeHomeIntent();
    if (!intent) return;
    const editor = useEditor.getState();
    switch (intent.kind) {
      case "new":
        window.dispatchEvent(new Event("atelier:new-document"));
        break;
      case "open":
        if (/\.(atelier|cpe)$/i.test(intent.file.name)) void editor.openProject(intent.file);
        else void editor.importFiles([intent.file]);
        break;
      case "tab": {
        // A sprite from Home's Recent opens in the Sprite Studio.
        const doc = editor.docs.find((d) => d.id === intent.id);
        if (doc?.kind === "sprite") {
          router.push(doc.projectId && doc.slot ? studioPath(doc.projectId, "sprite", doc.slot) : `${studioPath(SANDBOX_ID, "sprite")}?doc=${encodeURIComponent(doc.id)}`);
          break;
        }
        editor.switchTab(intent.id);
        break;
      }
      case "game":
        // Game work lives in the Sprite Studio now.
        router.push(getActiveProjectId() ? studioPath(getActiveProjectId()!) : "/studio");
        break;
    }
  }, [attachCount]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      // Timeline keys (NOK-192): Alt+N new frame, , . (and ← → when not moving pixels) step, Enter plays.
      if (sprite && !mod && onTimelineKey(e)) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "e") {
        // ⌘E: send Ready sprites to the connected game, else the image export.
        e.preventDefault();
        const game = useGame.getState();
        if (sprite && game.project && game.handshake) {
          void game.exportToGame().then((ok) => {
            if (!ok && game.project) router.push(studioPath(game.project.id, "export"));
          });
        } else {
          window.dispatchEvent(new Event("atelier:open-export"));
        }
        return;
      }
      if (e.code === "KeyN" && !sprite && !e.shiftKey && mod !== e.altKey) {
        // Browsers keep Ctrl+N for themselves, so Alt+N does the same there.
        e.preventDefault();
        window.dispatchEvent(new Event("atelier:new-document"));
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveProject();
        return;
      }
      if (mod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void copy();
        return;
      }
      if (mod && e.key.toLowerCase() === "x") {
        e.preventDefault();
        void cut();
        return;
      }
      if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        void paste();
        return;
      }
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        deselect();
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        useEditor.getState().selectAll();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        invertSelection();
        return;
      }
      if (mod || e.altKey) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        // With an active pixel selection, delete just the selected pixels.
        if (useEditor.getState().engine?.hasSelection()) {
          void deleteSelectionContents();
          return;
        }
        const id = useEditor.getState().activeLayerId;
        if (id) deleteLayer(id);
        return;
      }

      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        nudge(dx, dy);
        return;
      }

      const key = e.key.toLowerCase();
      const workspace = useEditor.getState().workspace;
      if (workspace === "pixel" && (key === "z" || key === "=" || key === "+")) {
        zoomIn();
        return;
      }
      if (sprite && key === "x") {
        // Swap FG and BG, as in Aseprite.
        useSpriteColors.getState().swap(useEditor.getState().engine);
        return;
      }
      if (!sprite && key === "i") {
        window.dispatchEvent(new Event("atelier:import-image"));
        return;
      }
      const overrides = useSettings.getState().keyOverrides;
      const bound = overrides[`${workspace}:${key}`] ?? toolForKey(workspace, key);
      if (bound) {
        setTool(bound as ToolId);
        return;
      }

      switch (key) {
        case "enter":
          if (useEditor.getState().activeTool === "pen") {
            useEditor.getState().closePenPath();
          }
          break;
        case "k":
          setTool("clone");
          break;
        case "j":
          setTool("heal");
          break;
        case "h":
          setTool("hand");
          break;
        case "escape":
          if (useEditor.getState().activeTool === "pen") {
            useEditor.getState().clearPenPath();
          } else {
            useEditor.getState().engine?.clearSelection();
          }
          break;
        case "=":
        case "+":
          zoomIn();
          break;
        case "-":
          zoomOut();
          break;
        case "0":
          fitToView();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    setTool,
    undo,
    redo,
    zoomIn,
    zoomOut,
    fitToView,
    saveProject,
    copy,
    cut,
    paste,
    nudge,
    deleteLayer,
    deselect,
    invertSelection,
    deleteSelectionContents,
    router,
    sprite,
  ]);

  if (sprite) {
    // The Pixel workspace (NOK-394): docked tool options, pixel tools, the
    // canvas, and the sprite sidebar; frames along the bottom until the Timeline.
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-panel-sunken text-ink">
        <TopBar variant="sprite" onOpenSettings={() => setSettingsOpen(true)} />
        <div className="flex items-stretch border-b border-panel-border bg-panel">
          <div className="min-w-0 flex-1 [&>*]:border-b-0">
            <TabBar kind="sprite" onNew={() => router.push(studioPath(projectId ?? SANDBOX_ID, "library"))} newLabel="New sprite (opens the Library)" />
          </div>
          <LayoutMenu />
          <SpriteViewSwitch />
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">
        {spriteView === "sequences" && (
          <div className="absolute inset-0 z-40">
            <SequencesView projectId={projectId ?? SANDBOX_ID} />
          </div>
        )}
        <PixelOptionsBar docked />
        <div className="flex min-h-0 flex-1">
          {!panels.hidden.includes("tools") && (
            <>
              <Toolbar columns={toolColumns(panels.tools)} />
              <Resizer label="Resize tools" axis="x" panel="before" limits={LIMITS.tools} value={panels.tools} onChange={(w) => changePanels({ tools: snapTools(w) })} onReset={() => changePanels({ tools: DEFAULT_LAYOUT.tools })} />
            </>
          )}
          <main className="flex min-w-0 flex-1 flex-col">
            <SpriteTypeBar />
            <div ref={canvasBox} className="relative min-h-0 flex-1">
              <CanvasViewport />
              <SliceOverlay />
              <OnboardingHints variant="sprite" />
            </div>
            <SliceStrip />
          </main>
          {!panels.hidden.includes("side") && <Resizer label="Resize sprite panels" axis="x" panel="after" limits={LIMITS.side} share={0.4} value={panels.side} onChange={(side) => changePanels({ side })} onReset={() => changePanels({ side: DEFAULT_LAYOUT.side })} />}
          <SpriteSidebar />
        </div>
        {!panels.hidden.includes("timeline") && <Resizer label="Resize Timeline" axis="y" panel="after" limits={LIMITS.timeline} share={0.5} value={panels.timeline} onChange={(timeline) => changePanels({ timeline })} onReset={() => changePanels({ timeline: null })} />}
        {/* Hidden, not removed: the Timeline is also what plays the animation. */}
        <div className={panels.hidden.includes("timeline") ? "hidden" : "shrink-0"} style={{ height: panels.timeline ?? undefined, maxHeight: "50vh" }}>
          <Timeline />
        </div>
        </div>
        <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-panel-sunken text-ink">
      <TopBar variant={variant} onOpenSettings={() => setSettingsOpen(true)} />
      <OriOpsHandoff />
      <TabBar kind="photo" />
      <div className="flex min-h-0 flex-1">
        <Toolbar />
        <main className="relative min-w-0 flex-1">
          <CanvasViewport />
          <TransformOptionsBar />
          <PaintOptionsBar />
          <PixelOptionsBar />
          <TextOptionsBar />
          <WandOptionsBar />
          <PenOptionsBar />
          <OnboardingHints />
        </main>
        <LayersPanel />
      </div>
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

/** Sprite editor Timeline shortcuts. Returns true when the key was used. */
function onTimelineKey(e: KeyboardEvent): boolean {
  const { engine, activeTool, showFrame } = useEditor.getState();
  if (!engine || engine.graph.getKind() !== "sprite") return false;
  if (e.altKey && (e.code === "KeyN" || e.key.toLowerCase() === "n")) {
    e.preventDefault();
    engine.addFrame();
    return true;
  }
  if (e.altKey || e.shiftKey) return false;
  const frames = engine.graph.getFrames();
  const at = frames.findIndex((f) => f.id === engine.graph.getActiveFrameId());
  // Arrows still nudge pixels while moving them or with a selection.
  const arrowsStep = activeTool !== "move" && !engine.hasSelectionMask();
  let step = 0;
  if (e.key === "," || (arrowsStep && e.key === "ArrowLeft")) step = -1;
  if (e.key === "." || (arrowsStep && e.key === "ArrowRight")) step = 1;
  if (step) {
    e.preventDefault();
    const next = frames[(at + step + frames.length) % frames.length];
    if (next) showFrame(next.id);
    return true;
  }
  if (e.key === "Enter" && activeTool !== "pen" && frames.length > 1) {
    e.preventDefault();
    const t = useTimeline.getState();
    t.setPlaying(!t.playing);
    return true;
  }
  return false;
}

/** Canvas | Sequences (NOK-194): which view of the sprite fills the editor. */
function SpriteViewSwitch() {
  const view = useSpriteView((s) => s.view);
  const setView = useSpriteView((s) => s.setView);
  const router = useRouter();
  const doc = useEditor((s) => s.docs.find((d) => d.id === s.activeDocId));
  const project = doc?.projectId ? getProject(doc.projectId) : undefined;
  const slot = project?.slots.find((s) => s.name === doc?.slot);
  const line = slot && project?.upgrades?.find((l) => l.looks.some((k) => k.slot === slot.id));
  const upgrades = project && slot && (line ? `${studioPath(project.id, "upgrades", line.id)}?tier=${line.looks.find((k) => k.slot === slot.id)!.tier}` : `${studioPath(project.id, "upgrades")}?new=${slot.id}`);
  const btn = (id: "canvas" | "sequences", label: string) => (
    <button
      type="button"
      aria-pressed={view === id}
      onClick={() => setView(id)}
      className={`px-3 text-xs ${view === id ? "bg-accent/20 text-ink" : "text-ink-dim hover:text-ink"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="my-1 mr-2 flex overflow-hidden rounded-md border border-panel-border" role="group" aria-label="Sprite view">
      {btn("canvas", "Canvas")}
      {btn("sequences", "Sequences")}
      {upgrades && <button type="button" onClick={() => router.push(upgrades)} className="px-3 text-xs text-ink-dim hover:text-ink">Upgrades</button>}
    </div>
  );
}
