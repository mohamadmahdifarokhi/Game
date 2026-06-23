/**
 * Color Match (reflex) — code-split GameModule chunk.
 *
 * Core loop (design.md #2): a target color is shown; a block cycles through
 * colors. Tapping while the block's color matches the target scores a correct
 * match; tapping on a mismatch costs a life. The score is the number of
 * correct matches.
 *
 * The color sequence is driven entirely by `ctx.rng` so rounds are
 * deterministic for a given seed. Default-exports its `GameModule`.
 */
import type {
  GameContext,
  GameInstance,
  GameModule,
} from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { createStage, pickIndex, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillRoundedRect,
  withAlpha,
} from '../_shared/theme';

const ACCENT = PALETTE.violet;

const META = {
  id: 'color-match',
  name: 'Color Match',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const COLORS = ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#a855f7'];
const START_SWAP_MS = 900;
const MIN_SWAP_MS = 350;
const MAX_MISSES = 3;

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let score = 0;
  let misses = 0;
  let lastSwap = 0;
  let target = pickIndex(ctx.rng, COLORS.length);
  let current = pickIndex(ctx.rng, COLORS.length);
  let over = false;
  let loop: Loop;
  const particles = new Particles();

  const swapMs = (): number =>
    Math.max(MIN_SWAP_MS, START_SWAP_MS - score * 25);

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
    drawBackdrop(c, w, h, ACCENT);
    drawGrid(c, w, h, 36);

    // Heading + score readout.
    drawText(c, 'MATCH THE COLOR', w * 0.5, h * 0.06, {
      size: 18,
      color: PALETTE.white,
      glow: ACCENT,
    });
    drawText(c, `SCORE ${score}`, w * 0.5, h * 0.88, {
      size: 22,
      color: PALETTE.cyan,
      glow: PALETTE.cyan,
    });
    // Lives indicator.
    drawText(c, `♥ ${Math.max(0, MAX_MISSES - misses)}`, w * 0.5, h * 0.94, {
      size: 16,
      color: PALETTE.rose,
      glow: PALETTE.rose,
    });

    // Target swatch (top) — framed neon panel.
    const tx = w * 0.3;
    const ty = h * 0.12;
    const tw = w * 0.4;
    const th = h * 0.18;
    fillRoundedRect(c, tx - 6, ty - 6, tw + 12, th + 12, 18, withAlpha(PALETTE.white, 0.04));
    fillRoundedRect(c, tx, ty, tw, th, 14, COLORS[target], COLORS[target]);

    // Current cycling block (center) — bigger glowing tile.
    const cx = w * 0.25;
    const cy = h * 0.45;
    const cw = w * 0.5;
    const ch = h * 0.25;
    fillRoundedRect(c, cx, cy, cw, ch, 20, COLORS[current], COLORS[current]);

    particles.render(c);
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    if (elapsed - lastSwap >= swapMs()) {
      lastSwap = elapsed;
      current = pickIndex(ctx.rng, COLORS.length);
    }
    particles.update(dtMs);
    draw();
  };

  const onPointer = (): void => {
    if (over) return;
    if (current === target) {
      score += 1;
      ctx.onScore(score);
      particles.burst(stage.width * 0.5, stage.height * 0.575, COLORS[current], 20, 0.4);
      target = pickIndex(ctx.rng, COLORS.length);
      current = pickIndex(ctx.rng, COLORS.length);
      lastSwap = elapsed;
    } else {
      misses += 1;
      particles.burst(stage.width * 0.5, stage.height * 0.575, PALETTE.red, 10, 0.25);
      if (misses >= MAX_MISSES) finish();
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

const colorMatch: GameModule = { meta: META, mount };

export default colorMatch;
