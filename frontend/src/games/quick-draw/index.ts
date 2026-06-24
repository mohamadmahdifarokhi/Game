/**
 * Quick Draw (gameId: quick-draw, category: reflex).
 *
 * A duel of reflexes: wait for "DRAW!" then tap as fast as you can. Tapping
 * early (a false start) costs a life. Score rewards faster reaction times,
 * accumulated across rounds. Wait durations come from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { createStage, pointerPos, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
} from '../_shared/theme';

const META = {
  id: 'quick-draw',
  name: 'Quick Draw',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
};

const MAX_MISSES = 3;
type Phase = 'wait' | 'draw' | 'result';

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let phase: Phase = 'wait';
  let phaseStart = 0;
  let drawDelay = 0;
  let score = 0;
  let misses = 0;
  let lastReaction = 0;
  let over = false;
  let loop: Loop;

  const startRound = (): void => {
    phase = 'wait';
    phaseStart = elapsed;
    drawDelay = 900 + ctx.rng() * 2200;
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
    const accent =
      phase === 'draw' ? PALETTE.lime : phase === 'wait' ? PALETTE.rose : PALETTE.cyan;
    drawBackdrop(c, stage.width, stage.height, accent);

    const cx = stage.width / 2;
    const cy = stage.height / 2;
    if (phase === 'wait') {
      fillGlowCircle(c, cx, cy, 60, PALETTE.rose, 26);
      drawText(c, 'WAIT…', cx, cy, { size: 30, color: PALETTE.white });
    } else if (phase === 'draw') {
      fillGlowCircle(c, cx, cy, 80, PALETTE.lime, 40);
      drawText(c, 'DRAW!', cx, cy, { size: 44, color: PALETTE.bgTop });
    } else {
      drawText(c, `${lastReaction} ms`, cx, cy - 16, {
        size: 36,
        color: PALETTE.white,
        glow: PALETTE.cyan,
      });
      drawText(c, 'tap to continue', cx, cy + 28, { size: 16, color: PALETTE.ink });
    }

    drawText(c, String(score), cx, 42, { size: 32, color: PALETTE.white, glow: accent });
    for (let i = 0; i < MAX_MISSES; i += 1) {
      const filled = i < MAX_MISSES - misses;
      c.save();
      c.globalAlpha = filled ? 1 : 0.25;
      fillGlowCircle(c, stage.width - 24 - i * 20, 28, 6, PALETTE.rose, filled ? 10 : 0);
      c.restore();
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    if (phase === 'wait' && elapsed - phaseStart >= drawDelay) {
      phase = 'draw';
      phaseStart = elapsed;
    }
    draw();
  };

  const onPointer = (_ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    if (phase === 'wait') {
      // False start.
      misses += 1;
      if (misses >= MAX_MISSES) {
        finish();
        return;
      }
      startRound();
    } else if (phase === 'draw') {
      lastReaction = Math.round(elapsed - phaseStart);
      // Faster = more points; 1000ms→~0, 100ms→~900.
      score += Math.max(0, Math.round(1000 - lastReaction));
      ctx.onScore(score);
      phase = 'result';
      phaseStart = elapsed;
    } else {
      startRound();
    }
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

  loop = createLoop(frame);
  ctx.onReady();
  startRound();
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

const quickDraw: GameModule = { meta: META, mount };
export default quickDraw;
