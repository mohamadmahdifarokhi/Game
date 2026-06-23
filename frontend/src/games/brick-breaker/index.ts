/**
 * Brick Breaker (gameId: brick-breaker, category: arcade).
 *
 * Core loop: bounce the ball off a paddle to clear a wall of bricks. Move the
 * paddle to keep the ball in play; the run ends when the ball drops past the
 * paddle or all bricks are cleared. Score is the number of bricks cleared
 * (design "The 20 Launch Games" #9).
 *
 * Self-contained `GameModule` (Req 5.1, 5.5) shipped as its own code-split
 * chunk (default export). The initial ball direction is drawn from the seeded
 * `ctx.rng` for fair replays; it calls `ctx.onReady()` on mount, `ctx.onScore`
 * per brick cleared, and `ctx.onGameOver({ score })` at the end.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  ACCENTS,
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  mixHex,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 600;
const PADDLE_W = 72;
const PADDLE_H = 12;
const PADDLE_Y = HEIGHT - 36;
const BALL_R = 7;
const BALL_SPEED = 0.32; // px per ms
const BRICK_COLS = 7;
const BRICK_ROWS = 5;
const BRICK_GAP = 4;
const BRICK_TOP = 50;
const BRICK_W = (WIDTH - BRICK_GAP * (BRICK_COLS + 1)) / BRICK_COLS;
const BRICK_H = 18;

interface Brick {
  x: number;
  y: number;
  alive: boolean;
}

const meta = {
  id: 'brick-breaker',
  name: 'Brick Breaker',
  category: 'arcade',
  scoreRange: { min: 0, max: BRICK_COLS * BRICK_ROWS },
  higherIsBetter: true,
} as const;

const brickBreaker: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);

    const bricks: Brick[] = [];
    for (let r = 0; r < BRICK_ROWS; r += 1) {
      for (let c = 0; c < BRICK_COLS; c += 1) {
        bricks.push({
          x: BRICK_GAP + c * (BRICK_W + BRICK_GAP),
          y: BRICK_TOP + r * (BRICK_H + BRICK_GAP),
          alive: true,
        });
      }
    }

    let paddleX = (WIDTH - PADDLE_W) / 2;
    let ballX = WIDTH / 2;
    let ballY = PADDLE_Y - BALL_R - 2;
    // Initial launch angle within an upward cone, seeded for fair replays.
    const angle = -Math.PI / 2 + (ctx.rng() - 0.5) * (Math.PI / 3);
    let ballVX = Math.cos(angle) * BALL_SPEED;
    let ballVY = Math.sin(angle) * BALL_SPEED;
    let score = 0;
    let alive = true;

    const particles = new Particles();
    const ACCENT = PALETTE.cyan;
    // A neon hue per brick row for a layered arcade wall.
    const rowColor = (row: number): string =>
      ACCENTS[row % ACCENTS.length] ?? PALETTE.cyan;

    const movePaddle = (clientX: number): void => {
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width > 0 ? WIDTH / rect.width : 1;
      const local = (clientX - rect.left) * scale;
      paddleX = clamp(local - PADDLE_W / 2, 0, WIDTH - PADDLE_W);
    };
    const onPointerMove = (e: PointerEvent): void => {
      movePaddle(e.clientX);
    };
    const onPointerDown = (e: PointerEvent): void => {
      movePaddle(e.clientX);
    };
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);

    let loop: LoopController;

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;

      particles.update(dt);

      ballX += ballVX * dt;
      ballY += ballVY * dt;

      // Walls.
      if (ballX - BALL_R <= 0) {
        ballX = BALL_R;
        ballVX = Math.abs(ballVX);
      } else if (ballX + BALL_R >= WIDTH) {
        ballX = WIDTH - BALL_R;
        ballVX = -Math.abs(ballVX);
      }
      if (ballY - BALL_R <= 0) {
        ballY = BALL_R;
        ballVY = Math.abs(ballVY);
      }

      // Paddle.
      if (
        ballVY > 0 &&
        ballY + BALL_R >= PADDLE_Y &&
        ballY + BALL_R <= PADDLE_Y + PADDLE_H &&
        ballX >= paddleX &&
        ballX <= paddleX + PADDLE_W
      ) {
        ballVY = -Math.abs(ballVY);
        // Deflect based on where it hit the paddle.
        const offset = (ballX - (paddleX + PADDLE_W / 2)) / (PADDLE_W / 2);
        ballVX = clamp(offset, -1, 1) * BALL_SPEED;
        ballY = PADDLE_Y - BALL_R;
      }

      // Bricks.
      for (const brick of bricks) {
        if (!brick.alive) continue;
        if (
          ballX + BALL_R > brick.x &&
          ballX - BALL_R < brick.x + BRICK_W &&
          ballY + BALL_R > brick.y &&
          ballY - BALL_R < brick.y + BRICK_H
        ) {
          brick.alive = false;
          score += 1;
          ctx.onScore(score);
          const brickRow = Math.round((brick.y - BRICK_TOP) / (BRICK_H + BRICK_GAP));
          particles.burst(
            brick.x + BRICK_W / 2,
            brick.y + BRICK_H / 2,
            rowColor(brickRow),
            16,
          );
          ballVY = -ballVY;
          break;
        }
      }

      if (score >= BRICK_COLS * BRICK_ROWS) {
        endGame();
        return;
      }

      // Ball lost.
      if (ballY - BALL_R > HEIGHT) {
        endGame();
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, ACCENT);
      drawGrid(g, WIDTH, HEIGHT, 36);

      // Neon brick wall, coloured per row.
      for (const brick of bricks) {
        if (!brick.alive) continue;
        const brickRow = Math.round((brick.y - BRICK_TOP) / (BRICK_H + BRICK_GAP));
        const color = rowColor(brickRow);
        fillRoundedRect(
          g,
          brick.x,
          brick.y,
          BRICK_W,
          BRICK_H,
          5,
          mixHex(color, PALETTE.bgBottom, 0.15),
          color,
        );
      }

      // Glowing paddle.
      fillRoundedRect(
        g,
        paddleX,
        PADDLE_Y,
        PADDLE_W,
        PADDLE_H,
        PADDLE_H / 2,
        PALETTE.white,
        ACCENT,
      );

      // Neon ball.
      fillGlowCircle(g, ballX, ballY, BALL_R, PALETTE.amber);

      particles.render(g);

      // HUD score.
      drawText(g, String(score), WIDTH / 2, 26, {
        size: 26,
        color: PALETTE.white,
        glow: ACCENT,
      });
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
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.remove();
      },
    };
  },
};

export default brickBreaker;
