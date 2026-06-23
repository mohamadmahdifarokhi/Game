/**
 * Tap Rush (reflex) — code-split GameModule chunk.
 *
 * Core loop (design.md #1): targets appear at seeded random positions and
 * vanish after a lifetime that shrinks as the game speeds up. Tapping a target
 * before it vanishes scores a hit; letting targets expire costs lives. The
 * score is the number of targets hit.
 *
 * All randomness derives from `ctx.rng` (seeded by the engine/serverSeed) so
 * play is deterministic and replayable. The module default-exports its
 * `GameModule` so the engine's dynamic `import()` resolves it directly.
 */
import type {
  GameContext,
  GameInstance,
  GameModule,
} from '@tmg/shared-types';
import { createLoop, type Loop } from '../_shared/loop';
import { clamp, createStage, pointerPos, type Stage } from '../_shared/canvas';
import {
  PALETTE,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'tap-rush',
  name: 'Tap Rush',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const START_LIFETIME_MS = 1400;
const MIN_LIFETIME_MS = 450;
const SPAWN_INTERVAL_MS = 800;
const MIN_SPAWN_INTERVAL_MS = 320;
const TARGET_RADIUS = 36;
const MAX_MISSES = 3;

interface Target {
  x: number;
  y: number;
  bornAt: number;
  lifetimeMs: number;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let score = 0;
  let misses = 0;
  let lastSpawn = -Infinity;
  let target: Target | null = null;
  let over = false;
  let loop: Loop;
  const particles = new Particles();

  const difficulty = (): number => clamp(elapsed / 30000, 0, 1);

  const spawn = (): void => {
    const pad = TARGET_RADIUS + 4;
    const x = pad + ctx.rng() * (stage.width - 2 * pad);
    const y = pad + ctx.rng() * (stage.height - 2 * pad);
    const lifetimeMs =
      START_LIFETIME_MS - (START_LIFETIME_MS - MIN_LIFETIME_MS) * difficulty();
    target = { x, y, bornAt: elapsed, lifetimeMs };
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
    drawBackdrop(c, stage.width, stage.height, PALETTE.cyan);
    drawGrid(c, stage.width, stage.height, 40);

    if (target) {
      const age = clamp((elapsed - target.bornAt) / target.lifetimeMs, 0, 1);
      // Pulse + shrink as the target ages; colour warns near expiry.
      const pulse = 1 + 0.08 * Math.sin(elapsed * 0.012);
      const r = TARGET_RADIUS * (1 - 0.25 * age) * pulse;
      const color = age > 0.7 ? PALETTE.rose : PALETTE.cyan;

      // Outer countdown ring.
      c.save();
      c.strokeStyle = withAlpha(color, 0.5);
      c.lineWidth = 4;
      c.beginPath();
      c.arc(target.x, target.y, r + 10, -Math.PI / 2, -Math.PI / 2 + (1 - age) * Math.PI * 2);
      c.stroke();
      c.restore();

      fillGlowCircle(c, target.x, target.y, r, color, 26);
      // Bullseye dot.
      fillGlowCircle(c, target.x, target.y, r * 0.32, PALETTE.white, 10);
    }

    particles.render(c);

    // HUD.
    drawText(c, String(score), stage.width / 2, 46, {
      size: 40,
      color: PALETTE.white,
      glow: PALETTE.cyan,
    });
    // Lives as pips.
    for (let i = 0; i < MAX_MISSES; i += 1) {
      const filled = i < MAX_MISSES - misses;
      c.save();
      c.globalAlpha = filled ? 1 : 0.25;
      fillGlowCircle(c, stage.width - 26 - i * 22, 30, 7, PALETTE.rose, filled ? 12 : 0);
      c.restore();
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    particles.update(dtMs);
    const interval =
      SPAWN_INTERVAL_MS -
      (SPAWN_INTERVAL_MS - MIN_SPAWN_INTERVAL_MS) * difficulty();

    if (target && elapsed - target.bornAt >= target.lifetimeMs) {
      // Target expired uncaught.
      target = null;
      misses += 1;
      if (misses >= MAX_MISSES) {
        finish();
        return;
      }
    }
    if (!target && elapsed - lastSpawn >= interval) {
      spawn();
    }
    draw();
  };

  const onPointer = (ev: PointerEvent | MouseEvent): void => {
    if (over || !target) return;
    const { x, y } = pointerPos(canvas, ev);
    const dx = x - target.x;
    const dy = y - target.y;
    if (dx * dx + dy * dy <= TARGET_RADIUS * TARGET_RADIUS) {
      score += 1;
      ctx.onScore(score);
      particles.burst(target.x, target.y, PALETTE.cyan, 16, 0.34);
      target = null;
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

const tapRush: GameModule = { meta: META, mount };

export default tapRush;
