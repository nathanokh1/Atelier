import { Cel, Layer, LayerGraph, Sequence } from "../layer-graph";
import { Command } from "./command";

/** Replace the document's Upgrade and State sequences. */
export class SetSequencesCommand implements Command {
  private before: Sequence[] | null = null;

  constructor(private readonly after: Sequence[], readonly label = "Sequences") {}

  execute(graph: LayerGraph): void {
    if (!this.before) this.before = graph.getStoredSequences();
    graph.setSequences(this.after);
  }

  undo(graph: LayerGraph): void {
    if (this.before) graph.setSequences(this.before);
  }
}

/** Run several Commands as one undo step (a slot action adds a layer and a step). */
export class CompositeCommand implements Command {
  constructor(private readonly commands: Command[], readonly label: string) {}

  execute(graph: LayerGraph): void {
    for (const c of this.commands) c.execute(graph);
  }

  undo(graph: LayerGraph): void {
    for (const c of [...this.commands].reverse()) c.undo(graph);
  }
}

/**
 * Add a layer with its own pixels on every frame (Duplicate: an independent
 * copy of a slot). `cels` maps frame id to that frame's source.
 */
export class AddLayerWithCelsCommand implements Command {
  readonly label: string;
  private index?: number;

  constructor(
    private readonly layer: Layer,
    private readonly cels: Map<string, Cel["source"]>,
  ) {
    this.label = `Add layer "${layer.name}"`;
  }

  execute(graph: LayerGraph): void {
    graph.addLayer(this.layer, this.index);
    this.index = graph.indexOf(this.layer.id);
    for (const [frameId, source] of this.cels) {
      graph.setCelState({ layerId: this.layer.id, frameId, source, offsetX: 0, offsetY: 0, opacity: 1 });
    }
  }

  undo(graph: LayerGraph): void {
    this.index = graph.indexOf(this.layer.id);
    graph.removeLayer(this.layer.id);
  }
}
