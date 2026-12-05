import { CanvasSize, DocumentMeta, LayerGraph } from "../layer-graph";
import { Command } from "./command";

/** Resize the Document canvas. Used by first-import fit and manual resize. */
export class SetCanvasSizeCommand implements Command {
  readonly label = "Resize canvas";
  private before?: CanvasSize;

  constructor(private readonly after: CanvasSize) {}

  execute(graph: LayerGraph): void {
    if (!this.before) this.before = graph.getCanvasSize();
    graph.setCanvasSize(this.after);
  }

  undo(graph: LayerGraph): void {
    if (this.before) graph.setCanvasSize(this.before);
  }
}

/** Set or change the game slot this sprite belongs to (type, slice, states, parts). */
export class SetGameMetaCommand implements Command {
  private before: DocumentMeta["game"] | undefined;
  private captured = false;

  constructor(
    private readonly after: DocumentMeta["game"],
    readonly label = "Change sprite type",
  ) {}

  execute(graph: LayerGraph): void {
    if (!this.captured) {
      this.before = graph.getMeta().game ?? null;
      this.captured = true;
    }
    graph.setGameMeta(this.after);
  }

  undo(graph: LayerGraph): void {
    graph.setGameMeta(this.before ?? null);
  }
}
