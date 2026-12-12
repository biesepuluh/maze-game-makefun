// Maze generation and pathfinding. Pure logic, no drawing, no browser:
// a grid of cells, each with four walls, carved by a recursive backtracker,
// then a few extra walls knocked out so wrong turns can loop back instead
// of always dead-ending (route choice is the game).
import { makeSeededRandom, randomInt, shuffled } from './random.js';

export const DIRECTIONS = [
  { name: 'north', dx: 0, dy: -1, wall: 'north', opposite: 'south' },
  { name: 'east', dx: 1, dy: 0, wall: 'east', opposite: 'west' },
  { name: 'south', dx: 0, dy: 1, wall: 'south', opposite: 'north' },
  { name: 'west', dx: -1, dy: 0, wall: 'west', opposite: 'east' },
];

export function cellIndex(maze, x, y) {
  return y * maze.width + x;
}

export function cellAt(maze, x, y) {
  if (x < 0 || y < 0 || x >= maze.width || y >= maze.height) return null;
  return maze.cells[cellIndex(maze, x, y)];
}

export function generateMaze(width, height, seed, loopCount) {
  const random = makeSeededRandom(seed);
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      cells.push({
        x, y,
        walls: { north: true, east: true, south: true, west: true },
        carved: false,
      });
    }
  }
  const maze = { width, height, cells, seed };
  carvePerfectMaze(maze, random);
  carveLoops(maze, random, loopCount || 0);
  return maze;
}

// Iterative recursive-backtracker: depth-first carving gives long winding
// corridors with satisfying dead ends.
function carvePerfectMaze(maze, random) {
  const start = cellAt(maze, 0, 0);
  start.carved = true;
  const stack = [start];
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const options = [];
    for (const dir of DIRECTIONS) {
      const next = cellAt(maze, current.x + dir.dx, current.y + dir.dy);
      if (next && !next.carved) options.push({ dir, next });
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const chosen = options[randomInt(random, options.length)];
    current.walls[chosen.dir.wall] = false;
    chosen.next.walls[chosen.dir.opposite] = false;
    chosen.next.carved = true;
    stack.push(chosen.next);
  }
}

// Knock out a few interior walls: alternate routes make oil detours and
// sentry dodges real decisions instead of forced backtracking.
export function carveLoops(maze, random, loopCount) {
  let removed = 0;
  let guard = loopCount * 40 + 40;
  while (removed < loopCount && guard-- > 0) {
    const x = randomInt(random, maze.width);
    const y = randomInt(random, maze.height);
    const dir = DIRECTIONS[randomInt(random, 2)]; // north or east only, no doubles
    const cell = cellAt(maze, x, y);
    const next = cellAt(maze, x + dir.dx, y + dir.dy);
    if (!next || !cell.walls[dir.wall]) continue;
    cell.walls[dir.wall] = false;
    next.walls[dir.opposite] = false;
    removed++;
  }
  return removed;
}

export function openNeighbours(maze, cell) {
  const result = [];
  for (const dir of DIRECTIONS) {
    if (cell.walls[dir.wall]) continue;
    const next = cellAt(maze, cell.x + dir.dx, cell.y + dir.dy);
    if (next) result.push(next);
  }
  return result;
}

export function isDeadEnd(maze, cell) {
  return openNeighbours(maze, cell).length === 1;
}

// Breadth-first distances from one cell to everywhere (placement + par).
export function solveDistance(maze, from) {
  const dist = new Array(maze.width * maze.height).fill(-1);
  const queue = [from];
  dist[cellIndex(maze, from.x, from.y)] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const d = dist[cellIndex(maze, cell.x, cell.y)];
    for (const next of openNeighbours(maze, cell)) {
      const i = cellIndex(maze, next.x, next.y);
      if (dist[i] === -1) {
        dist[i] = d + 1;
        queue.push(next);
      }
    }
  }
  return dist;
}

// A* over maze cells: click-to-walk routing and sentry patrol paths.
// Returns cells from (excluding) start to (including) goal, or [].
export function findPathAStar(maze, start, goal) {
  if (start.x === goal.x && start.y === goal.y) return [];
  const open = [start];
  const cameFrom = new Map();
  const gScore = new Map([[cellIndex(maze, start.x, start.y), 0]]);
  const heuristic = (c) => Math.abs(c.x - goal.x) + Math.abs(c.y - goal.y);
  const fScore = new Map([[cellIndex(maze, start.x, start.y), heuristic(start)]]);
  const inOpen = new Set([cellIndex(maze, start.x, start.y)]);

  while (open.length > 0) {
    let bestAt = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore.get(cellIndex(maze, open[i].x, open[i].y)) <
          fScore.get(cellIndex(maze, open[bestAt].x, open[bestAt].y))) bestAt = i;
    }
    const current = open.splice(bestAt, 1)[0];
    inOpen.delete(cellIndex(maze, current.x, current.y));
    if (current.x === goal.x && current.y === goal.y) {
      const path = [current];
      let node = current;
      while (cameFrom.has(cellIndex(maze, node.x, node.y))) {
        node = cameFrom.get(cellIndex(maze, node.x, node.y));
        if (node.x === start.x && node.y === start.y) break;
        path.unshift(node);
      }
      return path;
    }
    const g = gScore.get(cellIndex(maze, current.x, current.y));
    for (const next of openNeighbours(maze, current)) {
      const i = cellIndex(maze, next.x, next.y);
      const tentative = g + 1;
      if (tentative < (gScore.get(i) ?? Infinity)) {
        cameFrom.set(i, current);
        gScore.set(i, tentative);
        fScore.set(i, tentative + heuristic(next));
        if (!inOpen.has(i)) {
          open.push(next);
          inOpen.add(i);
        }
      }
    }
  }
  return [];
}

export function shuffledCells(maze, random) {
  return shuffled(random, maze.cells);
}
