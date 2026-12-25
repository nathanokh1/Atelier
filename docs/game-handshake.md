# Game handshake

The game writes `atelier-handshake.json` (version 1, name, palette, optional coded sprites). Atelier writes `atelier-manifest.json` (sprites, files, overrides). Schemas live in `spec/`. A game reads one folder Atelier writes.

- `atelier-manifest.json` lists each sprite: name, category, width, height, and the PNG file.
- Each PNG is the sprite at 1× with a transparent background. Larger previews are nearest-neighbor multiples and are not the file the game should sample.
- Frames, when present, are stacked left to right in one strip named `{name}-sheet.png`.
- The manifest is the contract. Swift, Unity, or any other engine can read it without a special plugin.

## Upgrades (optional)

Both files stay at version 1. A game that ignores these fields works as before.

The game may list what levels up, so an upgrade line can follow it:

```json
"stats": [{ "name": "Duration" }, { "name": "Blast size", "max": 2 }]
```

When a tier is exported, the manifest gains `upgradeLines`:

```json
"upgradeLines": [{
  "name": "Coin", "drivenBy": "Duration",
  "tiers": [{ "id": "t1", "name": "Base", "parent": null }, { "id": "t2", "name": "Tier 2", "parent": "t1" }],
  "levelTable": [{ "from": 0, "to": 9, "tiers": ["t1"] }, { "from": 10, "to": null, "tiers": ["t2"] }],
  "looks": [{ "sprite": "coin", "tier": "t1", "animation": "default" }, { "sprite": "coin.t2", "tier": "t2", "animation": "default" }]
}]
```

To pick a sprite: find the level's row in `levelTable` (`to: null` never ends). More than one tier in a row means the player picks. Then look in `looks` for that tier, animation, state and skin. If there is none, try the same tier without the skin, then go to the tier's `parent` and start again with the skin. If nothing is left, draw the game's own art.
