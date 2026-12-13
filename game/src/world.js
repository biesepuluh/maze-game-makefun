// Level state and rules: where the key, locked exit, oil flasks and shadow
// sentries go, what the lantern reveals, and how a run is scored.
// No drawing here — render.js only reads this state.
import { TUNING, levelConfig } from './config.js';
import { generateMaze, findPathAStar, solveDistance, cellIndex, cellAt, isDeadEnd } from './maze.js';
import { makeSeededRandom, shuffled } from './random.js';

export function createLevelState(levelIndex, seed) {
  const config = levelConfig(levelIndex);
  const mazeSeed = seed * 100003 + levelIndex * 7919 + 17;
  const maze = generateMaze(config.size, config.size, mazeSeed, config.loops);
  const random = makeSeededRandom(mazeSeed ^ 0x9e3779b9);
  const start = cellAt(maze, 0, maze.height - 1);
  const placement = placeKeyAndDoor(maze, start, random);
  const state = {
    levelIndex,
    config,
    seed,
    maze,
    start,
    exit: placement.exit,
    key: placement.key,
    flasks: placeOilFlasks(maze, start, placement, config.flasks, random),
    sentries: spawnSentries(maze, start, placement, config.sentries, random),
    portals: placePortals(maze, start, placement, config.portals || 0, random),
    spikes: placeSpikes(maze, start, placement, config.spikes || 0, random),
    firefly: placeFirefly(maze, start, placement, random),
    shrine: placeShrine(maze, start, placement, random),
    // The Warden sleeps until the brass key turns, then hunts the player
    // through the maze by A* — the escape becomes a chase sequence.
    warden: { active: false, x: placement.key.x, y: placement.key.y, cell: placement.key, path: [], repathFor: 0, stunFor: 0 },
    dashCooldownFor: 0,
    dashGhosts: [],
    buff: null, // 'bright' | 'swift' | 'ward' from the Relic Shrine
    wardShield: false,
    hasFirefly: false,
    portalCooldown: 0,
    portalsUsed: 0,
    spikeHits: 0,
    spikeImmuneFor: 0,
    player: {
      cell: start, x: start.x, y: start.y, target: null, path: [],
      facing: 1, lastDir: { dx: 1, dy: 0 },
    },
    // Route tools: chalk stock for this level, marks on the floor, and
    // the flare's fading burst of light after it is burned.
    chalkLeft: config.chalk,
    chalkMarks: [],
    flareFor: 0,
    flaresUsed: 0,
    explored: new Set(),
    seenPickups: new Set(),
    trail: [cellIndex(maze, start.x, start.y)],
    trailSet: new Set([cellIndex(maze, start.x, start.y)]),
    hasKey: false,
    keyTaken: false,
    oil: 100,
    time: 0,
    steps: 0,
    penaltySeconds: 0,
    sentryHits: 0,
    invulnerableFor: 0,
    toast: '',
    toastFor: 0,
    routeFlash: [],
    routeFlashFor: 0,
    finished: false,
    demoFrozen: false,
  };
  revealAroundPlayer(state);
  return state;
}

// Exit = far from the start. Key = a real detour: far from the start and not
// on the doorstep of the exit, dead ends preferred so finding it feels earned.
export function placeKeyAndDoor(maze, start, random) {
  const fromStart = solveDistance(maze, start);
  let exit = start;
  let bestExitScore = -1;
  for (const cell of maze.cells) {
    const d = fromStart[cellIndex(maze, cell.x, cell.y)];
    const score = d + (isDeadEnd(maze, cell) ? 6 : 0) + random() * 4;
    if (score > bestExitScore) {
      bestExitScore = score;
      exit = cell;
    }
  }
  const fromExit = solveDistance(maze, exit);
  let key = start;
  let bestKeyScore = -1;
  for (const cell of maze.cells) {
    if (cell === exit || cell === start) continue;
    const dStart = fromStart[cellIndex(maze, cell.x, cell.y)];
    const dExit = fromExit[cellIndex(maze, cell.x, cell.y)];
    if (dExit < 7) continue; // the key is a journey, not a doormat
    const detour = dStart + dExit;
    const score = detour + (isDeadEnd(maze, cell) ? 14 : 0) + random() * 10;
    if (score > bestKeyScore) {
      bestKeyScore = score;
      key = cell;
    }
  }
  return { exit, key };
}

