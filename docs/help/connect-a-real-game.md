---
title: Connect your own game's folder
summary: Link the real folder so exports land in your game with no zip files.
section: Connect a game
order: 2
minutes: 6
tags: bap, folder, xcode, developer step, ATELIER.md, atelierkit, swift, chrome, permission
---
You need Chrome or Edge, and a Swift game. The game needs one developer step before Atelier can read its art.

## 1. Do the developer step once

On the project's **Overview**, click **Connect a game**, then **Link game to project**. Click **Copy ATELIER.md** and give it to whoever builds the game, or to their AI. It explains how to add AtelierKit and write `atelier-handshake.json`.

![The Copy ATELIER.md button](/learn/shots/folder-developer.jpg)

> Bap already has this step done, on its `nok-311-atelier-hook` branch.

## 2. Choose the folder

Click **Choose Art/Atelier** and pick the `Art/Atelier` folder inside the game's own folder. In the Mac file picker you can press **⌘⇧G** and paste the path.

![The Choose Art/Atelier button](/learn/shots/folder-choose.jpg)

## 3. Allow editing

Chrome asks if Atelier can edit files in that folder. Allow it, or exports can't be saved there.

## Check it worked

You see **Connected**, the number of sprites, and **Linked** with the folder's name.

![A linked folder](/learn/shots/folder-linked.jpg)

## If it doesn't work

- **Not connected:** you may have picked the wrong folder. It must hold `atelier-handshake.json`. Click **Check for atelier-handshake.json** after fixing it.
- **Read only until you allow writing:** Chrome forgets the permission after a restart. Export again and allow it.
- **No Choose button:** this browser can't link folders. Use Chrome or Edge.
