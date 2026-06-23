/**
 * Stack Tower (precision) — game id `stack-tower`.
 *
 * A block slides horizontally above the top of the tower. Each drop trims the
 * moving block to the part that overlaps the block below; the misaligned
 * overhang is lost. Drop with zero overlap and the run ends. Score is the
 * tower height (number of successfully stacked blocks).
 *
 * Implemented as a self-contained, code-split `GameModule` chunk:
 *   - default-exports the module so the engine's dynamic import can mount it,
 *   - calls `ctx.onReady()` once mounted,
 *   - reports the running height via `ctx.onScore(current)`,
 *   - ends the session with `ctx.onGameOver({ score })`.
 *
 * Randomness (initial slide direction) is drawn from the engine-provided
 * seeded `ctx.rng` so runs are reproducible/replayable. Rendering uses a 2D
 * canvas and is fully guarded so the logic runs headlessly (no canvas context).
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';

import {
  ACCENTS,
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillRoundedRect,
  mixHex,
  withAlpha,
} from '../_shared/theme';

const WIDTH = 320;
const HEIGHT = 480;
const BLOCK_HEIGHT = 24;
const BASE_WIDTH = 160;
const MAX_SCORE = 5000;

interface Block {
  x: number;
  w: number;
}

class StackTowerInstance implements GameInstance {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private frame: number | null = null;
  private running = false;
  private over = false;

  /** Placed blocks, bottom (base) first. */
  private stack: Block[] = [];
  /** Horizontal left edge of the moving block. */
  private movingX = 0;
  private movingW = BASE_WIDTH;
  private dir = 1;
  private speed = 2.2;
  private score = 0;

  /** Decorative particle bursts (visual only). */
  private readonly particles = new Particles();
  private lastFrameTime = 0;

  constructor(private readonly ctx: GameContext) {
    this.canvas = ctx.container.ownerDocument.createElement('canvas');
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    ctx.container.replaceChildren(this.canvas);
    this.g = this.canvas.getContext('2d');

    // The base block, centered.
    this.stack.push({ x: (WIDTH - BASE_WIDTH) / 2, w: BASE_WIDTH });
    this.spawn();

    this.onInput = this.onInput.bind(this);
    this.tick = this.tick.bind(this);
    this.canvas.addEventListener('pointerdown', this.onInput);
    ctx.container.addEventListener('pointerdown', this.onInput);

    ctx.onReady();
    this.running = true;
    this.draw();
    this.schedule();
  }

  private get top(): Block {
    return this.stack[this.stack.length - 1];
  }

  private spawn(): void {
    this.movingW = this.top.w;
    // New block always enters from the left edge; it then slides across.
    this.movingX = 0;
    // Seeded RNG only affects initial direction so runs stay reproducible.
    this.dir = this.ctx.rng() < 0.5 && this.stack.length > 1 ? -1 : 1;
    this.speed = Math.min(8, 2.2 + this.score * 0.18);
  }

  private onInput(event: Event): void {
    event.preventDefault();
    this.drop();
  }

  private drop(): void {
    if (!this.running || this.over) {
      return;
    }
    const below = this.top;
    const left = Math.max(this.movingX, below.x);
    const right = Math.min(this.movingX + this.movingW, below.x + below.w);
    const overlap = right - left;

    if (overlap <= 0) {
      this.end();
      return;
    }

    this.stack.push({ x: left, w: overlap });
    this.score = Math.min(MAX_SCORE, this.score + 1);
    this.ctx.onScore(this.score);
    // Visual feedback: pop a burst at the placed block's centre.
    const placedY = HEIGHT - this.stack.length * BLOCK_HEIGHT + BLOCK_HEIGHT / 2;
    const accent = ACCENTS[this.stack.length % ACCENTS.length];
    this.particles.burst(left + overlap / 2, placedY, accent, 16, 0.4);
    this.spawn();
    this.draw();
  }

  private tick(): void {
    if (!this.running) {
      return;
    }
    // Advance decorative particles using a frame delta (visual only).
    const now = Date.now();
    const dt = this.lastFrameTime ? Math.min(48, now - this.lastFrameTime) : 16;
    this.lastFrameTime = now;
    this.particles.update(dt);

    const maxX = WIDTH - this.movingW;
    this.movingX += this.speed * this.dir;
    if (this.movingX <= 0) {
      this.movingX = 0;
      this.dir = 1;
    } else if (this.movingX >= maxX) {
      this.movingX = maxX;
      this.dir = -1;
    }
    this.draw();
    this.schedule();
  }

  private schedule(): void {
    this.frame = scheduleFrame(this.canvas.ownerDocument, this.tick);
  }

  private draw(): void {
    const g = this.g;
    if (!g) {
      return;
    }
    const accent = ACCENTS[this.stack.length % ACCENTS.length];
    drawBackdrop(g, WIDTH, HEIGHT, accent);
    drawGrid(g, WIDTH, HEIGHT, 32);

    // Stacked blocks rise from the bottom as glowing neon bars.
    for (let i = 0; i < this.stack.length; i += 1) {
      const block = this.stack[i];
      const y = HEIGHT - (i + 1) * BLOCK_HEIGHT;
      const color =
        i === 0
          ? mixHex(PALETTE.blue, PALETTE.indigo, 0.5)
          : ACCENTS[i % ACCENTS.length];
      fillRoundedRect(g, block.x, y, block.w, BLOCK_HEIGHT - 2, 6, color, withAlpha(color, 0.9));
    }

    if (!this.over) {
      const movingY = HEIGHT - (this.stack.length + 1) * BLOCK_HEIGHT;
      const moveColor = PALETTE.white;
      fillRoundedRect(g, this.movingX, movingY, this.movingW, BLOCK_HEIGHT - 2, 6, moveColor, PALETTE.cyan);
    }

    // Particles render above the scene.
    this.particles.render(g);

    // HUD: score readout.
    drawText(g, String(this.score), WIDTH / 2, 44, {
      size: 40,
      color: PALETTE.white,
      glow: accent,
    });
    drawText(g, 'HEIGHT', WIDTH / 2, 74, {
      size: 12,
      color: PALETTE.ink,
      weight: 700,
    });

    if (this.over) {
      g.save();
      g.fillStyle = withAlpha('#000000', 0.45);
      g.fillRect(0, 0, WIDTH, HEIGHT);
      g.restore();
      drawText(g, 'GAME OVER', WIDTH / 2, HEIGHT / 2 - 14, {
        size: 32,
        color: PALETTE.white,
        glow: PALETTE.red,
      });
      drawText(g, `Height ${this.score}`, WIDTH / 2, HEIGHT / 2 + 20, {
        size: 18,
        color: PALETTE.ink,
        weight: 700,
      });
    }
  }

  private end(): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.running = false;
    this.cancel();
    this.draw();
    this.ctx.onGameOver({ score: this.score, meta: { height: this.score } });
  }

  private cancel(): void {
    if (this.frame !== null) {
      cancelFrame(this.canvas.ownerDocument, this.frame);
      this.frame = null;
    }
  }

  pause(): void {
    this.running = false;
    this.cancel();
  }

  resume(): void {
    if (this.over || this.running) {
      return;
    }
    this.running = true;
    this.schedule();
  }

  destroy(): void {
    this.running = false;
    this.cancel();
    this.canvas.removeEventListener('pointerdown', this.onInput);
    this.ctx.container.removeEventListener('pointerdown', this.onInput);
    this.ctx.container.replaceChildren();
  }
}

/** RAF when present, otherwise a ~60fps timeout fallback (headless/tests). */
function scheduleFrame(doc: Document, cb: () => void): number {
  const view = doc.defaultView;
  if (view && typeof view.requestAnimationFrame === 'function') {
    return view.requestAnimationFrame(() => cb());
  }
  return setTimeout(cb, 16) as unknown as number;
}

function cancelFrame(doc: Document, handle: number): void {
  const view = doc.defaultView;
  if (view && typeof view.cancelAnimationFrame === 'function') {
    view.cancelAnimationFrame(handle);
    return;
  }
  clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
}

const stackTower: GameModule = {
  meta: {
    id: 'stack-tower',
    name: 'Stack Tower',
    category: 'precision',
    scoreRange: { min: 0, max: MAX_SCORE },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new StackTowerInstance(ctx);
  },
};

export default stackTower;
