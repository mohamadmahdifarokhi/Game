/**
 * Unit + smoke tests for 2048 Mini.
 */
import { afterEach, describe, expect, it } from 'vitest';
import gameModule from './index';
import {
  createBoard,
  hasMoves,
  maxTile,
  move,
  slideRowLeft,
  startBoard,
} from './logic';
import { makeContext, seededRng } from '../test-utils';

describe('2048-mini logic', () => {
  it('slides and merges a row left, scoring the merged value', () => {
    expect(slideRowLeft([2, 2, 0, 0])).toEqual({ row: [4, 0, 0, 0], gained: 4 });
    expect(slideRowLeft([2, 2, 2, 2])).toEqual({ row: [4, 4, 0, 0], gained: 8 });
    expect(slideRowLeft([4, 0, 4, 0])).toEqual({ row: [8, 0, 0, 0], gained: 8 });
    expect(slideRowLeft([2, 4, 2, 4])).toEqual({ row: [2, 4, 2, 4], gained: 0 });
  });

  it('does not merge a tile twice in a single move', () => {
    // 4,4,4,0 -> 8,4,0,0 (left pair merges, third tile slides, no chain merge)
    expect(slideRowLeft([4, 4, 4, 0])).toEqual({ row: [8, 4, 0, 0], gained: 8 });
  });

  it('reports moved=false when a move changes nothing', () => {
    const board = [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const result = move(board, 'left');
    expect(result.moved).toBe(false);
    expect(result.gained).toBe(0);
  });

  it('detects a board with no remaining moves', () => {
    const full = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
    expect(hasMoves(full)).toBe(false);
    expect(hasMoves(createBoard())).toBe(true);
  });

  it('startBoard places exactly two tiles', () => {
    const board = startBoard(seededRng());
    const nonEmpty = board.filter((v) => v !== 0);
    expect(nonEmpty).toHaveLength(2);
    expect(nonEmpty.every((v) => v === 2 || v === 4)).toBe(true);
    expect(maxTile(board)).toBeGreaterThanOrEqual(2);
  });
});

describe('2048-mini module', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('has matching meta id, puzzle category, and sensible score range', () => {
    expect(gameModule.meta.id).toBe('2048-mini');
    expect(gameModule.meta.category).toBe('puzzle');
    expect(gameModule.meta.higherIsBetter).toBe(true);
    expect(gameModule.meta.scoreRange.min).toBeLessThan(gameModule.meta.scoreRange.max);
  });

  it('mounts, calls onReady, renders into the container, and destroys cleanly', () => {
    const h = makeContext();
    const instance = gameModule.mount(h.ctx);
    expect(h.onReady).toHaveBeenCalledOnce();
    expect(h.container.querySelector('.g2048-grid')).not.toBeNull();
    instance.destroy();
    expect(h.container.childElementCount).toBe(0);
  });
});
