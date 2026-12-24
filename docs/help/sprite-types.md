---
title: Sprite types: 9-Slice, States and Parts
summary: What to draw for each kind of sprite, and what the game does with it.
section: Make art
order: 3
minutes: 5
tags: 9-slice, nine slice, states, parts, fixed, animated, frames, code only, caps, stretch, shared, paddle, brick, pill
---
The colored badge on each sprite is its type.

| Type | You draw | The game |
| --- | --- | --- |
| Fixed | One picture | Places it |
| Animated | One picture per [frame](/help/glossary) | Plays them |
| 9-Slice | One picture with end caps | Makes it any width |
| States | One picture per state | Picks the state and recolors it |
| Parts | One layer per part | Combines and moves them |
| Code only | Nothing | Draws it all in code |

## 9-Slice: a paddle that changes width

Drag the two dashed lines to mark the caps. The caps never stretch, and only the middle grows. The previews show every width the game uses, so check the ends look right in all of them.

![9-Slice previews](/learn/shots/types-nineslice.jpg)

> **Middle: stretch** shows in Atelier's previews, but Swift games still repeat the middle. The export warns you.

## States: a brick that cracks

Click a state above the canvas, then draw it. Each state is its own picture.

![The state picker](/learn/shots/types-states.jpg)

## Parts: a pill with an icon

Each part is a layer. A **shared** part is locked because other sprites use it too. Click its **Edit** button to change it everywhere at once.

![Parts, with a shared shell](/learn/shots/types-parts.jpg)
