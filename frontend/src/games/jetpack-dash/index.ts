/**
 * Jetpack Dash (gameId: jetpack-dash, category: arcade).
 *
 * Hold to fire your jetpack and rise, release to fall. Thread the gaps between
 * top/bottom hazard pillars. Score is distance travelled. Pillar gaps derive
 * from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const PLAYER_X = 90;
const PLAYER_R = 14;
const THRUST = -0.0016;
const GRAVITY = 0.0012;
const PILLAR_W = 56;
const GAP = 190;
const SPACING = 240;
const SPEED = 0.22;

interface Pillar {
  x: number;
  gapTop: number;
  passed: boolean;
}

const meta = {
  id: 'jetpack-dash',
  name: 'Jetpack Dash',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const jetpackDash: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let y = HEIGHT / 2;
    let vy = 0;
    let thrusting = false;
    let dist = 0;
    let score = 0;
    let alive = true;
    const pillars: Pillar[] = [];
    let loop: LoopController;

    const spawn = (x: number): void => {
      const margin = 70;
      const gapTop = margin + ctx.rng() * (HEIGHT - GAP - margin * 2);
      pillars.push({ x, gapTop, passed: false });
    };
    for (let i = 0; i < 3; i += 1) spawn(WIDTH + i * SPACING);

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;
      vy += (thrusting ? THRUST : GRAVITY) * dt;
      vy = clamp(vy, -0.7, 0.7);
      y += vy * dt;
      dist += SPEED * dt;
      score = Math.floor(dist);
      particles.update(dt);
      if (thrusting) particles.burst(PLAYER_X - 8, y + 6, PALETTE.amber, 2, 0.18);

      if (y - PLAYER_R <= 0 || y + PLAYER_R >= HEIGHT) {
        particles.burst(PLAYER_X, y, PALETTE.red, 26, 0.5);
        endGame();
        return;
      }

      for (const p of pillars) {
        p.x -= SPEED * dt;
        if (!p.passed && p.x + PILLAR_W < PLAYER_X - PLAYER_R) {
          p.passed = true;
          ctx.onScore(score);
        }
        const withinX = PLAYER_X + PLAYER_R > p.x && PLAYER_X - PLAYER_R < p.x + PILLAR_W;
        if (withinX && (y - PLAYER_R < p.gapTop || y + PLAYER_R > p.gapTop + GAP)) {
          particles.burst(PLAYER_X, y, PALETTE.red, 26, 0.5);
          endGame();
          return;
        }
      }
      while (pillars.length > 0 && pillars[0].x + PILLAR_W < 0) {
        pillars.shift();
        const lastX = pillars.length > 0 ? pillars[pillars.length - 1].x : WIDTH;
        spawn(lastX + SPACING);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.amber);
      for (const p of pillars) {
        fillRoundedRect(g, p.x, -12, PILLAR_W, p.gapTop + 12, 8, PALETTE.rose, withAlpha(PALETTE.rose, 0.5));
        fillRoundedRect(
          g,
          p.x,
          p.gapTop + GAP,
          PILLAR_W,
          HEIGHT - (p.gapTop + GAP) + 12,
          8,
          PALETTE.rose,
          withAlpha(PALETTE.rose, 0.5),
        );
      }
      fillGlowCircle(g, PLAYER_X, y, PLAYER_R, PALETTE.cyan, 22);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 42, { size: 34, color: PALETTE.white, glow: PALETTE.amber });
    };

    const down = (e: Event): void => {
      e.preventDefault();
      thrusting = true;
    };
    const up = (): void => {
      thrusting = false;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('mousedown', down);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('mouseup', up);

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy: () => {
        loop.stop();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('mousedown', down);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('mouseup', up);
        canvas.remove();
      },
    };
  },
};

export default jetpackDash;
