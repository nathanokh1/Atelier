# Mockups

Design references for Atelier's Pixel workspace and game pipeline, approved Nov 16, 2026. Live, editable canvas: https://claude.ai/artifact/1yWMNyan2PXoc3t4SuU1Fh

The PNGs show layout and look. The `source/*.dc.html` files hold the exact markup, colors, spacing and copy. Read them for values; they need the canvas runtime to render, so don't try to run them in the app.

| File | Screen | Slice | Linear |
|---|---|---|---|
| 01-home.png | Home: What are you making?, Recent, Game Projects | 1 | NOK-183 |
| 02-new-sprite.png | New Sprite setup dialog | 1 | NOK-183 |
| 03-pixel-workspace.png | Pixel workspace: workspace switch, tool rail (Aseprite keys), options bar, canvas with Pixel Grid, Preview, Palette, Layers, Timeline | 1 (timeline in 2) | NOK-184, 185, 186, 188, 189, 192 |
| 04-library.png | Library: Projects, Categories, Labels, status chips | 2 | NOK-195 |
| 05-sprite-detail.png | Sprite detail: Animation, Upgrade and State slots, slot menu, upgrade × frame preview, manifest | 2 | NOK-193, 194 |
| 06-export-to-game.png | Export to game: output format, linked folder, files written, changes since last export | 2 | NOK-196, 197 |
| 07-connect-palette.png | Connect a game: palette step | 2 | NOK-165 |
| 08-connect-developer.png | Connect a game: required developer step | 2 | NOK-165 |
| 09-asset-pipeline.png | How art flows from Atelier into games | 2 | NOK-163 |

Design tokens used across the mockups (match today's app):

| Token | Value | Use |
|---|---|---|
| bg | #0f1014 | App background |
| chrome | #15161b | Top bar, rails, sidebars |
| panel | #1a1b21 | Panels and cards |
| panel2 | #22232b | Inputs, buttons |
| line | #2a2c35 | Borders |
| text | #e7e7ea | Primary text |
| muted | #a3a6b4 | Secondary text |
| accent | #6366f1 | Photo workspace, selection |
| pixel | #ffb38a | Pixel workspace accent |
| pixelSoft | #3a2a20 | Pixel accent backgrounds |
| ok / warn | #6fd39a / #ffd36b | Status |

Fonts: Inter (UI), JetBrains Mono (numbers, paths, code).

Sample art (knight, Bap bricks, paddle) is placeholder pixel art for the mockups only.

## Guided upgrades (Dec 25, 2026)

Folder `guided-upgrades/`. Plan: `../GUIDED-UPGRADES.md`. Live canvas with switchable states (empty, thin Game Guide, over the limit): https://claude.ai/artifact/SGX5CQDyykrJxs3uk78EmV. These use an orange accent; build with the app's tokens above. Money amounts are examples.

| File | Screen | Linear |
|---|---|---|
| guided-upgrades/01-flow.png | The four steps, skip, change, stop rules | NOK-436 |
| guided-upgrades/02-upgrades-page.png | Upgrades page: Continue card, line statuses (empty state in source) | NOK-440 |
| guided-upgrades/03-suggest.png | Suggest: what the AI reads, ideas list | NOK-437 |
| guided-upgrades/04-choose.png | Choose: tiers, methods, estimate, monthly limit | NOK-438 |
| guided-upgrades/05-one-at-a-time.png | One at a time: beside the last tier, keep, redo, skip, fix | NOK-439 |
| guided-upgrades/06-stops-and-errors.png | Limit, offline, closed, failed, changed, parked, nothing to suggest, done | NOK-440 |
