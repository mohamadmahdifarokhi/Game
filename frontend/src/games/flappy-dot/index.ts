/**
 * Flappy Dot (gameId: flappy-dot, category: arcade).
 *
 * Core loop: tap to flap the dot upward; gravity pulls it down. Steer through
 * gaps in scrolling pipe pairs. Score is the number of gaps passed; the run
 * ends on collision with a pipe or the floor/ceiling (design "The 20 Launch
 * Games" #4).
 *
 * Implemented as a self-contained `GameModule` (Req 5.1, 5.5) loaded as its own
 * code-split chunk (default export). It uses the seeded `ctx.rng` for gap
 * placement (fair replays), calls `ctx.onReady()` once mounted, `ctx.onScore`
 * on every gap cleared, and `ctx.onGameOver({ score })` when the run ends.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  fillGlowCircle,
  fillRoundedRect,
  mixHex,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const DOT_X = 90;
const DOT_RADIUS = 14;
const GRAVITY = 0.0016; // px per ms^2
const FLAP_VELOCITY = -0.62; // px per ms
const PIPE_WIDTH = 60;
const PIPE_GAP = 180;
const PIPE_SPEED = 0.18; // px per ms
const PIPE_SPACING = 220; // horizontal distance between pipe pairs

interface Pipe {
  x: number;
  gapTop: number;
  passed: boolean;
}

const meta = {
  id: 'flappy-dot',
  name: 'Flappy Dot',
  category: 'arcade',
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
} as const;

const flappyDot: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);

    let dotY = HEIGHT / 2;
    let velocity = 0;
    let score = 0;
    let alive = true;
    let frameTime = 0;
    const pipes: Pipe[] = [];
    const particles = new Particles();
    const trail: Array<{ x: number; y: number }> = [];

    const spawnPipe = (x: number): void => {
      const margin = 60;
      const gapTop = margin + ctx.rng() * (HEIGHT - PIPE_GAP - margin * 2);
      pipes.push({ x, gapTop, passed: false });
    };

    // Seed the initial pipe field.
    for (let i = 0; i < 3; i += 1) {
      spawnPipe(WIDTH + i * PIPE_SPACING);
    }

    const flap = (): void => {
      if (alive) {
        velocity = FLAP_VELOCITY;
        particles.burst(DOT_X, dotY, PALETTE.cyan, 8, 0.22);
      }
    };

    const onPointer = (e: Event): void => {
      e.preventDefault();
      flap();
    };
    canvas.addEventListener('pointerdown', onPointer);

    let loop: LoopController;

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;

      frameTime += dt;
      velocity += GRAVITY * dt;
      dotY += velocity * dt;

      // Motion trail samples.
      trail.push({ x: DOT_X, y: dotY });
      if (trail.length > 14) trail.shift();
      particles.update(dt);

      // Floor / ceiling collision.
      if (dotY - DOT_RADIUS <= 0 || dotY + DOT_RADIUS >= HEIGHT) {
        dotY = clamp(dotY, DOT_RADIUS, HEIGHT - DOT_RADIUS);
        particles.burst(DOT_X, dotY, PALETTE.rose, 22, 0.4);
        endGame();
        return;
      }

      for (const pipe of pipes) {
        pipe.x -= PIPE_SPEED * dt;

        if (!pipe.passed && pipe.x + PIPE_WIDTH < DOT_X - DOT_RADIUS) {
          pipe.passed = true;
          score += 1;
          ctx.onScore(score);
          particles.burst(DOT_X, dotY, PALETTE.lime, 12, 0.3);
        }

        const withinX = DOT_X + DOT_RADIUS > pipe.x && DOT_X - DOT_RADIUS < pipe.x + PIPE_WIDTH;
        if (withinX) {
          const gapBottom = pipe.gapTop + PIPE_GAP;
          if (dotY - DOT_RADIUS < pipe.gapTop || dotY + DOT_RADIUS > gapBottom) {
            particles.burst(DOT_X, dotY, PALETTE.rose, 22, 0.4);
            endGame();
            return;
          }
        }
      }

      // Recycle off-screen pipes by appending a new one to the right.
      while (pipes.length > 0 && pipes[0].x + PIPE_WIDTH < 0) {
        pipes.shift();
        const lastX = pipes.length > 0 ? pipes[pipes.length - 1].x : WIDTH;
        spawnPipe(lastX + PIPE_SPACING);
      }
    };

    const drawPipe = (x: number, top: number, bottom: number): void => {
      if (!g) return;
      const body = g.createLinearGradient(x, 0, x + PIPE_WIDTH, 0);
      body.addColorStop(0, mixHex(PALETTE.green, '#0b3d2e', 0.15));
      body.addColorStop(0.5, PALETTE.green);
      body.addColorStop(1, mixHex(PALETTE.green, '#0b3d2e', 0.15));
      // Upper pipe.
      fillRoundedRect(g, x, -12, PIPE_WIDTH, top + 12, 10, body, withAlpha(PALETTE.green, 0.5));
      // Lip.
      fillRoundedRect(g, x - 4, top - 16, PIPE_WIDTH + 8, 16, 6, mixHex(PALETTE.green, '#ffffff', 0.2));
      // Lower pipe.
      fillRoundedRect(g, x, bottom, PIPE_WIDTH, HEIGHT - bottom + 12, 10, body, withAlpha(PALETTE.green, 0.5));
      fillRoundedRect(g, x - 4, bottom, PIPE_WIDTH + 8, 16, 6, mixHex(PALETTE.green, '#ffffff', 0.2));
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.cyan);

      // Drifting parallax "stars".
      g.save();
      for (let i = 0; i < 22; i += 1) {
        const sx = (i * 73 - frameTime * 0.02) % WIDTH;
        const x = sx < 0 ? sx + WIDTH : sx;
        const y = (i * 137) % HEIGHT;
        g.globalAlpha = 0.25 + ((i % 5) / 5) * 0.4;
        g.fillStyle = PALETTE.white;
        g.fillRect(x, y, 2, 2);
      }
      g.restore();

      for (const pipe of pipes) {
        drawPipe(pipe.x, pipe.gapTop, pipe.gapTop + PIPE_GAP);
      }

      // Motion trail.
      g.save();
      for (let i = 0; i < trail.length; i += 1) {
        const t = i / trail.length;
        g.globalAlpha = t * 0.35;
        g.fillStyle = PALETTE.amber;
        g.beginPath();
        g.arc(trail[i].x, trail[i].y, DOT_RADIUS * t * 0.8, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // The hero orb with a slight tilt-by-velocity highlight.
      fillGlowCircle(g, DOT_X, dotY, DOT_RADIUS, PALETTE.amber, 26);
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
        canvas.removeEventListener('pointerdown', onPointer);
        canvas.remove();
      },
    };
  },
};

export default flappyDot;
