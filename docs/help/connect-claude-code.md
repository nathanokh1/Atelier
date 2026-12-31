---
title: Let Claude Code draw for you
summary: Connect Claude Code so it can plan and draw sprites while you work on a game.
section: Connect a game
order: 3
minutes: 4
tags: claude code, agent, mcp, grok, chatgpt, connections, token, server
---
Agents can plan and draw sprites. They can't export, and they can't change a sprite marked Ready. Atelier must be running on this computer.

## 1. Start the agent server

Open **Settings › Connections** and click **Start**. The label changes to **Running**.

## 2. Copy the setup command

Click **Claude Code**, then **Copy setup**.

![The Claude Code setup command](/learn/shots/agents-claude-code.jpg)

> The command holds a private token. Don't share it or put it in a screenshot.

## 3. Run it in the game's folder

Paste the command into a terminal opened in your game's folder. For Bap, `scripts/mac.sh start` in the Atelier folder does this step for you.

## 4. Ask for a sprite

In Claude Code, try: "Use Atelier to draw a 16×8 shield power-up for my project."

It can animate too: "Add a four-frame walk to my knight." The whole animation waits on Review as one card, with its moves already named. Keeping it replaces the frames the sprite has.

## Check it worked

The drawing appears on that project's **Review** page. Nothing reaches the Library until you click **Keep**.
