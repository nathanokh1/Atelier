---
title: Local app or live site?
summary: Two copies of Atelier, what each is for, and why your key can seem to vanish.
section: Reference
order: 3
minutes: 2
tags: local, live, localhost, website, vercel, preview, update, address, key gone, key missing, re-enter, lost key
---
They're the same app at two addresses. Your browser keeps separate keys and projects for each address, so nothing carries over between them.

| | Local app | Live site |
| --- | --- | --- |
| Address | `localhost:3000` | `creativephotoeditor.vercel.app` |
| Runs on | Your computer | The internet |
| Works when | You've started it | Always |
| Version | The code in your Atelier folder | The latest version merged to `main` |
| Export to a game folder | Yes | Yes |
| AI drawing with your key (Draft and Generate) | Yes | Yes |
| Who pays for it | Your Anthropic or OpenAI account | Your Anthropic or OpenAI account |
| How your key gets there | Straight from your computer to Anthropic or OpenAI | Through the live site, which passes it on and doesn't save it |
| Drawing with Claude Code or another agent | Yes, with no key saved in Atelier | No |
| Best for | Making art for your game, trying new features | Using Atelier on any computer |

## Why can't Claude Code draw on the live site?

Claude Code talks to a small helper that runs on your computer, and the helper only answers the local app. Drawing with your own key doesn't need it, so that works in both.

## Which one am I on?

**Settings** says so, under **Where your key is kept**.

## My key is gone after an update

Updating Atelier doesn't delete your key. Check that you're in the same place where you saved it:

1. **The same address.** `localhost:3000`, `127.0.0.1:3000` and `localhost:3001` all count as different places.
2. **The same browser and profile.** Chrome, Safari and the browser inside the Claude app don't share keys. Private windows forget them when closed.
3. **Not a preview link.** Each update can get its own long address, such as `atelier-abc123-….vercel.app`. A new address starts empty, so bookmark the live site instead.

If all three match, look for a setting that clears site data when the browser closes.

## Move your work across

Press **⌘S** on a sprite to save an `.atelier` file, then use **Open file** at the other address. Keys don't move, so add yours again there.
