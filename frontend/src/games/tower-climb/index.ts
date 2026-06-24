/**
 * Tower Climb (gameId: tower-climb, category: arcade).
 *
 * Hop your climber upward between staggered platforms. Tap the left/right half
 * of the screen to jump diagonally to the next platform on that side; miss the
 * platform and you fall. Score is the height climbed. Platform sides derive from
 * the seeded `ctx.rng`.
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
const STEP_H = 90;
const PLAT_W = 120;
const PLAYER_R = 14;

interface Platform {
  level: number;
  side: 0 | 1; // 0 left, 1 right
}

const meta = {
  id: 'tower-climb',
  name: 'Tower Climb',
  category: 'arcade',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
} as const;

const towerClimb: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    const sideX = (side: 0 | 1): number => (side === 0 ? WIDTH * 0.28 : WIDTH * 0.72);

    let score = 0;
    let alive = true;
    let currentLevel = 0;
    let playerSide: 0 | 1 = 0;
    let scrollY = 0;
    let targetScroll = 0;
    let loop: LoopController;

    // Jump animation state.
    let jumping = false;
    let jumpFrom = { x: 0, y: 0 };
    let jumpTo = { x: 0, y: 0 };
    let jumpT = 0;
    let pendingSide: 0 | 1 = 0;
    let pendingCorrect: 0 | 1 = 0;

    const platforms: Platform[] = [];
    const sideAt = (level: number): 0 | 1 => {
      while (platforms.length <= level) {
        const lvl = platforms.length;
        platforms.push({ level: lvl, side: lvl === 0 ? 0 : ctx.rng() < 0.5 ? 0 : 1 });
      }
      return platforms[level].side;
    };
    sideAt(8);

    const levelY = (level: number): number => HEIGHT - 120 - level * STEP_H + scrollY;

    let px = sideX(0);
    let py = levelY(0);

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const beginJump = (toSide: 0 | 1): void => {
      if (jumping || !alive) return;
      const nextLevel = currentLevel + 1;
      pendingSide = toSide;
      pendingCorrect = sideAt(nextLevel);
      jumpFrom = { x: px, y: py };
      jumpTo = { x: sideX(toSide), y: levelY(nextLevel) };
      jumpT = 0;
      jumping = true;
    };

    const step = (dt: number): void => {
      if (!alive) return;
      particles.update(dt);
      scrollY += (targetScroll - scrollY) * Math.min(1, dt * 0.012);

      if (jumping) {
        jumpT += dt / 260;
        const t = clamp(jumpT, 0, 1);
        px = jumpFrom.x + (jumpTo.x - jumpFrom.x) * t;
        py = jumpFrom.y + (jumpTo.y - jumpFrom.y) * t - Math.sin(t * Math.PI) * 40;
        if (t >= 1) {
          jumping = false;
          if (pendingSide === pendingCorrect) {
            currentLevel += 1;
            playerSide = pendingSide;
            score += 1;
            ctx.onScore(score);
            targetScroll = currentLevel * STEP_H;
            particles.burst(px, py, PALETTE.lime, 12, 0.3);
          } else {
            particles.burst(px, py, PALETTE.red, 24, 0.5);
            endGame();
          }
        }
      } else {
        py = levelY(currentLevel);
        px = sideX(playerSide);
      }
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.blue);
      for (let lvl = Math.max(0, currentLevel - 2); lvl <= currentLevel + 6; lvl += 1) {
        const side = sideAt(lvl);
        const y = levelY(lvl);
        if (y < -STEP_H || y > HEIGHT + STEP_H) continue;
        fillRoundedRect(
          g,
          sideX(side) - PLAT_W / 2,
          y + PLAYER_R,
          PLAT_W,
          16,
          8,
          PALETTE.violet,
          withAlpha(PALETTE.violet, 0.5),
        );
      }
      fillGlowCircle(g, px, py, PLAYER_R, PALETTE.cyan, 22);
      particles.render(g);
      drawText(g, String(score), WIDTH / 2, 40, { size: 34, color: PALETTE.white, glow: PALETTE.blue });
    };

    const onTap = (e: Event): void => {
      if (!alive || jumping) return;
      const ev = e as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? WIDTH / rect.width : 1;
      const x = (ev.clientX - rect.left) * scaleX;
      beginJump(x < WIDTH / 2 ? 0 : 1);
    };
    canvas.addEventListener('pointerdown', onTap);
    canvas.addEventListener('mousedown', onTap);

    loop = startLoop({ step, render });
    ctx.onReady();

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy: () => {
        loop.stop();
        canvas.removeEventListener('pointerdown', onTap);
        canvas.removeEventListener('mousedown', onTap);
        canvas.remove();
      },
    };
  },
};

export default towerClimb;
