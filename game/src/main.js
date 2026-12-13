// Lantern Deep — boot, game loop, movement rules and the deterministic
// ?shot= scenes used for screenshots. Rendering lives in render.js,
// maze maths in maze.js, level placement in world.js.
import { TUNING, VIEW } from './config.js';
import { cellAt, cellIndex, findPathAStar } from './maze.js';
import {
  createLevelState, dropChalk, exploredFraction, formatTime, lanternRadius,
  noteSeenPickups, revealAroundCell, revealAroundPlayer, spikesUp, starRating, useFlare,
} from './world.js';
import { boardPointToCell, drawScene } from './render.js';
import { bindKeyboard, bindMousePathfinding } from './input.js';
import { createSoundBank } from './audio.js';
import { makeSeededRandom } from './random.js';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const campaignSeed = Number.isInteger(seedParam) ? seedParam : 7;

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
const sound = createSoundBank();

const ui = {
  screen: 'title',
  buttons: [],
  now: 0,
  muted: false,
  selectedLevel: 0,
  endlessSeed: Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 90000) + 1000,
  bestTimes: loadBestTimes(),
  stars: loadStars(),
};
let state = makeTitleState();

function loadBestTimes() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem('lantern-deep.best') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBestTime(levelIndex, seconds) {
  const previous = ui.bestTimes[levelIndex];
  if (!previous || seconds < previous) {
    ui.bestTimes[levelIndex] = Math.round(seconds * 10) / 10;
    try {
      window.localStorage.setItem('lantern-deep.best', JSON.stringify(ui.bestTimes));
    } catch {
      // Private browsing: best times simply last this visit.
    }
  }
}

// Campaign stars per level (best rating kept), shown on the title screen.
function loadStars() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem('lantern-deep.stars') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStars(levelIndex, stars) {
  if (levelIndex >= 5) return; // endless depths earn no campaign stars
  if (stars <= (ui.stars[levelIndex] || 0)) return;
  ui.stars[levelIndex] = stars;
  try {
    window.localStorage.setItem('lantern-deep.stars', JSON.stringify(ui.stars));
  } catch {
    // Private browsing: stars simply last this visit.
  }
}

function announce(message) {
  if (statusLine) statusLine.textContent = message;
}

function makeTitleState() {
  const title = createLevelState(1, campaignSeed);
  title.viewTile = 16; // whole maze glows faintly behind the menu panels
  for (const cell of title.maze.cells) title.explored.add(cellIndex(title.maze, cell.x, cell.y));
  noteSeenPickups(title);
  title.player.cell = cellAt(title.maze, 9, 9);
  title.player.x = 9;
  title.player.y = 9;
  title.hasKey = true;
  title.hasFirefly = true;
  if (title.firefly) title.firefly.taken = true;
  title.oil = 84;
  return title;
}

function startLevel(levelIndex, seed) {
  state = createLevelState(levelIndex, seed);
  ui.screen = 'play';
  ui.selectedLevel = Math.min(levelIndex, 4);
  showToast(levelIndex === 0
    ? 'Find the brass key — watch your oil!'
    : 'Level ' + (levelIndex + 1) + ': ' + state.config.name, 3.2);
  announce('Level ' + (levelIndex + 1) + ', ' + state.config.name + '. Find the brass key, then the exit.');
}

function showToast(message, seconds) {
  state.toast = message;
  state.toastFor = seconds || 2.6;
}

// --- movement -------------------------------------------------------------

function tryStepToward(cell) {
  const player = state.player;
  if (!cell || player.target) return false;
  const dx = cell.x - player.cell.x;
  const dy = cell.y - player.cell.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const wall = dx === 1 ? 'east' : dx === -1 ? 'west' : dy === 1 ? 'south' : 'north';
  if (player.cell.walls[wall]) return false;
  player.target = cell;
  player.lastDir = { dx, dy };
  if (dx !== 0) player.facing = dx;
  return true;
}

function arriveAtCell(cell) {
  const player = state.player;
  player.cell = cell;
  player.x = cell.x;
  player.y = cell.y;
  player.target = null;
  state.steps++;
  const index = cellIndex(state.maze, cell.x, cell.y);
  if (state.trail[state.trail.length - 1] !== index) state.trail.push(index);
  state.trailSet.add(index);
  revealAroundPlayer(state);
  sound.step();
  checkPickups(cell);
}

