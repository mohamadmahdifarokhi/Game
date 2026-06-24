/**
 * Ninja Run (gameId: ninja-run, category: arcade).
 *
 * A character-driven endless runner starring a little ninja avatar. Tap to jump
 * (double-jump supported) over saw-blades and sprint across rooftops collecting
 * golden coins. Score = distance + coins. Obstacle/coin layout derives from the
 * seeded `ctx.rng`. The ninja is drawn procedurally (no external assets) with a
 * bobbing run cycle, trailing scarf, and squash-and-stretch on jumps so it has
 * a distinct, lively avatar.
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
const GROUND_Y = HEIGHT - 110;
const RUN_X = 90;
const BODY_R = 18;
const GRAVITY = 0.0026;
const JUMP_V = -0.95;
const MAX_JUMPS = 2;

interface Saw {
  x: number;
  passed: boolean;
}
interface Coin {
  x: number;
  y: number;
  taken: boolean;
}

const meta = {
  id: 'ninja-run',
  name: 'Ninja Run',
  category: 'arcade',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
} as const;

const ninjaRun: GameModule = {
  meta,
  mount(ctx: GameContext): GameInstance {
    const { canvas, g } = createCanvas(ctx.container, WIDTH, HEIGHT);
    const particles = new Particles();

    let y = GROUND_Y - BODY_R;
    let vy = 0;
    let jumps = 0;
    let dist = 0;
    let coinsCollected = 0;
    let score = 0;
    let alive = true;
    let elapsed = 0;
    let lastSaw = 0;
    let lastCoin = 0;
    const saws: Saw[] = [];
    const coins: Coin[] = [];
    const scarf: Array<{ x: number; y: number }> = [];
    let loop: LoopController;

    const difficulty = (): number => clamp(elapsed / 60000, 0, 1);
    const speed = (): number => 0.32 + 0.34 * difficulty();

    const endGame = (): void => {
      if (!alive) return;
      alive = false;
      loop.stop();
      ctx.onGameOver({ score });
    };

    const jump = (): void => {
      if (!alive) return;
      if (jumps < MAX_JUMPS) {
        vy = JUMP_V;
        jumps += 1;
        particles.burst(RUN_X, y + BODY_R, PALETTE.cyan, 8, 0.25);
      }
    };

    const step = (dt: number): void => {
      if (!alive) return;
      elapsed += dt;
      dist += speed() * dt;
      particles.update(dt);

      vy += GRAVITY * dt;
      y += vy * dt;
      const floor = GROUND_Y - BODY_R;
      if (y >= floor) {
        y = floor;
        vy = 0;
        jumps = 0;
      }

      // Scarf trail samples.
      scarf.push({ x: RUN_X - BODY_R, y: y - 4 });
      if (scarf.length > 10) scarf.shift();

      score = Math.floor(dist) + coinsCollected * 25;

      const sawGap = 900 - 460 * difficulty();
      if (elapsed - lastSaw >= sawGap) {
        saws.push({ x: WIDTH + 30, passed: false });
        lastSaw = elapsed;
      }
      const coinGap = 700 + ctx.rng() * 600;
      if (elapsed - lastCoin >= coinGap) {
        const cy = GROUND_Y - 40 - ctx.rng() * 140;
        coins.push({ x: WIDTH + 30, y: cy, taken: false });
        lastCoin = elapsed;
      }

      for (let i = saws.length - 1; i >= 0; i -= 1) {
        const s = saws[i];
        s.x -= speed() * dt;
        if (!s.passed && s.x < RUN_X) {
          s.passed = true;
        }
        // Collision: saw sits on the ground.
        const sawY = GROUND_Y - 16;
        const dx = s.x - RUN_X;
        const dyc = sawY - y;
        if (Math.abs(dx) < BODY_R + 16 && dyc < BODY_R + 14 && dyc > -BODY_R) {
          particles.burst(RUN_X, y, PALETTE.red, 26, 0.5);
          endGame();
          return;
        }
        if (s.x < -40) saws.splice(i, 1);
      }

      for (let i = coins.length - 1; i >= 0; i -= 1) {
        const c = coins[i];
        c.x -= speed() * dt;
        const dx = c.x - RUN_X;
        const dyc = c.y - y;
        if (!c.taken && dx * dx + dyc * dyc < (BODY_R + 12) * (BODY_R + 12)) {
          c.taken = true;
          coinsCollected += 1;
          ctx.onScore(score);
          particles.burst(c.x, c.y, PALETTE.amber, 12, 0.34);
        }
        if (c.x < -30) coins.splice(i, 1);
      }
    };

    const drawNinja = (): void => {
      if (!g) return;
      const squash = vy < 0 ? 0.12 : vy > 0.3 ? -0.1 : 0;
      const bob = jumps === 0 ? Math.sin(elapsed * 0.02) * 2 : 0;
      const cx = RUN_X;
      const cy = y + bob;

      // Scarf.
      g.save();
      for (let i = 0; i < scarf.length; i += 1) {
        const t = i / scarf.length;
        g.globalAlpha = t * 0.5;
        g.fillStyle = PALETTE.rose;
        g.beginPath();
        g.arc(scarf[i].x, scarf[i].y, 5 * t + 1, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // Body (dark ninja gi with a hint of squash/stretch).
      const rx = BODY_R * (1 - squash);
      const ry = BODY_R * (1 + squash);
      g.save();
      g.fillStyle = '#1e293b';
      g.strokeStyle = withAlpha(PALETTE.cyan, 0.8);
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();

      // Headband.
      g.save();
      g.fillStyle = PALETTE.rose;
      g.fillRect(cx - rx, cy - ry * 0.35, rx * 2, 5);
      g.restore();

      // Eyes (the classic ninja slit).
      g.save();
      g.fillStyle = PALETTE.white;
      g.fillRect(cx - 6, cy - 3, 4, 4);
      g.fillRect(cx + 2, cy - 3, 4, 4);
      g.restore();
    };

    const render = (): void => {
      if (!g) return;
      drawBackdrop(g, WIDTH, HEIGHT, PALETTE.violet);
      // Parallax rooftops.
      g.save();
      g.fillStyle = withAlpha(PALETTE.indigo, 0.4);
      for (let i = 0; i < 6; i += 1) {
        const bx = ((i * 140 - dist * 0.3) % (WIDTH + 140)) - 70;
        g.fillRect(bx, GROUND_Y - 120, 90, 120);
      }
      g.restore();

      // Ground.
      fillRoundedRect(g, 0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y, 0, withAlpha(PALETTE.white, 0.12));
      g.save();
      g.strokeStyle = withAlpha(PALETTE.cyan, 0.4);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, GROUND_Y);
      g.lineTo(WIDTH, GROUND_Y);
      g.stroke();
      g.restore();

      // Coins.
      for (const c of coins) {
        if (!c.taken) fillGlowCircle(g, c.x, c.y, 9, PALETTE.amber, 16);
      }
      // Saws (spinning blades).
      for (const s of saws) {
        const sy = GROUND_Y - 16;
        g.save();
        g.translate(s.x, sy);
        g.rotate(elapsed * 0.02);
        g.fillStyle = PALETTE.ink;
        g.strokeStyle = PALETTE.rose;
        g.lineWidth = 2;
        g.beginPath();
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2;
          const rr = i % 2 === 0 ? 16 : 9;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }

      drawNinja();
      particles.render(g);

      drawText(g, String(score), WIDTH / 2, 40, { size: 32, color: PALETTE.white, glow: PALETTE.violet });
      drawText(g, `🪙 ${coinsCollected}`, WIDTH - 50, 40, { size: 18, color: PALETTE.amber });
    };

    const onTap = (e: Event): void => {
      e.preventDefault();
      jump();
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

export default ninjaRun;
