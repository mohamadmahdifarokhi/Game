/**
 * Whack-a-Mole (gameId: whack-a-mole, category: reflex).
 *
 * Moles pop out of a grid of holes for a shrinking window; tap them before they
 * duck back down. Bombs occasionally appear — tapping one ends the run. Score is
 * the number of moles whacked. All spawns derive from the seeded `ctx.rng` so
 * play is deterministic and replayable.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { clamp, createStage, pointerPos, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'whack-a-mole',
  name: 'Whack-a-Mole',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const COLS = 3;
const ROWS = 3;
const START_UP_MS = 1100;
const MIN_UP_MS = 480;
const START_GAP_MS = 700;
const MIN_GAP_MS = 280;
const MAX_MISSES = 5;

interface Mole {
  hole: number;
  bornAt: number;
  upMs: number;
  bomb: boolean;
  hit: boolean;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  let elapsed = 0;
  let score = 0;
  let misses = 0;
  let lastSpawn = -Infinity;
  let mole: Mole | null = null;
  let over = false;
  let loop: Loop;

  const cellW = stage.width / COLS;
  const cellH = (stage.height - 80) / ROWS;
  const holeCenter = (hole: number): { x: number; y: number } => {
    const col = hole % COLS;
    const row = Math.floor(hole / COLS);
    return { x: cellW * (col + 0.5), y: 80 + cellH * (row + 0.5) };
  };
  const radius = Math.min(cellW, cellH) * 0.34;

  const difficulty = (): number => clamp(elapsed / 35000, 0, 1);

  const spawn = (): void => {
    const hole = Math.floor(ctx.rng() * COLS * ROWS);
    const upMs = START_UP_MS - (START_UP_MS - MIN_UP_MS) * difficulty();
    const bomb = ctx.rng() < 0.16 + difficulty() * 0.12;
    mole = { hole, bornAt: elapsed, upMs, bomb, hit: false };
    lastSpawn = elapsed;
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
    drawBackdrop(c, stage.width, stage.height, PALETTE.lime);

    // Holes.
    for (let h = 0; h < COLS * ROWS; h += 1) {
      const { x, y } = holeCenter(h);
      c.save();
      c.fillStyle = withAlpha('#000000', 0.45);
      c.beginPath();
      c.ellipse(x, y + radius * 0.5, radius * 1.1, radius * 0.5, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    if (mole && !mole.hit) {
      const { x, y } = holeCenter(mole.hole);
      const age = clamp((elapsed - mole.bornAt) / mole.upMs, 0, 1);
      // Rise then sink.
      const rise = Math.sin(age * Math.PI);
      const cy = y + radius * 0.6 - rise * radius * 1.1;
      if (mole.bomb) {
        fillGlowCircle(c, x, cy, radius, PALETTE.red, 24);
        drawText(c, '💣', x, cy, { size: radius, glow: PALETTE.red });
      } else {
        fillGlowCircle(c, x, cy, radius, PALETTE.amber, 20);
        fillGlowCircle(c, x - radius * 0.3, cy - radius * 0.1, radius * 0.12, PALETTE.bgTop, 0);
        fillGlowCircle(c, x + radius * 0.3, cy - radius * 0.1, radius * 0.12, PALETTE.bgTop, 0);
      }
    }

    particles.render(c);

    drawText(c, String(score), stage.width / 2, 42, {
      size: 38,
      color: PALETTE.white,
      glow: PALETTE.lime,
    });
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
    particles.update(dtMs);
    const gap = START_GAP_MS - (START_GAP_MS - MIN_GAP_MS) * difficulty();

    if (mole && !mole.hit && elapsed - mole.bornAt >= mole.upMs) {
      // Mole escaped (bombs that duck are harmless).
      if (!mole.bomb) {
        misses += 1;
        if (misses >= MAX_MISSES) {
          mole = null;
          finish();
          return;
        }
      }
      mole = null;
    }
    if (!mole && elapsed - lastSpawn >= gap) {
      spawn();
    }
    draw();
  };

  const onPointer = (ev: PointerEvent | MouseEvent): void => {
    if (over || !mole || mole.hit) return;
    const { x, y } = pointerPos(canvas, ev);
    const center = holeCenter(mole.hole);
    const age = clamp((elapsed - mole.bornAt) / mole.upMs, 0, 1);
    const rise = Math.sin(age * Math.PI);
    const cy = center.y + radius * 0.6 - rise * radius * 1.1;
    const dx = x - center.x;
    const dy = y - cy;
    if (dx * dx + dy * dy <= radius * radius * 1.3) {
      if (mole.bomb) {
        particles.burst(center.x, cy, PALETTE.red, 26, 0.5);
        mole.hit = true;
        finish();
        return;
      }
      score += 1;
      ctx.onScore(score);
      particles.burst(center.x, cy, PALETTE.amber, 16, 0.34);
      mole.hit = true;
      mole = null;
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

const whackAMole: GameModule = { meta: META, mount };
export default whackAMole;
