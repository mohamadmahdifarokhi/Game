/**
 * Asteroid Belt (gameId: asteroid-belt, category: arcade).
 *
 * Pilot a ship through a descending field of asteroids. Drag to move freely;
 * survive as long as possible. Score is survival time in centiseconds.
 * Asteroid sizes, columns, and drift derive from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const SHIP_R = 12;

interface Rock {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  spin: number;
  angle: number;
}

const meta = {
  id: 'asteroid-belt',
  name: 'Asteroid Belt',
  category: 'arcade',
  scoreRange: { min: 0, max: 600000 },
  higherIsBetter: true,
} as const;

const asteroidBelt: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let shipX = WIDTH / 2;
    let shipY = HEIGHT - 90;
    let score = 0;
    let alive = true;
    let elapsed = 0;
    let lastSpawn = 0;
    const rocks: Rock[] = [];
    let loop: LoopController;

    const difficulty = (): number => clamp(elapsed / 45000, 0, 1);

    const spawn = (): void => {
      const r = 14 + ctx.rng() * 26;
      rocks.push({
        x: r + ctx.rng() * (WIDTH - r * 2),
        y: -r,
        r,
        vy: 0.12 + 0.16 * difficulty() + ctx.rng() * 0.05,
        vx: (ctx.rng() - 0.5) * 0.1,
        spin: (ctx.rng() - 0.5) * 0.01,
        angle: ctx.rng() * Math.PI,
      });
      lastSpawn = elapsed;
    };

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;
      elapsed += dt;
      score = Math.floor(elapsed / 10);
      particles.update(dt);

      const gap = 700 - 420 * difficulty();
      if (elapsed - lastSpawn >= gap) spawn();

      for (let i = rocks.length - 1; i >= 0; i -= 1) {
        const k = rocks[i];
        k.y += k.vy * dt;
        k.x += k.vx * dt;
        k.angle += k.spin * dt;
        const dx = k.x - shipX;
        const dy = k.y - shipY;
        if (dx * dx + dy * dy <= (k.r + SHIP_R) * (k.r + SHIP_R)) {
          particles.burst(shipX, shipY, PALETTE.red, 30, 0.55);
          endGame();
          return;
        }
        if (k.y - k.r > HEIGHT) rocks.splice(i, 1);
      }
    };

    const drawRock = (k: Rock): void => {
      if (!g) return;
      g.save();
      g.translate(k.x, k.y);
      g.rotate(k.angle);
      g.fillStyle = withAlpha(PALETTE.ink, 0.9);
      g.strokeStyle = withAlpha(PALETTE.white, 0.3);
      g.lineWidth = 1.5;
      g.beginPath();
      const sides = 7;
      for (let i = 0; i <= sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        const rr = k.r * (0.82 + ((i % 2) ? 0.18 : 0));
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.blue);
      g.save();
      for (let i = 0; i < 26; i += 1) {
        const y = (i * 151 + elapsed * 0.04) % HEIGHT;
        g.globalAlpha = 0.2 + ((i % 4) / 4) * 0.4;
        g.fillStyle = PALETTE.white;
        g.fillRect((i * 61) % WIDTH, y, 2, 2);
      }
      g.restore();

      for (const k of rocks) drawRock(k);
      fillGlowCircle(g, shipX, shipY, SHIP_R, PALETTE.cyan, 22);
      particles.render(g);
      drawText(g, (score / 100).toFixed(1) + 's', WIDTH / 2, 40, {
        size: 28,
        color: PALETTE.white,
        glow: PALETTE.cyan,
      });
    };

    const onMove = (e: Event): void => {
      if (!alive) return;
      const ev = e as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? HEIGHT / rect.height : 1;
      shipX = clamp((ev.clientX - rect.left) * scaleX, SHIP_R, WIDTH - SHIP_R);
      shipY = clamp((ev.clientY - rect.top) * scaleY, SHIP_R, HEIGHT - SHIP_R);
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

export default asteroidBelt;
