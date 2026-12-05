# Bap ⇄ Atelier: Swift round trip mockups (Dec 5)

Design references for the Swift integration. Linear cards are the source of truth; these show the intended flow and look.
File names start with the Linear card(s) each image belongs to. Live canvas: https://claude.ai/artifact/1yWMNyan2PXoc3t4SuU1Fh (v0.5 row).

| File | What it shows | Cards |
|---|---|---|
| 01 round-trip-flow | Bap → inventory → Atelier Library → draw → Export → live preview → build → in game, plus the one code change per Art function | NOK-311 (Bap), NOK-197, NOK-165 |
| 02 sprite-types | Fixed, Frames, 9-Slice, States, Parts, Code only: what you draw and what Bap's code still does | NOK-310 |
| 03 type-aware-editors | Paddle 9-Slice editor with width previews; pill icon on the shared shell with the roll preview | NOK-310 |
| 04 export-to-bap-and-live-preview | Send art to Bap: Ready sprites, files written, Simulator watching, ⌘E | NOK-197 (Atelier), NOK-165 heartbeat |
| 05 coded-and-atelier-sprites-flow | Keep vs Replace, overrides list, adapter lookup with coded fallback | NOK-223, NOK-226 |
| 06 connect-a-game-developer-step | The developer step in the game repo (ATELIER.md, handshake) | NOK-165 |
| 07 library | Library cards and statuses | NOK-195 |

Build order: NOK-226 → NOK-195 → NOK-310 → NOK-196 → NOK-197 → NOK-165 → NOK-311 (Bap repo) → NOK-223.

Key rules:
- A game with no Atelier files must look exactly as it does today: every lookup falls back to the coded art (`Atelier.texture(...) ?? coded`).
- Release builds read only the compiled AtelierArt.swift. Only DEBUG builds read atelier-art.json for live preview.
- Sprite names, counts and times in the mockups are sample data. Bap sizes come from Tuning.swift (paddle 22/32/48).
