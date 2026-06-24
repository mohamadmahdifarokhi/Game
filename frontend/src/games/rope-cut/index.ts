/**
 * Rope Swing (gameId: rope-cut, category: precision).
 *
 * A ball swings on a pendulum rope. Tap to release at the right moment so it
 * flies through the floating target ring. Hitting the ring scores and starts a
 * harder round; missing costs a life. Target position derives from seeded rng.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'rope-cut',
  name: 'Rope Swing',
  category: 'precision' as const,
  scoreRange: { min: 0, max: 5000 },
  higherIsBetter: true,
};

const MAX_MISSES = 3;
const GRAVITY = 0.0006;
const PIVOT_Y = 90;

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  free: boolean;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const pivotX = stage.width / 2;
  const ropeLen = stage.height * 0.32;
  let theta = -0.9;
  let omega = 0.0;
  let score = 0;
  let misses = 0;
  let over = false;
  let target = { x: 0, y: 0, r: 30 };
  let loop: Loop;
  let ball: Ball = { x: 0, y: 0, vx: 0, vy: 0, free: false };

  const placeTarget = (): void => {
    target = {
      x: stage.width * (0.2 + ctx.rng() * 0.6),
      y: stage.height * (0.45 + ctx.rng() * 0.3),
      r: 30,
    };
  };

  const resetSwing = (): void => {
    theta = -0.9;
    omega = 0;
    ball = { x: 0, y: 0, vx: 0, vy: 0, free: false };
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    loop.stop();
    detach();
    ctx.onGameOver({ score });
  };

  const draw = (): void => {
    const c = stage.ctx;
    if (!c) return;
    drawBackdrop(c, stage.width, stage.height, PALETTE.pink);

    // Target ring.
    c.save();
    c.strokeStyle = PALETTE.lime;
    c.lineWidth = 5;
    c.shadowColor = PALETTE.lime;
    c.shadowBlur = 16;
    c.beginPath();
    c.arc(target.x, target.y, target.r, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    const bx = ball.free ? ball.x : pivotX + Math.sin(theta) * ropeLen;
    const by = ball.free ? ball.y : PIVOT_Y + Math.cos(theta) * ropeLen;

    if (!ball.free) {
      c.save();
      c.strokeStyle = withAlpha(PALETTE.white, 0.5);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(pivotX, PIVOT_Y);
      c.lineTo(bx, by);
      c.stroke();
      c.restore();
      fillGlowCircle(c, pivotX, PIVOT_Y, 6, PALETTE.ink, 0);
    }
    fillGlowCircle(c, bx, by, 14, PALETTE.cyan, 22);

    particles.render(c);
    drawText(c, String(score), stage.width / 2, 44, { size: 34, color: PALETTE.white, glow: PALETTE.pink });
    for (let i = 0; i < MAX_MISSES; i += 1) {
      const filled = i < MAX_MISSES - misses;
      c.save();
      c.globalAlpha = filled ? 1 : 0.25;
      fillGlowCircle(c, stage.width - 24 - i * 20, 28, 6, PALETTE.rose, filled ? 10 : 0);
      c.restore();
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    particles.update(dtMs);
    if (!ball.free) {
      // Pendulum physics.
      const alpha = -(GRAVITY / ropeLen) * Math.sin(theta) * 1000;
      omega += alpha * dtMs * 0.001;
      omega *= 0.9995;
      theta += omega * dtMs;
    } else {
      ball.vy += GRAVITY * dtMs;
      ball.x += ball.vx * dtMs;
      ball.y += ball.vy * dtMs;
      const dx = ball.x - target.x;
      const dy = ball.y - target.y;
      if (dx * dx + dy * dy <= target.r * target.r) {
        score += 1;
        ctx.onScore(score);
        particles.burst(target.x, target.y, PALETTE.lime, 18, 0.4);
        placeTarget();
        resetSwing();
      } else if (ball.x < -40 || ball.x > stage.width + 40 || ball.y > stage.height + 40) {
        misses += 1;
        if (misses >= MAX_MISSES) {
          finish();
          return;
        }
        placeTarget();
        resetSwing();
      }
    }
    draw();
  };

  const onPointer = (): void => {
    if (over || ball.free) return;
    const bx = pivotX + Math.sin(theta) * ropeLen;
    const by = PIVOT_Y + Math.cos(theta) * ropeLen;
    // Tangential velocity from angular velocity.
    const tangential = omega * ropeLen;
    ball = {
      x: bx,
      y: by,
      vx: Math.cos(theta) * tangential,
      vy: -Math.sin(theta) * tangential,
      free: true,
    };
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

  placeTarget();
  resetSwing();
  loop = createLoop(frame);
  ctx.onReady();
  loop.start();

  return {
    pause: () => loop.stop(),
    resume: () => {
      if (!over) loop.start();
    },
    destroy: () => {
      loop.stop();
      detach();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
  };
}

const ropeCut: GameModule = { meta: META, mount };
export default ropeCut;
