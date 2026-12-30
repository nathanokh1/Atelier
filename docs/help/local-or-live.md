---
title: Mac app, local app or live site?
summary: The three ways to run Atelier, what each is for, and why your key can seem to vanish.
section: Reference
order: 3
minutes: 2
tags: mac app, desktop, local, live, localhost, website, vercel, preview, update, address, key gone, key missing, re-enter, lost key
---
They're the same Atelier in three places. Each keeps its own keys and projects, so nothing carries over between them.

| | Mac app | Local app | Live site |
| --- | --- | --- | --- |
| Open it | From Applications | `localhost:3000` | `creativephotoeditor.vercel.app` |
| Works when | Always | You've started it in a terminal | Always |
| Version | The one you last installed | The code in your Atelier folder | The latest version merged to `main` |
| Update it | Press **Update Atelier** at the top | Press **Update Atelier** at the top | Press **Update Atelier** at the top, or reload |
| Your key | Encrypted, and kept through updates | Kept for that address and browser | Kept for that address and browser |
| AI drawing with your key | Yes | Yes | Yes |
| Who pays for it | Your Anthropic or OpenAI account | Your Anthropic or OpenAI account | Your Anthropic or OpenAI account |
| How your key gets there | Straight from your computer | Straight from your computer | Through the live site, which doesn't save it |
| Drawing with Claude Code | Yes, starts by itself | Yes | No |
| Connect GitHub | Yes | Yes | No |
| Set up live preview | Yes | No | No |
| Best for | Everyday use | Trying new features | Other computers |

## Why can't Claude Code draw on the live site?

Claude Code talks to a small helper that runs on your computer, and the helper only answers the Mac app and the local app. Drawing with your own key doesn't need it, so that works everywhere.

## Which one am I on?

In a browser, **Settings** says so under **Where your key is kept**. The Mac app has its own window and icon.

## How do I update?

An **Update Atelier** button shows at the top of every page when there's a newer version. Otherwise the same spot shows your version, whether you're on the website or your computer, and **Up to date**. Press it to check again.

The local app closes while it updates, for a minute or two, and the page comes back by itself. Files you've changed in your Atelier folder are left alone. If the update needs to change one of them, it stops and tells you which. If anything goes wrong, you stay on the version you had.

## My key is gone after an update

The Mac app keeps your key through updates. In a browser, updating doesn't delete it either. Check that you're in the same place where you saved it:

1. **The same address.** `localhost:3000`, `127.0.0.1:3000` and `localhost:3001` all count as different places.
2. **The same browser and profile.** Chrome, Safari and the browser inside the Claude app don't share keys. Private windows forget them when closed.
3. **Not a preview link.** Each update can get its own long address, such as `atelier-abc123-….vercel.app`. A new address starts empty, so bookmark the live site instead.

If all three match, look for a setting that clears site data when the browser closes.

## Move your work across

Press **⌘S** on a sprite to save an `.atelier` file, then use **Open file** in the other place. Keys don't move, so add yours again there.
