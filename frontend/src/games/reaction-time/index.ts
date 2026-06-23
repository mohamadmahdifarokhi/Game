/**
 * Reaction Time (reflex) — code-split GameModule chunk.
 *
 * Core loop (design.md #7): after a seeded random delay the screen turns green;
 * the player taps as fast as possible. Score is inverse-latency: faster taps
 * score higher. Tapping before green (a false start) scores zero for that
 * round. The game runs a fixed number of rounds and reports the summed score.
 *
 * The wait before "green" is drawn from `ctx.rng`, so the schedule is
 * deterministic per seed. Default-exports its `GameModule`.
 */
import type {
  GameContext,
  GameInstance,
  GameModule,
} from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { createStage, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
} from '../_shared/theme';

const META = {
  id: 'reaction-time',
  name: 'Reaction Time',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const ROUNDS = 5;
const MIN_WAIT_MS = 800;
const MAX_WAIT_MS = 3000;
/** Inverse-latency mapping: faster reaction -> higher score, capped. */
const MAX_ROUND_SCORE = 1000;

type Phase = 'waiting' | 'go';

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let score = 0;
  let round = 0;
  let phase: Phase = 'waiting';
  let phaseStart = 0;
  let waitMs = nextWait();
  let over = false;
  let loop: Loop;
  const particles = new Particles();

  function nextWait(): number {
    return MIN_WAIT_MS + ctx.rng() * (MAX_WAIT_MS - MIN_WAIT_MS);
  }

  const roundScore = (latencyMs: number): number => {
    // 1000 at instant, decaying to 0 by ~700ms.
    const s = MAX_ROUND_SCORE * (1 - latencyMs / 700);
    return Math.max(0, Math.round(s));
  };

  const advance = (gained: number): void => {
    score += gained;
    ctx.onScore(score);
    round += 1;
    if (round >= ROUNDS) {
      finish();
      return;
    }
    phase = 'waiting';
    phaseStart = elapsed;
    waitMs = nextWait();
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
    const w = stage.width;
    const h = stage.height;
    const isGo = phase === 'go';
    const accent = isGo ? PALETTE.green : PALETTE.rose;
    drawBackdrop(c, w, h, accent);
    drawGrid(c, w, h, 40);

    // Central status orb.
    fillGlowCircle(c, w * 0.5, h * 0.42, Math.min(w, h) * 0.22, accent, isGo ? 40 : 20);

    drawText(c, isGo ? 'TAP NOW!' : 'WAIT…', w * 0.5, h * 0.42, {
      size: 30,
      color: PALETTE.white,
      glow: accent,
    });
    drawText(c, `ROUND ${Math.min(round + 1, ROUNDS)} / ${ROUNDS}`, w * 0.5, h * 0.72, {
      size: 18,
      color: PALETTE.ink,
    });
    drawText(c, `SCORE ${score}`, w * 0.5, h * 0.8, {
      size: 22,
      color: PALETTE.cyan,
      glow: PALETTE.cyan,
    });

    particles.render(c);
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    if (phase === 'waiting' && elapsed - phaseStart >= waitMs) {
      phase = 'go';
      phaseStart = elapsed;
    }
    particles.update(dtMs);
    draw();
  };

  const onPointer = (): void => {
    if (over) return;
    if (phase === 'waiting') {
      // False start: zero for this round.
      particles.burst(stage.width * 0.5, stage.height * 0.42, PALETTE.red, 12, 0.3);
      advance(0);
    } else {
      const latency = elapsed - phaseStart;
      particles.burst(stage.width * 0.5, stage.height * 0.42, PALETTE.green, 22, 0.45);
      advance(roundScore(latency));
    }
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

  phaseStart = 0;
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

const reactionTime: GameModule = { meta: META, mount };

export default reactionTime;