function checkPickups(cell) {
  if (!state.keyTaken && cell === state.key) {
    state.keyTaken = true;
    state.hasKey = true;
    sound.key();
    showToast('Picked up the brass key! Now find the glowing EXIT.', 3.4);
    announce('Brass key picked up. Reach the exit door.');
  }
  for (const flask of state.flasks) {
    if (!flask.taken && flask.cell === cell) {
      flask.taken = true;
      state.oil = Math.min(100, state.oil + TUNING.flaskOilBonus);
      sound.flask();
      showToast('Oil flask! Lantern refilled to ' + Math.round(state.oil) + '%.', 2.6);
    }
  }
  if (state.firefly && !state.firefly.taken && cell === state.firefly.cell) {
    state.firefly.taken = true;
    state.hasFirefly = true;
    revealAroundPlayer(state);
    sound.firefly();
    showToast('Firefly rescued! It widens your lantern light.', 3.2);
    announce('Firefly companion rescued. Your light is wider.');
  }
  // Spike trap: teeth up means oil and seconds on the floor.
  const spike = state.spikes.find((s) => s.cell === cell);
  if (spike && spikesUp(state, spike) && state.spikeImmuneFor <= 0) {
    state.spikeHits++;
    state.spikeImmuneFor = 2;
    state.oil = Math.max(0, state.oil - TUNING.spikeOilLoss);
    state.penaltySeconds += TUNING.spikeTimePenaltySeconds;
    sound.spike();
    showToast('Spike trap! −' + TUNING.spikeOilLoss + '% oil, +' +
      TUNING.spikeTimePenaltySeconds + 's. Cross when the teeth sleep.', 3.2);
    announce('Spike trap sprung.');
  }
  // Rune portal: step in, wake at the twin ring across the maze.
  const portal = state.portals.find((p) => p.cell === cell);
  if (portal && state.portalCooldown <= 0) {
    const twin = state.portals.find((p) => p.pair === portal.pair && p !== portal);
    if (twin) {
      state.portalCooldown = TUNING.portalCooldownSeconds;
      state.portalsUsed++;
      const player = state.player;
      player.cell = twin.cell;
      player.x = twin.cell.x;
      player.y = twin.cell.y;
      player.target = null;
      player.path = [];
      const index = cellIndex(state.maze, twin.cell.x, twin.cell.y);
      state.trail.push(index);
      state.trailSet.add(index);
      revealAroundPlayer(state);
      sound.portal();
      showToast('Rune portal! The maze folds — where are you now?', 3.2);
      announce('Teleported through a rune portal.');
      return; // the far side resolves next step, not this one
    }
  }
  if (cell === state.exit) {
    if (state.hasKey) finishLevel();
    else {
      sound.locked();
      showToast('Locked! The exit needs the brass key.', 3);
      announce('The exit door is locked. Find the brass key.');
    }
  }
}

function finishLevel() {
  state.finished = true;
  ui.screen = 'finish';
  saveBestTime(state.levelIndex, state.time);
  saveStars(state.levelIndex, starRating(state));
  sound.door();
  sound.finish();
  announce('Escaped in ' + formatTime(state.time) + '.');
}

function updatePlayer(dt, heldDirection) {
  const player = state.player;
  if (!player.target) {
    if (heldDirection) {
      player.path = [];
      tryStepToward(cellAt(state.maze, player.cell.x + heldDirection.dx, player.cell.y + heldDirection.dy));
    } else if (player.path.length > 0) {
      const next = player.path[0];
      if (tryStepToward(next)) player.path.shift();
      else player.path = [];
    }
  }
  if (!player.target) return;
  const dx = player.target.x - player.x;
  const dy = player.target.y - player.y;
  const distance = Math.hypot(dx, dy);
  const travel = TUNING.playerCellsPerSecond * dt;
  if (travel >= distance) arriveAtCell(player.target);
  else {
    player.x += (dx / distance) * travel;
    player.y += (dy / distance) * travel;
  }
}

