/**
 * Sky Jump (gameId: sky-jump, category: arcade).
 *
 * Core loop: a Doodle-style auto-bouncer. The character bounces upward off
 * platforms; tilt/steer left and right to land on the next platform. The world
 * scrolls down as you climb, and the run ends when you fall below the bottom of
 * the screen. Score is the maximum height climbed (design "The 20 Launch Games"
 * #15).
 *
 * Self-contained `GameModule` (Req 5.1, 5.5) shipped as its own code-split
 * chunk (default export). Platform x-positions come from the seeded `ctx.rng`
 * for fair replays; it calls `ctx.onReady()` on mount, `ctx.onScore` as new
 * height records are set, and `ctx.onGameOver({ score })` on falling.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createCanvas, startLoop, type LoopController } from '../arcade-runtime';
import {
  PALETTE,
  Particles,
  drawBackdrop,
  drawGrid,
  drawText,
  fillRoundedRect,
  mixHex,
} from '../_shared/theme';

const WIDTH = 360;
const HEIGHT = 640;
const PLAYER_W = 34;
const PLAYER_H = 34;
const GRAVITY = 0.0014; // px per ms^2
const JUMP_VELOCITY = -0.74; // px per ms (applied on platform bounce)
const MOVE_SPEED = 0.32; // px per ms horizontal
const PLATFORM_W = 64;
const PLATFORM_H = 12;
const PLATFORM_GAP = 90; // vertical spacing between platforms

interface Platform {
  x: number;
  y: number;
}

const meta = {
  id: 'sky-jump',
  name: 'Sky Jump',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const skyJump: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);

    const platforms: Platform[] = [];
    const randX = (): number => ctx.rng() * (WIDTH - PLATFORM_W);

    // Start with a platform under the player, then a column going up.
    let nextY = HEIGHT - 40;
    for (let i = 0; i < 9; i += 1) {
      platforms.push({ x: i === 0 ? (WIDTH - PLATFORM_W) / 2 : randX(), y: nextY });
      nextY -= PLATFORM_GAP;
    }

    let playerX = (WIDTH - PLAYER_W) / 2;
    let playerY = HEIGHT - 40 - PLAYER_H;
    let velocityY = JUMP_VELOCITY;
    let move = 0; // -1 left, 1 right, 0 none
    let climbed = 0; // total upward world scroll => height score
    let score = 0;
    let alive = true;

    const particles = new Particles();
    const ACCENT = PALETTE.violet;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft') move = -1;
      else if (e.key === 'ArrowRight') move = 1;
      else return;
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (
        (e.key === 'ArrowLeft' && move === -1) ||
        (e.key === 'ArrowRight' && move === 1)
      ) {
        move = 0;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onPointerDown = (e: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const mid = rect.left + rect.width / 2;
      move = e.clientX < mid ? -1 : 1;
    };
    const onPointerUp = (): void => {
      move = 0;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    let loop: LoopController;

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const step = (dt: number): void => {
      if (!alive) return;

      particles.update(dt);

      // Horizontal movement with wrap-around.
      playerX += move * MOVE_SPEED * dt;
      if (playerX < -PLAYER_W) playerX = WIDTH;
      else if (playerX > WIDTH) playerX = -PLAYER_W;

      // Vertical physics.
      velocityY += GRAVITY * dt;
      playerY += velocityY * dt;

      // Bounce when falling onto a platform.
      if (velocityY > 0) {
        for (const p of platforms) {
          const onX = playerX + PLAYER_W > p.x && playerX < p.x + PLATFORM_W;
          const feet = playerY + PLAYER_H;
          if (onX && feet >= p.y && feet <= p.y + PLATFORM_H + 8) {
            velocityY = JUMP_VELOCITY;
            playerY = p.y - PLAYER_H;
            particles.burst(p.x + PLATFORM_W / 2, p.y + PLATFORM_H / 2, PALETTE.lime, 12);
            break;
          }
        }
      }

      // Scroll the world down when the player climbs past the midpoint.
      const threshold = HEIGHT * 0.4;
      if (playerY < threshold) {
        const shift = threshold - playerY;
        playerY = threshold;
        climbed += shift;
        for (const p of platforms) {
          p.y += shift;
        }
        const newScore = Math.floor(climbed);
        if (newScore > score) {
          score = newScore;
          ctx.onScore(score);
        }
      }

      // Recycle platforms that fell below the screen by adding new ones on top.
      for (const p of platforms) {
        if (p.y > HEIGHT) {
          const highest = platforms.reduce((min, q) => Math.min(min, q.y), Infinity);
          p.y = highest - PLATFORM_GAP;
          p.x = randX();
        }
      }

      // Fall off the bottom.
      if (playerY > HEIGHT) {
        endGame();
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, ACCENT);
      drawGrid(g, WIDTH, HEIGHT, 40);

      // Neon platforms.
      for (const p of platforms) {
        fillRoundedRect(
          g,
          p.x,
          p.y,
          PLATFORM_W,
          PLATFORM_H,
          PLATFORM_H / 2,
          mixHex(PALETTE.green, PALETTE.bgBottom, 0.1),
          PALETTE.green,
        );
      }

      particles.render(g);

      // Glowing player.
      fillRoundedRect(
        g,
        playerX,
        playerY,
        PLAYER_W,
        PLAYER_H,
        8,
        PALETTE.amber,
        PALETTE.amber,
      );

      // HUD score (height climbed).
      drawText(g, String(score), WIDTH / 2, 30, {
        size: 26,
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
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.remove();
      },
    };
  },
};

export default skyJump;
