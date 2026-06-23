/**
 * Precision Ring (precision) — game id `precision-ring`.
 *
 * A marker rotates around a ring. A gate sits at a fixed arc; tap when the
 * marker is inside the gate to clear the ring. Each cleared ring shrinks the
 * gate and speeds up rotation. Tap outside the gate and the run ends. Score is
 * the number of rings cleared.
 *
 * Self-contained, code-split `GameModule` chunk:
 *   - default-exports the module for the engine's dynamic import,
 *   - calls `ctx.onReady()` on mount,
 *   - reports cleared-ring count via `ctx.onScore(current)`,
 *   - ends with `ctx.onGameOver({ score })`.
 *
 * The gate angle for each ring is drawn from the engine-provided seeded
 * `ctx.rng`, so a given session seed always produces the same gate sequence.
 * Rendering uses a 2D canvas and degrades gracefully when no context exists.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';

import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
  withAlpha,
} from '../_shared/theme';

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 120;
const TWO_PI = Math.PI * 2;
const MAX_SCORE = 5000;
const START_GATE = 0.9; // radians of gate half-width-ish span
const MIN_GATE = 0.22;

class PrecisionRingInstance implements GameInstance {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private frame: number | null = null;
  private running = false;
  private over = false;

  private angle = 0;
  private speed = 0.045;
  private gateCenter = 0;
  private gateSpan = START_GATE;
  private score = 0;

  /** Decorative particle bursts (visual only). */
  private readonly particles = new Particles();
  private lastFrameTime = 0;

  constructor(private readonly ctx: GameContext) {
    this.canvas = ctx.container.ownerDocument.createElement('canvas');
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    ctx.container.replaceChildren(this.canvas);
    this.g = this.canvas.getContext('2d');

    this.placeGate();

    this.onInput = this.onInput.bind(this);
    this.tick = this.tick.bind(this);
    this.canvas.addEventListener('pointerdown', this.onInput);
    ctx.container.addEventListener('pointerdown', this.onInput);

    ctx.onReady();
    this.running = true;
    this.draw();
    this.schedule();
  }

  private placeGate(): void {
    this.gateCenter = this.ctx.rng() * TWO_PI;
    this.gateSpan = Math.max(MIN_GATE, START_GATE - this.score * 0.05);
    // Start the marker away from the gate so a clear requires timing.
    this.angle = (this.gateCenter + Math.PI) % TWO_PI;
    this.speed = Math.min(0.22, 0.045 + this.score * 0.006);
  }

  private onInput(event: Event): void {
    event.preventDefault();
    this.attempt();
  }

  /** Smallest absolute angular distance between two angles. */
  private static angularDistance(a: number, b: number): number {
    let d = Math.abs(((a - b) % TWO_PI + TWO_PI) % TWO_PI);
    if (d > Math.PI) {
      d = TWO_PI - d;
    }
    return d;
  }

  private attempt(): void {
    if (!this.running || this.over) {
      return;
    }
    const inside = PrecisionRingInstance.angularDistance(this.angle, this.gateCenter) <= this.gateSpan / 2;
    if (inside) {
      this.score = Math.min(MAX_SCORE, this.score + 1);
      this.ctx.onScore(this.score);
      // Visual feedback: burst at the marker's position on the ring.
      const mx = CENTER + Math.cos(this.angle) * RADIUS;
      const my = CENTER + Math.sin(this.angle) * RADIUS;
      this.particles.burst(mx, my, PALETTE.green, 18, 0.45);
      this.placeGate();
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

    this.angle = (this.angle + this.speed) % TWO_PI;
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
    drawBackdrop(g, SIZE, SIZE, PALETTE.violet);
    drawGrid(g, SIZE, SIZE, 32);

    // Ring track.
    g.save();
    g.strokeStyle = withAlpha(PALETTE.ink, 0.5);
    g.lineWidth = 10;
    g.beginPath();
    g.arc(CENTER, CENTER, RADIUS, 0, TWO_PI);
    g.stroke();
    g.restore();

    // Gate arc with neon glow.
    g.save();
    g.shadowColor = PALETTE.green;
    g.shadowBlur = 20;
    g.strokeStyle = PALETTE.green;
    g.lineWidth = 14;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(CENTER, CENTER, RADIUS, this.gateCenter - this.gateSpan / 2, this.gateCenter + this.gateSpan / 2);
    g.stroke();
    g.restore();

    // Particles render below the marker.
    this.particles.render(g);

    // Rotating marker as a glowing orb.
    const mx = CENTER + Math.cos(this.angle) * RADIUS;
    const my = CENTER + Math.sin(this.angle) * RADIUS;
    fillGlowCircle(g, mx, my, 10, this.over ? PALETTE.red : PALETTE.cyan, 26);

    // HUD: score readout in the centre.
    drawText(g, String(this.score), CENTER, CENTER - 6, {
      size: 48,
      color: PALETTE.white,
      glow: PALETTE.violet,
    });
    drawText(g, 'RINGS', CENTER, CENTER + 26, {
      size: 12,
      color: PALETTE.ink,
      weight: 700,
    });

    if (this.over) {
      g.save();
      g.fillStyle = withAlpha('#000000', 0.45);
      g.fillRect(0, 0, SIZE, SIZE);
      g.restore();
      drawText(g, 'GAME OVER', CENTER, CENTER - 14, {
        size: 30,
        color: PALETTE.white,
        glow: PALETTE.red,
      });
      drawText(g, `Cleared ${this.score}`, CENTER, CENTER + 20, {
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
    this.ctx.onGameOver({ score: this.score, meta: { ringsCleared: this.score } });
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

const precisionRing: GameModule = {
  meta: {
    id: 'precision-ring',
    name: 'Precision Ring',
    category: 'precision',
    scoreRange: { min: 0, max: MAX_SCORE },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new PrecisionRingInstance(ctx);
  },
};

export default precisionRing;
