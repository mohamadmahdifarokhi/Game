/**
 * Hungry Blob (gameId: hungry-blob, category: arcade).
 *
 * A character-driven agar-style game: steer a cute blob avatar toward the
 * pointer, swallow smaller food pellets and rival blobs to grow, and avoid
 * larger rivals that will eat you. Score = mass gained. Pellet/rival spawns
 * derive from the seeded `ctx.rng`. The blob has expressive eyes that track the
 * pointer and a wobble that scales with size, giving it a lively avatar feel.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  ACCENTS,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const WORLD = 900;

interface Blob {
  x: number;
  y: number;
  r: number;
  color: string;
  vx: number;
  vy: number;
}
interface Pellet {
  x: number;
  y: number;
  color: string;
}

const meta = {
  id: 'hungry-blob',
  name: 'Hungry Blob',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const hungryBlob: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    const player: Blob = { x: WORLD / 2, y: WORLD / 2, r: 18, color: PALETTE.cyan, vx: 0, vy: 0 };
    let target = { x: WORLD / 2, y: WORLD / 2 };
    let score = 0;
    let alive = true;
    let elapsed = 0;
    const pellets: Pellet[] = [];
    const rivals: Blob[] = [];
    let loop: LoopController;

    const spawnPellet = (): void => {
      pellets.push({
        x: ctx.rng() * WORLD,
        y: ctx.rng() * WORLD,
        color: ACCENTS[Math.floor(ctx.rng() * ACCENTS.length)],
      });
    };
    const spawnRival = (): void => {
      const r = 10 + ctx.rng() * 28;
      rivals.push({
        x: ctx.rng() * WORLD,
        y: ctx.rng() * WORLD,
        r,
        color: ACCENTS[Math.floor(ctx.rng() * ACCENTS.length)],
        vx: (ctx.rng() - 0.5) * 0.05,
        vy: (ctx.rng() - 0.5) * 0.05,
      });
    };
    for (let i = 0; i < 60; i += 1) spawnPellet();
    for (let i = 0; i < 10; i += 1) spawnRival();

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const grow = (area: number): void => {
      const newArea = Math.PI * player.r * player.r + area;
      player.r = Math.sqrt(newArea / Math.PI);
      score = Math.floor(Math.PI * player.r * player.r - Math.PI * 18 * 18);
      ctx.onScore(Math.max(0, score));
    };

    const step = (dt: number): void => {
      if (!alive) return;
      elapsed += dt;
      particles.update(dt);

      // Move toward target; speed decreases as the blob grows.
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const sp = 0.0022 * (30 / (player.r + 30)) * dt * 60;
      player.x = clamp(player.x + dx * sp * 0.02, 0, WORLD);
      player.y = clamp(player.y + dy * sp * 0.02, 0, WORLD);

      if (elapsed % 600 < dt && pellets.length < 80) spawnPellet();
      if (rivals.length < 14 && elapsed % 2500 < dt) spawnRival();

      // Eat pellets.
      for (let i = pellets.length - 1; i >= 0; i -= 1) {
        const p = pellets[i];
        const ddx = p.x - player.x;
        const ddy = p.y - player.y;
        if (ddx * ddx + ddy * ddy < player.r * player.r) {
          pellets.splice(i, 1);
          grow(60);
        }
      }

      // Rivals.
      for (let i = rivals.length - 1; i >= 0; i -= 1) {
        const rb = rivals[i];
        rb.x = clamp(rb.x + rb.vx * dt, 0, WORLD);
        rb.y = clamp(rb.y + rb.vy * dt, 0, WORLD);
        const ddx = rb.x - player.x;
        const ddy = rb.y - player.y;
        const distSq = ddx * ddx + ddy * ddy;
        if (distSq < (player.r + rb.r) * (player.r + rb.r)) {
          if (player.r > rb.r * 1.1) {
            // Swallow it.
            particles.burst(WIDTH / 2, HEIGHT / 2, rb.color, 14, 0.4);
            rivals.splice(i, 1);
            grow(Math.PI * rb.r * rb.r * 0.8);
          } else if (rb.r > player.r * 1.1) {
            particles.burst(WIDTH / 2, HEIGHT / 2, PALETTE.red, 30, 0.6);
            endGame();
            return;
          }
        }
      }
    };

    const drawBlob = (b: Blob, sx: number, sy: number, isPlayer: boolean): void => {
      if (!g) return;
      const wobble = 1 + Math.sin(elapsed * 0.01 + b.x) * 0.03;
      fillGlowCircle(g, sx, sy, b.r * wobble, b.color, isPlayer ? 24 : 10);
      if (isPlayer) {
        // Eyes track the target.
        const dx = target.x - player.x;
        const dy = target.y - player.y;
        const len = Math.hypot(dx, dy) || 1;
        const ex = (dx / len) * b.r * 0.25;
        const ey = (dy / len) * b.r * 0.25;
        const eyeR = Math.max(3, b.r * 0.22);
        g.save();
        g.fillStyle = PALETTE.white;
        g.beginPath();
        g.arc(sx - b.r * 0.32, sy - b.r * 0.1, eyeR, 0, Math.PI * 2);
        g.arc(sx + b.r * 0.32, sy - b.r * 0.1, eyeR, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = PALETTE.bgTop;
        g.beginPath();
        g.arc(sx - b.r * 0.32 + ex, sy - b.r * 0.1 + ey, eyeR * 0.5, 0, Math.PI * 2);
        g.arc(sx + b.r * 0.32 + ex, sy - b.r * 0.1 + ey, eyeR * 0.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.green);
      // Camera centered on the player.
      const camX = player.x - WIDTH / 2;
      const camY = player.y - HEIGHT / 2;

      // Grid.
      g.save();
      g.strokeStyle = withAlpha(PALETTE.white, 0.06);
      g.lineWidth = 1;
      for (let x = -camX % 60; x < WIDTH; x += 60) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, HEIGHT);
        g.stroke();
      }
      for (let y = -camY % 60; y < HEIGHT; y += 60) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(WIDTH, y);
        g.stroke();
      }
      g.restore();

      for (const p of pellets) {
        const sx = p.x - camX;
        const sy = p.y - camY;
        if (sx > -10 && sx < WIDTH + 10 && sy > -10 && sy < HEIGHT + 10) {
          fillGlowCircle(g, sx, sy, 5, p.color, 8);
        }
      }
      for (const rb of rivals) {
        drawBlob(rb, rb.x - camX, rb.y - camY, false);
      }
      drawBlob(player, WIDTH / 2, HEIGHT / 2, true);
      particles.render(g);

      drawText(g, String(Math.max(0, score)), WIDTH / 2, 40, {
        size: 32,
        color: PALETTE.white,
        glow: PALETTE.green,
      });
    };

    const onMove = (e: Event): void => {
      const ev = e as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? HEIGHT / rect.height : 1;
      const lx = (ev.clientX - rect.left) * scaleX;
      const ly = (ev.clientY - rect.top) * scaleY;
      target = { x: player.x + (lx - WIDTH / 2), y: player.y + (ly - HEIGHT / 2) };
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('pointerdown', onMove);

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy: () => {
        loop.stop();
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('pointerdown', onMove);
        canvas.remove();
      },
    };
  },
};

export default hungryBlob;
