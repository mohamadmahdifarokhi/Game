/**
 * Laser Dodge (gameId: laser-dodge, category: reflex).
 *
 * Drag your orb to survive a storm of sweeping laser beams. Beams telegraph
 * (charge) before firing; touching a live beam ends the run. Score is survival
 * time in centiseconds. Beam timing/placement derives from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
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
  id: 'laser-dodge',
  name: 'Laser Dodge',
  category: 'reflex' as const,
  scoreRange: { min: 0, max: 600000 },
  higherIsBetter: true,
};

const CHARGE_MS = 750;
const ACTIVE_MS = 280;
const PLAYER_R = 12;
const BEAM_HALF = 16;

interface Beam {
  horizontal: boolean;
  pos: number; // x for vertical beams, y for horizontal beams
  bornAt: number;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  let elapsed = 0;
  let score = 0;
  let over = false;
  let px = stage.width / 2;
  let py = stage.height / 2;
  let lastSpawn = 0;
  const beams: Beam[] = [];
  let loop: Loop;

  const difficulty = (): number => clamp(elapsed / 40000, 0, 1);
  const spawnGap = (): number => 900 - 500 * difficulty();

  const spawn = (): void => {
    const horizontal = ctx.rng() < 0.5;
    const pos = horizontal
      ? BEAM_HALF + ctx.rng() * (stage.height - BEAM_HALF * 2)
      : BEAM_HALF + ctx.rng() * (stage.width - BEAM_HALF * 2);
    beams.push({ horizontal, pos, bornAt: elapsed });
    lastSpawn = elapsed;
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    loop.stop();
    detach();
    ctx.onGameOver({ score });
  };

  const beamPhase = (b: Beam): 'charge' | 'active' | 'done' => {
    const age = elapsed - b.bornAt;
    if (age < CHARGE_MS) return 'charge';
    if (age < CHARGE_MS + ACTIVE_MS) return 'active';
    return 'done';
  };

  const draw = (): void => {
    const c = stage.ctx;
    if (!c) return;
    drawBackdrop(c, stage.width, stage.height, PALETTE.rose);
    drawGrid(c, stage.width, stage.height, 40);

    for (const b of beams) {
      const phase = beamPhase(b);
      const color = phase === 'active' ? PALETTE.red : PALETTE.amber;
      const half = phase === 'active' ? BEAM_HALF : 2;
      const alpha = phase === 'active' ? 0.85 : 0.4 + 0.3 * Math.sin(elapsed * 0.02);
      c.save();
      c.fillStyle = withAlpha(color, alpha);
      c.shadowColor = color;
      c.shadowBlur = phase === 'active' ? 24 : 8;
      if (b.horizontal) {
        c.fillRect(0, b.pos - half, stage.width, half * 2);
      } else {
        c.fillRect(b.pos - half, 0, half * 2, stage.height);
      }
      c.restore();
    }

    fillGlowCircle(c, px, py, PLAYER_R, PALETTE.cyan, 22);
    particles.render(c);
    drawText(c, (score / 100).toFixed(1) + 's', stage.width / 2, 36, {
      size: 26,
      color: PALETTE.white,
      glow: PALETTE.cyan,
    });
  };

  const hits = (b: Beam): boolean => {
    if (beamPhase(b) !== 'active') return false;
    if (b.horizontal) {
      return Math.abs(py - b.pos) <= BEAM_HALF + PLAYER_R;
    }
    return Math.abs(px - b.pos) <= BEAM_HALF + PLAYER_R;
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    score = Math.floor(elapsed / 10);
    particles.update(dtMs);

    if (elapsed - lastSpawn >= spawnGap()) {
      spawn();
    }
    // Retire finished beams.
    for (let i = beams.length - 1; i >= 0; i -= 1) {
      if (beamPhase(beams[i]) === 'done') beams.splice(i, 1);
    }
    for (const b of beams) {
      if (hits(b)) {
        particles.burst(px, py, PALETTE.red, 28, 0.5);
        finish();
        return;
      }
    }
    draw();
  };

  const move = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const { x, y } = pointerPos(canvas, ev);
    px = clamp(x, PLAYER_R, stage.width - PLAYER_R);
    py = clamp(y, PLAYER_R, stage.height - PLAYER_R);
  };

  const detach = (): void => {
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('mousemove', move);
    canvas.removeEventListener('pointerdown', move);
  };

  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('pointerdown', move);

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

const laserDodge: GameModule = { meta: META, mount };
export default laserDodge;