function updateSentries(dt) {
  for (const sentry of state.sentries) {
    let nextAt = sentry.routeAt + sentry.direction;
    if (nextAt < 0 || nextAt >= sentry.route.length) {
      sentry.direction *= -1;
      nextAt = sentry.routeAt + sentry.direction;
    }
    const target = sentry.route[nextAt];
    if (!target) continue;
    const dx = target.x - sentry.x;
    const dy = target.y - sentry.y;
    const distance = Math.hypot(dx, dy);
    const travel = sentry.speed * dt;
    if (travel >= distance) {
      sentry.x = target.x;
      sentry.y = target.y;
      sentry.routeAt = nextAt;
    } else {
      sentry.x += (dx / distance) * travel;
      sentry.y += (dy / distance) * travel;
    }
    // A sentry's touch spills oil, costs time and throws you back a cell.
    if (state.invulnerableFor <= 0 &&
        Math.hypot(sentry.x - state.player.x, sentry.y - state.player.y) < 0.48) {
      sentryHit();
    }
  }
}

function sentryHit() {
  state.sentryHits++;
  state.oil = Math.max(0, state.oil - TUNING.sentryOilSpill);
  state.penaltySeconds += TUNING.sentryTimePenaltySeconds;
  state.invulnerableFor = 2.6;
  const player = state.player;
  const backIndex = state.trail.length > 1 ? state.trail[state.trail.length - 2] : state.trail[0];
  const backCell = state.maze.cells[backIndex];
  player.cell = backCell;
  player.x = backCell.x;
  player.y = backCell.y;
  player.target = null;
  player.path = [];
  sound.hit();
  showToast('Shadow sentry! Oil spilled −' + TUNING.sentryOilSpill + '%, +' +
    TUNING.sentryTimePenaltySeconds + 's penalty.', 3.2);
  announce('A shadow sentry spilled your oil.');
}

function updatePlay(dt, heldDirection) {
  state.time += dt;
  const wasLit = state.oil > 0;
  state.oil = Math.max(0, state.oil - state.config.oilDrain * dt);
  if (wasLit && state.oil <= 0) {
    showToast('Out of oil! The dark closes in — find a flask!', 3.6);
    announce('Out of oil. Find an oil flask.');
  }
  if (state.toastFor > 0) state.toastFor -= dt;
  if (state.routeFlashFor > 0) state.routeFlashFor -= dt;
  if (state.flareFor > 0) state.flareFor -= dt;
  if (state.invulnerableFor > 0) state.invulnerableFor -= dt;
  if (state.portalCooldown > 0) state.portalCooldown -= dt;
  if (state.spikeImmuneFor > 0) state.spikeImmuneFor -= dt;
  updatePlayer(dt, heldDirection);
  if (ui.screen === 'play') updateSentries(dt); // finishing mid-step ends the run
}

// --- actions --------------------------------------------------------------

function burnFlare() {
  if (ui.screen !== 'play') return;
  const result = useFlare(state);
  if (result === 'lit') {
    sound.flare();
    showToast('Flare! −' + TUNING.flareOilCost + '% oil — the map blooms open.', 2.6);
    announce('Flare burned. A wide circle is revealed on the map.');
  } else {
    sound.locked();
    showToast('Not enough oil for a flare (needs ' + TUNING.flareOilCost + '%).', 2.6);
  }
}

function markChalk() {
  if (ui.screen !== 'play') return;
  const result = dropChalk(state);
  if (result === 'marked') {
    sound.chalk();
    showToast('Chalk arrow marked — Chalk ×' + state.chalkLeft + ' left.', 2);
  } else if (result === 'picked-up') {
    sound.chalk();
    showToast('Chalk picked back up — Chalk ×' + state.chalkLeft + '.', 2);
  } else {
    sound.locked();
    showToast('Out of chalk! Press C on an old mark to reclaim it.', 2.6);
  }
}

function handleButton(action) {
  sound.unlock();
  sound.click();
  if (action.startsWith('level')) startLevel(Number(action.slice(5)), campaignSeed);
  else if (action === 'endless') startLevel(5, ui.endlessSeed);
  else if (action === 'next') {
    if (state.levelIndex >= 5) startLevel(state.levelIndex + 1, ui.endlessSeed + state.levelIndex);
    else startLevel(state.levelIndex + 1, campaignSeed);
  } else if (action === 'replay') startLevel(state.levelIndex, state.seed);
  else if (action === 'resume') ui.screen = 'play';
  else if (action === 'menu') {
    state = makeTitleState();
    ui.screen = 'title';
  }
}

