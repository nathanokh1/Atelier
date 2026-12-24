---
title: What the words mean
summary: Animated sprite, frame, sprite sheet, sprite list and the rest, in plain words.
section: Reference
order: 7
minutes: 2
tags: glossary, game guide, game notes, sprite list, words, terms, keywords, definition, meaning, sprite, animated sprite, frame, sprite sheet, handshake, cel, slot, manifest
---
## Sprites and animation

| Word | Meaning |
| --- | --- |
| Sprite | One thing in your game that you draw: a ball, a coin, a character |
| Animated sprite | A sprite with more than one frame, played like a flipbook |
| Frame | One picture in an animated sprite |
| Sprite sheet | One image file with every frame laid out in a grid. It's a way to store or send an animated sprite, not a kind of sprite |
| Frame duration | How long a frame shows, in ms. 100 ms is a tenth of a second |
| Timeline | The strip under the canvas with a picture of every frame |
| Animator | Has AI draw the frames that come next |
| Onion skin | The frames before and after, shown faintly while you draw |
| Layer | A see-through sheet you draw on. Layers stack to make the picture |
| Cel | One layer's picture on one frame |
| Linked cel | A cel that shares its picture with another frame |
| Tag | A name for a run of frames, such as "walk" |
| Palette | The set of colors a game uses |
| Ramp | Palette colors from light to dark, which the game can swap |

## Projects and games

| Word | Meaning |
| --- | --- |
| Project | One game's sprites and their palette |
| Slot | One sprite's place in a project, drawn or not |
| Sprite list from your game | The file a connected game writes to tell Atelier about its art, `atelier-handshake.json`. It used to be called the handshake |
| Game notes | Any document about your game, such as a README or a design document |
| Game Guide | A short page about how your game's art should look. It goes with every AI drawing |
| Ask Atelier | The helper that does things in Atelier when you ask in plain words |
| Manifest | The file Atelier writes to tell the game what it sent |
| Live preview | The Simulator showing your art without a rebuild |
| Agent | An AI app, such as Claude Code, that works in Atelier for you |
