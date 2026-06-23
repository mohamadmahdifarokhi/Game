/**
 * Don't Tap White (precision) — game id `tile-tap`.
 *
 * A 4-column grid scrolls upward. Each row has exactly one black tile; the rest
 * are white. Tap the black tile in the lowest un-tapped row to advance and
 * score; tap a white tile (or let a black row scroll off the bottom) and the
 * run ends. The scroll speed increases as the score grows. Score is the number
 * of black tiles tapped.
 *
 * Self-contained, code-split `GameModule` chunk:
 *   - default-exports the module for the engine's dynamic import,
 *   - calls `ctx.onReady()` on mount,
 *   - reports tiles tapped via `ctx.onScore(current)`,
 *   - ends with `ctx.onGameOver({ score })`.
 *
 * The black-tile column for each row is drawn from the engine-provided seeded
 * `ctx.rng`, so a given session seed yields the same tile layout. Rendering
 * uses a 2D canvas and degrades gracefully without a context.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';

import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawText,
  fillRoundedRect,
  mixHex,
  withAlpha,
} from '../_shared/theme';

const COLS = 4;
const WIDTH = 320;
const HEIGHT = 480;
const ROW_HEIGHT = 120;
const MAX_SCORE = 10000;

interface Row {
  /** Column index (0..COLS-1) holding the black tile. */
  black: number;
  tapped: boolean;
}

class TileTapInstance implements GameInstance {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private frame: number | null = null;
  private running = false;
  private over = false;

  /** Rows from bottom (index 0) upward. */
  private rows: Row[] = [];
  /** Vertical scroll offset of the bottom row, in px. */
  private offset = 0;
  private speed = 1.4;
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

    // Fill the visible area plus one spare row above.
    const visibleRows = Math.ceil(HEIGHT / ROW_HEIGHT) + 1;
    for (let i = 0; i < visibleRows; i += 1) {
      this.rows.push(this.makeRow());
    }

    this.onInput = this.onInput.bind(this);
    this.tick = this.tick.bind(this);
    this.canvas.addEventListener('pointerdown', this.onInput);

    ctx.onReady();
    this.running = true;
    this.draw();
    this.schedule();
  }

  private makeRow(): Row {
    return { black: Math.floor(this.ctx.rng() * COLS) % COLS, tapped: false };
  }

  /** Y of the top edge of row `i` (0 = bottom row). */
  private rowTop(i: number): number {
    return HEIGHT - (i + 1) * ROW_HEIGHT + this.offset;
  }

  private onInput(event: PointerEvent): void {
    event.preventDefault();
    if (!this.running || this.over) {
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
    const scaleY = rect.height > 0 ? HEIGHT / rect.height : 1;
    const px = (event.clientX - rect.left) * scaleX;
    const py = (event.clientY - rect.top) * scaleY;
    this.handleTap(px, py);
  }

  /** Exposed logic seam: resolve a tap at canvas coords. */
  private handleTap(px: number, py: number): void {
    const col = Math.floor(px / (WIDTH / COLS));
    if (col < 0 || col >= COLS) {
      return;
    }
    // The active row is the lowest row not yet tapped.
    const activeIndex = this.rows.findIndex((r) => !r.tapped);
    if (activeIndex === -1) {
      return;
    }
    const top = this.rowTop(activeIndex);
    const within = py >= top && py < top + ROW_HEIGHT;
    if (!within) {
      // Tapping a non-active row (ahead of order) is a miss.
      this.end();
      return;
    }
    const row = this.rows[activeIndex];
    if (col === row.black) {
      row.tapped = true;
      this.score = Math.min(MAX_SCORE, this.score + 1);
      this.ctx.onScore(this.score);
      this.speed = Math.min(7, 1.4 + this.score * 0.07);
      // Visual feedback: burst at the tapped tile's centre.
      const colW = WIDTH / COLS;
      this.particles.burst(col * colW + colW / 2, top + ROW_HEIGHT / 2, PALETTE.cyan, 16, 0.4);
      this.draw();
    } else {
      this.end();
    }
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

    this.offset += this.speed;
    // When the bottom row has fully scrolled off, recycle it.
    if (this.offset >= ROW_HEIGHT) {
      this.offset -= ROW_HEIGHT;
      const bottom = this.rows.shift();
      if (bottom && !bottom.tapped) {
        // A black row scrolled away without being tapped: miss.
        this.rows.unshift(bottom);
        this.end();
        return;
      }
      this.rows.push(this.makeRow());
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
    drawBackdrop(g, WIDTH, HEIGHT, PALETTE.blue);

    const colW = WIDTH / COLS;
    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      const top = this.rowTop(i);
      for (let c = 0; c < COLS; c += 1) {
        const isBlack = c === row.black;
        const x = c * colW + 2;
        const y = top + 2;
        const w = colW - 4;
        const hgt = ROW_HEIGHT - 4;
        if (isBlack) {
          if (row.tapped) {
            // Cleared target tile glows green.
            fillRoundedRect(g, x, y, w, hgt, 10, PALETTE.green, PALETTE.green);
          } else {
            // Active target: deep neon-edged dark tile.
            fillRoundedRect(g, x, y, w, hgt, 10, mixHex(PALETTE.bgTop, PALETTE.indigo, 0.25), PALETTE.indigo);
          }
        } else {
          // Light "white" tiles, subtly tinted.
          fillRoundedRect(g, x, y, w, hgt, 10, withAlpha(PALETTE.white, 0.92));
        }
      }
    }

    // Particles render above the grid.
    this.particles.render(g);

    // HUD: score readout.
    drawText(g, String(this.score), WIDTH / 2, 36, {
      size: 34,
      color: PALETTE.white,
      glow: PALETTE.cyan,
    });

    if (this.over) {
      g.save();
      g.fillStyle = withAlpha('#000000', 0.5);
      g.fillRect(0, 0, WIDTH, HEIGHT);
      g.restore();
      drawText(g, 'GAME OVER', WIDTH / 2, HEIGHT / 2 - 14, {
        size: 32,
        color: PALETTE.white,
        glow: PALETTE.red,
      });
      drawText(g, `Tiles ${this.score}`, WIDTH / 2, HEIGHT / 2 + 20, {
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
    this.ctx.onGameOver({ score: this.score, meta: { tilesTapped: this.score } });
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
    this.ctx.container.replaceChildren();
  }
}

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

const tileTap: GameModule = {
  meta: {
    id: 'tile-tap',
    name: "Don't Tap White",
    category: 'precision',
    scoreRange: { min: 0, max: MAX_SCORE },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new TileTapInstance(ctx);
  },
};

export default tileTap;
