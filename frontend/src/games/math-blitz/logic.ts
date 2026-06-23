/**
 * Pure, deterministic logic for Math Blitz (catalog id `math-blitz`).
 *
 * Generates arithmetic problems from a seeded RNG so the problem stream is
 * fully reproducible for replay-based anti-cheat. No DOM/timer concerns here.
 */

export type Operator = '+' | '-' | '*';

export interface Problem {
  a: number;
  b: number;
  operator: Operator;
  answer: number;
  /** Four answer choices including the correct one, in display order. */
  choices: number[];
}

const OPERATORS: Operator[] = ['+', '-', '*'];

function pick<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function compute(a: number, b: number, op: Operator): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    default:
      return a + b;
  }
}

/**
 * Generate a single arithmetic problem with four distinct answer choices.
 * Operands are kept small and subtraction is ordered so answers stay
 * non-negative, keeping the game approachable.
 */
export function generateProblem(rng: () => number): Problem {
  const operator = pick(OPERATORS, rng);
  let a: number;
  let b: number;

  if (operator === '*') {
    a = 2 + Math.floor(rng() * 11); // 2..12
    b = 2 + Math.floor(rng() * 11);
  } else {
    a = 1 + Math.floor(rng() * 50); // 1..50
    b = 1 + Math.floor(rng() * 50);
    if (operator === '-' && b > a) {
      [a, b] = [b, a]; // keep the answer non-negative
    }
  }

  const answer = compute(a, b, operator);
  const choices = buildChoices(answer, rng);
  return { a, b, operator, answer, choices };
}

/** Build four distinct choices that always include the correct answer. */
export function buildChoices(answer: number, rng: () => number): number[] {
  const set = new Set<number>([answer]);
  let guard = 0;
  while (set.size < 4 && guard < 50) {
    guard += 1;
    const delta = 1 + Math.floor(rng() * 9); // 1..9
    const sign = rng() < 0.5 ? -1 : 1;
    const candidate = answer + sign * delta;
    if (candidate >= 0) {
      set.add(candidate);
    }
  }
  // Fallback fill if collisions/negatives starved the set.
  let extra = answer + 10;
  while (set.size < 4) {
    set.add(extra);
    extra += 1;
  }

  const choices = Array.from(set);
  // Deterministic shuffle using the seeded rng (Fisher-Yates).
  for (let i = choices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices;
}

export interface BlitzState {
  score: number;
  correct: number;
  wrong: number;
}

export function initialState(): BlitzState {
  return { score: 0, correct: 0, wrong: 0 };
}

/**
 * Apply an answer to the running state. A correct answer adds a point; a wrong
 * answer is tracked but never lowers the score below zero.
 */
export function answer(state: BlitzState, choice: number, problem: Problem): BlitzState {
  if (choice === problem.answer) {
    return { ...state, score: state.score + 1, correct: state.correct + 1 };
  }
  return { ...state, wrong: state.wrong + 1 };
}
