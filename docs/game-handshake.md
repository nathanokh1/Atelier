# Game handshake

The game writes `atelier-handshake.json` (version 1, name, palette, optional coded sprites). Atelier writes `atelier-manifest.json` (sprites, files, overrides). Schemas live in `spec/`. A game reads one folder Atelier writes.

- `atelier-manifest.json` lists each sprite: name, category, width, height, and the PNG file.
- Each PNG is the sprite at 1× with a transparent background. Larger previews are nearest-neighbor multiples and are not the file the game should sample.
- Frames, when present, are stacked left to right in one strip named `{name}-sheet.png`.
- The manifest is the contract. Swift, Unity, or any other engine can read it without a special plugin.