// Oil flasks sit off the direct line: refuelling is a route decision,
// trading timer seconds now against a bright lantern later.
export function placeOilFlasks(maze, start, placement, count, random) {
  const fromStart = solveDistance(maze, start);
  const taken = new Set([
    cellIndex(maze, start.x, start.y),
    cellIndex(maze, placement.exit.x, placement.exit.y),
    cellIndex(maze, placement.key.x, placement.key.y),
  ]);
  const candidates = shuffled(random, maze.cells.filter((cell) => {
    const d = fromStart[cellIndex(maze, cell.x, cell.y)];
    return d >= 6 && !taken.has(cellIndex(maze, cell.x, cell.y));
  }));
  const flasks = [];
  for (const cell of candidates) {
    if (flasks.length >= count) break;
    if (flasks.some((f) => Math.abs(f.cell.x - cell.x) + Math.abs(f.cell.y - cell.y) < 5)) continue;
    flasks.push({ cell, taken: false });
  }
  return flasks;
}

// Shadow sentries patrol a fixed A* route between two distant cells.
// Touching one spills lantern oil and costs time — wrong turns have a price.
export function spawnSentries(maze, start, placement, count, random) {
  const fromStart = solveDistance(maze, start);
  const sentries = [];
  const candidates = shuffled(random, maze.cells.filter((cell) =>
    fromStart[cellIndex(maze, cell.x, cell.y)] >= 9 &&
    cell !== placement.exit && cell !== placement.key));
  for (const home of candidates) {
    if (sentries.length >= count) break;
    if (sentries.some((s) => Math.abs(s.home.x - home.x) + Math.abs(s.home.y - home.y) < 7)) continue;
    const far = candidates.find((cell) =>
      Math.abs(cell.x - home.x) + Math.abs(cell.y - home.y) >= 8 &&
      findPathAStar(maze, home, cell).length >= 8);
    if (!far) continue;
    const route = [home, ...findPathAStar(maze, home, far)];
    sentries.push({
      home, route, routeAt: 0, direction: 1,
      x: home.x, y: home.y, speed: TUNING.sentryCellsPerSecond * (0.9 + random() * 0.35),
    });
  }
  return sentries;
}

// Rune portals: paired cyan rings far apart. Stepping in teleports you to
// the twin ring — a shortcut if you dare, a trap if the far side is dark.
export function placePortals(maze, start, placement, pairs, random) {
  const fromStart = solveDistance(maze, start);
  const taken = new Set([start, placement.exit, placement.key]);
  const candidates = shuffled(random, maze.cells.filter((cell) =>
    !taken.has(cell) && fromStart[cellIndex(maze, cell.x, cell.y)] >= 7));
  const portals = [];
  for (const a of candidates) {
    if (portals.length >= pairs * 2) break;
    if (portals.some((p) => Math.abs(p.cell.x - a.x) + Math.abs(p.cell.y - a.y) < 6)) continue;
    const b = candidates.find((cell) => cell !== a &&
      Math.abs(cell.x - a.x) + Math.abs(cell.y - a.y) >= maze.width * 0.55 &&
      !portals.some((p) => Math.abs(p.cell.x - cell.x) + Math.abs(p.cell.y - cell.y) < 6));
    if (!b) continue;
    const id = portals.length / 2;
    portals.push({ cell: a, pair: id }, { cell: b, pair: id });
  }
  return portals;
}

// Spike traps: steel teeth that cycle up and down on a fixed rhythm.
// Cross while they sleep, or pay oil and seconds.
export function placeSpikes(maze, start, placement, count, random) {
  const fromStart = solveDistance(maze, start);
  const taken = new Set([start, placement.exit, placement.key]);
  const candidates = shuffled(random, maze.cells.filter((cell) =>
    !taken.has(cell) && fromStart[cellIndex(maze, cell.x, cell.y)] >= 5));
  const spikes = [];
  for (const cell of candidates) {
    if (spikes.length >= count) break;
    if (spikes.some((s) => Math.abs(s.cell.x - cell.x) + Math.abs(s.cell.y - cell.y) < 4)) continue;
    spikes.push({ cell, phase: random() * TUNING.spikeCycleSeconds });
  }
  return spikes;
}

export function spikesUp(state, spike) {
  return ((state.time + spike.phase) % TUNING.spikeCycleSeconds) < TUNING.spikeUpSeconds;
}

// One caged firefly per depth: rescue it and it orbits your lantern,
// widening the light for the rest of the run.
export function placeFirefly(maze, start, placement, random) {
  const fromStart = solveDistance(maze, start);
  const taken = new Set([start, placement.exit, placement.key]);
  const candidates = shuffled(random, maze.cells.filter((cell) =>
    !taken.has(cell) && fromStart[cellIndex(maze, cell.x, cell.y)] >= 6 && isDeadEnd(maze, cell)));
  return { cell: candidates[0] || placement.key, taken: false };
}

// One Relic Shrine per depth, in a dead end off the key route: stand on
// it and choose 1) Bright Lantern 2) Swift Boots 3) Ward Shield.
export function placeShrine(maze, start, placement, random) {
  const fromStart = solveDistance(maze, start);
  const taken = new Set([start, placement.exit, placement.key]);
  const candidates = shuffled(random, maze.cells.filter((cell) =>
    !taken.has(cell) && fromStart[cellIndex(maze, cell.x, cell.y)] >= 7 && isDeadEnd(maze, cell)));
  return { cell: candidates[1] || candidates[0] || placement.key, used: false };
}

