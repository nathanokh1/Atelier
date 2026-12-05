import { ART_JSON_FILE, ART_SWIFT_FILE, HANDSHAKE_FILE, HEARTBEAT_FILE, MANIFEST_FILE } from "./handshake";

export type OutputFormat = "swift" | "pngAtlas" | "unity" | "pngJson";

export const OUTPUT_FORMAT_LABEL: Record<OutputFormat, string> = {
  swift: "Swift code (AtelierKit)",
  pngAtlas: "PNG atlas",
  unity: "Unity",
  pngJson: "PNG + JSON",
};

/** Only Swift export ships today; the others are listed so the choice is visible. */
export const OUTPUT_FORMAT_READY: Record<OutputFormat, boolean> = {
  swift: true,
  pngAtlas: false,
  unity: false,
  pngJson: false,
};

export const ATELIERKIT_URL = "https://github.com/nathanokh1/AtelierKit";

export interface DeveloperStepOptions {
  game: string;
  /** Folder in the game repo that Atelier writes to, as the developer sees it, e.g. "Art/Atelier". */
  folder: string;
}

export const DEVELOPER_CHECKLIST = [
  "Add the AtelierKit Swift package",
  "List the coded sprites with AtelierInventory and write atelier-handshake.json",
  "Call Atelier.configure(compiled:) at launch",
  "Ask Atelier first in each art function, keep the coded art as the fallback",
  "Debug only: set ATELIER_ART_PATH in the scheme for live preview",
] as const;

/**
 * ATELIER.md: instructions a developer (or their AI) follows once in the game
 * repo. Generic Swift: no game-specific names beyond the ones passed in.
 */
export function developerInstructions({ game, folder }: DeveloperStepOptions): string {
  const dir = folder.replace(/\/+$/, "");
  return `# Connect ${game} to Atelier

Atelier draws ${game}'s sprites and writes them into \`${dir}/\`. ${game} keeps its coded art as the fallback, so with no Atelier files the game looks exactly as it does today.

Do these once. Atelier shows **Connected** when it finds \`${dir}/${HANDSHAKE_FILE}\`.

## 1. Add AtelierKit

Xcode → File → Add Package Dependencies → \`${ATELIERKIT_URL}\`. Add the \`AtelierKit\` library to the app target.

## 2. List the coded sprites (the handshake)

Write a DEBUG-only test (or a debug menu action) that renders each coded sprite through its real art code and records it:

\`\`\`swift
import AtelierKit

var inventory = AtelierInventory(game: "${game}")
inventory.palette(name: "Main", colors: [/* 0xRRGGBB, ... */], ramps: ["ramp-name": [0, 1, 2, 3]])
inventory.record("ball", type: .fixed, image: ballCGImage)
inventory.record("paddle", type: .nineSlice(widths: [22, 32, 48]), image: paddleCGImage)
inventory.record("coin", type: .frames, frames: coinCGImages, durationMs: 100)
inventory.record("brick.tough", type: .states(["intact", "damage1", "damage2"]), frames: brickCGImages, recolor: "ramp-name")
inventory.record("pill.icon.slow", type: .parts([.init("shell", shared: "pill.shell.good"), .init("icon")]), parts: [shellCGImage, iconCGImage])
inventory.record("danger.line", type: .code, width: 1, height: 1)
try inventory.write(to: URL(fileURLWithPath: "<repo>/${dir}/${HANDSHAKE_FILE}"))
\`\`\`

Types: **Fixed** (one image), **Frames** (an animation), **9-Slice** (any width), **States** (one image per state, recolored by the game), **Parts** (layers the game combines and moves), **Code only** (Atelier never draws it). Run it again whenever the art code changes.

## 3. Load the compiled art at launch

Atelier writes \`${dir}/${ART_SWIFT_FILE}\`. Add that file to the app target, then:

\`\`\`swift
Atelier.configure(compiled: AtelierArt.bundle)
\`\`\`

Before the first export, add a stub so the build compiles:

\`\`\`swift
enum AtelierArt { static let bundle = AtelierArtBundle(palette: [], sprites: [:]) }
\`\`\`

## 4. Ask Atelier first, keep the coded art

\`\`\`swift
let paddle = Atelier.texture("paddle", width: w) ?? codedPaddle(width: w)
let brick  = Atelier.texture("brick.tough", state: "damage2", ramp: rowRamp) ?? codedBrick
let coin   = Atelier.frames("coin") ?? codedCoinFrames
\`\`\`

Each call returns nil when Atelier has no art for that sprite. SwiftUI-only games use \`AtelierImage("ball")\` or \`Atelier.cgImage(...)\`.

## 5. Live preview (DEBUG only)

In the Run scheme, set the environment variable \`ATELIER_ART_PATH\` to the absolute path of \`${dir}/${ART_JSON_FILE}\` on your Mac. Debug builds watch it and swap textures within about a second, and write \`${HEARTBEAT_FILE}\` next to it so Atelier shows **Simulator watching**. Release builds never read files: they use only \`${ART_SWIFT_FILE}\`.

## Files Atelier writes

| File | What it is |
| --- | --- |
| \`${ART_SWIFT_FILE}\` | Every exported sprite, compiled into the app |
| \`${ART_JSON_FILE}\` | The same data, read live by DEBUG builds |
| \`${MANIFEST_FILE}\` | Names, fingerprints and which coded sprites Atelier now overrides |
| \`Source/*.atelier\` | The editable source of each sprite |

## Checklist

${DEVELOPER_CHECKLIST.map((c) => `- [ ] ${c}`).join("\n")}
`;
}