function handleClick(x, y) {
  for (const button of ui.buttons) {
    if (x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h) {
      handleButton(button.action);
      return;
    }
  }
  if (ui.screen !== 'play') return;
  const cell = boardPointToCell(state, x, y);
  if (!cell) return;
  const known = state.explored.has(cellIndex(state.maze, cell.x, cell.y)) ||
    Math.hypot(cell.x - state.player.x, cell.y - state.player.y) <= lanternRadius(state);
  if (!known) {
    showToast('Too dark to route there — explore closer first.', 2.2);
    return;
  }
  const path = findPathAStar(state.maze, state.player.cell, cell);
  if (path.length === 0) return;
  state.player.path = path.slice();
  state.routeFlash = path.slice();
  state.routeFlashFor = 1.6;
}

function toLogical(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) * (VIEW.width / rect.width),
    y: (clientY - rect.top) * (VIEW.height / rect.height),
  };
}

// --- deterministic screenshot scenes --------------------------------------
// Each scene stages a real run state (real maze, real route walked, real
// fog) at the moment that best shows the game, then freezes it.

function walkTrail(staged, cells, revealRadius) {
  staged.trail = [cellIndex(staged.maze, staged.start.x, staged.start.y)];
  for (const cell of cells) {
    const index = cellIndex(staged.maze, cell.x, cell.y);
    if (staged.trail[staged.trail.length - 1] !== index) staged.trail.push(index);
    staged.trailSet.add(index);
    revealAroundCell(staged, cell, revealRadius || 3.1);
  }
  const last = cells[cells.length - 1] || staged.start;
  staged.player.cell = last;
  staged.player.x = last.x;
  staged.player.y = last.y;
  staged.player.facing = 1;
}

// Grow the explored region outward from the walked route until the map
// reads as a half-finished run, the way real exploration fills it.
function growExploredTo(staged, fraction) {
  const routeCells = staged.trail.map((index) => staged.maze.cells[index]);
  const ranked = staged.maze.cells.slice().sort((a, b) => {
    const near = (cell) => Math.min(...routeCells.map((r) =>
      Math.abs(r.x - cell.x) + Math.abs(r.y - cell.y)));
    return near(a) - near(b);
  });
  for (const cell of ranked) {
    if (exploredFraction(staged) >= fraction) break;
    staged.explored.add(cellIndex(staged.maze, cell.x, cell.y));
  }
  noteSeenPickups(staged);
}

function nearbyCell(staged, centre, minDist, maxDist, avoid) {
  const random = makeSeededRandom(staged.maze.seed ^ 0x51ab);
  const options = staged.maze.cells.filter((cell) => {
    const d = Math.hypot(cell.x - centre.x, cell.y - centre.y);
    return d >= minDist && d <= maxDist && !avoid.includes(cell) &&
      staged.explored.has(cellIndex(staged.maze, cell.x, cell.y));
  });
  options.sort(() => random() - 0.5);
  return options[0] || centre;
}

// Leave chalk arrows on the walked route behind the player, pointing the
// way the run travelled — the tool in use, not just in the HUD.
function stageChalkMarks(staged, stepsBack) {
  for (const back of stepsBack) {
    const at = staged.trail.length - 1 - back;
    if (at < 0 || at + 1 >= staged.trail.length) continue;
    const cell = staged.maze.cells[staged.trail[at]];
    const next = staged.maze.cells[staged.trail[at + 1]];
    if (staged.chalkMarks.some((mark) => mark.cell === cell)) continue;
    staged.chalkMarks.push({ cell, dir: { dx: next.x - cell.x, dy: next.y - cell.y } });
    staged.chalkLeft--;
  }
}

// Pick the explored cell closest to a target offset from the player, so
// staged screenshots compose landmarks around the hero instead of
// clustering them on top of each other.
function stageAt(staged, dx, dy, avoid) {
  const tx = staged.player.cell.x + dx;
  const ty = staged.player.cell.y + dy;
  let best = null;
  let bestScore = Infinity;
  for (const cell of staged.maze.cells) {
    if (avoid.includes(cell)) continue;
    if (!staged.explored.has(cellIndex(staged.maze, cell.x, cell.y))) continue;
    const fromPlayer = Math.hypot(cell.x - staged.player.cell.x, cell.y - staged.player.cell.y);
    if (fromPlayer < 1.7 || fromPlayer > 4.4) continue;
    const score = Math.hypot(cell.x - tx, cell.y - ty);
    if (score < bestScore) { bestScore = score; best = cell; }
  }
  return best || staged.player.cell;
}

