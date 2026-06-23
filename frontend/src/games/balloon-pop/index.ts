/**
 * Balloon Pop (reflex) — code-split GameModule chunk.
 *
 * Core loop (design.md #14): balloons float up from the bottom in seeded
 * random colors/positions. A target color is shown; popping a balloon of the
 * target color scores a correct pop, popping the wrong color costs a life.
 * Score is the number of correct pops.
 *
 * Balloon colors, x-positions and speeds all derive from `ctx.rng`, so a seed
 * fully determines the wave. Default-exports its `GameModule`.
 */
import type {
  GameContext,
  GameInstance,
  GameModule,
} from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { createStage, pickIndex, pointerPos, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  withAlpha,
} from '../_shared/theme';

const ACCENT = PALETTE.pink;

const META = {
  id: 'balloon-pop',
  name: 'Balloon Pop',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const COLORS = ['#ef4444', '#22c55e', '#3b82f6', '#eab308'];
const BALLOON_RADIUS = 30;
const SPAWN_INTERVAL_MS = 700;
const RISE_SPEED = 0.06; // px per ms baseline
const MAX_MISSES = 3;

interface Balloon {
  id: number;
  x: number;
  y: number;
  color: number;
  speed: number;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let score = 0;
  let misses = 0;
  let lastSpawn = -Infinity;
  let nextId = 1;
  let targetColor = pickIndex(ctx.rng, COLORS.length);
  const balloons: Balloon[] = [];
  let over = false;
  let loop: Loop;
  const particles = new Particles();

  const spawn = (): void => {
    const pad = BALLOON_RADIUS + 4;
    balloons.push({
      id: nextId++,
      x: pad + ctx.rng() * (stage.width - 2 * pad),
      y: stage.height + BALLOON_RADIUS,
      color: pickIndex(ctx.rng, COLORS.length),
      speed: RISE_SPEED * (0.8 + ctx.rng() * 0.6),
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
    const w = stage.width;
    const h = stage.height;
    drawBackdrop(c, w, h, ACCENT);
    drawGrid(c, w, h, 36);

    // Target color panel (top).
    const tx = w * 0.35;
    const tw = w * 0.3;
    drawText(c, 'POP', w * 0.5 - tw * 0.5 - 28, 25, {
      size: 16,
      color: PALETTE.ink,
      align: 'center',
    });
    fillRoundedRect(c, tx - 4, 8, tw + 8, 34, 12, withAlpha(PALETTE.white, 0.05));
    fillRoundedRect(c, tx, 12, tw, 26, 10, COLORS[targetColor], COLORS[targetColor]);

    drawText(c, `SCORE ${score}`, w * 0.5, h - 24, {
      size: 20,
      color: PALETTE.cyan,
      glow: PALETTE.cyan,
    });

    for (const b of balloons) {
      fillGlowCircle(c, b.x, b.y, BALLOON_RADIUS, COLORS[b.color], 18);
      // String tail.
      c.save();
      c.strokeStyle = withAlpha(PALETTE.white, 0.25);
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(b.x, b.y + BALLOON_RADIUS);
      c.lineTo(b.x, b.y + BALLOON_RADIUS + 12);
      c.stroke();
      c.restore();
    }

    particles.render(c);
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    if (elapsed - lastSpawn >= SPAWN_INTERVAL_MS) spawn();
    for (let i = balloons.length - 1; i >= 0; i--) {
      balloons[i].y -= balloons[i].speed * dtMs;
      if (balloons[i].y < -BALLOON_RADIUS) {
        // A target-colored balloon escaping counts as a miss.
        const escaped = balloons[i].color === targetColor;
        balloons.splice(i, 1);
        if (escaped) {
          misses += 1;
          if (misses >= MAX_MISSES) {
            finish();
            return;
          }
        }
      }
    }
    particles.update(dtMs);
    draw();
  };

  const onPointer = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const { x, y } = pointerPos(canvas, ev);
    for (let i = balloons.length - 1; i >= 0; i--) {
      const b = balloons[i];
      const dx = x - b.x;
      const dy = y - b.y;
      if (dx * dx + dy * dy <= BALLOON_RADIUS * BALLOON_RADIUS) {
        const popColor = COLORS[b.color];
        const px = b.x;
        const py = b.y;
        balloons.splice(i, 1);
        if (b.color === targetColor) {
          score += 1;
          ctx.onScore(score);
          particles.burst(px, py, popColor, 22, 0.45);
          targetColor = pickIndex(ctx.rng, COLORS.length);
        } else {
          misses += 1;
          particles.burst(px, py, popColor, 10, 0.25);
          if (misses >= MAX_MISSES) finish();
        }
        return;
      }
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

const balloonPop: GameModule = { meta: META, mount };

export default balloonPop;
