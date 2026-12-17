Pixel sprite mode inside CreativePhotoEditor

Where the project actually is

Last real build cycle was 2026-07-19. The app is live at creativephotoeditor.vercel.app. Phases 0–3 of the original roadmap are effectively done: layered documents, paint/retouch, selections, masks, pen, text, multi-tab autosave, history, rulers, PWA, and free on-device background removal.

It is still a photo editor. Every layer in [core/layer-graph/types.ts](core/layer-graph/types.ts) is a bitmap (raster | text | group). The pencil in [core/tools/paint-tool.ts](core/tools/paint-tool.ts) paints anti-aliased strokes. There is no pixel grid, palette, animation frames, or asset library. Generative art was explicitly deferred as paid cloud AI in [docs/FEATURES.md](docs/FEATURES.md).

[memory/backlog.md](memory/backlog.md) is stale (it still lists History and Rulers as todo). [docs/FEATURES.md](docs/FEATURES.md) is the catalog to trust.

Stay in this app

Do not start a new product. A sprite is a small transparent raster document. The engine you would rebuild — LayerGraph, Commands, paint, undo, .cpe, per-layer export, the slicer — is the part that already works.

The suite brief in [docs/SUITE-ALIGNMENT.md](docs/SUITE-ALIGNMENT.md) splits apps when the data model changes (photo catalog, video timeline). A pixel workspace is still App 1. Split later only if the asset library becomes a huge on-disk catalog.

"Illustrator meets Aseprite" in the first builds means Aseprite-style pixel editing. Graphic design and blank canvas keep today's editor. True editable vectors stay out.

How prompting will work, and what it costs

Claude (chat, Claude Code, or the API) does not generate images. It returns text. Signing into Claude.ai does not give this app permission to spend a chat subscription.

The fit for pixel art is: the model returns a palette plus indexed pixels (a tiny grid). We decode that into a real layer. The artist then edits it with the pixel tools. That is cheaper and more editable than a diffusion photo you would have to posterize.

Pricing checked against Anthropic's current rate card (Nov 2026):





Sonnet 5.5: $2 / million input tokens, $10 / million output tokens.



Haiku 5.5: about $0.10 / $0.50 per million, for prompts under 100k tokens.

Rough cost if we force a compact grid (not a chatty answer), one sprite:





32×32 on Sonnet: about $0.01–$0.03. An 8-frame walk cycle: about $0.08–$0.20.



64×64 on Sonnet: about $0.03–$0.10.



Haiku is roughly 10–20× cheaper (often under a cent per 32×32) and less reliable at obeying a strict pixel format.



100 Sonnet sprites: on the order of $1–$5. 100 Haiku sprites: typically under $1.

The app stays free to open and draw. Generation is optional and billed to your Anthropic API key, stored only in this browser and sent through our own route (Anthropic blocks direct browser calls). The button shows the estimate and asks before it spends. No key is committed to the repo.

On-device generation is not a real third option for prompted sprites. The ML already in the app only cuts a subject out of a photo.

What the button does

A Pixel Art entry opens a purpose dialog:





Blank canvas — today's New Document ([components/editor/NewDocumentDialog.tsx](components/editor/NewDocumentDialog.tsx)).



Graphic design — same editor, existing size presets. No new toolset in this project.



Game development — a second step: sprite size (16 / 32 / 48 / 64, or custom), transparent background, category (character, tile, item, UI, effect). That creates a pixel-mode document.

flowchart TD
  entry[Pixel Art button]
  purpose[Purpose dialog]
  photo[Normal document]
  setup[Sprite setup]
  pixelDoc[Pixel-mode document]
  library[Asset library]
  draw[Pixel pencil palette frames]
  prompt[Later: prompt to indexed grid]
  entry --> purpose
  purpose -->|Blank or Graphic design| photo
  purpose -->|Game development| setup
  setup --> pixelDoc
  pixelDoc --> library
  pixelDoc --> draw
  draw --> prompt
  prompt --> draw

Pixel mode is a flag on the document (mode, display scale, palette), saved in .cpe, not a second canvas engine.

Build order

Slice 1 — Pixel mode (no AI, no new dependency)





Document meta gains pixel mode, integer pixel size, and a palette.



Viewport draws a pixel grid and scales with nearest-neighbor so pixels stay square. Photo documents stay smooth.



Pencil and eraser in pixel mode stamp whole pixels in [core/file-io/raster-edit.ts](core/file-io/raster-edit.ts). Brush softness stays a photo-mode behavior.



Palette panel: swatches, add from the canvas, paint only with palette colors.



Export PNG at 1× (the game file) and at a nearest-neighbor multiple (what you preview).

Slice 2 — Game project library





A sprite project is a named set of the documents we already autosave (IndexedDB), grouped by category.



Thumbnail browser. New variation duplicates the sprite (same size, palette, pixels) so you can change it by hand.



Simple frame strip: each frame is a layer or a frame slot, not a video timeline. Export a horizontal PNG sheet. The existing slicer can open a sheet back into layers.



Onion skin and timing playback wait until the strip is solid.

Slice 3 — Prompt, after the tools work





Pixel-mode panel: prompt, optional "vary the current sprite", model choice (Haiku default, Sonnet for quality), cost line, confirm.



Next.js route accepts the key per request, calls Anthropic with a strict JSON schema (palette, rows of indices, optional frames), caps output tokens.



Result becomes a layer through a Command, so undo works. Bad JSON shows an error and does not touch the canvas.



"Slightly different" sends the current grid back in and writes a new variation in the library.

Explicitly not in this plan





A new app or a Tauri wrap.



Editable vector / Illustrator documents.



Diffusion image APIs, accounts, or charging users.



Using a Claude.ai or Claude Code login as the generator.



Non-destructive adjustment layers (still a renderer lift, unrelated).

Update [docs/FEATURES.md](docs/FEATURES.md) and [memory/forge-changelog.md](memory/forge-changelog.md) as each slice lands. Refresh the stale backlog when slice 1 starts.