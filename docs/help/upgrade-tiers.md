---
title: Give a sprite upgrade tiers
summary: Better looks as something levels up. Choose the levels, make each tier from the last, and compare before you keep it.
section: Make art
order: 7
minutes: 6
tags: upgrades, upgrade, tiers, tier, levels, level up, progression, evolve, skins, skin, fallback, recolor, add-on
---
When something in your game levels up, it can get a better look. Each look is a **tier**, and you choose the level where it starts.

## 1. Start an upgrade line

Open **Upgrades** and click **New line by hand**. To have AI suggest lines and help you make them, see [Guided upgrades](/help/guided-upgrades).

- **What gets better** is the sprite.
- **Which stat upgrades it** is the thing that levels up in your game, such as Duration.
- **Highest level** is where that stat stops. Leave it empty if it never does.
- **Group** keeps related lines together. Fire might hold Flame trail and Sparks.

![The New upgrade line form](/learn/shots/upgrades-new.jpg)

## 2. Add a tier

Click **Tier after T1**. Drag the edges on the **Levels** bar to choose where each tier starts.

**Split beside** adds a second choice at the same level, for games where the player picks one.

![Tiers and the levels bar](/learn/shots/upgrades-tiers.jpg)

## 3. Make its look

Pick a tier, then choose how to make it:

| Way | What it does | Cost |
| --- | --- | --- |
| Recolor | Changes the colors on every frame | Free |
| Add-on | Puts another sprite on every frame | Free |
| Redraw with AI | Draws a stronger version of the tier before | Shown before you start |
| Draw by hand | Opens a copy in the Sprite editor | Free |

![Making tier 2 with new colors](/learn/shots/upgrades-make.jpg)

## 4. Compare and keep

New looks wait on **Review**, next to the tier they came from. **Lay over** puts one on top of the other. Click **Keep** when you like it.

![The new tier beside the one before](/learn/shots/upgrades-review.jpg)

## Check it worked

The tier's dot turns green on **Upgrades**.

## What shows when a tier is empty

The tier before it. If there is no art at all, the game draws its own. You can send a line to the game before every tier is finished.

## Warnings

- **May be out of date** means you changed the art this tier was made from. Make it again, or click **Keep it as it is**.
- **Falls back to T1** means one animation has no art at this tier yet.
- A different size or number of frames is also marked. You can turn those two off under **Upgrade rules**.

## Skins

**Add a skin** makes a look the player picks, such as Frost. Draw it for as many tiers as you like. The others show the normal look.

## In your game

Export writes each tier as its own sprite, such as `ball.t2`, and writes the levels to `atelier-manifest.json`. Your game needs code that reads those levels before tiers change on their own.
