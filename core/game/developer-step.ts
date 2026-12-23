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

Until the first export, put this placeholder in \`${dir}/${ART_SWIFT_FILE}\` itself. Atelier's export replaces that file, so nothing has to be swapped by hand later. Don't put it anywhere else: two copies of \`AtelierArt\` won't compile. In a Swift package, set the target's \`path\` and \`sources\` so it compiles that file.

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

/** What to paste into an AI that can open the game's folder. */
export function setupPrompt(game: string, folder: string): string {
  return `Connect ${game} to Atelier. Read ${folder}/ATELIER.md and do every step in it, on a new git branch.

Then run the step that writes ${folder}/${HANDSHAKE_FILE}, add ${folder}/${ART_SWIFT_FILE} to the app target, and check that the game still builds and looks the same as before. Tell me what you changed and anything I need to do by hand.`;
}

/** The same job when the desktop app runs Claude Code itself: nobody is there to answer. */
export function inAppSetupPrompt(game: string, folder: string): string {
  return `Connect this game, ${game}, to Atelier. Read ${folder}/ATELIER.md and do every step in it.

You are running inside Atelier with nobody to answer questions, so make sensible choices and keep going until it is done.

- You are already on a separate git branch. Don't use git: Atelier commits your changes.
- Commands: only swift build, swift test, swift run, swift package and xcodebuild work. Run one at a time, with no cd, pipes, &&, or redirects. Other commands are refused; don't look for a way around that.
- Keep the change small. Don't restyle or reorganize the game's code. With no Atelier art the game must look exactly as it does now.
- Record every sprite the game draws in code, through the game's real art code, not copies of it.
- The app must compile ${folder}/${ART_SWIFT_FILE} from exactly that place, because Atelier replaces that file on every export. The game must then build with no steps by hand.
- Run the step that writes ${folder}/${HANDSHAKE_FILE} and check the file exists there. This is what tells Atelier the game is connected. Never write that file by hand.
- Finish by checking the game still builds.

End with at most four short sentences, in plain words for someone who may not write code: what you changed, whether the build and tests passed, and anything they still need to do by hand.`;
}
