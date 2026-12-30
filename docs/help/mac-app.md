---
title: Install the Mac app
summary: Put Atelier in your Applications folder, and update it when you want.
section: Reference
order: 5
minutes: 3
tags: mac app, desktop, install, installer, update, applications, dock, dmg
---
The Mac app is Atelier in its own window. It keeps your key through updates and starts the Claude Code helper for you. It can also [connect GitHub](/help/connect-github), and [start live preview](/help/live-preview), which a browser can't.

## Install it

In a terminal, run this once. It builds the app from the code in your Atelier folder and puts it in Applications, which takes a few minutes.

```
cd ~/Projects/Atelier && npm run desktop:install
```

## Update it

When there's a newer Atelier, an **Update Atelier** button shows at the top of the window. Press it and keep working: the app gets the new version, which takes a few minutes, then closes and opens again by itself. Your key and projects stay.

> An app installed before this button existed needs the command above one more time.

## Bring your work across

The app starts empty, because it doesn't share projects with your browser.

1. Add your key in **Settings**.
2. Connect your game again. See [Connect your own game's folder](/help/connect-a-real-game).
3. For each sprite you want to keep, press **⌘S** in the browser, then use **Open file** in the app.
4. If you use Claude Code, run `claude mcp remove atelier` in your game's folder. Then copy the new setup command from **Settings › Connections** in the app and run it there. The app has its own address and token.

## If it doesn't open

- **"Another program is using port 4320"**: quit the other program, or restart your Mac.
- **macOS asks to use the keychain**: choose **Always Allow**. That's how the app unlocks your saved key.
