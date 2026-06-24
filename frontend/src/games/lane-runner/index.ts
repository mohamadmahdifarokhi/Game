/**
 * Lane Runner (gameId: lane-runner, category: arcade).
 *
 * An endless runner across three lanes. Tap left/right halves to switch lanes
 * and dodge oncoming obstacles. Score is distance travelled. Obstacle lanes and
 * spacing derive from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const LANES = 3;
const PLAYER_Y = HEIGHT - 110;
const OB_H = 44;

interface Obstacle {
  lane: number;
  y: number;
  passed: boolean;
}

const meta = {
  id: 'lane-runner',
  name: 'Lane Runner',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const laneRunner: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();
    const laneX = (lane: number): number => WIDTH * ((lane + 0.5) / LANES);
    const laneW = WIDTH / LANES;

    let playerLane = 1;
    let renderLane = 1;
    let score = 0;
    let dist = 0;
    let alive = true;
    let elapsed = 0;
    let lastSpawn = 0;
    const obstacles: Obstacle[] = [];
    let loop: LoopController;

    const difficulty = (): number => clamp(elapsed / 50000, 0, 1);
    const speed = (): number => 0.34 + 0.4 * difficulty();

    const spawn = (): void => {
      const lane = Math.floor(ctx.rng() * LANES);
      obstacles.push({ lane, y: -OB_H, passed: false });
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
      dist += speed() * dt;
      score = Math.floor(dist);
      particles.update(dt);
      renderLane += (playerLane - renderLane) * Math.min(1, dt * 0.02);

      const gap = 620 - 320 * difficulty();
      if (elapsed - lastSpawn >= gap) spawn();

      for (let i = obstacles.length - 1; i >= 0; i -= 1) {
        const o = obstacles[i];
        o.y += speed() * dt;
        if (!o.passed && o.y > PLAYER_Y + OB_H) {
          o.passed = true;
          ctx.onScore(score);
        }
        // Collision when overlapping the player's row and lane.
        if (
          o.lane === playerLane &&
          o.y + OB_H > PLAYER_Y &&
          o.y < PLAYER_Y + OB_H
        ) {
          particles.burst(laneX(playerLane), PLAYER_Y, PALETTE.red, 28, 0.5);
          endGame();
          return;
        }
        if (o.y > HEIGHT + OB_H) obstacles.splice(i, 1);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.amber);
      // Lane dividers with scrolling dashes.
      g.save();
      g.strokeStyle = withAlpha(PALETTE.white, 0.2);
      g.lineWidth = 2;
      for (let l = 1; l < LANES; l += 1) {
        const x = laneW * l;
        for (let y = (-dist % 60) - 60; y < HEIGHT; y += 60) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x, y + 30);
          g.stroke();
        }
      }
      g.restore();

      for (const o of obstacles) {
        fillRoundedRect(
          g,
          laneX(o.lane) - laneW * 0.36,
          o.y,
          laneW * 0.72,
          OB_H,
          10,
          PALETTE.rose,
          withAlpha(PALETTE.rose, 0.5),
        );
      }
      // Player.
      const px = laneX(renderLane);
      fillRoundedRect(g, px - laneW * 0.3, PLAYER_Y, laneW * 0.6, OB_H, 12, PALETTE.cyan, PALETTE.cyan);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 42, { size: 34, color: PALETTE.white, glow: PALETTE.amber });
    };

    const onTap = (e: Event): void => {
      if (!alive) return;
      const ev = e as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      const x = (ev.clientX - rect.left) * scaleX;
      if (x < WIDTH / 2) playerLane = clamp(playerLane - 1, 0, LANES - 1);
      else playerLane = clamp(playerLane + 1, 0, LANES - 1);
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

export default laneRunner;
