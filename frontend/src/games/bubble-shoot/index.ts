/**
 * Bubble Shooter (gameId: bubble-shoot, category: arcade).
 *
 * Core loop: aim the launcher at the bottom and fire a colored bubble into a
 * grid above. When a fired bubble connects a group of 3+ same-colored bubbles,
 * the whole group pops and clears. The run ends when the grid is emptied or the
 * stack grows down to the launcher. Score is the number of bubbles cleared
 * (design "The 20 Launch Games" #20).
 *
 * Self-contained `GameModule` (Req 5.1, 5.5) shipped as its own code-split
 * chunk (default export). The initial grid colors and the queued shot colors
 * come from the seeded `ctx.rng` for fair replays; it calls `ctx.onReady()` on
 * mount, `ctx.onScore` per pop, and `ctx.onGameOver({ score })` at the end.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillGlowCircle,
  withAlpha,
} from '../_shared/theme';

const COLS = 8;
const ROWS = 10;
const R = 18; // bubble radius
const CELL = R * 2;
const WIDTH = COLS * CELL;
const HEIGHT = ROWS * CELL + 80;
const LAUNCH_X = WIDTH / 2;
const LAUNCH_Y = HEIGHT - 30;
const SHOT_SPEED = 0.6; // px per ms
const COLORS = ['#ef5350', '#42a5f5', '#66bb6a', '#ffca28'];
// Neon render palette mapped 1:1 to COLORS indices (same length — RNG unchanged).
const NEON_COLORS = [PALETTE.rose, PALETTE.cyan, PALETTE.green, PALETTE.amber];
const INITIAL_ROWS = 4;

interface Bubble {
  row: number;
  col: number;
  color: number;
}

interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
}

const meta = {
  id: 'bubble-shoot',
  name: 'Bubble Shooter',
  category: 'arcade',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
} as const;

const key = (row: number, col: number): string => `${row},${col}`;

const bubbleShoot: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);

    const grid = new Map<string, Bubble>();
    for (let row = 0; row < INITIAL_ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        grid.set(key(row, col), { row, col, color: Math.floor(ctx.rng() * COLORS.length) });
      }
    }

    const cellCenter = (row: number, col: number): { x: number; y: number } => ({
      x: col * CELL + R,
      y: row * CELL + R,
    });

    const nextColor = (): number => Math.floor(ctx.rng() * COLORS.length);
    let currentColor = nextColor();
    let aimAngle = -Math.PI / 2; // straight up
    let shot: Shot | null = null;
    let score = 0;
    let alive = true;

    const particles = new Particles();
    const ACCENT = PALETTE.indigo;

    const aimAt = (clientX: number, clientY: number): void => {
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width > 0 ? WIDTH / rect.width : 1;
      const lx = (clientX - rect.left) * scale;
      const ly = (clientY - rect.top) * scale;
      const angle = Math.atan2(ly - LAUNCH_Y, lx - LAUNCH_X);
      // Constrain to an upward cone.
      aimAngle = clamp(angle, -Math.PI + 0.2, -0.2);
    };

    const onPointerMove = (e: PointerEvent): void => {
      aimAt(e.clientX, e.clientY);
    };
    const onPointerDown = (e: PointerEvent): void => {
      aimAt(e.clientX, e.clientY);
      if (!shot && alive) {
        shot = {
          x: LAUNCH_X,
          y: LAUNCH_Y,
          vx: Math.cos(aimAngle) * SHOT_SPEED,
          vy: Math.sin(aimAngle) * SHOT_SPEED,
          color: currentColor,
        };
      }
    };
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);

    let loop: LoopController;

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const neighbors = (row: number, col: number): Array<[number, number]> => [
      [row - 1, col],
      [row + 1, col],
      [row, col - 1],
      [row, col + 1],
    ];

    const settleShot = (s: Shot): void => {
      // Snap to the nearest free grid cell.
      let row = clamp(Math.round((s.y - R) / CELL), 0, ROWS - 1);
      let col = clamp(Math.round((s.x - R) / CELL), 0, COLS - 1);
      while (grid.has(key(row, col)) && row < ROWS - 1) {
        row += 1;
      }
      const placed: Bubble = { row, col, color: s.color };
      grid.set(key(row, col), placed);

      // Flood fill same-colored connected group.
      const group: Bubble[] = [];
      const seen = new Set<string>([key(row, col)]);
      const stack: Bubble[] = [placed];
      while (stack.length > 0) {
        const cur = stack.pop() as Bubble;
        group.push(cur);
        for (const [nr, nc] of neighbors(cur.row, cur.col)) {
          const nk = key(nr, nc);
          const nb = grid.get(nk);
          if (nb && !seen.has(nk) && nb.color === placed.color) {
            seen.add(nk);
            stack.push(nb);
          }
        }
      }

      if (group.length >= 3) {
        for (const b of group) {
          grid.delete(key(b.row, b.col));
          const c = cellCenter(b.row, b.col);
          particles.burst(c.x, c.y, NEON_COLORS[b.color] ?? PALETTE.white, 14);
        }
        score += group.length;
        ctx.onScore(score);
      }

      // Win when grid cleared.
      if (grid.size === 0) {
        endGame();
        return;
      }
      // Lose when a bubble reaches the bottom row.
      for (const b of grid.values()) {
        if (b.row >= ROWS - 1) {
          endGame();
          return;
        }
      }

      currentColor = nextColor();
    };

    const step = (dt: number): void => {
      if (!alive) return;
      particles.update(dt);
      if (!shot) return;
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;

      // Bounce off side walls.
      if (shot.x - R <= 0) {
        shot.x = R;
        shot.vx = Math.abs(shot.vx);
      } else if (shot.x + R >= WIDTH) {
        shot.x = WIDTH - R;
        shot.vx = -Math.abs(shot.vx);
      }

      let settle = false;
      if (shot.y - R <= 0) {
        shot.y = R;
        settle = true;
      } else {
        // Collide with an existing bubble.
        for (const b of grid.values()) {
          const center = cellCenter(b.row, b.col);
          const dx = shot.x - center.x;
          const dy = shot.y - center.y;
          if (dx * dx + dy * dy <= (CELL - 2) * (CELL - 2)) {
            settle = true;
            break;
          }
        }
      }

      if (settle) {
        const landed = shot;
        shot = null;
        settleShot(landed);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, ACCENT);
      drawGrid(g, WIDTH, HEIGHT, CELL);

      // Grid bubbles as neon orbs.
      for (const b of grid.values()) {
        const center = cellCenter(b.row, b.col);
        fillGlowCircle(g, center.x, center.y, R - 1, NEON_COLORS[b.color] ?? PALETTE.white, 14);
      }

      particles.render(g);

      // Launcher base + aim guide.
      g.save();
      g.strokeStyle = withAlpha(PALETTE.white, 0.25);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(LAUNCH_X, LAUNCH_Y);
      g.lineTo(LAUNCH_X + Math.cos(aimAngle) * 44, LAUNCH_Y + Math.sin(aimAngle) * 44);
      g.stroke();
      g.restore();

      // Launcher current bubble.
      fillGlowCircle(g, LAUNCH_X, LAUNCH_Y, R - 1, NEON_COLORS[currentColor] ?? PALETTE.white);
      if (shot) {
        fillGlowCircle(g, shot.x, shot.y, R - 1, NEON_COLORS[shot.color] ?? PALETTE.white);
      }

      // HUD score.
      drawText(g, String(score), WIDTH / 2, 26, {
        size: 24,
        color: PALETTE.white,
        glow: ACCENT,
      });
    };

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause(): void {
        loop.pause();
      },
      resume(): void {
        loop.resume();
      },
      destroy(): void {
        loop.stop();
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.remove();
      },
    };
  },
};

export default bubbleShoot;
