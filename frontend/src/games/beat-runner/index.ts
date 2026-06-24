/**
 * Beat Runner (gameId: beat-runner, category: rhythm).
 *
 * Notes stream toward a hit line across four lanes; tap the matching lane (or
 * screen quadrant) right as a note crosses the line. Perfect timing builds a
 * combo multiplier. Score is the accumulated note points. The chart is
 * generated from the seeded `ctx.rng`. The run ends after the chart finishes or
 * after too many consecutive misses.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  ACCENTS,
  drawBackdrop,
  drawText,
  fillRoundedRect,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'beat-runner',
  name: 'Beat Runner',
  category: 'rhythm',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
};

const LANES = 4;
const NOTE_COUNT = 60;
const FALL_MS = 1500;
const HIT_WINDOW = 160;
const MAX_MISS = 8;

interface Note {
  lane: number;
  hitAt: number;
  resolved: boolean;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const laneW = stage.width / LANES;
  const hitY = stage.height - 90;
  const laneAccent = (l: number): string => ACCENTS[l % ACCENTS.length];

  let elapsed = 0;
  let score = 0;
  let combo = 0;
  let misses = 0;
  let over = false;
  let flash = new Array<number>(LANES).fill(0);
  let loop: Loop;

  // Build a chart from the seeded rng.
  const notes: Note[] = [];
  let t = 800;
  for (let i = 0; i < NOTE_COUNT; i += 1) {
    notes.push({ lane: Math.floor(ctx.rng() * LANES), hitAt: t, resolved: false });
    t += 360 + Math.floor(ctx.rng() * 360);
  }
  const chartEnd = t + FALL_MS;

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
    drawBackdrop(c, stage.width, stage.height, PALETTE.violet);

    // Lane separators + hit line.
    for (let l = 0; l < LANES; l += 1) {
      const x = l * laneW;
      c.save();
      c.fillStyle = withAlpha(laneAccent(l), 0.06 + (flash[l] > 0 ? 0.25 : 0));
      c.fillRect(x, 0, laneW, stage.height);
      c.restore();
    }
    c.save();
    c.strokeStyle = withAlpha(PALETTE.white, 0.5);
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, hitY);
    c.lineTo(stage.width, hitY);
    c.stroke();
    c.restore();
    for (let l = 0; l < LANES; l += 1) {
      fillGlowCircle(c, laneW * (l + 0.5), hitY, 18, laneAccent(l), flash[l] > 0 ? 24 : 6);
    }

    // Notes.
    for (const n of notes) {
      if (n.resolved) continue;
      const dt = n.hitAt - elapsed;
      if (dt > FALL_MS || dt < -HIT_WINDOW) continue;
      const y = hitY - (dt / FALL_MS) * hitY;
      const x = laneW * (n.lane + 0.5);
      fillRoundedRect(c, x - laneW * 0.32, y - 14, laneW * 0.64, 28, 8, laneAccent(n.lane), laneAccent(n.lane));
    }

    particles.render(c);
    drawText(c, String(score), stage.width / 2, 40, { size: 32, color: PALETTE.white, glow: PALETTE.violet });
    if (combo > 1) {
      drawText(c, `${combo}x`, stage.width / 2, 74, { size: 20, color: PALETTE.amber, glow: PALETTE.amber });
    }
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    particles.update(dtMs);
    for (let l = 0; l < LANES; l += 1) if (flash[l] > 0) flash[l] -= dtMs;

    // Auto-miss notes that passed the window.
    for (const n of notes) {
      if (!n.resolved && elapsed - n.hitAt > HIT_WINDOW) {
        n.resolved = true;
        combo = 0;
        misses += 1;
        if (misses >= MAX_MISS) {
          finish();
          return;
        }
      }
    }
    if (elapsed > chartEnd) {
      finish();
      return;
    }
    draw();
  };

  const hitLane = (lane: number): void => {
    if (over) return;
    flash[lane] = 140;
    // Find the closest unresolved note in this lane within the window.
    let best: Note | null = null;
    let bestDt = Infinity;
    for (const n of notes) {
      if (n.resolved || n.lane !== lane) continue;
      const dt = Math.abs(n.hitAt - elapsed);
      if (dt < bestDt) {
        bestDt = dt;
        best = n;
      }
    }
    if (best && bestDt <= HIT_WINDOW) {
      best.resolved = true;
      combo += 1;
      const perfect = bestDt < HIT_WINDOW * 0.4;
      score += (perfect ? 150 : 80) * Math.min(8, combo);
      ctx.onScore(score);
      particles.burst(laneW * (lane + 0.5), hitY, laneAccent(lane), perfect ? 18 : 10, 0.4);
    } else {
      combo = 0;
    }
  };

  const onPointer = (ev: PointerEvent | MouseEvent): void => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? stage.width / rect.width : 1;
    const x = (ev.clientX - rect.left) * scaleX;
    hitLane(Math.min(LANES - 1, Math.max(0, Math.floor(x / laneW))));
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

const beatRunner: GameModule = { meta: META, mount };
export default beatRunner;
