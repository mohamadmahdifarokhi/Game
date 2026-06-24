/**
 * Circle Pulse (gameId: circle-pulse, category: reflex).
 *
 * A ring pulses outward from the centre. Tap exactly when the expanding pulse
 * aligns with the fixed target ring. Precise taps score big and speed up the
 * next pulse; three bad taps end the run. Pulse timing varies with the seeded
 * `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'circle-pulse',
  name: 'Circle Pulse',
  category: 'reflex',
  scoreRange: { min: 0, max: 50000 },
  higherIsBetter: true,
};

const MAX_MISSES = 3;

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const cx = stage.width / 2;
  const cy = stage.height / 2;
  const targetR = Math.min(stage.width, stage.height) * 0.32;

  let pulseR = 0;
  let growth = 0.18;
  let score = 0;
  let misses = 0;
  let over = false;
  let flash = 0;
  let loop: Loop;

  const finish = (): void => {
    if (over) return;
    over = true;
    loop.stop();
    detach();
    ctx.onGameOver({ score });
  };

  const reset = (): void => {
    pulseR = 0;
    growth = 0.16 + ctx.rng() * 0.12 + Math.min(0.2, score / 20000);
  };

  const draw = (): void => {
    const c = stage.ctx;
    if (!c) return;
    drawBackdrop(c, stage.width, stage.height, PALETTE.cyan);

    // Target ring.
    c.save();
    c.strokeStyle = withAlpha(PALETTE.lime, 0.9);
    c.lineWidth = 6;
    c.shadowColor = PALETTE.lime;
    c.shadowBlur = 16;
    c.beginPath();
    c.arc(cx, cy, targetR, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    // Pulse ring.
    c.save();
    c.strokeStyle = flash > 0 ? withAlpha(PALETTE.amber, 0.95) : withAlpha(PALETTE.cyan, 0.95);
    c.lineWidth = 5;
    c.shadowColor = PALETTE.cyan;
    c.shadowBlur = 14;
    c.beginPath();
    c.arc(cx, cy, pulseR, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    particles.render(c);
    drawText(c, String(score), cx, 50, { size: 36, color: PALETTE.white, glow: PALETTE.cyan });
    for (let i = 0; i < MAX_MISSES; i += 1) {
      const filled = i < MAX_MISSES - misses;
      c.save();
      c.globalAlpha = filled ? 1 : 0.25;
      c.fillStyle = PALETTE.rose;
      c.beginPath();
      c.arc(stage.width - 24 - i * 20, 28, 6, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    pulseR += growth * dtMs;
    if (flash > 0) flash -= dtMs;
    particles.update(dtMs);
    // Pulse overshot the target by too much → a miss.
    if (pulseR > targetR + 60) {
      misses += 1;
      if (misses >= MAX_MISSES) {
        finish();
        return;
      }
      reset();
    }
    draw();
  };

  const onPointer = (): void => {
    if (over) return;
    const diff = Math.abs(pulseR - targetR);
    if (diff <= 36) {
      const pts = Math.max(20, Math.round(200 * (1 - diff / 36)));
      score += pts;
      ctx.onScore(score);
      flash = 160;
      particles.burst(cx, cy, PALETTE.lime, 18, 0.4);
      reset();
    } else {
      misses += 1;
      flash = 160;
      particles.burst(cx, cy, PALETTE.red, 14, 0.36);
      if (misses >= MAX_MISSES) {
        finish();
        return;
      }
      reset();
    }
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

  reset();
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

const circlePulse: GameModule = { meta: META, mount };
export default circlePulse;
