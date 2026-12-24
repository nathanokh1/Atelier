---
title: Connect your own game's folder
summary: Choose your game's folder once. Atelier finds the art and sets up the rest.
section: Connect a game
order: 2
minutes: 3
tags: bap, folder, xcode, github, repo, setup, ATELIER.md, atelierkit, claude code, branch, swift, chrome, permission, link
---
You need the Mac app, Chrome or Edge, and a Swift game. Is the game on GitHub and not on this computer yet? Use [Connect GitHub](/help/connect-github) instead.

## 1. Choose your game's folder

On the project's **Overview**, click **Folder on this computer**. Pick the game's main folder, the one with the whole project in it. You can also drag the folder onto the card.

![The Folder on this computer button](/learn/shots/folder-choose.jpg)

If your browser asks, let Atelier edit files in that folder. It only writes there when you export.

> For Bap, pick the `bap` folder. Its setup is already done, on the `nok-311-atelier-hook` branch.

## 2. Wait a moment

Atelier finds the game's art, reads its sprites and colors, and fills your Library.

## Check it worked

You see a green **Connected**, and a line for each thing that's hooked up.

![A connected game](/learn/shots/folder-linked.jpg)

From here you can also [connect GitHub](/help/connect-github), [set up live preview](/help/live-preview) and [write the Game Guide](/help/game-guide).

## If it says "needs a one-time setup"

The game hasn't met Atelier before. You do this once per game.

**In the Mac app,** click **Set it up with Claude Code**. You need Claude Code installed and signed in.

- Your game has to be in Git, with nothing uncommitted.
- Atelier shows you the folder and asks before it starts.
- Claude works on a new branch called `atelier-setup`, so your current branch stays as it is.
- It takes several minutes and uses your Claude plan. You can press **Stop** at any time.

When it's done, Atelier connects and tells you what changed. Merge the branch when you're happy with it.

**In a browser, or with another AI:**

1. Click **Copy for Claude Code**, or **Copy for another AI**.
2. Open your AI in the game's folder and paste.
3. Leave Atelier open. It connects by itself when your AI is done.

## If it doesn't work

- **More than one game:** you picked a folder that holds several games. Pick one game's own folder.
- **Can't connect yet:** only Swift games can connect so far.
- **Allow saving:** some browsers forget the permission after a restart. Click it to allow saving again.
- **The game's art changed:** run the game's setup step again, then click **Check for new art**.
