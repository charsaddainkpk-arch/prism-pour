# Prism Pour — Prism Pour Puzzle (HTML5 PWA)

A vanilla-JS, offline-first water sort puzzle. No frameworks, no runtime dependencies, no backend, no tracking.

## Run it
```bash
npm test            # 34 engine/solver/controller tests + 16 save/progress tests (Node 18+)
npm run serve       # http://localhost:8080 (any static server works)
```
Open the app on a phone via the same network address, or deploy the folder to any static host (Vercel, Netlify, GitHub Pages, Firebase Hosting). Service workers need HTTPS or localhost.

## Structure
| File | Responsibility |
| --- | --- |
| `js/engine.js` | Pure rules, solver (DFS + memo), generator (scramble + solver verification) |
| `js/levels.js` | 3,000 level catalogue (4 difficulties), deterministic daily challenges |
| `js/game.js` | Single authoritative game state, input rules, undo/restart/shuffle/hint, animation timeline |
| `js/renderer.js` | Canvas glass/liquid rendering (rim, cylinder shading, highlights, shadows, patterns, streams) |
| `js/audio.js` | WebAudio SFX + ambient loop, vibration |
| `js/store.js` | Versioned save, migrations, corruption recovery |
| `js/progress.js`, `js/achievements.js` | Stars, coins, streaks, achievements |
| `js/main.js` | Screens, input, lifecycle, autosave/restore, settings |
| `js/solver-worker.js`, `js/worker-client.js`, `js/tasks.js` | Generation and solving off the main thread |
| `sw.js`, `manifest.webmanifest` | Offline caching and install support |
| `tests/` | Node test suites |

## Puzzle guarantees
- Every level is generated from a fixed seed (same level = same puzzle on every device).
- Each puzzle is verified before play: the solver must find a move list that replays legally to a solved board, and the list must be long enough to be non-trivial. Only verified puzzles are returned.
- All 3,000 levels were checked in tests (see TESTING.md).
- Difficulty: Easy (3–5 colours), Medium (5–8), Hard (8–11), Expert (11–12). Two empty glasses on every level.
- Daily challenge: one puzzle per local calendar date, 7–9 colours.

## Building an Android APK (not yet produced in this workspace)
The web build is a PWA. Two standard routes:

1. **Trusted Web Activity (recommended, smallest):**
   ```bash
   npm i -g @bubblewrap/cli
   bubblewrap init --manifest https://YOUR-DOMAIN/manifest.webmanifest
   bubblewrap build        # produces app-release-signed.apk / .aab
   ```
   Requires the site to be served over HTTPS. Digital Asset Links must be published at `/.well-known/assetlinks.json` for the app to open fullscreen without a browser bar.
2. **Capacitor wrapper:** `npm i @capacitor/core @capacitor/cli @capacitor/android`, `npx cap init`, `npx cap add android`, copy this folder to `www`, then `npx cap open android` and build from Android Studio.

Signing keys are yours to create and keep. Test on a real device before publishing.
