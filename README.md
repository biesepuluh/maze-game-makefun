# 🏮 Lantern Deep

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/biesepuluh/maze-game-makefun/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/biesepuluh/maze-game-makefun/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**A dark maze, one lantern, a locked way out.** An entry for the make.fun bounty
[Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

You wake at the bottom of a stone maze with a brass key somewhere in the dark, a
locked exit door leaking green light, and a lantern that is always burning down.
Every corridor you walk is drawn onto your map; every wrong turn costs seconds,
steps, and oil. Rune portals fold the maze in half, spike traps bite on a
rhythm, a caged firefly waits to widen your light — and taking the key wakes
**the Warden**, a crowned shadow that hunts you by pathfinding all the way to
the exit. The escape is a chase: dash through corners, portal across the maze,
and don't look back.

## How to play

- **Explore** — the maze is procedural and seeded; your fog-of-war minimap fills
  in permanently as you walk, with your route left as an amber breadcrumb trail.
- **Find the brass key**, then reach the glowing **EXIT** door. The door is
  padlocked until the key turns, and both are marked on your map once seen.
- **Mind the oil** — the lantern drains constantly. Detour to amber oil flasks
  to refill, or take the dark shortcut and walk nearly blind: at 0% the light
  shrinks to a pulse and the map stops growing.
- **Avoid shadow sentries** (level 2+) — they patrol fixed routes, and a touch
  spills 25% of your oil, adds an 8-second penalty, and throws you back a cell.
  A red **SENTRY NEAR** arrow on the board's edge points at the closest one
  before it slips into your light.
- **Burn a flare** (`F`, −12% oil) — a burst of light that permanently reveals
  a wide circle of maze on your map. Trade oil now for knowing which way the
  key corridor bends, or save it and explore blind.
- **Leave chalk arrows** (`C`) — mark a corridor with a chalk arrow pointing
  the way you travelled, shown on the floor and the minimap. Stock is limited
  per level (6–12); press `C` on an old mark to pick the chalk back up and
  move it.
- **Step through rune portals** (level 2+) — paired spinning cyan rings far
  apart. Stepping in teleports you to the twin ring: a shortcut to the key
  corridor, or a one-way trip into unmapped dark. Both rings are marked on
  your map once seen, with a short cooldown so you cannot bounce.
- **Time the spike traps** — steel teeth cycle up and down on a fixed
  rhythm (red tips when deadly). Cross while they sleep, or pay 10% oil and
  a 3-second penalty. Marked ✕ on the map once explored.
- **Rescue the firefly** — one caged firefly per depth, hidden in a dead
  end. Free it and three glowing companions orbit your lantern for the rest
  of the run, widening your light and map reveal.
- **👹 Survive the Warden** — picking up the brass key wakes the Warden, a
  horned boss-shadow twice a sentry's size. It re-paths to you with A* every
  0.7s and never stops; its distance is shown in the HUD, on the minimap, and
  in a red label over its crown. A touch spills 30% oil and adds 10 seconds.
  It is a touch slower than you — corners, portals, and the dash break its line.
- **💨 Shadow Dash** (`Shift` / `E`, 3.5s cooldown) — burst up to 3 cells the
  way you face, leaving teal ghost afterimages and brief invulnerability.
  Walls still stop you, so aim down an open corridor. The HUD shows READY or
  the recharge timer.
- **⛩ Claim a Relic Shrine blessing** — one torii shrine per depth, hidden in
  a dead end. Stand on it and press `1` Bright Lantern (wider light), `2`
  Swift Boots (+28% speed — outrun the Warden), or `3` Ward Shield (a violet
  bubble that eats one sentry/Warden hit). One blessing per run, worth +500.
- **Race the clock** — score falls with time, steps, and penalties, and rises
  with leftover oil. Finish under par with no sentry hits for three stars.
  Best times and campaign stars per level are saved on your device and shown
  on the title screen (★ per level, 15 to collect).

## Controls

| Input | Action |
| --- | --- |
| `WASD` / arrow keys (hold) | Walk cell to cell |
| Click a lit / explored cell | Auto-route there (A* pathfinding, route flashes) |
| `Shift` / `E` | Shadow Dash — burst 3 cells forward (3.5s cooldown) |
| `1` / `2` / `3` | At a Relic Shrine: Bright Lantern / Swift Boots / Ward Shield |
| `F` | Burn a flare (−12% oil, reveals a wide circle on the map) |
| `C` | Drop / reclaim a chalk arrow mark (limited stock) |
| `P` / `Esc` | Pause |
| `R` | Restart level |
| `M` | Mute |
| `Enter` | Start / next level |

## Levels

Five seeded campaign depths — The Damp Entry (15×15, teal and dripping),
Moss Galleries (19×19, bright moss), The Sunken Vault (23×23, deep blue),
Ember Descent (27×27, orange ember seams in the stone), Heart of the Deep
(31×31, violet crystal) — each with its own palette, more loops, flasks,
chalk, spike traps, rune portals, and sentries the deeper you go, plus an **Endless**
mode that keeps growing from a shareable seed. Mazes are carved with a
recursive backtracker and extra loop walls, so alternate routes make oil
detours and sentry dodges real decisions.

## Run it

No build step, no dependencies, no network: open `game/index.html` in a
browser, or serve it locally:

```sh
node serve.ts   # then open http://localhost:8080
```

Screenshot scenes are deterministic: `?shot=cover|title|key|finish&seed=7`
(see `shots.json`) — cover stages the Warden mid-hunt with dash afterimages,
the claimed shrine, portal, spikes and open EXIT in one frame. Sound is
procedural WebAudio (steps, key, flask, door, sentry hit, Warden roar, dash
whoosh, shrine chime, finish fanfare, dripping-cave ambience) and starts on
first input.

## Layout

```
game/index.html      page shell (canvas + status line)
game/styles.css      page styling
game/src/config.js   levels, palette, tuning constants
game/src/random.js   seeded RNG (mulberry32) and cell noise
game/src/maze.js     maze generation, loop carving, A*, BFS distances
game/src/world.js    level state: key/door/flask/sentry/portal/spike/firefly placement, fog, score
game/src/render.js   stone maze, lantern light, portals, spikes, fireflies, minimap, HUD, screens
game/src/input.js    keyboard walking and click-to-route
game/src/audio.js    procedural WebAudio sound bank
game/src/main.js     game loop, movement rules, screenshot scenes
main.ts              make.fun entry hand-in (copies game/ + screenshots/, writes dossier)
vendor/makefun-game.ts  vendored make.fun dossier library (unmodified)
screenshots/         01-cover.jpg … 04-finish.jpg (1280×720)
shots.json           screenshot scene definitions
```

MIT licensed — see `LICENSE`.
