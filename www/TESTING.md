# Testing report — Prism Pour v1.0.0

Environment: Linux sandbox, Node 20, headless Chromium (Playwright) with a 390×844 mobile emulation, 2× device scale.
**Not tested:** real Android hardware, real touch latency, low-end 4 GB devices, Safari/iOS, Lighthouse/PWA audit score. Those need a device run before release.

## Automated (`npm test`)
| Suite | Result |
| --- | --- |
| Pour rules (matching, capacity, empty glass, pointless moves, invalid reasons) | pass |
| Solver on hand-made boards and unsolvable boards (no crash) | pass |
| Generator: structure, solve-verified, replay, non-trivial, no pre-solved starts | pass |
| **All 3,000 levels** generate, validate and replay | pass; slowest level 113 ms in Node |
| Determinism (same level → same puzzle), daily uniqueness per date | pass |
| Controller: tap select/deselect, invalid feedback, animation locks input, undo/restart exact restore, shuffle undoable, hint legal, stale hints discarded, win fires once, flush | pass |
| Save: round-trip, corrupt save backed up and reset, v1→v2 migration, newer-version rejection | pass |
| Progress: stars, rewards, replay pays nothing, streaks, coins, achievements unlock once | pass |

Total: 29 engine/controller tests and 11 progress/save tests, all passing.

## Browser end-to-end (headless Chromium, mobile emulation)
- Home and game screens render with no console or page errors.
- **Full level played through the real UI** (8 pours tapped on the canvas) → win overlay appeared, 8/8 moves, 3 stars, +25 coins, achievements unlocked.
- **Refresh mid-level:** after one pour and a page reload, "Continue" restored the level with the move count intact.
- **Offline:** after the service worker installed, the app reloaded with the network disabled and rendered normally.

## Bugs found and fixed during testing
1. Scramble produced no mixing (solved boards have no legal non-trivial moves). Replaced with generalized partial moves, validated by the solver.
2. Colour count dropped at band boundaries (Medium→Hard). Smoothed the progression.
3. Gradient cache keyed without tube x-position would paint every glass with the first glass's shading. Fixed the key.
4. Pause → Restart was rejected because the game was still paused. Now unpauses first.
5. Replays of completed levels paid coins and inflated win counts. Replays now only update the best record.
6. Listeners from a replaced game could update the current screen. Listeners now ignore stale games.
7. Hints returned a random legal move for dead-end positions with no warning. Now reported as dead ends with a refund.
8. Fast taps during a pour animation were lost or replayed in the wrong state. Replaced the queue with immediate snap-to-end.
9. Daily streak showed a stale value after a missed day. Now computed from the last play date.
10. 'Played' counted replays. Now counted once per level.
11. Tutorial guidance could loop through its own change events. Guidance now refreshes once per state version.

## Known limitations (honest)
- A tap made during a pour animation (about 0.5–1 s) finishes that animation at once, then acts. No taps are lost. The trade-off: the pour visual is cut short. Pause, restart and undo stay disabled while a pour animates.
- Stars use the solver's solution length as par, not a proven minimum-move count.
- Hints: about half of random mid-game positions are proven dead ends (no solution exists). The hint says so, refunds the coins, and suggests undo. The solver never ran out of budget on the boards tested.
- "Realistic 3D" is a canvas 2.5D rendering: gradients, rim ellipses, specular strokes and shadows. It is not WebGL.
- No rewarded ads or purchases are implemented. Monetization is excluded in this build.
- Shuffle reorders glasses; it does not change the puzzle.
- Not run on iOS Safari or on real Android devices. Haptics only work where the browser supports `navigator.vibrate`.

## Coin items (extra glass and skip)

- **Extra glass** (20 coins, once per level): adds one empty glass. The glass is kept through undo, restart and saved progress. Refused while a pour animates and on a finished level. Browser test (390×844): 5→6 glasses, 200→180 coins, button disabled after use, and the 3×2 layout renders correctly.
- **Skip level** (50 coins on every difficulty): asks for confirmation, unlocks the next level, and gives no stars, coins or best record. Daily challenges can't be skipped. Browser test: 200→150 coins on an Easy level, next level opened, no completion record added, saved session cleared.
- **Limits:** the tests cover game logic and one browser run. Undo of a move made after the extra glass was added still needs a manual check on a phone.
- **Fixed during this work:** the board kept its old layout after a glass was added, so the new glass was missing from the screen. The renderer now re-lays out whenever the glass count changes.
