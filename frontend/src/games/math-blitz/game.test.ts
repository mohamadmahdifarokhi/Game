/**
 * Unit + smoke tests for Math Blitz.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import gameModule from './index';
import { answer, buildChoices, generateProblem, initialState } from './logic';
import { makeContext, seededRng } from '../test-utils';

describe('math-blitz logic', () => {
  it('generates problems whose stated answer matches the operands', () => {
    const rng = seededRng();
    for (let i = 0; i < 50; i += 1) {
      const p = generateProblem(rng);
      const expected =
        p.operator === '+' ? p.a + p.b : p.operator === '-' ? p.a - p.b : p.a * p.b;
      expect(p.answer).toBe(expected);
      expect(p.answer).toBeGreaterThanOrEqual(0);
      expect(p.choices).toContain(p.answer);
      expect(new Set(p.choices).size).toBe(4);
    }
  });

  it('always includes the correct answer among four distinct choices', () => {
    const rng = seededRng(99);
    const choices = buildChoices(7, rng);
    expect(choices).toContain(7);
    expect(new Set(choices).size).toBe(4);
  });

  it('increments score only on a correct answer', () => {
    const problem = { a: 2, b: 3, operator: '+' as const, answer: 5, choices: [5, 6, 7, 8] };
    let state = initialState();
    state = answer(state, 5, problem);
    expect(state).toEqual({ score: 1, correct: 1, wrong: 0 });
    state = answer(state, 6, problem);
    expect(state).toEqual({ score: 1, correct: 1, wrong: 1 });
  });
});

describe('math-blitz module', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('has matching meta id, puzzle category, and sensible score range', () => {
    expect(gameModule.meta.id).toBe('math-blitz');
    expect(gameModule.meta.category).toBe('puzzle');
    expect(gameModule.meta.higherIsBetter).toBe(true);
    expect(gameModule.meta.scoreRange.min).toBeLessThan(gameModule.meta.scoreRange.max);
  });

  it('mounts, calls onReady, and renders a question with choices', () => {
    const h = makeContext();
    const instance = gameModule.mount(h.ctx);
    expect(h.onReady).toHaveBeenCalledOnce();
    expect(h.container.querySelector('.mblitz-root')).not.toBeNull();
    expect(h.container.querySelectorAll('button')).toHaveLength(4);
    instance.destroy();
    expect(h.container.childElementCount).toBe(0);
  });

  it('calls onGameOver when the countdown expires', () => {
    vi.useFakeTimers();
    const h = makeContext();
    const instance = gameModule.mount(h.ctx);
    // Advance past the 30s round.
    vi.advanceTimersByTime(30_100);
    expect(h.onGameOver).toHaveBeenCalledOnce();
    const result = h.onGameOver.mock.calls[0][0];
    expect(typeof result.score).toBe('number');
    instance.destroy();
  });
});
