/**
 * Gravity Flip (gameId: gravity-flip, category: arcade).
 *
 * Your runner sprints right along a corridor. Tap to flip gravity between floor
 * and ceiling, weaving past spike blocks jutting from both surfaces. Score is
 * distance travelled. Obstacle placement derives from the seeded `ctx.rng`.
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
const PLAYER_X = 80;
const PLAYER_R = 14;
const FLOOR = HEIGHT - 60;
const CEIL = 60;
const SPEED = 0.3;
const SPIKE_W = 30;
const SPIKE_H = 46;

interface Spike {
  x: number;
  top: boolean;
  passed: boolean;
}

const meta = {
  id: 'gravity-flip',
  name: 'Gravity Flip',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const gravityFlip: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let y = FLOOR - PLAYER_R;
    let onFloor = true;
    let dist = 0;
    let score = 0;
    let alive = true;
    let elapsed = 0;
    let lastSpawn = 0;
    const spikes: Spike[] = [];
    let loop: LoopController;

    const difficulty = (): number => clamp(elapsed / 50000, 0, 1);

    const spawn = (): void => {
      spikes.push({ x: WIDTH + SPIKE_W, top: ctx.rng() < 0.5, passed: false });
      lastSpawn = elapsed;
    };

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;
      elapsed += dt;
      dist += SPEED * dt;
      score = Math.floor(dist);
      particles.update(dt);

      // Snap toward the active surface.
      const targetY = onFloor ? FLOOR - PLAYER_R : CEIL + PLAYER_R;
      y += (targetY - y) * Math.min(1, dt * 0.02);

      const gap = 620 - 320 * difficulty();
      if (elapsed - lastSpawn >= gap) spawn();

      for (let i = spikes.length - 1; i >= 0; i -= 1) {
        const s = spikes[i];
        s.x -= SPEED * dt;
        if (!s.passed && s.x + SPIKE_W < PLAYER_X - PLAYER_R) {
          s.passed = true;
          ctx.onScore(score);
        }
        const withinX = PLAYER_X + PLAYER_R > s.x && PLAYER_X - PLAYER_R < s.x + SPIKE_W;
        if (withinX) {
          const sy0 = s.top ? CEIL : FLOOR - SPIKE_H;
          const sy1 = s.top ? CEIL + SPIKE_H : FLOOR;
          if (y - PLAYER_R < sy1 && y + PLAYER_R > sy0) {
            particles.burst(PLAYER_X, y, PALETTE.red, 26, 0.5);
            endGame();
            return;
          }
        }
        if (s.x + SPIKE_W < 0) spikes.splice(i, 1);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.green);
      // Floor & ceiling.
      fillRoundedRect(g, 0, FLOOR, WIDTH, HEIGHT - FLOOR, 0, withAlpha(PALETTE.white, 0.1));
      fillRoundedRect(g, 0, 0, WIDTH, CEIL, 0, withAlpha(PALETTE.white, 0.1));
      for (const s of spikes) {
        const sy = s.top ? CEIL : FLOOR - SPIKE_H;
        fillRoundedRect(g, s.x, sy, SPIKE_W, SPIKE_H, 4, PALETTE.rose, withAlpha(PALETTE.rose, 0.5));
      }
      fillGlowCircle(g, PLAYER_X, y, PLAYER_R, PALETTE.cyan, 22);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 36, { size: 30, color: PALETTE.white, glow: PALETTE.green });
    };

    const onTap = (e: Event): void => {
      e.preventDefault();
      if (alive) onFloor = !onFloor;
    };
    canvas.addEventListener('pointerdown', onTap);
    canvas.addEventListener('mousedown', onTap);

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy: () => {
        loop.stop();
        canvas.removeEventListener('pointerdown', onTap);
        canvas.removeEventListener('mousedown', onTap);
        canvas.remove();
      },
    };
  },
};

export default gravityFlip;
