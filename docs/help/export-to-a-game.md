---
title: Export your art
summary: Send Ready sprites to a game, or download them.
section: Send it to the game
order: 1
minutes: 3
tags: export, zip, swift, download, atelierart, manifest, send, command e
---
You need a [connected game](/help/connect-a-game) and at least one sprite marked **Ready**.

## 1. Open Export and check the ticks

Ready sprites are ticked for you. Untick any you want to hold back.

## 2. Click the export button, or press ⌘E

- **Folder linked:** it says **Export**, and the files go straight into the game.
- **No folder linked:** it says **Download**, and you get a zip. Unzip it into the game's `Art/Atelier` folder.

![Downloading a zip](/learn/shots/export-zip.jpg)

## What it writes

| File | What it's for |
| --- | --- |
| `AtelierArt.swift` | The art, built into the game |
| `atelier-art.json` | The same art, for live preview |
| `atelier-manifest.json` | A list of what was sent |
| `Source/` | Your editable files |

Either every file is written or none are. Sprites you keep in game code are never touched.

## Undo an export

The files are in the game's own folder, so your developer can restore them with git like any other change.
