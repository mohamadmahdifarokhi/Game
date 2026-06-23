/**
 * Unit + smoke tests for Maze Runner.
 */
import { afterEach, describe, expect, it } from 'vitest';
import gameModule from './index';
import {
  type Maze,
  type Move,
  applyMove,
  atExit,
  canMove,
  generateMaze,
  scoreForTime,
} from './logic';
import { makeContext, seededRng } from '../test-utils';

/** Breadth-first reachability check from start to exit. */
function isSolvable(maze: Maze): boolean {
  const queue: Array<{ x: number; y: number }> = [maze.start];
  const seen = new Set<string>([`${maze.start.x},${maze.start.y}`]);
  const moves: Move[] = ['up', 'down', 'left', 'right'];
  while (queue.length > 0) {
    const pos = queue.shift() as { x: number; y: number };
    if (atExit(maze, pos)) {
      return true;
    }
    for (const m of moves) {
      if (canMove(maze, pos, m)) {
        const next = applyMove(maze, pos, m);
        const key = `${next.x},${next.y}`;
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
  }
  return false;
}

describe('maze-runner logic', () => {
  it('generates a maze that is always solvable (perfect maze)', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const maze = generateMaze(8, 8, seededRng(seed));
      expect(maze.cells).toHaveLength(64);
      expect(isSolvable(maze)).toBe(true);
    }
  });

  it('blocks movement through walls and off the grid', () => {
    const maze = generateMaze(8, 8, seededRng());
    // Cannot move up or left out of the top-left start cell.
    expect(canMove(maze, maze.start, 'up')).toBe(false);
    expect(canMove(maze, maze.start, 'left')).toBe(false);
    // A blocked move returns the same position.
    const blocked = applyMove(maze, maze.start, 'up');
    expect(blocked).toEqual(maze.start);
  });

  it('scores inverse time: faster finishes score higher and stay positive', () => {
    const fast = scoreForTime(2_000);
    const slow = scoreForTime(20_000);
    expect(fast).toBeGreaterThan(slow);
    expect(slow).toBeGreaterThanOrEqual(1);
    expect(scoreForTime(0)).toBeGreaterThan(0);
  });
});

describe('maze-runner module', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('has matching meta id, puzzle category, and sensible score range', () => {
    expect(gameModule.meta.id).toBe('maze-runner');
    expect(gameModule.meta.category).toBe('puzzle');
    expect(gameModule.meta.higherIsBetter).toBe(true);
    expect(gameModule.meta.scoreRange.min).toBeLessThan(gameModule.meta.scoreRange.max);
  });

  it('mounts, calls onReady, renders the maze grid, and destroys cleanly', () => {
    const h = makeContext();
    const instance = gameModule.mount(h.ctx);
    expect(h.onReady).toHaveBeenCalledOnce();
    expect(h.container.querySelector('.maze-root')).not.toBeNull();
    // 8x8 grid of cell divs.
    expect(h.container.querySelectorAll('.maze-root > div > div')).toHaveLength(64);
    instance.destroy();
    expect(h.container.childElementCount).toBe(0);
  });
});
