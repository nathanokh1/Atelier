---
title: Install the Mac app
summary: Put Atelier in your Applications folder, and update it when you want.
section: Reference
order: 5
minutes: 3
tags: mac app, desktop, install, installer, update, applications, dock, dmg
---
The Mac app is Atelier in its own window. It keeps your key through updates and starts the Claude Code helper for you. It can also [connect GitHub](/help/connect-github), and [start live preview](/help/live-preview), which a browser can't.

## Install or update it

In a terminal, run this. It builds the app from the code in your Atelier folder and puts it in Applications, which takes a few minutes.

```
cd ~/Projects/Atelier && npm run desktop:install
```

Run the same command again to update. Your key and projects stay.

> The app doesn't update itself yet.

## Bring your work across

The app starts empty, because it doesn't share projects with your browser.

1. Add your key in **Settings**.
2. Connect your game again. See [Connect your own game's folder](/help/connect-a-real-game).
3. For each sprite you want to keep, press **⌘S** in the browser, then use **Open file** in the app.
4. If you use Claude Code, run `claude mcp remove atelier` in your game's folder. Then copy the new setup command from **Settings › Connections** in the app and run it there. The app has its own address and token.

## If it doesn't open

- **"Another program is using port 4320"**: quit the other program, or restart your Mac.
- **macOS asks to use the keychain**: choose **Always Allow**. That's how the app unlocks your saved key.
