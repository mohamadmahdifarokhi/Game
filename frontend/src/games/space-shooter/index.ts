/**
 * Space Shooter (gameId: space-shooter, category: arcade).
 *
 * Drag to steer your ship; it auto-fires upward. Destroy descending invaders
 * for points. If any invader reaches your row, the run ends. Spawn columns and
 * timing derive from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const SHIP_Y = HEIGHT - 70;
const SHIP_W = 40;
const ENEMY_R = 16;
const BULLET_SPEED = 0.7;
const FIRE_MS = 260;

interface Enemy {
  x: number;
  y: number;
  speed: number;
  alive: boolean;
}
interface Bullet {
  x: number;
  y: number;
}

const meta = {
  id: 'space-shooter',
  name: 'Space Shooter',
  category: 'arcade',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
} as const;

const spaceShooter: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let shipX = WIDTH / 2;
    let score = 0;
    let alive = true;
    let elapsed = 0;
    let lastFire = 0;
    let lastSpawn = 0;
    const enemies: Enemy[] = [];
    const bullets: Bullet[] = [];
    let loop: LoopController;

    const difficulty = (): number => clamp(elapsed / 45000, 0, 1);

    const spawn = (): void => {
      const x = ENEMY_R + ctx.rng() * (WIDTH - ENEMY_R * 2);
      enemies.push({ x, y: -ENEMY_R, speed: 0.05 + 0.09 * difficulty() + ctx.rng() * 0.03, alive: true });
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
      particles.update(dt);

      if (elapsed - lastFire >= FIRE_MS) {
        bullets.push({ x: shipX, y: SHIP_Y - 18 });
        lastFire = elapsed;
      }
      const spawnGap = 1100 - 650 * difficulty();
      if (elapsed - lastSpawn >= spawnGap) spawn();

      for (let i = bullets.length - 1; i >= 0; i -= 1) {
        bullets[i].y -= BULLET_SPEED * dt;
        if (bullets[i].y < -10) bullets.splice(i, 1);
      }

      for (const e of enemies) {
        if (!e.alive) continue;
        e.y += e.speed * dt;
        if (e.y >= SHIP_Y - ENEMY_R) {
          particles.burst(shipX, SHIP_Y, PALETTE.red, 28, 0.5);
          endGame();
          return;
        }
        for (let bi = bullets.length - 1; bi >= 0; bi -= 1) {
          const b = bullets[bi];
          const dx = b.x - e.x;
          const dy = b.y - e.y;
          if (dx * dx + dy * dy <= ENEMY_R * ENEMY_R) {
            e.alive = false;
            bullets.splice(bi, 1);
            score += 1;
            ctx.onScore(score);
            particles.burst(e.x, e.y, PALETTE.violet, 16, 0.4);
            break;
          }
        }
      }
      for (let i = enemies.length - 1; i >= 0; i -= 1) {
        if (!enemies[i].alive || enemies[i].y > HEIGHT + ENEMY_R) enemies.splice(i, 1);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.indigo);
      g.save();
      for (let i = 0; i < 30; i += 1) {
        const y = (i * 137 + elapsed * 0.05) % HEIGHT;
        g.globalAlpha = 0.2 + ((i % 5) / 5) * 0.4;
        g.fillStyle = PALETTE.white;
        g.fillRect((i * 53) % WIDTH, y, 2, 2);
      }
      g.restore();

      for (const e of enemies) {
        if (e.alive) fillGlowCircle(g, e.x, e.y, ENEMY_R, PALETTE.violet, 16);
      }
      for (const b of bullets) {
        fillGlowCircle(g, b.x, b.y, 4, PALETTE.cyan, 12);
      }
      // Ship.
      fillRoundedRect(g, shipX - SHIP_W / 2, SHIP_Y - 8, SHIP_W, 18, 6, PALETTE.cyan, PALETTE.cyan);
      fillGlowCircle(g, shipX, SHIP_Y - 12, 6, PALETTE.white, 10);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 40, { size: 34, color: PALETTE.white, glow: PALETTE.cyan });
    };

    const onMove = (e: Event): void => {
      const ev = e as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      shipX = clamp((ev.clientX - rect.left) * scaleX, SHIP_W / 2, WIDTH - SHIP_W / 2);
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

export default spaceShooter;