function stageCover() {
  // Moss Galleries at big tiles: dark green stone, glowing EXIT, cyan
  // portal, red-eyed sentry closing in — the whole game in one frame.
  const staged = createLevelState(1, campaignSeed);
  const toKey = findPathAStar(staged.maze, staged.start, staged.key);
  const toExit = findPathAStar(staged.maze, staged.key, staged.exit);
  const walked = [...toKey, ...toExit.slice(0, Math.max(0, toExit.length - 4))];
  walkTrail(staged, walked, 1.9);
  growExploredTo(staged, 0.62);
  staged.viewTile = 32;
  // The exit hugs a maze edge, which would clamp the camera and shove
  // the hero into a corner. Offset the camera so the hero sits centre-
  // frame with the EXIT still in view; dark cave void beyond the edge
  // is fine — it is the deep.
  {
    const tile = staged.viewTile;
    const viewX = 862 / tile;
    const viewY = 614 / tile;
    const tilesWide = staged.maze.width * 2 + 1;
    const tilesHigh = staged.maze.height * 2 + 1;
    const ptx = staged.player.x * 2 + 1.5;
    const pty = staged.player.y * 2 + 1.5;
    const clampX = Math.min(Math.max(ptx - viewX / 2, 0), tilesWide - viewX);
    const clampY = Math.min(Math.max(pty - viewY / 2, 0), tilesHigh - viewY);
    staged.cameraOffset = {
      x: (ptx - viewX * 0.46) - clampX,
      y: (pty - viewY * 0.56) - clampY,
    };
  }
  staged.hasKey = true;
  staged.keyTaken = true;
  staged.hasFirefly = true;
  if (staged.firefly) staged.firefly.taken = true;
  staged.time = 83.4;
  staged.steps = 214;
  staged.oil = 62;
  staged.coverBanner = true;
  // Compose around the hero: sentry right, portal left-down, spikes
  // up-left, oil down-right — every system readable, nothing stacked.
  const avoid = [staged.exit, staged.key, staged.player.cell,
    ...staged.flasks.map((f) => f.cell), ...staged.spikes.map((s) => s.cell)];
  const place = (dx, dy) => {
    const cell = stageAt(staged, dx, dy, avoid);
    avoid.push(cell);
    return cell;
  };
  if (staged.sentries[0]) {
    const sentryCell = place(2.7, -0.6);
    staged.sentries[0].x = sentryCell.x;
    staged.sentries[0].y = sentryCell.y;
    staged.sentries[0].home = sentryCell;
  }
  // Other sentries wait far away: one threat, one warning arrow.
  for (const sentry of staged.sentries.slice(1)) {
    sentry.x = staged.start.x;
    sentry.y = staged.start.y;
    sentry.home = staged.start;
  }
  if (staged.portals[0]) staged.portals[0].cell = place(-2.9, 1.3);
  if (staged.spikes[0]) {
    staged.spikes[0].cell = place(-1.7, -1.9);
    staged.spikes[0].phase = 1.0; // teeth up at the frozen time 83.4
  }
  staged.flasks[0].cell = place(1.9, 2.3);
  staged.flasks[0].taken = false;
  stageChalkMarks(staged, [2, 5]);
  staged.flaresUsed = 1;
  staged.portalsUsed = 1;
  noteSeenPickups(staged);
  staged.toast = 'Sentry closing in — portal, spikes, EXIT. RUN!';
  staged.toastFor = 99;
  ui.bestTimes[1] = 102.65;
  return staged;
}

