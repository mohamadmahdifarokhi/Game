/**
 * Snake (gameId: snake-classic, category: arcade).
 *
 * Core loop: the snake moves continuously on a grid; steer with swipes or
 * arrow keys to eat food, which grows the snake. The run ends on self-collision
 * or hitting a wall. Score is the snake's length (design "The 20 Launch Games"
 * #8).
 *
 * Self-contained `GameModule` (Req 5.1, 5.5) shipped as its own code-split
 * chunk (default export). Food placement uses the seeded `ctx.rng` for fair
 * replays; it calls `ctx.onReady()` on mount, `ctx.onScore` whenever the snake
 * grows, and `ctx.onGameOver({ score })` at the end.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawGrid,
  fillGlowCircle,
  fillRoundedRect,
  mixHex,
  withAlpha,
  Particles,
} from '../_shared/theme';

const COLS = 20;
const ROWS = 24;
const CELL = 16;
const WIDTH = COLS * CELL;
const HEIGHT = ROWS * CELL;
const STEP_MS = 130; // time between grid advances

interface Cell {
  x: number;
  y: number;
}

type Dir = 'up' | 'down' | 'left' | 'right';

const DELTAS: Record<Dir, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Dir, Dir> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

const meta = {
  id: 'snake-classic',
  name: 'Snake',
  category: 'arcade',
  scoreRange: { min: 1, max: COLS * ROWS },
  higherIsBetter: true,
} as const;

const snakeClassic: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);

    let snake: Cell[] = [
      { x: 8, y: 12 },
      { x: 7, y: 12 },
      { x: 6, y: 12 },
    ];
    let dir: Dir = 'right';
    let pendingDir: Dir = dir;
    let food: Cell = placeFood();
    let alive = true;
    let accumulator = 0;
    let score = snake.length;
    let pulse = 0;
    const particles = new Particles();

    function placeFood(): Cell {
      // Reject cells occupied by the snake using the seeded RNG.
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const x = Math.floor(ctx.rng() * COLS);
        const y = Math.floor(ctx.rng() * ROWS);
        if (!snake.some((c) => c.x === x && c.y === y)) {
          return { x, y };
        }
      }
      return { x: 0, y: 0 };
    }

    const setDir = (next: Dir): void => {
      if (next !== OPPOSITE[dir]) {
        pendingDir = next;
      }
    };

    const onKey = (e: KeyboardEvent): void => {
      switch (e.key) {
        case 'ArrowUp':
          setDir('up');
          break;
        case 'ArrowDown':
          setDir('down');
          break;
        case 'ArrowLeft':
          setDir('left');
          break;
        case 'ArrowRight':
          setDir('right');
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);

    let touchStart: { x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent): void => {
      touchStart = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (!touchStart) return;
      const dx = e.clientX - touchStart.x;
      const dy = e.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        setDir(dx > 0 ? 'right' : 'left');
      } else {
        setDir(dy > 0 ? 'down' : 'up');
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    let loop: LoopController;

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const advance = (): void => {
      dir = pendingDir;
      const head = snake[0];
      const delta = DELTAS[dir];
      const next: Cell = { x: head.x + delta.x, y: head.y + delta.y };

      // Wall collision.
      if (next.x < 0 || next.x >= COLS || next.y < 0 || next.y >= ROWS) {
        endGame();
        return;
      }
      // Self collision.
      if (snake.some((c) => c.x === next.x && c.y === next.y)) {
        endGame();
        return;
      }

      snake.unshift(next);
      if (next.x === food.x && next.y === food.y) {
        score = snake.length;
        ctx.onScore(score);
        particles.burst(
          food.x * CELL + CELL / 2,
          food.y * CELL + CELL / 2,
          PALETTE.amber,
          16,
          0.3,
        );
        if (snake.length >= COLS * ROWS) {
          endGame();
          return;
        }
        food = placeFood();
      } else {
        snake.pop();
      }
    };

    const step = (dt: number): void => {
      if (!alive) return;
      pulse += dt;
      particles.update(dt);
      accumulator += dt;
      while (accumulator >= STEP_MS && alive) {
        accumulator -= STEP_MS;
        advance();
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.green);
      drawGrid(g, WIDTH, HEIGHT, CELL);

      // Glowing food orb with a gentle pulse.
      const fr = CELL / 2 - 2 + Math.sin(pulse * 0.008) * 1.5;
      fillGlowCircle(g, food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, fr, PALETTE.amber, 20);

      // Snake: gradient head -> tail, rounded segments with glow.
      for (let i = snake.length - 1; i >= 0; i -= 1) {
        const c = snake[i];
        const t = snake.length > 1 ? i / (snake.length - 1) : 0;
        const color = mixHex(PALETTE.lime, PALETTE.green, t);
        const inset = i === 0 ? 1 : 2;
        fillRoundedRect(
          g,
          c.x * CELL + inset,
          c.y * CELL + inset,
          CELL - inset * 2,
          CELL - inset * 2,
          i === 0 ? 6 : 4,
          color,
          i === 0 ? withAlpha(PALETTE.lime, 0.8) : undefined,
        );
      }

      // Eyes on the head for character.
      const head = snake[0];
      g.save();
      g.fillStyle = '#0b1020';
      const hx = head.x * CELL;
      const hy = head.y * CELL;
      g.beginPath();
      g.arc(hx + CELL * 0.34, hy + CELL * 0.36, 1.8, 0, Math.PI * 2);
      g.arc(hx + CELL * 0.66, hy + CELL * 0.36, 1.8, 0, Math.PI * 2);
      g.fill();
      g.restore();

      particles.render(g);
    };

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause(): void {
        loop.pause();
      },
      resume(): void {
        loop.resume();
      },
      destroy(): void {
        loop.stop();
        window.removeEventListener('keydown', onKey);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.remove();
      },
    };
  },
};

export default snakeClassic;
