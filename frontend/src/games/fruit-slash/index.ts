/**
 * Fruit Slash (gameId: fruit-slash, category: reflex).
 *
 * Fruit is tossed up from the bottom of the screen; swipe/drag across them to
 * slice for points. Let three fruits fall uncut and the run ends; slicing a
 * bomb ends it instantly. Toss timing and arcs derive from the seeded rng.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { clamp, createStage, pointerPos, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  ACCENTS,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'fruit-slash',
  name: 'Fruit Slash',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const GRAVITY = 0.0009;
const START_GAP_MS = 1100;
const MIN_GAP_MS = 420;
const MAX_MISSES = 3;
const FRUIT_R = 26;

interface Fruit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  bomb: boolean;
  sliced: boolean;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  let elapsed = 0;
  let score = 0;
  let misses = 0;
  let lastSpawn = 0;
  let over = false;
  const fruits: Fruit[] = [];
  let lastPointer: { x: number; y: number } | null = null;
  let loop: Loop;

  const difficulty = (): number => clamp(elapsed / 40000, 0, 1);

  const spawn = (): void => {
    const x = stage.width * (0.2 + ctx.rng() * 0.6);
    const bomb = ctx.rng() < 0.14 + difficulty() * 0.1;
    fruits.push({
      x,
      y: stage.height + FRUIT_R,
      vx: (ctx.rng() - 0.5) * 0.18,
      vy: -(0.62 + ctx.rng() * 0.25),
      color: bomb ? PALETTE.red : ACCENTS[Math.floor(ctx.rng() * ACCENTS.length)],
      bomb,
      sliced: false,
    });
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
    for (const f of fruits) {
      if (f.sliced) continue;
      if (f.bomb) {
        fillGlowCircle(c, f.x, f.y, FRUIT_R, PALETTE.red, 26);
        drawText(c, '💣', f.x, f.y, { size: FRUIT_R * 1.4 });
      } else {
        fillGlowCircle(c, f.x, f.y, FRUIT_R, f.color, 20);
      }
    }
    particles.render(c);
    drawText(c, String(score), stage.width / 2, 42, {
      size: 36,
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
    if (elapsed - lastSpawn >= gap) spawn();

    for (let i = fruits.length - 1; i >= 0; i -= 1) {
      const f = fruits[i];
      f.vy += GRAVITY * dtMs;
      f.x += f.vx * dtMs;
      f.y += f.vy * dtMs;
      // Fell back off the bottom uncut.
      if (f.y - FRUIT_R > stage.height && f.vy > 0) {
        fruits.splice(i, 1);
        if (!f.sliced && !f.bomb) {
          misses += 1;
          if (misses >= MAX_MISSES) {
            finish();
            return;
          }
        }
      }
    }
    draw();
  };

  const slashAt = (x: number, y: number): void => {
    for (const f of fruits) {
      if (f.sliced) continue;
      const dx = x - f.x;
      const dy = y - f.y;
      if (dx * dx + dy * dy <= (FRUIT_R + 6) * (FRUIT_R + 6)) {
        if (f.bomb) {
          particles.burst(f.x, f.y, PALETTE.red, 30, 0.55);
          f.sliced = true;
          finish();
          return;
        }
        f.sliced = true;
        score += 1;
        ctx.onScore(score);
        particles.burst(f.x, f.y, f.color, 18, 0.4);
      }
    }
  };

  const onMove = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const p = pointerPos(canvas, ev);
    // Only register slices while dragging (a pointer that has moved).
    if (lastPointer) slashAt(p.x, p.y);
    lastPointer = p;
  };
  const onDown = (ev: PointerEvent | MouseEvent): void => {
    lastPointer = pointerPos(canvas, ev);
    slashAt(lastPointer.x, lastPointer.y);
  };
  const onUp = (): void => {
    lastPointer = null;
  };

  const detach = (): void => {
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('mousemove', onMove);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('mousedown', onDown);
    canvas.removeEventListener('pointerup', onUp);
  };

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('mousedown', onDown);
  canvas.addEventListener('pointerup', onUp);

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

const fruitSlash: GameModule = { meta: META, mount };
export default fruitSlash;
