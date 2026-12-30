<div align="center">

# GamePilot

**Your games have been recording your life. GamePilot reads it back.**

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

<img src="screenshots/today-header.png" alt="GamePilot Today view with streak, current era and weekly vitals" width="100%">

_Last-seen captures and "where you left off" — see it in motion:_

![GamePilot playthroughs, milestones and field notes demo](screenshots/gp-latest-feature.mov)

</div>

Steam knows your lifetime hours. GOG knows your last-played date. Nobody keeps the part that matters: the Tuesday nights, the month a single game owned you, the backlog title you finally finished at 2 a.m.

GamePilot tracks real sessions across every launcher on your PC and turns them into something you can actually read back: named eras, a persona verdict with the receipts, a memoir for every game, a living diary, your gaming vitals, and a Year in Review that updates all year. It learns what you play and when, and uses that to pick your next game from what you already own, with the reason attached.

And yes, it launches all of them from one place — with screenshots and last-seen captures attached to the games they belong to — so you stop scrolling and start playing.

No account or analytics telemetry. Your library, sessions and biography are stored locally. Optional online features contact the relevant third-party services with the game names or identifiers needed for the request; some Steam features use a small GamePilot Netlify relay to keep the Steam API key out of the app. No AI in the app — everything it "knows" about you is local math on your own data. Windows 10/11, Linux in beta.

## Download

