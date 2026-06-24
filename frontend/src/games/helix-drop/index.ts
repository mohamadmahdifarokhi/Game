/**
 * Helix Drop (gameId: helix-drop, category: arcade).
 *
 * A ball bounces down a spiral tower. Tap to rotate the tower so the ball falls
 * through gaps in each ring; landing on a solid segment ends the run. Score is
 * the number of levels descended. Gap placement derives from the seeded rng.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const SEGMENTS = 8;
const GAP_SEGMENTS = 2;
const RING_SPACING = 110;
const BALL_R = 12;
const BALL_X = WIDTH / 2;
const BALL_Y = 150;
const FALL_SPEED = 0.32;

interface Ring {
  level: number;
  gapStart: number; // segment index where the gap begins
}

const meta = {
  id: 'helix-drop',
  name: 'Helix Drop',
  category: 'arcade',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
} as const;

const helixDrop: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let rotation = 0; // radians
    let targetRotation = 0;
    let scrollY = 0;
    let score = 0;
    let alive = true;
    const rings: Ring[] = [];
    let loop: LoopController;

    const makeRing = (level: number): Ring => ({
      level,
      gapStart: Math.floor(ctx.rng() * SEGMENTS),
    });
    for (let i = 0; i < 8; i += 1) rings.push(makeRing(i + 1));

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    // Which segment index is currently under the ball (bottom, accounting for rotation)?
    const segmentUnderBall = (): number => {
      const seg = (Math.PI / 2 - rotation) / ((Math.PI * 2) / SEGMENTS);
      return ((Math.floor(seg) % SEGMENTS) + SEGMENTS) % SEGMENTS;
    };

    const isGap = (ring: Ring, seg: number): boolean => {
      for (let i = 0; i < GAP_SEGMENTS; i += 1) {
        if ((ring.gapStart + i) % SEGMENTS === seg) return true;
      }
      return false;
    };

    const step = (dt: number): void => {
      if (!alive) return;
      rotation += (targetRotation - rotation) * Math.min(1, dt * 0.02);
      scrollY += FALL_SPEED * dt;

      // The next ring below the ball.
      const nextRing = rings.find((r) => {
        const ringScreenY = BALL_Y + r.level * RING_SPACING - scrollY;
        return ringScreenY >= BALL_Y && ringScreenY <= BALL_Y + FALL_SPEED * dt + BALL_R;
      });
      if (nextRing) {
        const seg = segmentUnderBall();
        if (isGap(nextRing, seg)) {
          score += 1;
          ctx.onScore(score);
          particles.burst(BALL_X, BALL_Y, PALETTE.lime, 14, 0.32);
        } else {
          particles.burst(BALL_X, BALL_Y, PALETTE.red, 28, 0.5);
          endGame();
          return;
        }
      }
      // Recycle rings that scrolled above and add new ones below.
      const maxLevel = rings.reduce((m, r) => Math.max(m, r.level), 0);
      for (let i = rings.length - 1; i >= 0; i -= 1) {
        if (BALL_Y + rings[i].level * RING_SPACING - scrollY < -RING_SPACING) {
          rings.splice(i, 1);
        }
      }
      while (rings.length < 10) {
        rings.push(makeRing(maxLevel + (10 - rings.length) + 1));
      }
    };

    const drawRing = (ring: Ring): void => {
      if (!g) return;
      const cy = BALL_Y + ring.level * RING_SPACING - scrollY;
      if (cy < -RING_SPACING || cy > HEIGHT + RING_SPACING) return;
      const radius = 120;
      const segAngle = (Math.PI * 2) / SEGMENTS;
      for (let s = 0; s < SEGMENTS; s += 1) {
        if (isGap(ring, s)) continue;
        const a0 = s * segAngle + rotation;
        const a1 = a0 + segAngle;
        g.save();
        g.strokeStyle = withAlpha(PALETTE.violet, 0.9);
        g.lineWidth = 16;
        g.shadowColor = PALETTE.violet;
        g.shadowBlur = 10;
        g.beginPath();
        // Project the ring as a flattened ellipse for a tower feel.
        g.ellipse(WIDTH / 2, cy, radius, radius * 0.5, 0, a0, a1);
        g.stroke();
        g.restore();
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.violet);
      // Central pole.
      g.save();
      g.fillStyle = withAlpha(PALETTE.white, 0.08);
      g.fillRect(WIDTH / 2 - 6, 0, 12, HEIGHT);
      g.restore();
      for (const r of rings) drawRing(r);
      fillGlowCircle(g, BALL_X, BALL_Y, BALL_R, PALETTE.cyan, 22);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 50, { size: 36, color: PALETTE.white, glow: PALETTE.violet });
    };

    const onTap = (): void => {
      if (!alive) return;
      targetRotation += (Math.PI * 2) / SEGMENTS;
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

export default helixDrop;
