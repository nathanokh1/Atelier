---
title: Connect GitHub
summary: Download a game from GitHub, keep it up to date, and send your art back.
section: Connect a game
order: 4
minutes: 4
tags: github, repo, repository, download, clone, sync, get latest, branch, push, pull, git, atelier-art
---
You need Atelier on your own computer: the Mac app, or the local app on Windows or a Mac. The live site can't do this. Atelier uses GitHub's own free tool, `gh`, and tells you where to get it if it's missing.

## 1. Choose From GitHub

On a new project, click **From GitHub**. If you aren't signed in, click **Sign in to GitHub**. Atelier shows a code to type on GitHub's page, and never sees your password.

## 2. Pick your game

Click it in the list. In the Mac app, click **Choose where to put it**. In the local app, check **Folder to put it in**, then click **Put it here**. The game gets a folder of its own there. If it's already there, Atelier uses that copy.

![Picking a game from GitHub](/learn/shots/github-pick.jpg)

Atelier downloads the game, finds its sprites and fills your Library. If the game has never met Atelier, it shows the [one-time setup](/help/connect-a-real-game).

## Is it a Unity, Godot or Unreal game?

Atelier downloads it, reads its notes for your [Game Guide](/help/game-guide) and tells you when GitHub has something new. It can't put art into the game by itself yet: open a sprite, choose **Export** to save a PNG, and add it to your game.

## Already have the folder?

[Connect the folder](/help/connect-a-real-game) first. Then click **Connect GitHub** on Overview, or in the project's **…** menu.

## Check it worked

**Overview** names your GitHub project under **Your game**.

![GitHub connected, with new changes](/learn/shots/github-connected.jpg)

## Get the latest

Atelier checks GitHub when you open Overview. When there's something new, click **Get latest**. If you have changes that aren't committed, it stops and tells you, so nothing is lost.

## Send your art back

1. Export your sprites, so they're in the game's folder.
2. Click **Send art to GitHub** and say yes.
3. Open the link to look the art over, then merge it on GitHub.

Your art goes to its own branch, `atelier-art`. The game on GitHub doesn't change until you merge it.
