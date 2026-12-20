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
import { GamePanel } from "@/components/game/GamePanel";
import { GameSpritePanel } from "@/components/game/GameSpritePanel";
import { useGame } from "@/state/game-store";
import { getActiveProjectId } from "@/state/projects";
import { takeHomeIntent } from "@/state/home-intent";
import { PixelOptionsBar } from "./PixelOptionsBar";

export function EditorShell() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const ready = useEditor((s) => s.ready);
  useEffect(() => {
    if (!ready) return;
    const raw = sessionStorage.getItem("atelier-intent");
    if (!raw) return;
    sessionStorage.removeItem("atelier-intent");
    try {
      const intent = JSON.parse(raw) as { type?: string; name?: string; width?: number; height?: number; palette?: string[]; grid?: number[][] };
      if (intent.type === "sprite") {
        void useEditor.getState().newDocument({
          name: intent.name || "sprite",
          width: intent.width || 16,
          height: intent.height || 16,
          background: "transparent",
          kind: "sprite",
        }).then(() => {
          const engine = useEditor.getState().engine;
          if (!engine || !intent.palette?.length) return;
          engine.setPalette({ id: "game", name: "Game", colors: intent.palette, ramps: [] });
          if (intent.grid?.length) engine.applyIndexGrid(intent.palette, intent.grid);
        });
      } else if (intent.type === "photo" || intent.type === "design") {
        useEditor.getState().setWorkspace("photo");
      }
    } catch {
      // A bad intent should not block the editor.
    }
  }, [ready]);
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
  const hasFolder = useGame((s) => !!s.folder);
  useEffect(() => {
    void loadGame();
  }, [loadGame]);
  useEffect(() => {
    if (!hasFolder) return;
    const poll = () => void useGame.getState().pollHeartbeat();
    poll();
    const t = setInterval(poll, 2000);
    return () => clearInterval(t);
  }, [hasFolder]);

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
        window.dispatchEvent(new CustomEvent("atelier:new-document", { detail: intent.mode }));
        break;
      case "open":
        if (/\.(atelier|cpe)$/i.test(intent.file.name)) void editor.openProject(intent.file);
        else void editor.importFiles([intent.file]);
        break;
      case "tab":
        editor.switchTab(intent.id);
        break;
      case "game": {
        // Home may have picked a different project; switch to it before opening the panel.
        const game = useGame.getState();
        const wanted = getActiveProjectId();
        const ready = game.loaded ? Promise.resolve() : game.load();
        void ready.then(async () => {
          const g = useGame.getState();
          if (wanted && g.project?.id !== wanted) await g.selectProject(wanted);
          useGame.getState().openPanel();
        });
        break;
      }
    }
  }, [attachCount]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "SELECT" || target.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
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
        if (game.project && game.handshake) {
          void game.exportToGame().then((ok) => {
            if (!ok) game.openPanel("export");
          });
        } else {
          window.dispatchEvent(new Event("atelier:open-export"));
        }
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
        void (async () => {
          const engine = useEditor.getState().engine;
          if (!engine) return;
          const fromOs = await engine.pasteFromSystemClipboard();
          if (!fromOs) paste();
        })();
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
      if (mod) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        // With an active pixel selection, delete just the selected pixels.
        if (useEditor.getState().engine?.hasSelectionMask()) {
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
  ]);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-panel-sunken text-ink">
      <TopBar onOpenSettings={() => setSettingsOpen(true)} />
      <OriOpsHandoff />
      <TabBar />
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
        <GameSpritePanel />
        <LayersPanel />
      </div>
      <GamePanel />
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
