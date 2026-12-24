import { Cel, Frame, FrameTag, LayerGraph, Palette, PixelSettings } from "../layer-graph";
import { Command } from "./command";

/** Show a different frame. The renderer redraws because layer sources swap. */
export class SetActiveFrameCommand implements Command {
  readonly label = "Change frame";
  private previous: string | null = null;

  constructor(private readonly frameId: string) {}

  execute(graph: LayerGraph): void {
    if (this.previous === null) this.previous = graph.getActiveFrameId();
    graph.setActiveFrame(this.frameId);
  }

  undo(graph: LayerGraph): void {
    if (this.previous) graph.setActiveFrame(this.previous);
  }
}

/** Insert an empty frame after the active one. */
export class AddFrameCommand implements Command {
  readonly label = "Add frame";
  private frame: Frame | null = null;
  private index = 0;
  private cels: Cel[] = [];

  execute(graph: LayerGraph): void {
    if (this.frame) {
      graph.restoreFrame(this.frame, this.index, this.cels);
      return;
    }
    const before = graph.getFrames().length;
    const id = graph.addFrame();
    this.frame = graph.getFrames().find((f) => f.id === id) ?? null;
    this.index = graph.getFrames().findIndex((f) => f.id === id);
    this.cels = graph.getCels().filter((c) => c.frameId === id).map((c) => ({ ...c }));
    if (graph.getFrames().length === before) this.frame = null;
  }

  undo(graph: LayerGraph): void {
    if (this.frame) graph.deleteFrame(this.frame.id);
  }
}

export class SetPixelSettingsCommand implements Command {
  readonly label = "Pixel view";
  private before: PixelSettings | null = null;
  private captured = false;

  constructor(private readonly after: PixelSettings) {}

  execute(graph: LayerGraph): void {
    if (!this.captured) {
      this.before = graph.getPixelSettings();
      this.captured = true;
    }
    graph.setPixelSettings(this.after);
  }

  undo(graph: LayerGraph): void {
    graph.setPixelSettings(this.before);
  }
}

export class SetPaletteCommand implements Command {
  readonly label: string;
  private before: Palette | null = null;
  private captured = false;

  constructor(private readonly after: Palette | null, label = "Palette") {
    this.label = label;
  }

  execute(graph: LayerGraph): void {
    if (!this.captured) {
      this.before = graph.getPalette();
      this.captured = true;
    }
    graph.setPalette(this.after);
  }

  undo(graph: LayerGraph): void {
    graph.setPalette(this.before);
  }
}

export class DeleteFrameCommand implements Command {
  readonly label = "Delete frame";
  private removed: { frame: Frame; index: number; cels: Cel[]; links: Cel[] } | null = null;

  constructor(private readonly frameId: string) {}

  execute(graph: LayerGraph): void {
    this.removed = graph.deleteFrame(this.frameId) ?? this.removed;
  }

  undo(graph: LayerGraph): void {
    if (this.removed) graph.restoreFrame(this.removed.frame, this.removed.index, this.removed.cels, this.removed.links);
  }
}

/** Insert a copy of a frame right after it (Timeline: Duplicate frame). */
export class DuplicateFrameCommand implements Command {
  readonly label = "Duplicate frame";
  private created: { frame: Frame; index: number; cels: Cel[] } | null = null;

  constructor(private readonly frameId: string) {}

  execute(graph: LayerGraph): void {
    if (this.created) {
      graph.restoreFrame(this.created.frame, this.created.index, this.created.cels);
      return;
    }
    const id = graph.duplicateFrame(this.frameId);
    if (!id) return;
    const index = graph.getFrames().findIndex((f) => f.id === id);
    const frame = graph.getFrames()[index];
    this.created = { frame: { ...frame }, index, cels: graph.getCels().filter((c) => c.frameId === id).map((c) => ({ ...c })) };
  }

  undo(graph: LayerGraph): void {
    if (this.created) graph.deleteFrame(this.created.frame.id);
  }
}

export class SetFrameDurationCommand implements Command {
  readonly label = "Frame duration";
  private before = new Map<string, number>();

  constructor(private readonly frameIds: string[], private readonly durationMs: number) {}

  execute(graph: LayerGraph): void {
    for (const id of this.frameIds) {
      const frame = graph.getFrames().find((f) => f.id === id);
      if (!frame) continue;
      if (!this.before.has(id)) this.before.set(id, frame.durationMs);
      graph.setFrameDuration(id, this.durationMs);
    }
  }

  undo(graph: LayerGraph): void {
    for (const [id, ms] of this.before) graph.setFrameDuration(id, ms);
  }
}

/** Link a cel to another cel's pixels, or unlink it (target null). */
export class SetCelLinkCommand implements Command {
  readonly label: string;
  private before: Cel | undefined;

  constructor(
    private readonly layerId: string,
    private readonly frameId: string,
    private readonly target: { layerId: string; frameId: string } | null,
  ) {
    this.label = target ? "Link cel" : "Unlink cel";
  }

  execute(graph: LayerGraph): void {
    if (!this.before) this.before = graph.getCelState(this.layerId, this.frameId);
    if (this.target) graph.linkCelTo(this.layerId, this.frameId, this.target);
    else graph.unlinkCel(this.layerId, this.frameId);
  }

  undo(graph: LayerGraph): void {
    if (this.before) graph.setCelState(this.before);
  }
}

/** Replace the document's Tags (add, rename, change range or direction, delete). */
export class SetTagsCommand implements Command {
  private before: FrameTag[] | null = null;

  constructor(private readonly after: FrameTag[], readonly label = "Tags") {}

  execute(graph: LayerGraph): void {
    if (!this.before) this.before = graph.getStoredTags();
    graph.setTags(this.after);
  }

  undo(graph: LayerGraph): void {
    if (this.before) graph.setTags(this.before);
  }
}

/** Insert a new frame at `index` with one layer's pixels; every other layer is empty on it. */
export class InsertFrameCommand implements Command {
  readonly label = "Add frame";

  constructor(private readonly frame: Frame, private readonly index: number, private readonly layerId: string, private readonly source: Cel["source"]) {}

  execute(graph: LayerGraph): void {
    const cels: Cel[] = graph.getLayers().map((l) => ({ layerId: l.id, frameId: this.frame.id, source: l.id === this.layerId ? this.source : null, offsetX: 0, offsetY: 0, opacity: 1 }));
    graph.restoreFrame({ ...this.frame }, this.index, cels);
  }

  undo(graph: LayerGraph): void {
    graph.deleteFrame(this.frame.id);
  }
}

/** Replace one cel's pixels on any frame, dropping its link. */
export class SetCelSourceCommand implements Command {
  readonly label = "Replace frame pixels";
  private before: Cel | undefined;

  constructor(private readonly layerId: string, private readonly frameId: string, private readonly source: Cel["source"]) {}

  execute(graph: LayerGraph): void {
    this.before ??= graph.getCelState(this.layerId, this.frameId);
    graph.setCelState({ layerId: this.layerId, frameId: this.frameId, source: this.source, offsetX: 0, offsetY: 0, opacity: 1 });
  }

  undo(graph: LayerGraph): void {
    if (this.before) graph.setCelState(this.before);
  }
}
