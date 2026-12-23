---
title: Fix a problem
summary: Common problems and what to do.
section: Reference
order: 6
minutes: 2
tags: help, error, broken, troubleshooting, not working, bug, stuck, missing
---
## My project is gone

Projects live in one browser. Open Atelier in the browser, and at the address, where you made it. See [Saving your work](/help/saving).

## It says Not connected

Atelier hasn't found the game's `atelier-handshake.json`. See [Connect your own game's folder](/help/connect-a-real-game).

## The export button is greyed out

No sprite is ticked. Open one, click **Mark Ready**, then come back.

## I can't draw on a layer

It's locked, or it's a shared part. Look for the lock icon in **Layers**. See [Sprite types](/help/sprite-types).

## AI says "Set up AI first"

There's no key in this browser, or **Use for AI** is unticked in Settings. See [Add your Anthropic key](/help/add-your-ai-key).

## Agents: the server is off

Open **Settings › Connections** and click **Start**. Atelier has to stay running.

## Atelier won't open

In a terminal, run this, then open `http://localhost:3000/home`:

```
~/Projects/Atelier/scripts/mac.sh start
```