- **Windows (direct):** [GamePilot-Setup.exe](https://github.com/jonnym69-ai/the-gamepilot/releases/latest/download/GamePilot-Setup.exe) — Windows 10/11, auto-updates built in. SmartScreen will warn about the unsigned installer: **More info → Run anyway**.
- **winget / Scoop:** manifests are prepared in [`packaging/`](packaging/README.md) and submitted with each release — `winget install --id Moz.GamePilot` once accepted into winget-pkgs.
- **itch.io:** <https://moz91.itch.io/gamepilot>
- **Linux:** paused — the Steam-only beta needs hardware validation, so no AppImage ships with the current release. The build stays in the tree (`npm run build-electron-linux`) if you want to try it yourself.

Manifests for winget and Scoop live in [`packaging/`](packaging/README.md) and are regenerated each release with `npm run packaging:manifests`.

## What it is

|                              |                                                                                                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **It reads your sessions**   | Real start/end times, session length, time of day, crash recovery and a one-line journal — across every launcher, offline.                                                                     |
| **It writes your story**     | Named eras, month champions, personas with receipts, memoirs, vitals, On This Day and a live Year in Review.                                                                                   |
| **It remembers the moments** | Game Bar, NVIDIA, Windows and Steam captures indexed per game, plus automatic last-seen frames saved at session end — with hide/restore controls for bad shots.                                |
| **It helps you choose**      | Play Next picks from games you already own, finishable-this-weekend backlog, trending player counts, wishlist price history and release alerts.                                                |
| **It launches your PC**      | Steam, Epic, GOG, Battle.net, Riot, itch, Xbox, Ubisoft, Amazon, EA, Rockstar, emulators and manual installs — with owned-not-installed installs, per-game launch args and big-screen TV mode. |
| **It stays local**           | Library, sessions, captures and biography live in `%AppData%\GamePilot` / `~/.config/GamePilot`. No account, no telemetry, exportable and wipeable.                                            |

## Feature tour

| Your story — eras and transitions                                    | Trending in your library                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![Era transitions and your gaming story](screenshots/your-story.png) | ![Live Steam chart rank for your games](screenshots/trending-library.png)      |
| Play Next — pick up where you left off                               | Daily discovery                                                                |
| ![Play Next recommendation](screenshots/play-next.png)               | ![Daily spotlight with live facts](screenshots/daily-spotlight.png)            |
| Can't decide?                                                        | Your top shelf                                                                 |
| ![Picks scored by how you play](screenshots/cant-decide.png)         | ![All-time most played, ranked by your own hours](screenshots/top-shelf.png)   |
| Seasonal shelves                                                     | Backlog Buster                                                                 |
| ![Calendar-aware shelves](screenshots/seasonal-shelf.png)            | ![Perfect Play](screenshots/GamePilot%20Perfect%20Play%20Backlog%20Buster.gif) |
| Library                                                              | Recent activity                                                                |
| ![Your library](screenshots/GamePilot%20Your%20Library%20Today.gif)  | ![Session recaps](screenshots/recent-activity.png)                             |

## What it tracks

- **Real sessions**, not lifetime totals — start, end, length, time of day, across every launcher, offline, with crash recovery and a one-line journal per session
- **Gaming vitals** — a tracker-style readout: tonight's sessions vs rest days, deep runs vs short hops, your usual start time, this week against your own baseline. Descriptive, never judgemental
- **Eras** — when a game takes over your life for a month, it gets named ("The Zomboid Era") and the transition is commemorated
- **Hall of Champions** — the game that won each week, month and year, with hours, longest sitting and share of your play
- **A persona with receipts** — a character-sheet verdict on who you are as a player, built from the games, sessions and hours that actually earned it. Including a roast, because honesty is the point
- **Memoirs** — every game gets an auto-written character sheet: sessions, longest run, which era it belonged to, when you beat it
- **A living diary** — journal notes, first plays, finishes and era changes in one feed, written from real events
- **Habits** — time-of-day heatmaps, weekday patterns, streaks, monthly recaps, On This Day, and a Year in Review (with shareable slides) that's live all year
- **Your Steam achievements** per game, with rarity, alongside your own session record
- Shareable cards for all of it — eras, champions, personas, your year, your library

## What it does with that

- Mood + time picks from your own library — with a reason attached, not a black box ("0 hours in Far Cry 6, because 'probably finished' is not a recognized status")
- "Finishable this weekend" — backlog games whose remaining HowLongToBeat time fits the time you have
- **Trending in your library** — live Steam player counts and global chart rank for games _you own_, not the store chart
- **Friends on this game** — compare your playtime with friends' public Steam libraries from any game's modal
- **Opt-in notifications** — a toast when a friend starts a game you own, or a wishlisted game hits your target price

## And the launcher part

- Scans and launches games across Steam, Epic, GOG, Battle.net, Riot, itch.io, Xbox, Ubisoft, Amazon, EA, Rockstar and manual installs
- "Owned, not installed" — Steam and GOG games you own but haven't installed, with one-click install deep links
- Edit any game's details — sort name, genres, tags, year, developer, cover art — when the scan gets it wrong
- **A wishlist that beats the launchers' own** — every store compared side-by-side, price-history chart built from your own daily checks, buy/wait verdicts, review scores, release countdowns, threshold alerts, drag-to-rank, and a giveaway radar for free-game dumps
- **Every game's modal is a dossier** — memoir, Steam trailers and screenshots, your own local screenshots, achievements, review score, and friends' playtime
- Launch args, alternate executables and attachments per game; merge duplicates across launchers; completion shelves for Now Playing / Beaten / Backlog
- Save backups, rolling session-history backups, an uninstall planner, big-screen TV mode, Discord Rich Presence
- Auto-updates from GitHub releases (Winget and Scoop manifests live in `packaging/`)

### Captures and "last seen"

- Indexes Game Bar, NVIDIA, Windows screenshots and Steam F12 shots, then attributes them to the right game by assignment, Steam app ID, title match or session window
- Keeps a rolling ~90-second frame buffer during sessions and saves up to 3 distinct frames as `gamepilot-auto` captures when a session ends
- Surfaces captures in Play Next "Last seen", recent captures, per-game rows, the post composer and Chronicle artwork
- Auto frames are labelled clearly; any capture can be hidden from GamePilot without deleting the file, with a Settings panel to restore hidden captures

### First-class retro support

- Emulator profiles with **auto-detection** — finds RetroArch, Dolphin, PCSX2, PPSSPP, DuckStation, mGBA and more already on your PC
- **Box art** from the free libretro-thumbnails catalog — your SNES shelf looks like your Steam shelf
- **RetroAchievements** (opt-in) — achievement progress badges on your ROM library
- **BIOS detection** — advisory warnings before a console fails to boot (PS1/PS2/Saturn/Dreamcast and friends)
- **Save/savestate backup** through the same safe backup-and-restore pipeline as PC saves
- Region dedupe — `(USA)/(Europe)/(Japan)` variants collapse into one entry; multi-disc sets stay intact

## What it isn't

- Not a storefront, not a social network, not a Steam skin
- **No generative AI in the product** — the roasts are hand-written lines chosen by real session data, not a chatbot guessing. Built with AI-assisted development tools; the app itself contains none — point me at the API call and I'll eat the issue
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
