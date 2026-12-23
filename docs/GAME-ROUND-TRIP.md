# Game round trip (NOK-310, NOK-197, NOK-165)

How art moves between a game and Atelier. Bap is the first connected game; nothing here is Bap-specific.

```
game repo                               Atelier
---------                               -------
coded art ──inventory test──▶ atelier-handshake.json ──Connect a game──▶ slots (type, size, coded pixels)
                                                                            │ open, draw, mark Ready
AtelierArt.swift ◀── atelier-art.json ◀── atelier-manifest.json ◀──── Export (⌘E)
   │ (Release)         │ (DEBUG live preview, ATELIER_ART_PATH)
   ▼                   ▼
AtelierKit: Atelier.texture("paddle", width: w) ?? codedPaddle(width: w)
```

## Sprite types

| Type | You draw | The game still | Stored as |
| --- | --- | --- | --- |
| Fixed | one cel | places it | frame 0 |
| Frames | one cel per frame | plays them | every frame + a `default` tag |
| 9-Slice | one image + a center rectangle | asks for any width | frame 0 + `slice` + `widths` |
| States | one frame per state | picks the state, recolors it | one frame per state, `states` names |
| Parts | one layer per part | combines, colors, moves them | `parts` (one image per layer) + the combined frame |
| Code only | nothing | everything | never exported |

Any type can name a palette ramp in `recolor`; the game swaps those palette colors for its own (Bap: a brick ramp per row).

**Middle.** A 9-Slice middle repeats by default. "Middle: stretch" is stored in the sprite and in `atelier-art.json` (`"middle": "stretch"`), and shows in Atelier's previews. AtelierKit has no stretch yet, so the Swift file leaves it out, the game keeps repeating, and the export warns about it.

**Shared parts.** A shared part has one source, for example `pill.shell.good`. Its layer stays locked in every sprite that uses it, tagged "shared". Edit the source sprite and each one picks up the change when it opens and when it exports. A game often draws one shape in many colors (Bap's good pills), so the change arrives in each sprite's own colors, worked out from the coded pixels in the handshake.

## Files in the game folder

| File | Written by | Read by |
| --- | --- | --- |
| `atelier-handshake.json` | the game's inventory test (`AtelierInventory`) | Atelier (Connect a game) |
| `AtelierArt.swift` | Atelier export | the game build (Release uses only this) |
| `atelier-art.json` | Atelier export | DEBUG builds, live |
| `atelier-manifest.json` | Atelier export | people and tools: fingerprints, overrides |
| `Source/<name>.atelier` | Atelier export | Atelier, to reopen the art |
| `atelier-heartbeat.json` | DEBUG builds every 2 s | Atelier ("Simulator watching"); git-ignored |

Pixels are palette indexes, run-length packed as `[count, index]` pairs, 255 = transparent. Palette colors are `0xRRGGBBAA`. The Swift file and the json hold the same data, sorted, with no timestamps, so the same art always gives the same files.

## Statuses

In game code → (open) Draft → Ready → (export) Exported → (edit) Changed since export → (export) Exported.
Every export writes all Ready, Exported and Changed sprites, all files or none.

## Code

- `core/game/`: types, handshake parsing, art building, Swift and json generation, export batch, 9-Slice. No DOM.
- `state/game-store.ts`, `state/game-folder.ts`: the connected project, the linked folder (File System Access), export, heartbeat.
- `components/game/TypeEditors.tsx`: the state picker, the 9-Slice cap lines on the canvas and the width previews.
- `components/game/`: the Game panel (Sprites, Connect a game, Export) and the type-aware sprite panel.
- AtelierKit (Swift reader): github.com/nathanokh1/AtelierKit (private).
