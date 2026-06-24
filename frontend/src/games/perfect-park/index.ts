/**
 * Perfect Park (gameId: perfect-park, category: precision).
 *
 * A marker sweeps back and forth across a track. Tap to drop a peg; the closer
 * it lands to the centre target, the more points (a perfect centre is worth the
 * most). Three misses (landing outside the safe zone) end the run. The target
 * position and sweep speed shift per round using the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'perfect-park',
  name: 'Perfect Park',
  category: 'precision' as const,
  scoreRange: { min: 0, max: 50000 },
  higherIsBetter: true,
};

const MAX_MISSES = 3;
const SAFE_HALF = 0.16; // fraction of track width

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const trackY = stage.height / 2;
  const trackLeft = stage.width * 0.1;
  const trackW = stage.width * 0.8;

  let marker = 0; // 0..1
  let dir = 1;
  let speed = 0.00055;
  let target = 0.5;
  let score = 0;
  let misses = 0;
  let over = false;
  let flash = 0;
  let loop: Loop;

  const newRound = (): void => {
    target = 0.2 + ctx.rng() * 0.6;
    speed = 0.0004 + ctx.rng() * 0.0006;
    dir = ctx.rng() < 0.5 ? 1 : -1;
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
    drawBackdrop(c, stage.width, stage.height, PALETTE.green);

    // Track.
    fillRoundedRect(c, trackLeft, trackY - 10, trackW, 20, 10, withAlpha(PALETTE.white, 0.12));
    // Safe zone + target.
    const safeX = trackLeft + (target - SAFE_HALF) * trackW;
    fillRoundedRect(c, safeX, trackY - 14, SAFE_HALF * 2 * trackW, 28, 10, withAlpha(PALETTE.green, 0.35));
    const tx = trackLeft + target * trackW;
    c.save();
    c.strokeStyle = PALETTE.lime;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(tx, trackY - 24);
    c.lineTo(tx, trackY + 24);
    c.stroke();
    c.restore();

    // Marker.
    const mx = trackLeft + marker * trackW;
    fillGlowCircle(c, mx, trackY, 12, flash > 0 ? PALETTE.amber : PALETTE.cyan, 22);

    particles.render(c);
    drawText(c, String(score), stage.width / 2, 50, { size: 36, color: PALETTE.white, glow: PALETTE.green });
    for (let i = 0; i < MAX_MISSES; i += 1) {
      const filled = i < MAX_MISSES - misses;
      c.save();
      c.globalAlpha = filled ? 1 : 0.25;
      fillGlowCircle(c, stage.width - 24 - i * 20, 28, 6, PALETTE.rose, filled ? 10 : 0);
      c.restore();
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    marker += dir * speed * dtMs;
    if (marker >= 1) {
      marker = 1;
      dir = -1;
    } else if (marker <= 0) {
      marker = 0;
      dir = 1;
    }
    if (flash > 0) flash -= dtMs;
    particles.update(dtMs);
    draw();
  };

  const onPointer = (): void => {
    if (over) return;
    const dist = Math.abs(marker - target);
    if (dist > SAFE_HALF) {
      misses += 1;
      flash = 200;
      const mx = trackLeft + marker * trackW;
      particles.burst(mx, trackY, PALETTE.red, 18, 0.4);
      if (misses >= MAX_MISSES) {
        finish();
        return;
      }
    } else {
      // 0 distance → 100 pts, edge of safe zone → ~10 pts.
      const pts = Math.max(10, Math.round(100 * (1 - dist / SAFE_HALF)));
      score += pts;
      ctx.onScore(score);
      flash = 200;
      const mx = trackLeft + marker * trackW;
      particles.burst(mx, trackY, PALETTE.lime, 16, 0.36);
    }
    newRound();
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

  newRound();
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

const perfectPark: GameModule = { meta: META, mount };
export default perfectPark;
