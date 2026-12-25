# Guided upgrades: plan (agreed Dec 25, 2026)

AI suggests upgrade lines, I choose them and see the cost, then it draws one tier at a time and waits for me. Every step saves, so a run can take days. Builds on the upgrade lines that shipped in PR #24 (`core/game/upgrades.ts`, `components/studio/upgrades/`).

Linear: milestone **Slice 6: Guided upgrades**, NOK-435 to NOK-440 (later ideas: NOK-441).
Mockups: `mockups/guided-upgrades/` (PNGs plus `source/*.dc.html`). Live canvas with switchable states: https://claude.ai/artifact/SGX5CQDyykrJxs3uk78EmV

## Decisions and why

| # | Decision | Why |
|---|---|---|
| 1 | **Test AI quality first** (NOK-435): Fire ball and Coin, T2 and T3, each made 3 ways, 12 drawings, $5 cap, scored on 4 checks. | Real AI upgrade drawings are untested. The result decides whether AI may pick Redraw by itself. |
| 2 | **Suggest reads 4 things:** Game Guide, sprite list (sizes, animations, tiers already made), game stats from the handshake, game notes. | That's everything needed to name a stat, levels and a look per tier. |
| 3 | **Thin Game Guide:** a bar offers "Draft Upgrades rules first" (cheap text call, you approve) or "Use these anyway". Never blocks. | Thin rules give generic ideas, but blocking would be annoying. |
| 4 | **No starting art:** shown, unticked. If picked, **parked by default**, with "Draw T1 now". | Bap's burn trail etc. may stay in code. A T1 drawn now could be wasted. |
| 5 | **Order:** one group at a time; inside a group all T2s, then all T3s. | Pieces of one group must look right together, so they move up together. Other groups don't need to wait. |
| 6 | **AI picks the method** per tier (cheapest that fits), marked "(AI pick)". I can change any. | Saves money without extra decisions. If the test fails for Redraw, AI only picks Recolor or Add-on. |
| 7 | **Skip:** the next tier builds on the last one I kept. The game shows the tier before for skipped levels. | Same fallback the game already uses. |
| 8 | **Change an earlier tier:** later tiers get "may be out of date" and optional "Redraw?" steps with a price. Nothing redraws by itself. | No surprise spending. |
| 9 | **Stops:** monthly limit pauses before a drawing it can't pay for; offline pauses; closed mid-drawing asks once to run it again ("may have been charged"); 2 failures in a row pause the run. Keep, Skip, Fix by hand and free Recolor always work. | The run must never lose my place or spend past the limit. |
| 10 | **Keep on the One at a time screen = Keep in Review.** | Nothing should wait in two places. |
| 11 | **Tier descriptions** ("what it should look like") live on the upgrade line's tier. | They belong to the line and outlast the run. The Game Guide keeps rules only. |
| 12 | **Starts from the Upgrades page** only, in the first version. | One way in is simpler. Ask Atelier comes later. |

## The flow

1. **Suggest:** Upgrades page, Guided upgrades, Suggest ideas. One text call. List of ideas with stat, levels (default 0, 10, 25, 40) and a line per tier.
2. **Choose:** tick, edit levels, lines and methods. See the estimated total and the month's limit. Start.
3. **One at a time:** new animation beside the tier it built on. Keep, Redo with a note, Skip, or Fix by hand. The next tier builds on what I kept.
4. **Continue later:** "Continue: 7 of 24 done" on the Upgrades page. Every action saves.

## Build order

| Card | What |
|---|---|
| NOK-435 Guided 0 | Quality test (Nathan, manual). Its verdict sets the Redraw switch in Guided 3. Guided 1 and 2 can be built meanwhile. |
| NOK-436 Guided 1 | Saved run: ideas, picks, the list, step states, interrupted marker, `look` text on tiers. |
| NOK-437 Guided 2 | Suggest screen and prompt, thin-guide check, no-art flag. |
| NOK-438 Guided 3 | Choose screen, method picker, estimate, monthly limit, Start. |
| NOK-439 Guided 4 | One at a time screen. |
| NOK-440 Guided 5 | Continue card, empty state, all stops. |

## Not in the first version

Ask Atelier starting a run, "draw the rest without asking", writing tier descriptions to a file in the game folder (NOK-441).

## Settled while building

What Add-on, Recolor, game notes and "same anchor" mean: see DECISIONS.md, section 6.

## Still open

* The Guided 0 verdict (Redraw on by default, or only when I pick it).
* Which Bap effects become sprites (decided in the Bap chat; parked ideas wait for it).

## Note on the mockups

They use orange as the accent to stand apart from the earlier mockups. Build with the app's own colors and components (see `mockups/README.md` tokens). Money amounts in them are examples only.