function stageKey() {
  // Level 5's seed-7 maze puts the key and the locked door in one frame:
  // the moment of reaching the key with the exit already marked on the map.
  const staged = createLevelState(4, campaignSeed);
  const toKey = findPathAStar(staged.maze, staged.start, staged.key);
  walkTrail(staged, toKey.slice(0, Math.max(0, toKey.length - 2)), 2.0);
  revealAroundCell(staged, staged.key, 3.4);
  revealAroundCell(staged, staged.exit, 2.6); // glimpsed earlier, marked on the map
  growExploredTo(staged, 0.5);
  staged.viewTile = 21;
  staged.cameraOffset = { x: 0, y: -4.4 }; // frame key and door together
  if (staged.sentries[0]) {
    const sentryCell = nearbyCell(staged, staged.player.cell, 3, 4.6,
      [staged.exit, staged.key, staged.player.cell]);
    staged.sentries[0].x = sentryCell.x;
    staged.sentries[0].y = sentryCell.y;
    staged.sentries[0].home = sentryCell;
  }
  stageChalkMarks(staged, [3, 7]);
  staged.hasFirefly = true;
  if (staged.firefly) staged.firefly.taken = true;
  const avoid = [staged.exit, staged.key, staged.player.cell,
    ...staged.flasks.map((f) => f.cell), ...staged.spikes.map((s) => s.cell)];
  if (staged.portals[0]) {
    staged.portals[0].cell = stageAt(staged, 2.6, -1.6, avoid);
    avoid.push(staged.portals[0].cell);
  }
  if (staged.spikes[0]) {
    staged.spikes[0].cell = stageAt(staged, 1.8, 2.0, avoid);
    staged.spikes[0].phase = 1.6; // teeth up at the frozen time 142.75
  }
  for (const sentry of staged.sentries.slice(1)) {
    sentry.x = staged.start.x;
    sentry.y = staged.start.y;
    sentry.home = staged.start;
  }
  noteSeenPickups(staged);
  staged.time = 142.75;
  staged.steps = 286;
  staged.oil = 54;
  staged.toast = 'Brass key — the exit door will open.';
  staged.toastFor = 99;
  ui.bestTimes[4] = 238.25;
  return staged;
}

function stageFinish() {
  const staged = createLevelState(0, campaignSeed);
  const route = [
    ...findPathAStar(staged.maze, staged.start, staged.key),
    ...findPathAStar(staged.maze, staged.key, staged.exit),
  ];
  walkTrail(staged, route);
  growExploredTo(staged, 0.72);
  staged.hasKey = true;
  staged.keyTaken = true;
  staged.finished = true;
  staged.time = 58.45;
  staged.steps = 132;
  staged.oil = 47;
  stageChalkMarks(staged, [4, 9]);
  ui.bestTimes[0] = 58.45;
  ui.stars[0] = 3;
  ui.screen = 'finish';
  return staged;
}

function runShot(name) {
  ui.now = 12.34; // frozen animation phase: identical frame every run
  if (name === 'cover') { state = stageCover(); ui.screen = 'play'; }
  else if (name === 'key') { state = stageKey(); ui.screen = 'play'; }
  else if (name === 'finish') { state = stageFinish(); }
  else {
    state = makeTitleState();
    ui.screen = 'title';
    ui.bestTimes = [58.45, 102.65, null, null, null];
    ui.stars = [3, 2, 0, 0, 0];
    ui.endlessSeed = campaignSeed;
  }
  state.demoFrozen = true;
  let painted = 0;
  const paint = () => {
    drawScene(ctx, state, ui);
    painted++;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  };
  requestAnimationFrame(paint);
}

// --- live game --------------------------------------------------------------

function runGame() {
  const keyboard = bindKeyboard({
    onAnyKey: () => sound.unlock(),
    onFlare: burnFlare,
    onChalk: markChalk,
    onPause: () => {
      if (ui.screen === 'play') ui.screen = 'paused';
      else if (ui.screen === 'paused') ui.screen = 'play';
    },
    onRestart: () => {
      if (ui.screen === 'play' || ui.screen === 'paused' || ui.screen === 'finish') {
        startLevel(state.levelIndex, state.seed);
      }
    },
    onMute: () => { ui.muted = sound.toggleMute(); },
    onConfirm: () => {
      if (ui.screen === 'title') startLevel(ui.selectedLevel, campaignSeed);
      else if (ui.screen === 'finish') handleButton('next');
      else if (ui.screen === 'paused') ui.screen = 'play';
    },
  });
  bindMousePathfinding(canvas, toLogical, {
    onAnyKey: () => sound.unlock(),
    onClick: handleClick,
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && ui.screen === 'play') ui.screen = 'paused';
  });
  announce('Lantern Deep. Choose a depth, find the brass key, escape.');
  let last = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ui.now = now / 1000;
    if (ui.screen === 'play') updatePlay(dt, keyboard.heldDirection());
    else if (state.toastFor > 0) state.toastFor -= dt;
    drawScene(ctx, state, ui);
  };
  requestAnimationFrame(frame);
}

if (shotName) runShot(shotName);
else runGame();
