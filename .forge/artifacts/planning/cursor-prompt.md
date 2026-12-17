# Atelier: Cursor prompt (updated Dec 5, Swift round trip)

You're building Atelier (repo nathanokh1/Atelier). Linear is connected through MCP: team Portfolio, projects Atelier and Bap. The Linear cards are the source of truth. Read each card in full, including comments and Agent notes, before you start it. Mockups: https://claude.ai/artifact/1yWMNyan2PXoc3t4SuU1Fh (the v0.5 row covers the Bap round trip), also as PNGs in .forge/artifacts/.

## How to work
- One card at a time. Move it to In Progress when you start and In Review when you finish. Never move a card to Done; Nathan does that.
- "In Review" means its Done-when list passes. A clickable screen with the real logic missing stays In Progress. Say which parts are left in the comment.
- When you finish a card, leave a short comment: what changed, files touched, how to test it, and anything left over. Make a new card for anything left over instead of quietly growing scope.
- Push to GitHub at the end of every card.
- If a card is unclear or conflicts with another, stop and ask. Don't guess.
- Keep the web app working at every step.

## Order (from Dec 5)
0. **Push everything local to GitHub now.**
1. **The pipeline, in this order:** NOK-226 (handshake and manifest schemas), NOK-195 (Library), NOK-310 (sprite types), NOK-196 (export core), NOK-197 (Swift export: AtelierArt.swift + atelier-art.json + manifest), NOK-165 (AtelierKit).
2. **Bap side, in the Bap repo:** NOK-311 (art inventory test, AtelierKit lookups with coded fallback, DEBUG live preview). Stop and ask Nathan to watch the paddle change in the Simulator before going on.
3. Then NOK-223 (import coded sprites, replace on export), NOK-192, NOK-193, NOK-194, NOK-198.
4. **Make Slice 3 real:** NOK-227 (AI Draft engine), then finish what NOK-291 and NOK-292 left open (see their comments).
5. **Desktop** (Electron), after that: NOK-170, then NOK-230 to NOK-235. Ask Nathan for the signing setup before NOK-233 and NOK-234.

## Rules that apply to every card
- **Platform layer.** Every file open/save, folder access and AI call goes through one small platform interface (files, folders, ai). No feature code calls browser file APIs or provider SDKs directly.
- **No engine names in core.** Engine names (Swift, Unity, Godot) appear only in export format presets, adapters and docs. Core reads and writes only the NOK-226 shapes.
- **The game never breaks.** Every Atelier lookup in a game falls back to the game's coded art. A game with no Atelier files must look exactly as it does today.
- **Linear is for building Atelier only.** Never build anything that creates Linear cards for sprites or slots.
- **Statuses.** Sprite statuses are In game code, Planned, In progress, Ready, Exported, Changed since export. "Draft" only means the AI Draft action.
- **AI proposes, Nathan decides.** AI output, from the app or from agents over MCP, always goes through Review before it touches the Library. Nothing AI-made is ever exported automatically.
- **TypeScript only** in Atelier; Swift only in Bap and AtelierKit. No Python scripts.
- **API keys.** Users add their own keys in Settings › AI providers (NOK-229). On the web they're encrypted in that browser and passed through the API route per request, never stored or logged on the server. On desktop they go in the system keychain. Never in git, never in logs. The Atelier repo is public: check that before every push.
- **Help articles.** Each feature card also gets a short help article in docs/help/ (what it is, requirements, steps).

Start with step 0. Tell me what you find before you change anything.
