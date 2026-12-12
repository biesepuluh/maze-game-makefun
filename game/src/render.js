// All drawing: stone maze, lantern light, fog-of-war minimap, HUD and the
// title / pause / finish screens. Reads world state, never changes rules
// (it only records where buttons were drawn so clicks can find them).
import { BOARD, COLORS, LEVELS, PANEL, VIEW } from './config.js';
import { cellIndex } from './maze.js';
import { cellNoise } from './random.js';
import { computeScore, exploredFraction, formatTime, lanternRadius, starRating } from './world.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function text(ctx, value, x, y, size, color, align, weight) {
  ctx.font = (weight || 600) + ' ' + size + 'px ' + FONT;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panelBox(ctx, x, y, w, h) {
  roundedRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = COLORS.panel;
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawButton(ctx, ui, x, y, w, h, label, action, accent) {
  roundedRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = accent ? 'rgba(255,200,87,0.92)' : 'rgba(38,66,66,0.92)';
  ctx.fill();
  ctx.strokeStyle = accent ? '#ffe1a0' : 'rgba(157,179,168,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 1, 19, accent ? '#2a1d05' : COLORS.ink, 'center', 800);
  ui.buttons.push({ x, y, w, h, action });
}

// Camera: the board shows a lantern-lit window of the maze, centred on the
// player and clamped to the maze edges. Tile = half a cell (walls are tiles).
function computeCamera(state) {
  const tile = state.viewTile || 27;
  const tilesWide = state.maze.width * 2 + 1;
  const tilesHigh = state.maze.height * 2 + 1;
  const playerTileX = state.player.x * 2 + 1.5;
  const playerTileY = state.player.y * 2 + 1.5;
  const viewTilesX = BOARD.width / tile;
  const viewTilesY = BOARD.height / tile;
  let camX = playerTileX - viewTilesX / 2;
  let camY = playerTileY - viewTilesY / 2;
  camX = tilesWide <= viewTilesX ? (tilesWide - viewTilesX) / 2
    : Math.min(Math.max(camX, 0), tilesWide - viewTilesX);
  camY = tilesHigh <= viewTilesY ? (tilesHigh - viewTilesY) / 2
    : Math.min(Math.max(camY, 0), tilesHigh - viewTilesY);
  if (state.cameraOffset) { // screenshot staging may frame two landmarks at once
    camX += state.cameraOffset.x;
    camY += state.cameraOffset.y;
  }
  state.camera = { tile, camX, camY };
  return state.camera;
}

export function boardPointToCell(state, px, py) {
  if (!state.camera) return null;
  if (px < BOARD.x || px > BOARD.x + BOARD.width || py < BOARD.y || py > BOARD.y + BOARD.height) return null;
  const { tile, camX, camY } = state.camera;
  const tileX = camX + (px - BOARD.x) / tile;
  const tileY = camY + (py - BOARD.y) / tile;
  const cellX = Math.round((tileX - 1.5) / 2);
  const cellY = Math.round((tileY - 1.5) / 2);
  if (cellX < 0 || cellY < 0 || cellX >= state.maze.width || cellY >= state.maze.height) return null;
  return state.maze.cells[cellIndex(state.maze, cellX, cellY)];
}

function tileKind(state, tx, ty) {
  // Returns 'floor' | 'wall' and whether any neighbouring cell is explored.
  const { maze, explored } = state;
  const oddX = tx % 2 === 1;
  const oddY = ty % 2 === 1;
  const cellExplored = (cx, cy) => cx >= 0 && cy >= 0 && cx < maze.width && cy < maze.height &&
    explored.has(cellIndex(maze, cx, cy));
  if (oddX && oddY) {
    const cx = (tx - 1) / 2;
    const cy = (ty - 1) / 2;
    return { kind: 'floor', explored: cellExplored(cx, cy), cx, cy };
  }
  if (oddX && !oddY) { // horizontal wall/passage between rows
    const cx = (tx - 1) / 2;
    const above = maze.cells[cellIndex(maze, cx, Math.min(maze.height - 1, ty / 2 - 1))];
    const open = ty > 0 && ty < maze.height * 2 && above && !above.walls.south;
    return { kind: open ? 'floor' : 'wall', explored: cellExplored(cx, ty / 2 - 1) || cellExplored(cx, ty / 2), cx, cy: ty / 2 };
  }
  if (!oddX && oddY) { // vertical wall/passage between columns
    const cy = (ty - 1) / 2;
    const left = maze.cells[cellIndex(maze, Math.min(maze.width - 1, tx / 2 - 1), cy)];
    const open = tx > 0 && tx < maze.width * 2 && left && !left.walls.east;
    return { kind: open ? 'floor' : 'wall', explored: cellExplored(tx / 2 - 1, cy) || cellExplored(tx / 2, cy), cx: tx / 2, cy };
  }
  return {
    kind: 'wall',
    explored: cellExplored(tx / 2 - 1, ty / 2 - 1) || cellExplored(tx / 2, ty / 2 - 1) ||
      cellExplored(tx / 2 - 1, ty / 2) || cellExplored(tx / 2, ty / 2),
    cx: tx / 2, cy: ty / 2,
  };
}

export function drawMaze(ctx, state, ui) {
  const cam = computeCamera(state);
  const { tile } = cam;
  const hue = state.config.hue;
  const radius = lanternRadius(state);
  ctx.save();
  roundedRect(ctx, BOARD.x, BOARD.y, BOARD.width, BOARD.height, 14);
  ctx.clip();
  ctx.fillStyle = '#04090b';
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);

  const startTx = Math.max(0, Math.floor(cam.camX));
  const endTx = Math.min(state.maze.width * 2, Math.ceil(cam.camX + BOARD.width / tile));
  const startTy = Math.max(0, Math.floor(cam.camY));
  const endTy = Math.min(state.maze.height * 2, Math.ceil(cam.camY + BOARD.height / tile));

  for (let ty = startTy; ty <= endTy; ty++) {
    for (let tx = startTx; tx <= endTx; tx++) {
      const info = tileKind(state, tx, ty);
      const cellX = (tx - 1) / 2;
      const cellY = (ty - 1) / 2;
      const dist = Math.hypot(cellX - state.player.x, cellY - state.player.y);
      const lit = Math.max(0, 1 - dist / (radius + 0.9));
      let brightness;
      if (info.explored) brightness = 0.44 + lit * 0.8;
      else if (lit > 0.12) brightness = lit * 0.22; // lantern edge: shapes, no detail
      else continue; // unexplored dark
      const px = BOARD.x + (tx - cam.camX) * tile;
      const py = BOARD.y + (ty - cam.camY) * tile;
      const noise = cellNoise(tx, ty, state.maze.seed);
      if (info.kind === 'floor') {
        const light = (8 + noise * 4) * brightness + lit * 6;
        ctx.fillStyle = 'hsl(' + hue + ', 34%, ' + light.toFixed(1) + '%)';
        ctx.fillRect(px, py, tile + 1, tile + 1);
        if (brightness > 0.55) { // worn tile grout + occasional crack
          ctx.strokeStyle = 'rgba(0,0,0,0.20)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);
          if (noise > 0.82) {
            ctx.strokeStyle = 'rgba(0,0,0,0.35)';
            ctx.beginPath();
            ctx.moveTo(px + tile * 0.2, py + tile * 0.75);
            ctx.lineTo(px + tile * 0.5, py + tile * 0.45);
            ctx.lineTo(px + tile * 0.8, py + tile * 0.6);
            ctx.stroke();
          }
        }
      } else {
        const light = (31 + noise * 10) * brightness + lit * 11;
        ctx.fillStyle = 'hsl(' + hue + ', 15%, ' + light.toFixed(1) + '%)';
        ctx.fillRect(px, py, tile + 1, tile + 1);
        if (brightness > 0.4) { // bevelled stone block
          ctx.fillStyle = 'rgba(255,255,255,' + (0.13 * brightness).toFixed(3) + ')';
          ctx.fillRect(px, py, tile, 3);
          ctx.fillRect(px, py, 3, tile);
          ctx.fillStyle = 'rgba(0,0,0,' + (0.34 * brightness).toFixed(3) + ')';
          ctx.fillRect(px, py + tile - 4, tile, 4);
          ctx.fillRect(px + tile - 4, py, 4, tile);
          if (noise > 0.68) { // moss creeping over the stone
            ctx.fillStyle = 'hsla(130, 45%, ' + (30 * brightness + 8).toFixed(0) + '%, 0.55)';
            ctx.beginPath();
            ctx.arc(px + tile * (0.25 + noise * 0.5), py + tile * 0.72, tile * 0.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  drawTrail(ctx, state);
  drawPickups(ctx, state, ui);
  for (const sentry of state.sentries) drawSentry(ctx, state, sentry, ui);
  drawPlayer(ctx, state, ui);
  drawLanternLight(ctx, state, ui);
  drawDustMotes(ctx, state, ui);
  ctx.restore();

  roundedRect(ctx, BOARD.x, BOARD.y, BOARD.width, BOARD.height, 14);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function cellScreenPoint(state, cellX, cellY) {
  const { tile, camX, camY } = state.camera;
  return {
    x: BOARD.x + (cellX * 2 + 1.5 - camX) * tile,
    y: BOARD.y + (cellY * 2 + 1.5 - camY) * tile,
    tile,
  };
}

function isCellVisible(state, cell) {
  return state.explored.has(cellIndex(state.maze, cell.x, cell.y)) ||
    Math.hypot(cell.x - state.player.x, cell.y - state.player.y) <= lanternRadius(state);
}

export function drawTrail(ctx, state) {
  // Breadcrumb route the player actually walked, plus the click-route flash.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,217,122,0.3)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  let pen = false;
  let prev = null;
  for (const index of state.trail) {
    const cell = state.maze.cells[index];
    const point = cellScreenPoint(state, cell.x, cell.y);
    if (prev && Math.abs(cell.x - prev.x) + Math.abs(cell.y - prev.y) === 1 && pen) ctx.lineTo(point.x, point.y);
    else ctx.moveTo(point.x, point.y);
    pen = true;
    prev = cell;
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,217,122,0.75)';
  for (const index of state.trail) {
    const cell = state.maze.cells[index];
    const point = cellScreenPoint(state, cell.x, cell.y);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (state.routeFlashFor > 0 && state.routeFlash.length > 0) {
    ctx.strokeStyle = 'rgba(125,255,214,0.85)';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    const from = cellScreenPoint(state, state.player.x, state.player.y);
    ctx.moveTo(from.x, from.y);
    for (const cell of state.routeFlash) {
      const point = cellScreenPoint(state, cell.x, cell.y);
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawKeyShape(ctx, x, y, scale, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = filled ? COLORS.gold : 'rgba(157,179,168,0.6)';
  ctx.fillStyle = filled ? COLORS.gold : 'transparent';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(-8, 0, 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.lineTo(17, 0);
  ctx.moveTo(11, 0);
  ctx.lineTo(11, 7);
  ctx.moveTo(17, 0);
  ctx.lineTo(17, 9);
  ctx.stroke();
  ctx.restore();
}

export function drawPickups(ctx, state, ui) {
  const bob = Math.sin(ui.now * 2.6) * 3;
  // Oil flasks: amber bottles, worth a detour when the lantern fades.
  for (const flask of state.flasks) {
    if (flask.taken || !isCellVisible(state, flask.cell)) continue;
    const p = cellScreenPoint(state, flask.cell.x, flask.cell.y);
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 30);
    glow.addColorStop(0, 'rgba(255,179,71,0.5)');
    glow.addColorStop(1, 'rgba(255,179,71,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 30, p.y - 30, 60, 60);
    ctx.fillStyle = '#b96a1e';
    roundedRect(ctx, p.x - 8, p.y - 6 + bob * 0.4, 16, 20, 5);
    ctx.fill();
    ctx.fillStyle = COLORS.oil;
    roundedRect(ctx, p.x - 8, p.y + 1 + bob * 0.4, 16, 13, 5);
    ctx.fill();
    ctx.fillStyle = '#7a4a16';
    ctx.fillRect(p.x - 4, p.y - 13 + bob * 0.4, 8, 8);
    text(ctx, 'OIL', p.x, p.y + 25, 11, COLORS.oil, 'center', 800);
  }
  // The brass key.
  if (!state.keyTaken && isCellVisible(state, state.key)) {
    const p = cellScreenPoint(state, state.key.x, state.key.y);
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 42);
    glow.addColorStop(0, 'rgba(255,200,87,0.65)');
    glow.addColorStop(1, 'rgba(255,200,87,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 42, p.y - 42, 84, 84);
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.rotate(-0.5);
    drawKeyShape(ctx, 0, 0, 1.5, true);
    ctx.restore();
    roundedRect(ctx, p.x - 20, p.y + 22, 92, 22, 7);
    ctx.fillStyle = 'rgba(32,22,4,0.88)';
    ctx.fill();
    text(ctx, 'BRASS KEY', p.x + 26, p.y + 34, 13, COLORS.gold, 'center', 900);
  }
  // The locked exit door: green light leaking around its frame.
  if (isCellVisible(state, state.exit)) {
    const p = cellScreenPoint(state, state.exit.x, state.exit.y);
    const pulse = 0.75 + Math.sin(ui.now * 3.2) * 0.25;
    const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 64);
    glow.addColorStop(0, 'rgba(125,255,176,' + (0.55 * pulse).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(125,255,176,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 64, p.y - 64, 128, 128);
    ctx.fillStyle = '#173d2a';
    ctx.beginPath(); // arched stone doorway, flat threshold
    ctx.moveTo(p.x - 20, p.y + 27);
    ctx.lineTo(p.x - 20, p.y - 8);
    ctx.quadraticCurveTo(p.x - 20, p.y - 28, p.x, p.y - 28);
    ctx.quadraticCurveTo(p.x + 20, p.y - 28, p.x + 20, p.y - 8);
    ctx.lineTo(p.x + 20, p.y + 27);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = COLORS.exitGlow;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(125,255,176,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x - 7, p.y - 24);
    ctx.lineTo(p.x - 7, p.y + 27);
    ctx.moveTo(p.x + 7, p.y - 24);
    ctx.lineTo(p.x + 7, p.y + 27);
    ctx.moveTo(p.x - 20, p.y + 27);
    ctx.lineTo(p.x + 20, p.y + 27);
    ctx.stroke();
    if (!state.hasKey) { // padlock until the brass key turns
      ctx.fillStyle = COLORS.gold;
      roundedRect(ctx, p.x - 9, p.y - 2, 18, 15, 3);
      ctx.fill();
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 3, 7, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#2a1d05';
      ctx.beginPath();
      ctx.arc(p.x, p.y + 5, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#eafff1';
      ctx.beginPath();
      ctx.arc(p.x + 11, p.y + 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const exitLabel = state.hasKey ? 'EXIT — OPEN!' : 'EXIT (LOCKED)';
    ctx.font = '900 15px ' + FONT;
    const labelWidth = ctx.measureText(exitLabel).width + 18;
    roundedRect(ctx, p.x - labelWidth / 2, p.y - 54, labelWidth, 24, 8);
    ctx.fillStyle = 'rgba(6,24,16,0.9)';
    ctx.fill();
    text(ctx, exitLabel, p.x, p.y - 41, 15, COLORS.exitGlow, 'center', 900);
  }
  // Start marker, so the way back is never a mystery.
  const startPoint = cellScreenPoint(state, state.start.x, state.start.y);
  text(ctx, 'START', startPoint.x, startPoint.y + 30, 11, 'rgba(157,179,168,0.8)', 'center', 800);
}

export function drawSentry(ctx, state, sentry, ui) {
  if (!isCellVisible(state, { x: Math.round(sentry.x), y: Math.round(sentry.y) })) return;
  const p = cellScreenPoint(state, sentry.x, sentry.y);
  const sway = Math.sin(ui.now * 2.2 + sentry.home.x) * 2;
  ctx.save();
  ctx.translate(p.x + sway, p.y);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 38);
  glow.addColorStop(0, 'rgba(120,60,180,0.4)');
  glow.addColorStop(1, 'rgba(120,60,180,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-38, -38, 76, 76);
  ctx.fillStyle = 'rgba(8,6,18,0.96)';
  ctx.beginPath(); // tattered shadow cloak
  ctx.moveTo(0, -26);
  ctx.quadraticCurveTo(20, -18, 17, 8);
  ctx.lineTo(11, 24);
  ctx.lineTo(4, 15);
  ctx.lineTo(-3, 25);
  ctx.lineTo(-10, 15);
  ctx.lineTo(-17, 23);
  ctx.quadraticCurveTo(-20, -16, 0, -26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,110,255,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = COLORS.danger; // two red eyes in the dark
  ctx.shadowColor = COLORS.danger;
  ctx.shadowBlur = 9;
  ctx.beginPath();
  ctx.arc(-6, -9, 3.2, 0, Math.PI * 2);
  ctx.arc(6, -9, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  text(ctx, 'SENTRY', p.x, p.y - 38, 11, '#c9a6ff', 'center', 900);
}

export function drawPlayer(ctx, state, ui) {
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  const moving = Boolean(state.player.target);
  const bob = moving ? Math.abs(Math.sin(ui.now * 11)) * 3 : Math.sin(ui.now * 2) * 1.2;
  const face = state.player.facing || 1;
  ctx.save();
  ctx.translate(p.x, p.y - bob);
  ctx.scale(1.22, 1.22);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(0, 24 + bob, 16, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Cloak and hood.
  ctx.fillStyle = '#1f7a72';
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.quadraticCurveTo(17, -16, 15, 14);
  ctx.quadraticCurveTo(0, 22, -15, 14);
  ctx.quadraticCurveTo(-17, -16, 0, -24);
  ctx.fill();
  ctx.fillStyle = '#2aa198';
  ctx.beginPath();
  ctx.arc(0, -13, 12, Math.PI, 0);
  ctx.quadraticCurveTo(12, 2, 0, 2);
  ctx.quadraticCurveTo(-12, 2, -12, -13);
  ctx.fill();
  ctx.fillStyle = '#f2c99a';
  ctx.beginPath();
  ctx.arc(face * 2, -8, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#173d2a';
  ctx.beginPath();
  ctx.arc(face * 5, -9, 1.8, 0, Math.PI * 2);
  ctx.fill();
  // Scarf + belt.
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(-9, 0, 18, 5);
  ctx.fillStyle = '#5b3a1a';
  ctx.fillRect(-13, 12, 26, 5);
  // The lantern itself, swung out front.
  const lx = face * 20;
  const ly = 6 + Math.sin(ui.now * 3.4) * 2;
  ctx.strokeStyle = '#3a2a12';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(face * 8, 4);
  ctx.lineTo(lx, ly - 12);
  ctx.stroke();
  const flame = ctx.createRadialGradient(lx, ly, 1, lx, ly, 26);
  flame.addColorStop(0, 'rgba(255,230,160,0.95)');
  flame.addColorStop(0.4, 'rgba(255,179,71,0.55)');
  flame.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = flame;
  ctx.fillRect(lx - 26, ly - 26, 52, 52);
  ctx.fillStyle = '#2c2110';
  roundedRect(ctx, lx - 7, ly - 11, 14, 20, 3);
  ctx.fill();
  ctx.fillStyle = state.oil > 0 ? '#ffd97a' : '#8a6a3a';
  roundedRect(ctx, lx - 4.5, ly - 7, 9, 12, 2);
  ctx.fill();
  ctx.restore();
}

export function drawLanternLight(ctx, state, ui) {
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  const { tile } = state.camera;
  const flicker = 1 + Math.sin(ui.now * 7.3) * 0.02 + Math.sin(ui.now * 13.7) * 0.015;
  const radiusPx = (lanternRadius(state) * 2 + 1) * tile * flicker;
  const warm = ctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, radiusPx);
  warm.addColorStop(0, 'rgba(255,196,96,0.20)');
  warm.addColorStop(0.55, 'rgba(255,160,60,0.07)');
  warm.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
  // Darkness closes in beyond the light; an empty lantern pulses.
  const dark = ctx.createRadialGradient(p.x, p.y, radiusPx * 0.45, p.x, p.y, radiusPx * 1.55);
  const pulse = state.oil <= 0 ? 0.16 + Math.sin(ui.now * 4.5) * 0.1 : 0;
  dark.addColorStop(0, 'rgba(2,6,10,' + pulse.toFixed(3) + ')');
  dark.addColorStop(1, 'rgba(2,6,10,0.62)');
  ctx.fillStyle = dark;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
}

function drawDustMotes(ctx, state, ui) {
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  ctx.fillStyle = 'rgba(255,230,170,0.5)';
  for (let i = 0; i < 42; i++) {
    const seedA = cellNoise(i, 7, state.maze.seed);
    const seedB = cellNoise(i, 13, state.maze.seed);
    const angle = seedA * Math.PI * 2 + ui.now * (0.05 + seedB * 0.08);
    const dist = 30 + seedB * 210 + Math.sin(ui.now * 0.7 + i) * 12;
    const x = p.x + Math.cos(angle) * dist;
    const y = p.y + Math.sin(angle) * dist * 0.72 + Math.sin(ui.now + i * 1.7) * 6;
    if (x < BOARD.x || x > BOARD.x + BOARD.width || y < BOARD.y || y > BOARD.y + BOARD.height) continue;
    ctx.beginPath();
    ctx.arc(x, y, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawMinimap(ctx, state, ui) {
  const boxX = PANEL.x + 16;
  const boxY = PANEL.y + 16;
  const boxSize = PANEL.width - 32;
  panelBox(ctx, PANEL.x, PANEL.y, PANEL.width, PANEL.height);
  ctx.fillStyle = '#050d10';
  roundedRect(ctx, boxX, boxY, boxSize, boxSize, 8);
  ctx.fill();
  const tiles = state.maze.width * 2 + 1;
  const scale = boxSize / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const info = tileKind(state, tx, ty);
      if (!info.explored) continue;
      ctx.fillStyle = info.kind === 'wall' ? '#3d5a5e' : '#8fd0b8';
      ctx.fillRect(boxX + tx * scale, boxY + ty * scale, Math.ceil(scale), Math.ceil(scale));
    }
  }
  // Walked route as amber dots on the map.
  ctx.fillStyle = COLORS.trail;
  for (const index of state.trail) {
    const cell = state.maze.cells[index];
    ctx.beginPath();
    ctx.arc(boxX + (cell.x * 2 + 1.5) * scale, boxY + (cell.y * 2 + 1.5) * scale, Math.max(1.6, scale * 0.42), 0, Math.PI * 2);
    ctx.fill();
  }
  const mapPoint = (cell) => ({
    x: boxX + (cell.x * 2 + 1.5) * scale,
    y: boxY + (cell.y * 2 + 1.5) * scale,
  });
  state.flasks.forEach((flask, i) => {
    if (flask.taken || !state.seenPickups.has('flask' + i)) return;
    const p = mapPoint(flask.cell);
    ctx.fillStyle = COLORS.oil;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });
  if (!state.keyTaken && state.seenPickups.has('key')) {
    const p = mapPoint(state.key);
    drawKeyShape(ctx, p.x, p.y, 0.62, true);
  }
  if (state.seenPickups.has('exit')) {
    const p = mapPoint(state.exit);
    ctx.fillStyle = COLORS.exitGlow;
    roundedRect(ctx, p.x - 6, p.y - 8, 12, 16, 5);
    ctx.fill();
    text(ctx, 'EXIT', p.x, Math.max(boxY + 9, p.y - 16), 10, COLORS.exitGlow, 'center', 900);
  }
  for (const sentry of state.sentries) {
    const cell = { x: Math.round(sentry.x), y: Math.round(sentry.y) };
    if (!state.explored.has(cellIndex(state.maze, cell.x, cell.y))) continue;
    const p = mapPoint(sentry);
    ctx.fillStyle = '#160a24';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.danger;
    ctx.beginPath();
    ctx.arc(p.x - 2.2, p.y - 1, 1.5, 0, Math.PI * 2);
    ctx.arc(p.x + 2.2, p.y - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Player: blinking white lantern dot.
  if (Math.floor(ui.now * 2.4) % 2 === 0 || state.demoFrozen) {
    const p = mapPoint(state.player);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  roundedRect(ctx, boxX, boxY, boxSize, boxSize, 8);
  ctx.stroke();
  text(ctx, 'MAP — fills as you explore', PANEL.x + PANEL.width / 2, boxY + boxSize + 20, 16, COLORS.gold, 'center', 800);
  text(ctx, 'Explored ' + Math.round(exploredFraction(state) * 100) + '%   ·   Seed ' + state.seed,
    PANEL.x + PANEL.width / 2, boxY + boxSize + 44, 15, COLORS.dimInk, 'center', 600);

  // Objective checklist under the map.
  const objY = boxY + boxSize + 78;
  text(ctx, 'OBJECTIVE', PANEL.x + 22, objY, 14, COLORS.dimInk, 'left', 900);
  const keyLine = state.hasKey ? '✓  Brass key in hand' : state.seenPickups.has('key') ? '→  Fetch the brass key (gold on map)' : '○  Find the brass key';
  const exitLine = state.seenPickups.has('exit')
    ? (state.hasKey ? '→  Reach the glowing EXIT door!' : '○  Exit found — it needs the key')
    : '○  Exit door: not found yet (?)';
  text(ctx, keyLine, PANEL.x + 22, objY + 27, 16.5, state.hasKey ? COLORS.exitGlow : COLORS.ink, 'left', 700);
  text(ctx, exitLine, PANEL.x + 22, objY + 53, 16.5, state.hasKey && state.seenPickups.has('exit') ? COLORS.exitGlow : COLORS.ink, 'left', 700);
  const legendY = objY + 88;
  text(ctx, '● oil flask   ● sentry (spills oil!)', PANEL.x + 22, legendY, 14.5, COLORS.dimInk, 'left', 600);
  text(ctx, 'WASD / arrows walk · click a lit cell to route', PANEL.x + 22, legendY + 24, 14.5, COLORS.dimInk, 'left', 600);
  text(ctx, 'P pause · R restart · M mute' + (ui.muted ? ' (muted)' : ''), PANEL.x + 22, legendY + 47, 14.5, COLORS.dimInk, 'left', 600);
}

export function drawHud(ctx, state, ui) {
  ctx.fillStyle = 'rgba(7,17,19,0.96)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.hudHeight);
  ctx.fillStyle = COLORS.panelEdge;
  ctx.fillRect(0, VIEW.hudHeight - 1.5, VIEW.width, 1.5);
  text(ctx, '🏮 LANTERN DEEP', 22, 33, 24, COLORS.gold, 'left', 900);
  text(ctx, 'Level ' + (state.levelIndex + 1) + ' · ' + state.config.name, 268, 33, 19, COLORS.ink, 'left', 700);
  text(ctx, '⏱ ' + formatTime(state.time), 560, 33, 27, '#ffffff', 'left', 900);
  text(ctx, 'Steps ' + state.steps, 716, 33, 19, COLORS.ink, 'left', 700);
  // Oil gauge.
  text(ctx, 'OIL', 824, 33, 16, COLORS.oil, 'left', 900);
  roundedRect(ctx, 862, 21, 128, 24, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  const oilFraction = Math.max(0, Math.min(1, state.oil / 100));
  if (oilFraction > 0) {
    roundedRect(ctx, 864, 23, 124 * oilFraction, 20, 6);
    ctx.fillStyle = state.oil < 25 ? COLORS.danger : COLORS.oil;
    ctx.fill();
  }
  text(ctx, Math.round(state.oil) + '%', 864 + Math.max(20, 124 * oilFraction / 2), 34, 16,
    state.oil < 30 ? '#ffffff' : '#2a1d05', 'center', 900);
  drawKeyShape(ctx, 1026, 33, 1.05, state.hasKey);
  text(ctx, state.hasKey ? 'KEY ✓' : 'no key', 1058, 33, 16, state.hasKey ? COLORS.gold : COLORS.dimInk, 'left', 800);
  text(ctx, 'Score ' + computeScore(state).toLocaleString('en-US'), 1258, 33, 21, '#ffffff', 'right', 900);
  const best = ui.bestTimes[state.levelIndex];
  if (best) text(ctx, 'Best ' + formatTime(best), 1258, 56, 13, COLORS.dimInk, 'right', 600);
}

function drawToast(ctx, state) {
  if (!state.toast || state.toastFor <= 0) return;
  ctx.font = '800 20px ' + FONT;
  const w = ctx.measureText(state.toast).width + 44;
  const x = BOARD.x + (BOARD.width - w) / 2;
  const y = BOARD.y + BOARD.height - 58;
  roundedRect(ctx, x, y, w, 42, 12);
  ctx.fillStyle = 'rgba(8,20,20,0.92)';
  ctx.fill();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, state.toast, BOARD.x + BOARD.width / 2, y + 22, 20, COLORS.gold, 'center', 800);
}

function drawTitle(ctx, state, ui) {
  drawMaze(ctx, state, ui); // the maze itself, dim, behind the menu
  ctx.fillStyle = 'rgba(3,9,11,0.62)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panelBox(ctx, 56, 52, 690, 616);
  text(ctx, '🏮', 110, 138, 54, COLORS.gold, 'left', 900);
  text(ctx, 'LANTERN DEEP', 178, 132, 58, COLORS.gold, 'left', 900);
  text(ctx, 'A dark maze, one lantern, a locked way out.', 84, 182, 22, COLORS.ink, 'left', 700);
  const lines = [
    'Explore: your map fills in as you walk.',
    'Find the brass key, then reach the glowing exit door.',
    'Lantern oil burns down — detour to oil flasks or walk dark.',
    'Shadow sentries spill your oil. Every wrong turn costs time.',
  ];
  lines.forEach((line, i) => text(ctx, '•  ' + line, 84, 228 + i * 33, 19, COLORS.dimInk, 'left', 600));
  text(ctx, 'WASD / arrow keys walk  ·  click a lit cell to auto-route', 84, 386, 18, COLORS.ink, 'left', 700);
  text(ctx, 'P pause  ·  R restart  ·  M mute', 84, 416, 18, COLORS.ink, 'left', 700);
  drawButton(ctx, ui, 84, 452, 300, 58, '▶  Start Level 1', 'level0', true);
  drawButton(ctx, ui, 404, 452, 300, 58, '∞  Endless (seed ' + ui.endlessSeed + ')', 'endless', false);
  text(ctx, 'Timed runs · star ratings · best times saved on this device', 84, 548, 16, COLORS.dimInk, 'left', 600);
  text(ctx, 'Five depths below. The last one bites.', 84, 578, 16, COLORS.dimInk, 'left', 600);
  // Level select column.
  panelBox(ctx, 778, 52, 446, 616);
  text(ctx, 'CHOOSE YOUR DEPTH', 1001, 94, 20, COLORS.gold, 'center', 900);
  LEVELS.forEach((level, i) => {
    const y = 124 + i * 92;
    const best = ui.bestTimes[i];
    drawButton(ctx, ui, 806, y, 390, 78, '', 'level' + i, i === ui.selectedLevel);
    const ink = i === ui.selectedLevel ? '#2a1d05' : COLORS.ink;
    const sub = i === ui.selectedLevel ? 'rgba(42,29,5,0.75)' : COLORS.dimInk;
    text(ctx, (i + 1) + '. ' + level.name, 830, y + 27, 21, ink, 'left', 900);
    text(ctx, level.size + '×' + level.size + ' · ' + level.sentries + (level.sentries === 1 ? ' sentry' : ' sentries') +
      ' · par ' + formatTime(level.parSeconds).slice(0, 5) + (best ? ' · best ' + formatTime(best).slice(0, 5) : ''),
      830, y + 56, 15.5, sub, 'left', 600);
  });
  text(ctx, 'Endless grows forever. How deep can you go?', 1001, 606, 16, COLORS.dimInk, 'center', 600);
}

function drawFinish(ctx, state, ui) {
  const stars = starRating(state);
  ctx.fillStyle = 'rgba(3,9,11,0.58)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panelBox(ctx, 340, 108, 600, 504);
  text(ctx, '🚪 YOU ESCAPED!', 640, 162, 42, COLORS.exitGlow, 'center', 900);
  text(ctx, 'Level ' + (state.levelIndex + 1) + ' · ' + state.config.name + ' cleared', 640, 202, 20, COLORS.ink, 'center', 700);
  for (let i = 0; i < 3; i++) {
    text(ctx, i < stars ? '★' : '☆', 640 + (i - 1) * 76, 262, 64, i < stars ? COLORS.gold : 'rgba(157,179,168,0.5)', 'center', 900);
  }
  const best = ui.bestTimes[state.levelIndex];
  const rows = [
    ['Time', formatTime(state.time) + '   (par ' + formatTime(state.config.parSeconds) + ')'],
    ['Steps', String(state.steps)],
    ['Oil remaining', Math.round(state.oil) + '%'],
    ['Sentry hits', String(state.sentryHits)],
    ['Explored', Math.round(exploredFraction(state) * 100) + '% of the maze'],
    ['Score', computeScore(state).toLocaleString('en-US')],
    ['Best time', best ? formatTime(best) : formatTime(state.time)],
  ];
  rows.forEach((row, i) => {
    text(ctx, row[0], 440, 322 + i * 33, 19, COLORS.dimInk, 'left', 600);
    text(ctx, row[1], 840, 322 + i * 33, 19, '#ffffff', 'right', 800);
  });
  drawButton(ctx, ui, 392, 552, 190, 50, 'Next Level ▶', 'next', true);
  drawButton(ctx, ui, 598, 552, 150, 50, 'Replay', 'replay', false);
  drawButton(ctx, ui, 764, 552, 150, 50, 'Menu', 'menu', false);
}

function drawPause(ctx, state, ui) {
  ctx.fillStyle = 'rgba(3,9,11,0.6)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panelBox(ctx, 440, 210, 400, 300);
  text(ctx, '⏸ PAUSED', 640, 272, 40, COLORS.gold, 'center', 900);
  text(ctx, 'The lantern waits. So does the dark.', 640, 316, 18, COLORS.dimInk, 'center', 600);
  drawButton(ctx, ui, 500, 348, 280, 50, 'Resume', 'resume', true);
  drawButton(ctx, ui, 500, 410, 132, 46, 'Restart', 'replay', false);
  drawButton(ctx, ui, 648, 410, 132, 46, 'Menu', 'menu', false);
}

export function drawScene(ctx, state, ui) {
  ui.buttons = [];
  const backdrop = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  backdrop.addColorStop(0, '#0a1a1d');
  backdrop.addColorStop(1, '#04090b');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  if (ui.screen === 'title') {
    drawTitle(ctx, state, ui);
    return;
  }
  drawHud(ctx, state, ui);
  drawMaze(ctx, state, ui);
  drawMinimap(ctx, state, ui);
  drawToast(ctx, state);
  if (ui.screen === 'paused') drawPause(ctx, state, ui);
  if (ui.screen === 'finish') drawFinish(ctx, state, ui);
}
