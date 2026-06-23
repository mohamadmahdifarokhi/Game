/**
 * Pure, deterministic game logic for 2048 Mini (catalog id `2048-mini`).
 *
 * Kept free of DOM/engine concerns so it can be unit tested in isolation and,
 * because all randomness flows through an injected `rng`, replayed
 * deterministically by the anti-cheat layer.
 */

export type Direction = 'left' | 'right' | 'up' | 'down';

/** A 4x4 board stored row-major; 0 represents an empty cell. */
export type Board = number[];

export const BOARD_SIZE = 4;
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;

/** A fresh, empty board. */
export function createBoard(): Board {
  return new Array<number>(CELL_COUNT).fill(0);
}

/** Indices of empty cells. */
export function emptyCells(board: Board): number[] {
  const cells: number[] = [];
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === 0) {
      cells.push(i);
    }
  }
  return cells;
}

/**
 * Place a new tile (2 with 90% probability, otherwise 4) into a random empty
 * cell. Returns a new board; if the board is full the same values are returned.
 */
export function addRandomTile(board: Board, rng: () => number): Board {
  const empties = emptyCells(board);
  if (empties.length === 0) {
    return board.slice();
  }
  const next = board.slice();
  const cell = empties[Math.floor(rng() * empties.length) % empties.length];
  next[cell] = rng() < 0.9 ? 2 : 4;
  return next;
}

/**
 * Slide and merge a single row to the left.
 * Returns the resulting row plus the score gained from merges.
 */
export function slideRowLeft(row: number[]): { row: number[]; gained: number } {
  const compact = row.filter((v) => v !== 0);
  const result: number[] = [];
  let gained = 0;
  for (let i = 0; i < compact.length; i += 1) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const merged = compact[i] * 2;
      result.push(merged);
      gained += merged;
      i += 1; // consume the partner tile
    } else {
      result.push(compact[i]);
    }
  }
  while (result.length < BOARD_SIZE) {
    result.push(0);
  }
  return { row: result, gained };
}

function getRow(board: Board, r: number): number[] {
  return board.slice(r * BOARD_SIZE, r * BOARD_SIZE + BOARD_SIZE);
}

function setRow(board: Board, r: number, row: number[]): void {
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    board[r * BOARD_SIZE + c] = row[c];
  }
}

/** Transpose the board (rows <-> columns). */
function transpose(board: Board): Board {
  const out = createBoard();
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      out[c * BOARD_SIZE + r] = board[r * BOARD_SIZE + c];
    }
  }
  return out;
}

/** Reverse each row of the board (horizontal mirror). */
function reverseRows(board: Board): Board {
  const out = createBoard();
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    const row = getRow(board, r).reverse();
    setRow(out, r, row);
  }
  return out;
}

/**
 * Apply a move in the given direction.
 * Returns the new board, the score gained, and whether anything moved.
 */
export function move(board: Board, dir: Direction): { board: Board; gained: number; moved: boolean } {
  // Normalize every direction to a left-slide via transpose/reverse.
  let work: Board;
  switch (dir) {
    case 'left':
      work = board.slice();
      break;
    case 'right':
      work = reverseRows(board);
      break;
    case 'up':
      work = transpose(board);
      break;
    case 'down':
      work = reverseRows(transpose(board));
      break;
    default:
      work = board.slice();
  }

  let gained = 0;
  const slid = createBoard();
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    const { row, gained: g } = slideRowLeft(getRow(work, r));
    setRow(slid, r, row);
    gained += g;
  }

  // Undo the normalization.
  let result: Board;
  switch (dir) {
    case 'left':
      result = slid;
      break;
    case 'right':
      result = reverseRows(slid);
      break;
    case 'up':
      result = transpose(slid);
      break;
    case 'down':
      result = transpose(reverseRows(slid));
      break;
    default:
      result = slid;
  }

  const moved = result.some((v, i) => v !== board[i]);
  return { board: result, gained, moved };
}

/** True if any move is still possible (an empty cell or a mergeable pair). */
export function hasMoves(board: Board): boolean {
  if (emptyCells(board).length > 0) {
    return true;
  }
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const v = board[r * BOARD_SIZE + c];
      if (c + 1 < BOARD_SIZE && v === board[r * BOARD_SIZE + c + 1]) {
        return true;
      }
      if (r + 1 < BOARD_SIZE && v === board[(r + 1) * BOARD_SIZE + c]) {
        return true;
      }
    }
  }
  return false;
}

/** Highest tile value currently on the board. */
export function maxTile(board: Board): number {
  return board.reduce((m, v) => (v > m ? v : m), 0);
}

/** Seed a new game board with two starting tiles. */
export function startBoard(rng: () => number): Board {
  return addRandomTile(addRandomTile(createBoard(), rng), rng);
}
