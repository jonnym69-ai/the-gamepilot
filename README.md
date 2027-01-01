<div align="center">

<img src="screenshots/mascot.png" alt="GamePilot mascot" width="140">

# GamePilot

**All your games. One story.**

_Unify every launcher, revisit your past playthroughs, and stop staring at an endless backlog._

A private, local-first gaming biography and launcher for Windows. Real sessions across Steam, Epic, GOG, Battle.net, itch, Xbox, emulators and manual installs — turned into eras, personas, memoirs, vitals, smart picks and shareable stories.

<p>
  <a href="https://github.com/jonnym69-ai/the-gamepilot/releases/latest/download/GamePilot-Setup.exe">
    <img src="https://img.shields.io/badge/Download-Windows%2010%2F11-0078D4?style=for-the-badge&logo=windows&logoColor=white" alt="Download GamePilot-Setup.exe for Windows">
  </a>
  <a href="https://moz91.itch.io/gamepilot">
    <img src="https://img.shields.io/badge/Get%20it%20on-itch.io-FA5C5C?style=for-the-badge&logo=itchdotio&logoColor=white" alt="Get it on itch.io">
  </a>
</p>

<p>
  <a href="https://github.com/jonnym69-ai/the-gamepilot/releases/latest"><img src="https://img.shields.io/github/v/release/jonnym69-ai/the-gamepilot?label=release&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/jonnym69-ai/the-gamepilot/actions/workflows/ci.yml"><img src="https://github.com/jonnym69-ai/the-gamepilot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-3a63d8?style=flat-square" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT license">
</p>

<img src="screenshots/readme-hero.jpg" alt="GamePilot — all your games, one story" width="100%">

_Last-seen captures and "where you left off" — see it in motion:_

![GamePilot last-seen captures demo](screenshots/gp-latest-feature.mov)

**New here?** → [Quick start guide & FAQ](https://jonnym69-ai.github.io/the-gamepilot/) — what it is, setup in 5 minutes, and answers to the usual questions.

</div>

Steam knows your lifetime hours. GOG knows your last-played date. Nobody keeps the part that matters: the Tuesday nights, the month a single game owned you, the backlog title you finally finished at 2 a.m.

GamePilot tracks real sessions across every launcher on your PC and turns them into something you can actually read back — and it launches all of it from one place.

No account, no telemetry, no AI in the app. Your library, sessions and story live in a folder on your PC. Windows 10/11, Linux in beta.

## Download

- **Windows:** [GamePilot-Setup.exe](https://github.com/jonnym69-ai/the-gamepilot/releases/latest/download/GamePilot-Setup.exe) — one click, auto-updates built in. SmartScreen will warn about the unsigned installer: **More info → Run anyway**.
- **itch.io:** <https://moz91.itch.io/gamepilot>
- **winget / Scoop:** manifests are prepared in [`packaging/`](packaging/README.md) and submitted with each release — `winget install --id Moz.GamePilot` once accepted.
- **Linux:** paused — the Steam-only beta needs hardware validation, so no AppImage ships with the current release. The build stays in the tree (`npm run build-electron-linux`) if you want to try it yourself.

## What you get

- **Your story, written for you** — named eras ("The Zomboid Era"), month champions, a persona verdict with receipts, a memoir for every game, a living diary, and a Year in Review that's live all year
- **Gaming vitals** — tonight vs your rest days, deep runs vs short hops, your usual start time, this week against your own baseline
- **Picks with reasons** — Play Next chooses from games you already own ("0 hours in Far Cry 6, because 'probably finished' is not a recognized status"), plus finishable-this-weekend backlog and trending-in-your-library charts
- **Every game's dossier** — memoir, trailers, achievements, your own screenshots and last-seen captures, friends' playtime, playthroughs, milestones, field notes, and reviews with pros and cons
- **Captures that remember** — Game Bar, NVIDIA, Windows and Steam shots indexed per game, plus automatic last-seen frames at session end
- **A real launcher** — Steam, Epic, GOG, Battle.net, Riot, itch, Xbox, Ubisoft, Amazon, EA, Rockstar, emulators and manual installs; owned-not-installed installs, per-game launch args, big-screen mode, Discord Rich Presence
- **First-class retro** — emulator auto-detection, box art, RetroAchievements, BIOS checks, save backups
- **Shareable cards** — eras, champions, personas, your year, your library

<details>
<summary><strong>Full feature tour</strong> (screenshots)</summary>

| The chronicle — your history as yearly volumes                                                              | Trending in your library                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| ![Chronicle bookshelf](screenshots/Chronicle%20highlight%20bookshelf.png)                                   | ![Live Steam chart rank for your games](screenshots/trending-library.png)                                  |
| Every game's dossier — stats, notes and captures                                                            | Daily discovery                                                                                            |
| ![Game modal with stats, notes and captures](screenshots/Game%20modal%20stats%20notes%20and%20captures.png) | ![Daily spotlight with live facts](screenshots/daily-spotlight.png)                                        |
| Your library, unified across every launcher                                                                 | Activity — recaps, trending and captures                                                                   |
| ![Library view](screenshots/Library%20View%20unified%20mention.png)                                         | ![Activity tab](screenshots/Activity%20Tab%20trending%20last%20played%20%26%20captures.png)                |
| Discover — what's free and what's next                                                                      | Captures that remember — last-seen frames from every session                                               |
| ![Discover tab](screenshots/Discover%20Tab%20Free%20Games%20section.png)                                    | ![Chronicle story with auto capture](screenshots/Chronicle%20story%20highlight%20%26%20auto%20capture.png) |

</details>

## What it isn't

- Not a storefront, not a social network, not a Steam skin
- **No generative AI in the product** — the roasts are hand-written lines chosen by real session data. Built with AI-assisted development tools; the app itself contains none
- Doesn't sell anything — there's one build and everything in it is free
- Your data is a folder of files on your PC (`%AppData%\GamePilot` / `~/.config/GamePilot`), readable and deletable
- A one-person project — expect rough edges. Bugs and requests genuinely welcome in issues or the itch comments

## Development

Electron + React (Vite). The renderer also runs standalone for UI work.

```bash
npm install
npm start                 # dev server on :3000

npm run format:check
npx eslint src --max-warnings 0
npx jest --ci             # ~1400 tests
npm run build             # production renderer build

npm run build-electron-win   # packages installer to ~/gamepilot-dist/
```

## License

MIT. Read the code, verify the privacy claims, build it yourself.
