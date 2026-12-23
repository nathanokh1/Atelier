---
title: See your art in the running game
summary: Export and watch the iPhone Simulator update without a rebuild.
section: Send it to the game
order: 2
minutes: 6
tags: live preview, simulator, xcode, ATELIER_ART_PATH, watching, heartbeat, debug
---
You need a Mac with Xcode, [your game's folder linked](/help/connect-a-real-game) and a sprite marked Ready.

## 1. Run the game in the Simulator

The game must run as a Debug build with `ATELIER_ART_PATH` set to the full path of `Art/Atelier/atelier-art.json`. For Bap, one command does it all:

```
~/Projects/Atelier/scripts/mac.sh bap
```

## 2. Look for Simulator watching

On **Export**, the label turns green within a few seconds.

![Simulator watching](/learn/shots/live-watching.jpg)

## 3. Export

![The Export button](/learn/shots/live-export.jpg)

## Check it worked

Export shows the time and the number of files. The Simulator swaps in your art within about 2 seconds.

![Last export](/learn/shots/live-exported.jpg)

## Update as you draw

Tick **Export on every save while the Simulator is watching**. The sprite still has to be Ready.

## If it says No Simulator watching

- Check that the game is running, and that it's a Debug build.
- Check that `ATELIER_ART_PATH` points into the same folder you linked.
- A real iPhone never uses live preview. It uses the art built into the app, so build again to see changes there.
