/**
 * Bounce Ball (gameId: bounce-ball, category: precision).
 *
 * A ball bounces on a paddle you slide left/right. Keep it aloft and aim for
 * falling gems for bonus points; let the ball hit the floor and the run ends.
 * Score is bounces plus gems. Gem spawns derive from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { clamp, createStage, pointerPos, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  fillRoundedRect,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'bounce-ball',
  name: 'Bounce Ball',
  category: 'precision',
  scoreRange: { min: 0, max: 50000 },
  higherIsBetter: true,
};

const GRAVITY = 0.0011;
const BALL_R = 12;
const PADDLE_W = 90;
const PADDLE_H = 14;

interface Gem {
  x: number;
  y: number;
  vy: number;
}

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const paddleY = stage.height - 60;
  let paddleX = stage.width / 2;
  let bx = stage.width / 2;
  let by = stage.height * 0.3;
  let vx = 0.12;
  let vy = 0;
  let score = 0;
  let over = false;
  let lastGem = 0;
  let elapsed = 0;
  const gems: Gem[] = [];
  let loop: Loop;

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
    drawBackdrop(c, stage.width, stage.height, PALETTE.pink);
    for (const gm of gems) {
      fillGlowCircle(c, gm.x, gm.y, 9, PALETTE.amber, 16);
    }
    fillRoundedRect(c, paddleX - PADDLE_W / 2, paddleY, PADDLE_W, PADDLE_H, 7, PALETTE.cyan, PALETTE.cyan);
    fillGlowCircle(c, bx, by, BALL_R, PALETTE.white, 18);
    particles.render(c);
    drawText(c, String(score), stage.width / 2, 44, { size: 34, color: PALETTE.white, glow: PALETTE.pink });
  };

  const frame = (_now: number, dtMs: number): void => {
    elapsed += dtMs;
    particles.update(dtMs);
    vy += GRAVITY * dtMs;
    bx += vx * dtMs;
    by += vy * dtMs;

    if (bx - BALL_R < 0) {
      bx = BALL_R;
      vx = Math.abs(vx);
    } else if (bx + BALL_R > stage.width) {
      bx = stage.width - BALL_R;
      vx = -Math.abs(vx);
    }
    if (by - BALL_R < 0) {
      by = BALL_R;
      vy = Math.abs(vy);
    }

    // Paddle bounce.
    if (
      vy > 0 &&
      by + BALL_R >= paddleY &&
      by + BALL_R <= paddleY + PADDLE_H + 8 &&
      bx >= paddleX - PADDLE_W / 2 &&
      bx <= paddleX + PADDLE_W / 2
    ) {
      vy = -Math.abs(vy) - 0.02;
      // Add english based on where it hit the paddle.
      vx += ((bx - paddleX) / (PADDLE_W / 2)) * 0.12;
      vx = clamp(vx, -0.4, 0.4);
      score += 1;
      ctx.onScore(score);
      particles.burst(bx, paddleY, PALETTE.cyan, 12, 0.3);
    }

    if (by - BALL_R > stage.height) {
      finish();
      return;
    }

    // Gems.
    if (elapsed - lastGem > 1600) {
      gems.push({ x: stage.width * (0.15 + ctx.rng() * 0.7), y: -10, vy: 0.12 + ctx.rng() * 0.06 });
      lastGem = elapsed;
    }
    for (let i = gems.length - 1; i >= 0; i -= 1) {
      const gm = gems[i];
      gm.y += gm.vy * dtMs;
      const dx = gm.x - bx;
      const dy = gm.y - by;
      if (dx * dx + dy * dy <= (BALL_R + 9) * (BALL_R + 9)) {
        score += 25;
        ctx.onScore(score);
        particles.burst(gm.x, gm.y, PALETTE.amber, 16, 0.38);
        gems.splice(i, 1);
      } else if (gm.y > stage.height + 10) {
        gems.splice(i, 1);
      }
    }
    draw();
  };

  const move = (ev: PointerEvent | MouseEvent): void => {
    if (over) return;
    const { x } = pointerPos(canvas, ev);
    paddleX = clamp(x, PADDLE_W / 2, stage.width - PADDLE_W / 2);
  };

  const detach = (): void => {
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('mousemove', move);
    canvas.removeEventListener('pointerdown', move);
  };

  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('pointerdown', move);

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

const bounceBall: GameModule = { meta: META, mount };
export default bounceBall;
