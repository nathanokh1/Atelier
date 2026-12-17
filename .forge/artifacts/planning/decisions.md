# Atelier: decisions log

Atelier is the renamed CreativePhotoEditor (repo nathanokh1/Atelier). Two workspaces on one engine: Photo (today's editor) and Pixel (Aseprite-style sprites for games). Linear project: Atelier (team Portfolio).

Links
- Mission Control dashboard: https://claude.ai/artifact/Wi6rSdhjtMPTz1qKsTDTgC
- Whiteboard, How It Works: https://claude.ai/artifact/RPomfP5TdQepmiZXmrzKvv
- Mockups (Design canvas): https://claude.ai/artifact/1yWMNyan2PXoc3t4SuU1Fh
- Mockup PNGs: .forge/artifacts/ (this folder's siblings)
- AtelierKit: github.com/nathanokh1/AtelierKit (private, tag 0.1.0)

## Naming (Nov 12)
- App: Atelier. Workspaces: Photo, Pixel. A Pixel document is a Sprite. Product line: Atelier Pixel.
- Pixel terms follow Aseprite: Cel, Frame, Tag, Palette, Ink, Tileset, Tilemap, Slice, Onion Skin, Sprite Sheet.
- Library sorts with Labels (never "Tags", which are frame ranges).
- Avoid Level, Stage, Tier for Atelier concepts (Bap already uses them).

## Decisions (Nov 16)
1. Frames model (NOK-99): Aseprite's model. Sprite = Layers x Frames; each pair is a Cel (empty, normal or linked). Photo documents are one-frame documents. Save format version bump; .cpe still opens.
2. Sequences (NOK-164): three kinds in a Sprite: Animation (frames over time), Upgrade (ordered steps that build on each other), State (named looks that swap in). Each Upgrade/State step is a saved list of visible layers. Slot actions: Build on this (new empty layer), Duplicate (pixels copied into a new layer group), Branch from parent (start from any earlier step). Export writes upgrade x state x frame. Size changes per upgrade: not now; manifest can add optional size + anchor per step later.
3. Export contract (NOK-163): one-way (Atelier owns art). One export set (sprite data + palette + atelier-manifest.json) packaged per format. Build order: Swift code + AtelierKit first, PNG + JSON second, Unity importer and Xcode .atlas later when needed. Source .atelier files saved to the game repo under Art/Source/. Linked folders in Chrome/Edge, .zip fallback until the desktop version. Names: project/category/name; frames sprite_tag_frame.
4. File extension (NOK-97): .atelier for all new saves; .cpe opens forever.
5. Shortcuts (NOK-98): per-workspace. Pixel = Aseprite keymap; Photo keeps current keys; shared keys stay shared. Customizable shortcuts later (NOK-180).

## Decisions (Nov 18): project setup and coded sprites
6. Both kinds of art (NOK-223): a game can keep sprites drawn in its code and use finished Atelier sprites that replace them. The developer step dumps coded sprites (name, size, pixels) into atelier-handshake.json; Atelier shows them as "In game code". Replace creates an Atelier sprite; the game keeps the coded one until the Atelier one is exported. Manifest lists "overrides"; the adapter draws the Atelier sprite if overridden, else the coded one.
7. Plan the sprites (NOK-222): New Project wizard step. Starter list: "From the game's code" first, then templates (brick breaker about 18 slots, platformer, top-down RPG, blank). Slot plans: Keep in code, Replace from game pixels, Replace empty, New in Atelier.
8. Linear is only for building Atelier. Atelier does not create Linear cards for sprites or slots; sprite progress lives in Library statuses.
9. AI Draft: batch "Draft every new slot with AI" is off by default; when ticked it hands the slots to the Generate flow (NOK-291).
10. Statuses (NOK-195): In game code, Planned, In progress, Ready, Exported, Changed since export. "In progress" replaced "Draft" so it never collides with the AI Draft action. Repo docs update: NOK-225.
11. Help center (NOK-224, later): searchable in-app KB, one article per feature (what it is, requirements, steps, screenshots). Each feature card ships its article.
12. Engine-neutral core (NOK-226): Atelier core only reads/writes two versioned JSON shapes (handshake, manifest) with JSON Schemas. Engines are adapters: AtelierKit (Swift) first, PNG + JSON for any engine with no adapter, Unity importer when CastledMe needs it, others only when a real game asks. Bap is the first game, not the design target.
13. AI providers (NOK-227, Slice 3): AI Draft has the model "type" the sprite as palette numbers. Anthropic and OpenAI each have an on/off tick, both on by default; with both on, Draft shows two results side by side and you pick one. An image-model "paint" mode is a later card for big sprites. NOK-199 closed as its duplicate.
14. Image to pixel converter (NOK-228, Slice 3): in-app (TypeScript, not a Python script). Nearest-neighbor shrink, snap to game palette, transparent background, preview. Serves PNG import, image-file games and the later AI paint mode.
15. AI providers setup (NOK-229, Slice 3, pulled forward Dec 2): Settings › AI providers to add, test, replace and remove Anthropic/OpenAI keys, pick models, set a monthly cap (default $10, warn at 80%) and see spend per provider. A "Set up AI first" gate opens when any AI button is used without a working key. Keys: encrypted in the browser and passed through per request (web), system keychain (desktop), .env.local only as a dev fallback. The same screen serves a public release: users bring and pay for their own keys.
16. Desktop app (milestone "Desktop: Mac + Windows app", NOK-170, 230-235): Electron, not Tauri (same Chromium on both OSes for canvas/WebGL, Node back end, no Rust; cost is ~100 MB download). Same codebase as web behind a small platform interface. Starts after Slice 2. Cards: shell, native files, linked folders, AI keys in keychain, signed+notarized Mac .dmg, signed Windows installer, GitHub Actions release + auto-update.

## Decisions (Dec 2): generate with AI + agents
17. Generate with AI (NOK-291, Slice 3): New Sprite gets tabs Blank / From image / Generate with AI. One flow for one sprite or a set: Brief (description, project palette, style references, defaults, providers, cost) → Plan (sets only: AI proposes slots, you edit) → Generate (NOK-227 engine, cost cap) → Review (pick, keep, retry with note, skip). Kept sprites land In progress with an "AI draft" layer. Also reachable from Library planned slots.
18. Agents via MCP (NOK-292, Slice 3): Atelier runs a local MCP server (localhost only, while Atelier is open) so Cursor, Claude Code and Claude desktop can plan slots and draw sprites. write_pixels lets the agent draw with its own model (no Atelier AI cost); draft_sprite uses Atelier's keys. Everything lands in a Review inbox; agents can never export or change Ready sprites.

## Decisions (Dec 5): the Swift round trip
19. Sprite types (NOK-310): every game slot has a type, because much of Bap's art is made on the fly. Fixed (one cel), Frames (Animation Tag), 9-Slice (Aseprite Slice with caps + middle; paddle 22/32/48), States (one cel per state in palette numbers; bricks, recolored per row by the game), Parts (separate layers; pill shell + icon, the game still rolls and colors), Code only (danger line, popups, particles). Bap needs about 35 drawings to replace everything.
20. Export to a Swift game (NOK-197): writes AtelierArt.swift (compiled, release uses only this), atelier-art.json (same data, DEBUG live preview), atelier-manifest.json (overrides) and Source/*.atelier into the game's linked folder (Bap: bap/Art/Atelier/). Only Ready sprites; one atomic batch; ⌘E.
21. AtelierKit in the game (NOK-165): Atelier.texture(name, width:/state:/ramp:) and Atelier.frames(name) return a texture or nil; each Art function keeps its coded art as the fallback (`?? coded`). DEBUG watches the json and swaps textures live; long-press HUD shows A/C per sprite.
22. Bap hook (NOK-311, Bap project): art inventory test renders every coded sprite into atelier-handshake.json; lookups in PixelSprites/BrickArt/DropArt/GameScene behind one ArtSource seam; live preview via ATELIER_ART_PATH in the Debug scheme. With no Atelier files the game is unchanged.
23. Any Swift game, not just Bap (Nathan, Dec 5): AtelierKit is its own repo/package with no Bap names, sizes or palettes. Outputs SKTexture, CGImage, UIImage/NSImage and SwiftUI Image (SwiftUI-only games work). Generic AtelierInventory.record(...)/write(to:) so any game can list its coded sprites; palette swaps take any ramp. iOS, iPadOS, macOS. Proven by a small SwiftUI-only example app in the AtelierKit repo. Bap-specific code lives only in Bap (NOK-311).

## Connecting a game
- Per-Project "Connect a game" setup: game, output format, where files go, palette (use the game's or give Atelier's), required developer step (ATELIER.md instructions + atelier-handshake.json, including the coded sprite list). Not connected until the handshake file is found; exports still work. Card NOK-165.
- Games: Bap (SpriteKit playfield + SwiftUI around it, BapEngine for rules, art drawn in code by PixelSprites/BrickArt/DropArt) is the first. CastledMe is Unity.

## Status check (Dec 10)
- Round trip built Dec 5 by Claude Code, all In Review, nothing merged:
  - Atelier PR #2 (branch game-round-trip, 16 commits, also carries the Dec 3 Slice 3 shells): NOK-310, NOK-197, NOK-165 Atelier side. PR #1: mockup PNGs.
  - AtelierKit repo, tag 0.1.0: SpriteKit/CGImage/UIKit/SwiftUI outputs, AtelierInventory, live preview, example app, 12+2 tests.
  - Bap PR #1 (branch nok-311-atelier-hook): NOK-311, 32-sprite inventory, quick tests pass; also carries NOK-308/309.
- Waiting on Nathan: NOK-313, the hands-on round-trip test (sections A-G). Device check: rolling pills with Atelier art.
- Slice 3 cards in review (222, 228, 229, 291, 292) are partly UI shells; NOK-227 (AI engine) not started.
- Not built: 226 (schemas), 195 (full Library), 196 (PNG + JSON export core), 223 (replace flow), 192-194, 198, Slice 1 leftovers 188/189/191/225, Desktop.

## Build order (updated Dec 10)
NOK-313 test → merge Atelier #1/#2 and Bap #1 → 226 (schemas) → 195 → 223 → 196 → 192-194, 198 → 227, then finish 291/292/229/228 → 188/189 → Desktop (170, 230-235). In parallel: Nathan draws Bap's real sprites (NOK-32) through the round trip. Later: KB 224, shortcuts 180, Tilemaps 200.
