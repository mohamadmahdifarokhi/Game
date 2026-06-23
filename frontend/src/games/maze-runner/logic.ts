/**
 * Pure, deterministic logic for Maze Runner (catalog id `maze-runner`).
 *
 * A perfect maze is generated with a seeded recursive-backtracker so the layout
 * is fully reproducible for replay-based anti-cheat. Scoring is inverse time:
 * finishing faster yields a higher score. No DOM/timer concerns here.
 */

export interface Cell {
  /** Wall presence on each side; true means a wall blocks movement. */
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}

export interface Maze {
  width: number;
  height: number;
  /** Row-major grid of cells. */
  cells: Cell[];
  start: { x: number; y: number };
  exit: { x: number; y: number };
}

export type Move = 'up' | 'down' | 'left' | 'right';

function index(width: number, x: number, y: number): number {
  return y * width + x;
}

function walledCell(): Cell {
  return { top: true, right: true, bottom: true, left: true };
}

/**
 * Generate a perfect maze (exactly one path between any two cells) using a
 * deterministic recursive-backtracker driven by the seeded rng.
 */
export function generateMaze(width: number, height: number, rng: () => number): Maze {
  const cells: Cell[] = [];
  for (let i = 0; i < width * height; i += 1) {
    cells.push(walledCell());
  }

  const visited = new Array<boolean>(width * height).fill(false);
  const stack: Array<{ x: number; y: number }> = [];
  let current = { x: 0, y: 0 };
  visited[index(width, current.x, current.y)] = true;
  let visitedCount = 1;
  const total = width * height;

  while (visitedCount < total) {
    const neighbors = unvisitedNeighbors(current, width, height, visited);
    if (neighbors.length > 0) {
      const next = neighbors[Math.floor(rng() * neighbors.length) % neighbors.length];
      carve(cells, width, current, next);
      stack.push(current);
      current = next;
      visited[index(width, current.x, current.y)] = true;
      visitedCount += 1;
    } else if (stack.length > 0) {
      current = stack.pop() as { x: number; y: number };
    } else {
      break;
    }
  }

  return {
    width,
    height,
    cells,
    start: { x: 0, y: 0 },
    exit: { x: width - 1, y: height - 1 },
  };
}

function unvisitedNeighbors(
  cell: { x: number; y: number },
  width: number,
  height: number,
  visited: boolean[],
): Array<{ x: number; y: number }> {
  const candidates = [
    { x: cell.x, y: cell.y - 1 },
    { x: cell.x + 1, y: cell.y },
    { x: cell.x, y: cell.y + 1 },
    { x: cell.x - 1, y: cell.y },
  ];
  return candidates.filter(
    (c) =>
      c.x >= 0 &&
      c.x < width &&
      c.y >= 0 &&
      c.y < height &&
      !visited[index(width, c.x, c.y)],
  );
}

/** Remove the wall between two orthogonally adjacent cells. */
function carve(cells: Cell[], width: number, a: { x: number; y: number }, b: { x: number; y: number }): void {
  const ai = index(width, a.x, a.y);
  const bi = index(width, b.x, b.y);
  if (b.x === a.x && b.y === a.y - 1) {
    cells[ai].top = false;
    cells[bi].bottom = false;
  } else if (b.x === a.x + 1 && b.y === a.y) {
    cells[ai].right = false;
    cells[bi].left = false;
  } else if (b.x === a.x && b.y === a.y + 1) {
    cells[ai].bottom = false;
    cells[bi].top = false;
  } else if (b.x === a.x - 1 && b.y === a.y) {
    cells[ai].left = false;
    cells[bi].right = false;
  }
}

/** True if movement from a position in the given direction is unobstructed. */
export function canMove(maze: Maze, pos: { x: number; y: number }, move: Move): boolean {
  const cell = maze.cells[index(maze.width, pos.x, pos.y)];
  switch (move) {
    case 'up':
      return pos.y > 0 && !cell.top;
    case 'right':
      return pos.x < maze.width - 1 && !cell.right;
    case 'down':
      return pos.y < maze.height - 1 && !cell.bottom;
    case 'left':
      return pos.x > 0 && !cell.left;
    default:
      return false;
  }
}

/** Apply a move, returning the new position (unchanged if blocked). */
export function applyMove(maze: Maze, pos: { x: number; y: number }, move: Move): { x: number; y: number } {
  if (!canMove(maze, pos, move)) {
    return { ...pos };
  }
  switch (move) {
    case 'up':
      return { x: pos.x, y: pos.y - 1 };
    case 'right':
      return { x: pos.x + 1, y: pos.y };
    case 'down':
      return { x: pos.x, y: pos.y + 1 };
    case 'left':
      return { x: pos.x - 1, y: pos.y };
    default:
      return { ...pos };
  }
}

/** True once the player has reached the exit cell. */
export function atExit(maze: Maze, pos: { x: number; y: number }): boolean {
  return pos.x === maze.exit.x && pos.y === maze.exit.y;
}

/**
 * Inverse-time score: faster completion scores higher. Uses a fixed numerator
 * so any non-negative elapsed time maps to a positive, monotonically
 * decreasing score. Clamped to at least 1 for a valid completion.
 */
export function scoreForTime(elapsedMs: number): number {
  const safeMs = Math.max(1, Math.round(elapsedMs));
  return Math.max(1, Math.round(60_000_000 / safeMs));
}
