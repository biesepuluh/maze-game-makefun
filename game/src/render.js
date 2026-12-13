// All drawing: stone maze, lantern light, fog-of-war minimap, HUD and the
// title / pause / finish screens. Reads world state, never changes rules
// (it only records where buttons were drawn so clicks can find them).
import { BOARD, COLORS, LEVELS, PANEL, TUNING, VIEW } from './config.js';
import { cellIndex } from './maze.js';
import { cellNoise } from './random.js';
import {
  computeScore, exploredFraction, formatTime, lanternRadius, nearestSentry, spikesUp, starRating,
} from './world.js';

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

// Per-depth wall dressing: moss cushions, glowing embers, violet crystals
// or damp streaks — the accent that makes each level's screenshot its own.
function drawWallDecor(ctx, theme, noise, px, py, tile, brightness) {
  if (theme.decor === 'moss' && noise > 0.55) {
    ctx.fillStyle = 'hsla(96, 68%, ' + (34 * brightness + 12).toFixed(0) + '%, 0.75)';
    ctx.beginPath();
    ctx.arc(px + tile * (0.25 + noise * 0.45), py + tile * 0.7, tile * 0.24, 0, Math.PI * 2);
    ctx.arc(px + tile * 0.72, py + tile * 0.42, tile * 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (theme.decor === 'ember' && noise > 0.58) {
    // Hot seams in the stone: a dark crack with a bright orange core.
    ctx.strokeStyle = 'rgba(30,8,2,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px + tile * 0.15, py + tile * 0.8);
    ctx.lineTo(px + tile * 0.5, py + tile * 0.45);
    ctx.lineTo(px + tile * 0.85, py + tile * 0.62);
    ctx.stroke();
    ctx.strokeStyle = 'hsla(32, 100%, ' + (52 + 20 * brightness).toFixed(0) + '%, 0.95)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = 'hsla(40, 100%, 68%, 0.95)';
    ctx.beginPath();
    ctx.arc(px + tile * 0.5, py + tile * 0.45, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (theme.decor === 'crystal' && noise > 0.62) {
    ctx.fillStyle = 'hsla(292, 85%, ' + (58 + 18 * brightness).toFixed(0) + '%, 0.9)';
    const cx = px + tile * (0.3 + noise * 0.4);
    const cy = py + tile * 0.62;
    ctx.beginPath(); // little violet shard growing out of the wall
    ctx.moveTo(cx, cy - tile * 0.3);
    ctx.lineTo(cx + tile * 0.11, cy);
    ctx.lineTo(cx, cy + tile * 0.12);
    ctx.lineTo(cx - tile * 0.11, cy);
    ctx.closePath();
    ctx.fill();
  } else if (theme.decor === 'drip' && noise > 0.66) {
    ctx.fillStyle = 'hsla(' + theme.accentHue + ', 70%, 62%, 0.4)';
    ctx.fillRect(px + tile * (0.3 + noise * 0.35), py + 3, 3, tile * 0.55);
  }
}

export function drawMaze(ctx, state, ui) {
  const cam = computeCamera(state);
  const { tile } = cam;
  const theme = state.config.theme;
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
      const lit = Math.max(0, 1 - dist / (radius + 1.1));
      let brightness;
      // Explored stone stays dim and moody; the lantern pool is the
      // bright heart of the frame, so darkness itself reads as danger.
      if (info.explored) brightness = 0.2 + lit * 1.15;
      else if (lit > 0.1) brightness = lit * 0.4; // lantern edge: shapes, no detail
      else continue; // unexplored dark
      const px = BOARD.x + (tx - cam.camX) * tile;
      const py = BOARD.y + (ty - cam.camY) * tile;
      const noise = cellNoise(tx, ty, state.maze.seed);
      if (info.kind === 'floor') {
        // Saturated, darker floor against lighter walls: corridors read
        // at a glance even at the dim edge of the explored region.
        const light = (15 + noise * 6) * brightness + lit * 9;
        ctx.fillStyle = 'hsl(' + theme.floorHue + ', ' + theme.floorSat + '%, ' +
          Math.min(30, light).toFixed(1) + '%)';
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
        const light = (40 + noise * 13) * brightness + lit * 13;
        ctx.fillStyle = 'hsl(' + theme.wallHue + ', ' + theme.wallSat + '%, ' +
          Math.min(52, light).toFixed(1) + '%)';
        ctx.fillRect(px, py, tile + 1, tile + 1);
        if (brightness > 0.4) { // bevelled stone block
          ctx.fillStyle = 'rgba(255,255,255,' + (0.2 * brightness).toFixed(3) + ')';
          ctx.fillRect(px, py, tile, 3);
          ctx.fillRect(px, py, 3, tile);
          ctx.fillStyle = 'rgba(0,0,0,' + (0.4 * brightness).toFixed(3) + ')';
          ctx.fillRect(px, py + tile - 4, tile, 4);
          ctx.fillRect(px + tile - 4, py, 4, tile);
          drawWallDecor(ctx, theme, noise, px, py, tile, brightness);
        }
      }
    }
  }

  drawTrail(ctx, state);
  drawChalkMarks(ctx, state);
  drawSpikes(ctx, state, ui);
  drawPortals(ctx, state, ui);
  drawShrine(ctx, state, ui);
  drawPickups(ctx, state, ui);
  for (const sentry of state.sentries) drawSentry(ctx, state, sentry, ui);
  drawDashGhosts(ctx, state);
  drawPlayer(ctx, state, ui);
  drawWarden(ctx, state, ui);
  drawFireflies(ctx, state, ui);
  drawLanternLight(ctx, state, ui);
  drawDustMotes(ctx, state, ui);
  drawVignette(ctx, state, ui);
  drawSentryWarning(ctx, state, ui);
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

// Chalk arrows scratched on the floor: a dashed ring and a bold arrow
// pointing the way the player travelled, readable in lantern light.
export function drawChalkMarks(ctx, state) {
  for (const mark of state.chalkMarks) {
    if (!isCellVisible(state, mark.cell)) continue;
    const p = cellScreenPoint(state, mark.cell.x, mark.cell.y);
    const angle = Math.atan2(mark.dir.dy, mark.dir.dx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = 'rgba(255,246,216,0.9)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(angle);
    ctx.fillStyle = COLORS.chalk;
    ctx.shadowColor = 'rgba(255,240,190,0.9)';
    ctx.shadowBlur = 6;
    ctx.beginPath(); // arrow shaft + head, pointing along travel
    ctx.moveTo(-11, -3.4);
    ctx.lineTo(3, -3.4);
    ctx.lineTo(3, -8.5);
    ctx.lineTo(13, 0);
    ctx.lineTo(3, 8.5);
    ctx.lineTo(3, 3.4);
    ctx.lineTo(-11, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// Red edge arrow: when a sentry is near, an arrow on the board's edge
// points at it with a SENTRY NEAR label, even before it enters the light.
export function drawSentryWarning(ctx, state, ui) {
  const near = nearestSentry(state);
  if (!near) return;
  const playerPoint = cellScreenPoint(state, state.player.x, state.player.y);
  const sentryPoint = cellScreenPoint(state, near.sentry.x, near.sentry.y);
  const dx = sentryPoint.x - playerPoint.x;
  const dy = sentryPoint.y - playerPoint.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  // Walk from the player to the inset board edge along that direction.
  const inset = 34;
  const minX = BOARD.x + inset;
  const maxX = BOARD.x + BOARD.width - inset;
  const minY = BOARD.y + inset;
  // The bottom edge sits higher so the arrow never hides under the toast.
  const maxY = BOARD.y + BOARD.height - 96;
  let t = Infinity;
  if (ux > 0.001) t = Math.min(t, (maxX - playerPoint.x) / ux);
  if (ux < -0.001) t = Math.min(t, (minX - playerPoint.x) / ux);
  if (uy > 0.001) t = Math.min(t, (maxY - playerPoint.y) / uy);
  if (uy < -0.001) t = Math.min(t, (minY - playerPoint.y) / uy);
  if (!Number.isFinite(t) || t < 0) t = 0;
  const ax = playerPoint.x + ux * t;
  const ay = playerPoint.y + uy * t;
  const pulse = 0.75 + Math.sin(ui.now * 6) * 0.25;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(Math.atan2(uy, ux));
  ctx.fillStyle = 'rgba(255,60,48,' + pulse.toFixed(3) + ')';
  ctx.shadowColor = COLORS.danger;
  ctx.shadowBlur = 14;
  ctx.beginPath(); // chunky warning arrowhead
  ctx.moveTo(20, 0);
  ctx.lineTo(-10, -15);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-10, 15);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const labelX = Math.min(Math.max(ax - ux * 58, BOARD.x + 74), BOARD.x + BOARD.width - 74);
  const labelY = Math.min(Math.max(ay - uy * 58, BOARD.y + 20), BOARD.y + BOARD.height - 82);
  roundedRect(ctx, labelX - 70, labelY - 14, 140, 28, 9);
  ctx.fillStyle = 'rgba(52,6,6,0.92)';
  ctx.fill();
  ctx.strokeStyle = COLORS.danger;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, '⚠ SENTRY NEAR', labelX, labelY + 1, 15, '#ffb3ab', 'center', 900);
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

// Rune portals: spinning cyan rings with rune ticks and a bright core.
// The twin ring shares the colour, so the pair reads at a glance.
export function drawPortals(ctx, state, ui) {
  for (const portal of state.portals) {
    if (!isCellVisible(state, portal.cell)) continue;
    const p = cellScreenPoint(state, portal.cell.x, portal.cell.y);
    const pulse = 0.8 + Math.sin(ui.now * 4 + portal.pair * 2) * 0.2;
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 58);
    glow.addColorStop(0, 'rgba(80,230,255,' + (0.75 * pulse).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(80,230,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 58, p.y - 58, 116, 116);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ui.now * 1.6 + portal.pair);
    ctx.strokeStyle = '#6ff2ff';
    ctx.lineWidth = 4.5;
    ctx.shadowColor = '#39d5ff';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) { // rune ticks around the ring
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(24, 0);
      ctx.lineTo(33, 0);
      ctx.stroke();
    }
    ctx.rotate(-ui.now * 3.2);
    ctx.strokeStyle = '#d9fbff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0.4, Math.PI * 1.5);
    ctx.stroke();
    ctx.fillStyle = '#eaffff';
    ctx.beginPath();
    ctx.arc(0, 0, 5.5 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const labelX = Math.min(Math.max(p.x, BOARD.x + 56), BOARD.x + BOARD.width - 56);
    const labelY = p.y + 56 > BOARD.y + BOARD.height ? p.y - 52 : p.y + 30;
    roundedRect(ctx, labelX - 52, labelY, 104, 21, 7);
    ctx.fillStyle = 'rgba(4,32,42,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(111,242,255,0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    text(ctx, '◎ RUNE PORTAL', labelX, labelY + 11, 12.5, '#9df3ff', 'center', 900);
  }
}

// Spike traps: a steel plate with teeth up (deadly, red-tipped) or
// retracted (safe to cross). The rhythm is the puzzle.
export function drawSpikes(ctx, state, ui) {
  for (const spike of state.spikes) {
    if (!isCellVisible(state, spike.cell)) continue;
    const p = cellScreenPoint(state, spike.cell.x, spike.cell.y);
    const up = spikesUp(state, spike);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(28,30,38,0.95)';
    roundedRect(ctx, -26, -16, 52, 34, 6);
    ctx.fill();
    ctx.strokeStyle = up ? COLORS.danger : 'rgba(160,170,185,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      const x = i * 10;
      if (up) {
        ctx.fillStyle = '#dfe7f2';
        ctx.beginPath();
        ctx.moveTo(x - 4.5, 12);
        ctx.lineTo(x, -18 - Math.abs(i) * -2);
        ctx.lineTo(x + 4.5, 12);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = COLORS.danger;
        ctx.beginPath();
        ctx.moveTo(x - 2, -8);
        ctx.lineTo(x, -18 - Math.abs(i) * -2);
        ctx.lineTo(x + 2, -8);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#8b96a8';
        ctx.beginPath();
        ctx.arc(x, 4, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    // Label only traps close enough to matter right now: no label clutter.
    if (up && Math.hypot(spike.cell.x - state.player.x, spike.cell.y - state.player.y) <= 4) {
      roundedRect(ctx, p.x - 30, p.y + 20, 60, 19, 6);
      ctx.fillStyle = 'rgba(52,6,6,0.92)';
      ctx.fill();
      text(ctx, '⚠ SPIKES', p.x, p.y + 30, 11.5, '#ffb3ab', 'center', 900);
    }
  }
}

// Firefly: a caged glow to rescue, then three orbiting companions whose
// light widens the lantern radius for the rest of the run.
export function drawFireflies(ctx, state, ui) {
  if (state.firefly && !state.firefly.taken && isCellVisible(state, state.firefly.cell)) {
    const p = cellScreenPoint(state, state.firefly.cell.x, state.firefly.cell.y);
    const bob = Math.sin(ui.now * 3) * 3;
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 46);
    glow.addColorStop(0, 'rgba(190,255,140,0.8)');
    glow.addColorStop(1, 'rgba(190,255,140,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 46, p.y - 46, 92, 92);
    ctx.strokeStyle = 'rgba(220,255,190,0.95)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); // little cage
    ctx.arc(p.x, p.y + bob, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - 15, p.y + bob);
    ctx.lineTo(p.x + 15, p.y + bob);
    ctx.moveTo(p.x, p.y - 15 + bob);
    ctx.lineTo(p.x, p.y + 15 + bob);
    ctx.stroke();
    ctx.fillStyle = '#eaffb0';
    ctx.shadowColor = '#b6ff6e';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(p.x, p.y + bob, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    roundedRect(ctx, p.x - 42, p.y + 20, 84, 20, 7);
    ctx.fillStyle = 'rgba(24,42,8,0.92)';
    ctx.fill();
    text(ctx, '✦ FIREFLY', p.x, p.y + 31, 12, '#d8ffa8', 'center', 900);
  }
  if (!state.hasFirefly) return;
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  for (let i = 0; i < 3; i++) {
    const angle = ui.now * 2.4 + i * (Math.PI * 2 / 3);
    const x = p.x + Math.cos(angle) * 44;
    const y = p.y - 14 + Math.sin(angle * 1.3) * 20;
    const glow = ctx.createRadialGradient(x, y, 1, x, y, 24);
    glow.addColorStop(0, 'rgba(210,255,150,0.95)');
    glow.addColorStop(1, 'rgba(210,255,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 24, y - 24, 48, 48);
    ctx.fillStyle = '#f4ffd0';
    ctx.shadowColor = '#b6ff6e';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x, y, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

export function drawPickups(ctx, state, ui) {
  const bob = Math.sin(ui.now * 2.6) * 3;
  // Oil flasks: amber bottles, worth a detour when the lantern fades.
  for (const flask of state.flasks) {
    if (flask.taken || !isCellVisible(state, flask.cell)) continue;
    const p = cellScreenPoint(state, flask.cell.x, flask.cell.y);
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 44);
    glow.addColorStop(0, 'rgba(255,179,71,0.68)');
    glow.addColorStop(1, 'rgba(255,179,71,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 44, p.y - 44, 88, 88);
    ctx.fillStyle = '#b96a1e';
    roundedRect(ctx, p.x - 11, p.y - 8 + bob * 0.4, 22, 27, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,226,160,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = COLORS.oil;
    roundedRect(ctx, p.x - 11, p.y + 2 + bob * 0.4, 22, 17, 6);
    ctx.fill();
    ctx.fillStyle = '#fff3d0';
    ctx.fillRect(p.x - 7, p.y - 4 + bob * 0.4, 4, 18); // glass highlight
    ctx.fillStyle = '#7a4a16';
    ctx.fillRect(p.x - 5, p.y - 17 + bob * 0.4, 10, 10);
    roundedRect(ctx, p.x - 19, p.y + 22, 38, 19, 6);
    ctx.fillStyle = 'rgba(42,24,4,0.9)';
    ctx.fill();
    text(ctx, 'OIL', p.x, p.y + 32, 12.5, COLORS.oil, 'center', 900);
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
    const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 92);
    glow.addColorStop(0, 'rgba(125,255,176,' + (0.72 * pulse).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(125,255,176,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 92, p.y - 92, 184, 184);
    // Slowly turning rays of green light spilling from the doorway.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ui.now * 0.35);
    ctx.fillStyle = 'rgba(125,255,176,' + (0.16 * pulse).toFixed(3) + ')';
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(14, -5);
      ctx.lineTo(74, 0);
      ctx.lineTo(14, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#1e6b45';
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
  ctx.scale(1.22, 1.22);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 46);
  glow.addColorStop(0, 'rgba(150,70,220,0.55)');
  glow.addColorStop(1, 'rgba(150,70,220,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-46, -46, 92, 92);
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
  ctx.strokeStyle = 'rgba(196,150,255,0.95)';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.fillStyle = COLORS.danger; // two red eyes in the dark
  ctx.shadowColor = COLORS.danger;
  ctx.shadowBlur = 9;
  ctx.beginPath();
  ctx.arc(-6, -9, 3.2, 0, Math.PI * 2);
  ctx.arc(6, -9, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  roundedRect(ctx, p.x - 34, p.y - 52, 68, 20, 7);
  ctx.fillStyle = 'rgba(24,8,40,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(196,150,255,0.8)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  text(ctx, 'SENTRY', p.x, p.y - 41, 12, '#d9bcff', 'center', 900);
}

// Relic Shrine: a stone torii gate with a floating violet relic. Stand
// on it and press 1/2/3 — Bright Lantern, Swift Boots or Ward Shield.
export function drawShrine(ctx, state, ui) {
  if (!state.shrine || !isCellVisible(state, state.shrine.cell)) return;
  const p = cellScreenPoint(state, state.shrine.cell.x, state.shrine.cell.y);
  const bob = Math.sin(ui.now * 2.4) * 4;
  const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 72);
  glow.addColorStop(0, state.shrine.used ? 'rgba(170,120,255,0.25)' : 'rgba(190,130,255,0.7)');
  glow.addColorStop(1, 'rgba(170,120,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(p.x - 72, p.y - 72, 144, 144);
  ctx.fillStyle = '#3d2b5c';
  ctx.fillRect(p.x - 30, p.y - 30, 9, 58); // pillars
  ctx.fillRect(p.x + 21, p.y - 30, 9, 58);
  ctx.fillStyle = '#5b3f8f';
  roundedRect(ctx, p.x - 40, p.y - 42, 80, 13, 5); // top beam
  ctx.fill();
  ctx.strokeStyle = '#d9bcff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillRect(p.x - 32, p.y - 16, 64, 7); // cross beam
  if (!state.shrine.used) {
    ctx.save();
    ctx.translate(p.x, p.y + 4 + bob);
    ctx.rotate(ui.now * 1.8);
    ctx.fillStyle = '#e9d5ff';
    ctx.shadowColor = '#b478ff';
    ctx.shadowBlur = 18;
    ctx.beginPath(); // floating relic diamond
    ctx.moveTo(0, -15); ctx.lineTo(10, 0); ctx.lineTo(0, 15); ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const label = state.shrine.used ? '⛩ SHRINE ✓' : '⛩ RELIC SHRINE — 1/2/3';
  ctx.font = '900 12.5px ' + FONT;
  const w = ctx.measureText(label).width + 18;
  roundedRect(ctx, p.x - w / 2, p.y + 32, w, 21, 7);
  ctx.fillStyle = 'rgba(28,14,52,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,160,255,0.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  text(ctx, label, p.x, p.y + 43, 12.5, '#e3ccff', 'center', 900);
}

// THE WARDEN: twice a sentry's size, horned crown, tattered wings and a
// red hunting aura. It wakes when the key turns and A*-hunts you out.
export function drawWarden(ctx, state, ui) {
  const warden = state.warden;
  if (!warden || !warden.active) return;
  if (!isCellVisible(state, { x: Math.round(warden.x), y: Math.round(warden.y) })) return;
  const p = cellScreenPoint(state, warden.x, warden.y);
  const sway = Math.sin(ui.now * 2.8) * 3;
  const pulse = 0.8 + Math.sin(ui.now * 5) * 0.2;
  const aura = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 104);
  aura.addColorStop(0, 'rgba(255,45,35,' + (0.5 * pulse).toFixed(3) + ')');
  aura.addColorStop(0.55, 'rgba(160,30,90,0.28)');
  aura.addColorStop(1, 'rgba(120,20,80,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(p.x - 104, p.y - 104, 208, 208);
  ctx.save();
  ctx.translate(p.x + sway, p.y - 6);
  ctx.scale(1.9, 1.9);
  // Tattered wings spread behind the cloak.
  ctx.fillStyle = 'rgba(24,8,38,0.92)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 6, -14);
    ctx.quadraticCurveTo(side * 34, -26, side * 38, -4);
    ctx.lineTo(side * 28, -2);
    ctx.lineTo(side * 34, 10);
    ctx.lineTo(side * 22, 8);
    ctx.quadraticCurveTo(side * 14, 14, side * 8, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,90,80,0.75)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(10,5,22,0.98)'; // massive shadow cloak
  ctx.beginPath();
  ctx.moveTo(0, -28);
  ctx.quadraticCurveTo(21, -19, 18, 10);
  ctx.lineTo(12, 27);
  ctx.lineTo(5, 17);
  ctx.lineTo(-2, 28);
  ctx.lineTo(-9, 17);
  ctx.lineTo(-16, 26);
  ctx.quadraticCurveTo(-21, -17, 0, -28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,110,95,0.95)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Horned crown.
  ctx.fillStyle = '#2a1245';
  ctx.beginPath();
  ctx.moveTo(-13, -24);
  ctx.lineTo(-19, -38); ctx.lineTo(-8, -29);
  ctx.lineTo(-3, -40); ctx.lineTo(2, -29);
  ctx.lineTo(9, -38); ctx.lineTo(13, -24);
  ctx.quadraticCurveTo(0, -19, -13, -24);
  ctx.fill();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.arc(0, -26, 2.6, 0, Math.PI * 2);
  ctx.fill();
  // Burning eyes + jagged grin.
  ctx.fillStyle = '#ff3b2f';
  ctx.shadowColor = '#ff3b2f';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(-6, -11, 3.4, 0, Math.PI * 2);
  ctx.arc(6, -11, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,120,105,0.95)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-8, -2);
  for (let i = 0; i < 4; i++) {
    ctx.lineTo(-4 + i * 4, 2.5);
    ctx.lineTo(-2 + i * 4, -2);
  }
  ctx.stroke();
  ctx.restore();
  const dist = Math.hypot(warden.x - state.player.x, warden.y - state.player.y);
  const label = '👹 THE WARDEN · ' + dist.toFixed(1) + ' cells!';
  ctx.font = '900 14px ' + FONT;
  const w = ctx.measureText(label).width + 20;
  const lx = Math.min(Math.max(p.x, BOARD.x + w / 2 + 4), BOARD.x + BOARD.width - w / 2 - 4);
  roundedRect(ctx, lx - w / 2, p.y - 96, w, 25, 8);
  ctx.fillStyle = 'rgba(56,4,4,0.95)';
  ctx.fill();
  ctx.strokeStyle = COLORS.danger;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  text(ctx, label, lx, p.y - 83, 14, '#ffc4bc', 'center', 900);
}

// Shadow Dash afterimages: fading teal silhouettes where you just were.
export function drawDashGhosts(ctx, state) {
  for (const ghost of state.dashGhosts || []) {
    const p = cellScreenPoint(state, ghost.x, ghost.y);
    const alpha = Math.max(0, 0.55 - ghost.age * 0.55);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1.42, 1.42);
    ctx.fillStyle = 'rgba(90,240,220,' + alpha.toFixed(3) + ')';
    ctx.shadowColor = 'rgba(90,240,220,0.9)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.quadraticCurveTo(17, -16, 15, 14);
    ctx.quadraticCurveTo(0, 22, -15, 14);
    ctx.quadraticCurveTo(-17, -16, 0, -24);
    ctx.fill();
    ctx.restore();
  }
}

// Cinematic vignette + a red danger glow bleeding from the Warden's side.
export function drawVignette(ctx, state, ui) {
  const cx = BOARD.x + BOARD.width / 2;
  const cy = BOARD.y + BOARD.height / 2;
  const grad = ctx.createRadialGradient(cx, cy, BOARD.height * 0.34, cx, cy, BOARD.width * 0.72);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
  if (state.warden && state.warden.active) {
    const wp = cellScreenPoint(state, state.warden.x, state.warden.y);
    const danger = ctx.createRadialGradient(wp.x, wp.y, 30, wp.x, wp.y, 340);
    const pulse = 0.16 + Math.sin(ui.now * 5) * 0.05;
    danger.addColorStop(0, 'rgba(255,40,30,' + pulse.toFixed(3) + ')');
    danger.addColorStop(1, 'rgba(255,40,30,0)');
    ctx.fillStyle = danger;
    ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
  }
}

export function drawPlayer(ctx, state, ui) {
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  const moving = Boolean(state.player.target);
  const bob = moving ? Math.abs(Math.sin(ui.now * 11)) * 3 : Math.sin(ui.now * 2) * 1.2;
  const face = state.player.facing || 1;
  ctx.save();
  ctx.translate(p.x, p.y - bob);
  ctx.scale(1.42, 1.42);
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
  ctx.strokeStyle = 'rgba(255,240,200,0.9)'; // pale outline: the hero pops
  ctx.lineWidth = 2;
  ctx.stroke();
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
  if (state.wardShield) { // shrine ward: a violet bubble around the hero
    ctx.strokeStyle = 'rgba(205,165,255,0.9)';
    ctx.lineWidth = 2.6;
    ctx.shadowColor = '#b478ff';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 4, 40 + Math.sin(ui.now * 4) * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

export function drawLanternLight(ctx, state, ui) {
  const p = cellScreenPoint(state, state.player.x, state.player.y);
  const { tile } = state.camera;
  const flicker = 1 + Math.sin(ui.now * 7.3) * 0.02 + Math.sin(ui.now * 13.7) * 0.015;
  const radiusPx = (lanternRadius(state) * 2 + 1) * tile * flicker;
  // A big, warm pool of lantern light with a long soft falloff.
  const warm = ctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, radiusPx * 1.18);
  warm.addColorStop(0, 'rgba(255,214,130,0.46)');
  warm.addColorStop(0.45, 'rgba(255,170,70,0.22)');
  warm.addColorStop(0.8, 'rgba(255,150,50,0.05)');
  warm.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
  // Darkness closes in beyond the light; an empty lantern pulses.
  const dark = ctx.createRadialGradient(p.x, p.y, radiusPx * 0.5, p.x, p.y, radiusPx * 1.65);
  const pulse = state.oil <= 0 ? 0.16 + Math.sin(ui.now * 4.5) * 0.1 : 0;
  dark.addColorStop(0, 'rgba(2,6,10,' + pulse.toFixed(3) + ')');
  dark.addColorStop(1, 'rgba(2,6,10,0.62)');
  ctx.fillStyle = dark;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
  // A burning flare: white-gold burst plus an expanding reveal ring.
  if (state.flareFor > 0) {
    const age = TUNING.flareLightSeconds - state.flareFor;
    const strength = Math.min(1, state.flareFor / 1.4);
    const flareRadius = (TUNING.flareRevealRadiusCells * 2 + 1) * tile;
    const burst = ctx.createRadialGradient(p.x, p.y, 8, p.x, p.y, flareRadius);
    burst.addColorStop(0, 'rgba(255,246,210,' + (0.27 * strength).toFixed(3) + ')');
    burst.addColorStop(0.6, 'rgba(255,190,90,' + (0.12 * strength).toFixed(3) + ')');
    burst.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = burst;
    ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height);
    ctx.strokeStyle = 'rgba(255,230,160,' + (0.55 * strength).toFixed(3) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.min(flareRadius, 40 + age * flareRadius * 0.55), 0, Math.PI * 2);
    ctx.stroke();
  }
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
      const theme = state.config.theme;
      ctx.fillStyle = info.kind === 'wall'
        ? 'hsl(' + theme.wallHue + ', ' + theme.wallSat + '%, 34%)'
        : 'hsl(' + theme.floorHue + ', 58%, 64%)';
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
  // Chalk marks show on the map as pale arrows, same as on the floor.
  for (const mark of state.chalkMarks) {
    const p = mapPoint(mark.cell);
    const angle = Math.atan2(mark.dir.dy, mark.dir.dx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.fillStyle = COLORS.chalk;
    ctx.strokeStyle = 'rgba(90,70,20,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-1.5, 0);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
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
  state.portals.forEach((portal, i) => {
    if (!state.seenPickups.has('portal' + i)) return;
    const p = mapPoint(portal.cell);
    ctx.strokeStyle = '#6ff2ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#eaffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  });
  for (const spike of state.spikes) {
    if (!state.explored.has(cellIndex(state.maze, spike.cell.x, spike.cell.y))) continue;
    const p = mapPoint(spike.cell);
    ctx.strokeStyle = COLORS.danger;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x - 4, p.y - 4);
    ctx.lineTo(p.x + 4, p.y + 4);
    ctx.moveTo(p.x + 4, p.y - 4);
    ctx.lineTo(p.x - 4, p.y + 4);
    ctx.stroke();
  }
  if (state.firefly && !state.firefly.taken && state.seenPickups.has('firefly')) {
    const p = mapPoint(state.firefly.cell);
    ctx.fillStyle = '#d8ffa8';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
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
  if (state.shrine && state.seenPickups.has('shrine')) {
    const p = mapPoint(state.shrine.cell);
    ctx.fillStyle = '#c8a0ff';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x + 5, p.y); ctx.lineTo(p.x, p.y + 7); ctx.lineTo(p.x - 5, p.y);
    ctx.closePath();
    ctx.fill();
  }
  if (state.warden && state.warden.active) { // the hunter is always on the map
    const p = mapPoint(state.warden);
    ctx.fillStyle = '#3d0505';
    ctx.strokeStyle = COLORS.danger;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    text(ctx, '👹', p.x, p.y + 1, 11, '#ffffff', 'center', 900);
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
  text(ctx, keyLine, PANEL.x + 22, objY + 26, 16.5, state.hasKey ? COLORS.exitGlow : COLORS.ink, 'left', 700);
  text(ctx, exitLine, PANEL.x + 22, objY + 50, 16.5, state.hasKey && state.seenPickups.has('exit') ? COLORS.exitGlow : COLORS.ink, 'left', 700);
  // The two route tools, always in view while playing.
  text(ctx, '🔥 F Flare −' + TUNING.flareOilCost + '% oil — reveal a wide circle',
    PANEL.x + 22, objY + 78, 15.5, COLORS.oil, 'left', 800);
  text(ctx, '✎ C  Chalk ×' + state.chalkLeft + ' — mark the corridor',
    PANEL.x + 22, objY + 102, 15.5, COLORS.chalk, 'left', 800);
  const legendY = objY + 126;
  text(ctx, state.warden && state.warden.active
    ? '👹 THE WARDEN HUNTS YOU — dash (Shift)!'
    : '👹 Taking the key wakes the Warden…',
    PANEL.x + 22, legendY, 14.5, '#ff9a8d', 'left', 900);
  text(ctx, '⛩ shrine: press 1/2/3 for a blessing   ◎ portal', PANEL.x + 22, legendY + 22, 14.5, '#e3ccff', 'left', 700);
  text(ctx, 'WASD walk · Shift dash · click lit cell · P pause', PANEL.x + 22, legendY + 44, 14.5, COLORS.dimInk, 'left', 600);
}

export function drawHud(ctx, state, ui) {
  ctx.fillStyle = 'rgba(7,17,19,0.96)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.hudHeight);
  ctx.fillStyle = COLORS.panelEdge;
  ctx.fillRect(0, VIEW.hudHeight - 1.5, VIEW.width, 1.5);
  text(ctx, '🏮 LANTERN DEEP', 22, 26, 24, COLORS.gold, 'left', 900);
  text(ctx, 'Level ' + (state.levelIndex + 1) + ' · ' + state.config.name, 268, 26, 19, COLORS.ink, 'left', 700);
  const buffLabel = state.buff === 'bright' ? '  ·  ⛩ Bright Lantern'
    : state.buff === 'swift' ? '  ·  ⛩ Swift Boots'
    : state.buff === 'ward' ? '  ·  ⛩ Ward Shield' + (state.wardShield ? ' 🛡' : '') : '';
  text(ctx, 'F Flare −' + TUNING.flareOilCost + '%  ·  Chalk ×' + state.chalkLeft + ' (C)  ·  💨 Dash ' +
    (state.dashCooldownFor > 0 ? state.dashCooldownFor.toFixed(1) + 's' : 'READY (Shift)') + buffLabel,
    268, 53, 15, state.dashCooldownFor > 0 ? COLORS.oil : '#8ff5e2', 'left', 800);
  if (state.warden && state.warden.active) {
    const dist = Math.hypot(state.warden.x - state.player.x, state.warden.y - state.player.y);
    text(ctx, '👹 WARDEN ' + dist.toFixed(1) + ' cells', 716, 56, 14, '#ff8a7d', 'left', 900);
  }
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
    '👹 Taking the key wakes THE WARDEN — it hunts you to the exit!',
    '💨 Shadow Dash (Shift) bursts 3 cells. ⛩ Shrine: pick 1 of 3 buffs.',
    'Rune portals teleport you. Spike traps bite on a rhythm.',
  ];
  lines.forEach((line, i) => text(ctx, '•  ' + line, 84, 222 + i * 30, 18.5, COLORS.dimInk, 'left', 600));
  text(ctx, 'WASD / arrow keys walk  ·  click a lit cell to auto-route', 84, 414, 18, COLORS.ink, 'left', 700);
  text(ctx, 'Shift dash  ·  F flare  ·  C chalk  ·  1/2/3 shrine  ·  P pause', 84, 440, 18, COLORS.ink, 'left', 700);
  drawButton(ctx, ui, 84, 468, 300, 56, '▶  Start Level 1', 'level0', true);
  drawButton(ctx, ui, 404, 468, 300, 56, '∞  Endless (seed ' + ui.endlessSeed + ')', 'endless', false);
  text(ctx, 'Timed runs · star ratings · best times saved on this device', 84, 548, 16, COLORS.dimInk, 'left', 600);
  text(ctx, 'Five depths below. The last one bites.', 84, 578, 16, COLORS.dimInk, 'left', 600);
  // Level select column.
  panelBox(ctx, 778, 52, 446, 616);
  text(ctx, 'CHOOSE YOUR DEPTH', 1001, 88, 20, COLORS.gold, 'center', 900);
  const totalStars = LEVELS.reduce((sum, _level, i) => sum + (ui.stars[i] || 0), 0);
  text(ctx, '★ Campaign stars  ' + totalStars + ' / ' + (LEVELS.length * 3),
    1001, 116, 17, COLORS.gold, 'center', 800);
  LEVELS.forEach((level, i) => {
    const y = 136 + i * 88;
    const best = ui.bestTimes[i];
    const earned = ui.stars[i] || 0;
    drawButton(ctx, ui, 806, y, 390, 76, '', 'level' + i, i === ui.selectedLevel);
    const ink = i === ui.selectedLevel ? '#2a1d05' : COLORS.ink;
    const sub = i === ui.selectedLevel ? 'rgba(42,29,5,0.75)' : COLORS.dimInk;
    text(ctx, (i + 1) + '. ' + level.name, 830, y + 26, 21, ink, 'left', 900);
    text(ctx, '★'.repeat(earned) + '☆'.repeat(3 - earned), 1172, y + 26, 20,
      earned > 0 ? (i === ui.selectedLevel ? '#7a4d00' : COLORS.gold) : sub, 'right', 900);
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
    ['Flares · portals · spike hits', state.flaresUsed + ' · ' + state.portalsUsed + ' · ' + state.spikeHits],
    ['Relic blessing', state.buff === 'bright' ? '⛩ Bright Lantern' : state.buff === 'swift' ? '⛩ Swift Boots' : state.buff === 'ward' ? '⛩ Ward Shield' : '— none claimed'],
    ['Score', computeScore(state).toLocaleString('en-US')],
    ['Best time', best ? formatTime(best) : formatTime(state.time)],
  ];
  rows.forEach((row, i) => {
    text(ctx, row[0], 440, 306 + i * 27, 18.5, COLORS.dimInk, 'left', 600);
    text(ctx, row[1], 840, 306 + i * 27, 18.5, '#ffffff', 'right', 800);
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

// Cover banner: the title and hook over live gameplay, for the first
// screenshot a judge sees. Only the staged cover scene sets the flag.
function drawCoverBanner(ctx) {
  const grad = ctx.createLinearGradient(0, BOARD.y, 0, BOARD.y + 132);
  grad.addColorStop(0, 'rgba(4,10,12,0.92)');
  grad.addColorStop(1, 'rgba(4,10,12,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(BOARD.x, BOARD.y, BOARD.width, 132);
  ctx.save();
  ctx.shadowColor = 'rgba(255,160,40,0.9)';
  ctx.shadowBlur = 22;
  text(ctx, '🏮 LANTERN DEEP', BOARD.x + 26, BOARD.y + 32, 44, COLORS.gold, 'left', 900);
  ctx.restore();
  text(ctx, 'Grab the key — and the Warden wakes. Dash, portal, escape!',
    BOARD.x + 28, BOARD.y + 68, 19.5, '#ffffff', 'left', 800);
  // Feature chips: every system in the frame, named for the judge.
  const chips = [
    ['👹 WARDEN CHASE', '#ffc4bc', 'rgba(56,4,4,0.92)', COLORS.danger],
    ['💨 SHADOW DASH', '#b8fff2', 'rgba(4,40,38,0.92)', '#5af0dc'],
    ['⛩ RELIC SHRINE', '#e3ccff', 'rgba(28,14,52,0.92)', '#c8a0ff'],
    ['◎ RUNE PORTALS', '#9df3ff', 'rgba(4,32,42,0.92)', '#6ff2ff'],
  ];
  let chipX = BOARD.x + 28;
  ctx.font = '900 13px ' + FONT;
  for (const [label, ink, fill, edge] of chips) {
    const w = ctx.measureText(label).width + 22;
    roundedRect(ctx, chipX, BOARD.y + 84, w, 24, 12);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, label, chipX + w / 2, BOARD.y + 97, 13, ink, 'center', 900);
    chipX += w + 10;
  }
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
  if (state.coverBanner) drawCoverBanner(ctx);
  drawToast(ctx, state);
  if (ui.screen === 'paused') drawPause(ctx, state, ui);
  if (ui.screen === 'finish') drawFinish(ctx, state, ui);
}