export function lanternRadius(state) {
  const base = state.oil > 0 ? TUNING.lanternRadiusCells : TUNING.darkRadiusCells;
  return base + (state.hasFirefly ? TUNING.fireflyLightBonusCells : 0)
    + (state.buff === 'bright' ? TUNING.shrineLightBonusCells : 0);
}

// Explored cells stay dimly known forever (the minimap fills in);
// only the lantern's current radius is bright.
export function revealAroundPlayer(state) {
  revealAroundCell(state, state.player.cell,
    TUNING.revealRadiusCells + (state.hasFirefly ? 0.9 : 0));
}

export function revealAroundCell(state, centre, radius) {
  const r = Math.ceil(radius);
  for (let y = centre.y - r; y <= centre.y + r; y++) {
    for (let x = centre.x - r; x <= centre.x + r; x++) {
      const cell = cellAt(state.maze, x, y);
      if (!cell) continue;
      const dx = x - centre.x;
      const dy = y - centre.y;
      if (dx * dx + dy * dy <= radius * radius) {
        state.explored.add(cellIndex(state.maze, x, y));
      }
    }
  }
  noteSeenPickups(state);
}

export function noteSeenPickups(state) {
  const seen = (cell) => state.explored.has(cellIndex(state.maze, cell.x, cell.y));
  if (seen(state.key)) state.seenPickups.add('key');
  if (seen(state.exit)) state.seenPickups.add('exit');
  state.flasks.forEach((flask, i) => {
    if (seen(flask.cell)) state.seenPickups.add('flask' + i);
  });
  state.portals.forEach((portal, i) => {
    if (seen(portal.cell)) state.seenPickups.add('portal' + i);
  });
  if (state.firefly && seen(state.firefly.cell)) state.seenPickups.add('firefly');
  if (state.shrine && seen(state.shrine.cell)) state.seenPickups.add('shrine');
}

// Burn 12% of the lantern's oil as a flare: a wide circle of the maze is
// revealed on the map for good, and the burst lights the board for a few
// seconds. Knowing where the key corridor bends is worth the oil — or not.
export function useFlare(state) {
  if (state.oil < TUNING.flareOilCost) return 'no-oil';
  state.oil -= TUNING.flareOilCost;
  state.flareFor = TUNING.flareLightSeconds;
  state.flaresUsed++;
  revealAroundCell(state, state.player.cell, TUNING.flareRevealRadiusCells);
  return 'lit';
}

// Drop a chalk arrow on the player's cell, pointing the way they are
// travelling. Stock is limited per level; pressing again on a marked
// cell picks the chalk back up, so marks can be moved, not wasted.
export function dropChalk(state) {
  const cell = state.player.cell;
  const existing = state.chalkMarks.findIndex((mark) => mark.cell === cell);
  if (existing >= 0) {
    state.chalkMarks.splice(existing, 1);
    state.chalkLeft++;
    return 'picked-up';
  }
  if (state.chalkLeft <= 0) return 'empty';
  state.chalkLeft--;
  state.chalkMarks.push({ cell, dir: { ...state.player.lastDir } });
  return 'marked';
}

// The closest sentry close enough to warn about, or null. Render turns
// this into the red edge arrow; the rule for "near" lives here.
export function nearestSentry(state) {
  let best = null;
  let bestDistance = TUNING.sentryWarningRadiusCells;
  for (const sentry of state.sentries) {
    const distance = Math.hypot(sentry.x - state.player.x, sentry.y - state.player.y);
    if (distance <= bestDistance) {
      best = sentry;
      bestDistance = distance;
    }
  }
  return best ? { sentry: best, distance: bestDistance } : null;
}

export function exploredFraction(state) {
  return state.explored.size / state.maze.cells.length;
}

export function computeScore(state) {
  const raw = TUNING.scoreBase
    - Math.floor(state.time) * 12
    - state.steps * 4
    - state.penaltySeconds * 30
    + Math.round(state.oil) * 18
    + (state.hasKey ? 600 : 0)
    + (state.buff ? 500 : 0); // a claimed relic is worth real score
  return Math.max(0, raw);
}

export function starRating(state) {
  const par = state.config.parSeconds;
  if (state.time <= par && state.sentryHits === 0) return 3;
  if (state.time <= par * 1.6) return 2;
  return 1;
}

export function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  const whole = Math.floor(rest);
  const tenth = Math.floor((rest - whole) * 10);
  return String(minutes).padStart(2, '0') + ':' + String(whole).padStart(2, '0') + '.' + tenth;
}
