/**
 * Piano Cascade (gameId: piano-cascade, category: rhythm).
 *
 * Black tiles scroll down four columns; tap each black tile as it descends and
 * never tap an empty (white) space. Tapping empty space or letting a black tile
 * fall off the bottom ends the run. Speed ramps up over time. Score is the
 * number of tiles tapped. Tile columns derive from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'piano-cascade',
  name: 'Piano Cascade',
  category: 'rhythm',
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const COLS = 4;

interface Tile {
  col: number;
  y: number;
  tapped: boolean;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const colW = stage.width / COLS;
  const tileH = stage.height / 4;

  let score = 0;
  let elapsed = 0;
  let speed = 0.28;
  let over = false;
  let lastCol = -1;
  const tiles: Tile[] = [];
  let loop: Loop;

  const spawn = (): void => {
    let col = Math.floor(ctx.rng() * COLS);
    if (col === lastCol) col = (col + 1) % COLS;
    lastCol = col;
    tiles.push({ col, y: -tileH, tapped: false });
  };
  // Seed a few tiles spaced out vertically.
  for (let i = 0; i < 4; i += 1) {
    spawn();
    tiles[i].y = -tileH * i;
  }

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
    drawBackdrop(c, stage.width, stage.height, PALETTE.indigo);
    // Column separators.
    c.save();
    c.strokeStyle = withAlpha(PALETTE.white, 0.1);
    c.lineWidth = 1;
    for (let i = 1; i < COLS; i += 1) {
      c.beginPath();
      c.moveTo(colW * i, 0);
      c.lineTo(colW * i, stage.height);
      c.stroke();
    }
    c.restore();

    for (const t of tiles) {
      if (t.tapped) continue;
      const x = t.col * colW;
      fillRoundedRect(c, x + 4, t.y + 4, colW - 8, tileH - 8, 8, PALETTE.bgTop, PALETTE.violet);
      fillRoundedRect(
        c,
        x + 8,
        t.y + 8,
        colW - 16,
        tileH - 16,
        6,
        withAlpha(PALETTE.violet, 0.85),
      );
    }
    particles.render(c);
    drawText(c, String(score), stage.width / 2, 40, { size: 32, color: PALETTE.white, glow: PALETTE.violet });
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    speed = 0.28 + Math.min(0.5, elapsed / 60000);
    particles.update(dtMs);

    for (const t of tiles) {
      t.y += speed * dtMs;
      if (!t.tapped && t.y > stage.height) {
        finish();
        return;
      }
    }
    // Remove fully off-screen tapped tiles and keep the cascade populated.
    for (let i = tiles.length - 1; i >= 0; i -= 1) {
      if (tiles[i].tapped && tiles[i].y > stage.height) tiles.splice(i, 1);
    }
    const highest = tiles.reduce((m, t) => Math.min(m, t.y), Infinity);
    if (highest > 0) spawn();
    draw();
  };

  const onPointer = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? stage.width / rect.width : 1;
    const scaleY = rect.height > 0 ? stage.height / rect.height : 1;
    const x = (ev.clientX - rect.left) * scaleX;
    const y = (ev.clientY - rect.top) * scaleY;
    const col = Math.floor(x / colW);
    // Did we hit an untapped tile in this column at this y?
    const hit = tiles.find(
      (t) => !t.tapped && t.col === col && y >= t.y && y <= t.y + tileH,
    );
    if (hit) {
      hit.tapped = true;
      score += 1;
      ctx.onScore(score);
      particles.burst(hit.col * colW + colW / 2, y, PALETTE.cyan, 14, 0.34);
    } else {
      // Tapped empty space → miss.
      particles.burst(x, y, PALETTE.red, 16, 0.4);
      finish();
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

const pianoCascade: GameModule = { meta: META, mount };
export default pianoCascade;
