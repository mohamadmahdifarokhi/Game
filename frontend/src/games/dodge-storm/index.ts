/**
 * Dodge Storm (reflex) — code-split GameModule chunk.
 *
 * Core loop (design.md #17): the player moves a craft horizontally to dodge
 * hazards falling from the top. The longer you survive, the higher the score.
 * Score is survival time in milliseconds (matches the catalog scoreRange of
 * 0..600000). A collision ends the run.
 *
 * Hazard spawn x-positions, sizes and speeds all derive from `ctx.rng`, so a
 * seed fully determines the storm. Default-exports its `GameModule`.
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
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillRoundedRect,
} from '../_shared/theme';

const ACCENT = PALETTE.cyan;

const META = {
  id: 'dodge-storm',
  name: 'Dodge Storm',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 600000 },
  higherIsBetter: true,
};

const PLAYER_W = 44;
const PLAYER_H = 18;
const SPAWN_INTERVAL_MS = 650;
const MIN_SPAWN_INTERVAL_MS = 220;
const BASE_FALL_SPEED = 0.18; // px per ms

interface Hazard {
  x: number;
  y: number;
  w: number;
  speed: number;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;

  let elapsed = 0;
  let score = 0; // survival time in ms
  let lastSpawn = -Infinity;
  let playerX = stage.width / 2;
  const playerY = stage.height - 60;
  const hazards: Hazard[] = [];
  let over = false;
  let loop: Loop;
  const particles = new Particles();

  const difficulty = (): number => clamp(elapsed / 45000, 0, 1);

  const spawn = (): void => {
    const w = 22 + ctx.rng() * 46;
    const x = ctx.rng() * (stage.width - w);
    const speed = BASE_FALL_SPEED * (1 + difficulty()) * (0.8 + ctx.rng() * 0.5);
    hazards.push({ x, y: -30, w, speed });
    lastSpawn = elapsed;
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    loop.stop();
    detach();
    ctx.onGameOver({ score: Math.round(score) });
  };

  const hits = (h: Hazard): boolean => {
    const px0 = playerX - PLAYER_W / 2;
    const px1 = playerX + PLAYER_W / 2;
    const py0 = playerY - PLAYER_H / 2;
    const py1 = playerY + PLAYER_H / 2;
    return h.x < px1 && h.x + h.w > px0 && h.y < py1 && h.y + 30 > py0;
  };

  const draw = (): void => {
    const c = stage.ctx;
    if (!c) return;
    const w = stage.width;
    const h = stage.height;
    drawBackdrop(c, w, h, ACCENT);
    drawGrid(c, w, h, 32);

    // Hazards — molten neon blocks.
    for (const hz of hazards) {
      fillRoundedRect(c, hz.x, hz.y, hz.w, 30, 8, PALETTE.amber, PALETTE.red);
    }

    // Player craft.
    fillRoundedRect(
      c,
      playerX - PLAYER_W / 2,
      playerY - PLAYER_H / 2,
      PLAYER_W,
      PLAYER_H,
      8,
      ACCENT,
      ACCENT,
    );

    // Survival readout (seconds).
    drawText(c, `${(score / 1000).toFixed(1)}s`, w * 0.5, 28, {
      size: 22,
      color: PALETTE.white,
      glow: ACCENT,
    });

    particles.render(c);
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    score = elapsed;
    ctx.onScore(Math.round(score));

    const interval =
      SPAWN_INTERVAL_MS -
      (SPAWN_INTERVAL_MS - MIN_SPAWN_INTERVAL_MS) * difficulty();
    if (elapsed - lastSpawn >= interval) spawn();

    for (let i = hazards.length - 1; i >= 0; i--) {
      hazards[i].y += hazards[i].speed * dtMs;
      if (hits(hazards[i])) {
        particles.burst(playerX, playerY, PALETTE.red, 28, 0.5);
        finish();
        return;
      }
      if (hazards[i].y > stage.height + 30) hazards.splice(i, 1);
    }
    particles.update(dtMs);
    draw();
  };

  const moveTo = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const { x } = pointerPos(canvas, ev);
    playerX = clamp(x, PLAYER_W / 2, stage.width - PLAYER_W / 2);
  };

  const detach = (): void => {
    canvas.removeEventListener('pointermove', moveTo);
    canvas.removeEventListener('pointerdown', moveTo);
    canvas.removeEventListener('mousemove', moveTo);
  };

  canvas.addEventListener('pointermove', moveTo);
  canvas.addEventListener('pointerdown', moveTo);
  canvas.addEventListener('mousemove', moveTo);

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

const dodgeStorm: GameModule = { meta: META, mount };

export default dodgeStorm;
