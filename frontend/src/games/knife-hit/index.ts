/**
 * Knife Hit (gameId: knife-hit, category: precision).
 *
 * Throw knives into a spinning wooden wheel. Tap to throw; landing a knife on
 * an already-stuck knife ends the run. Score is the number of knives stuck.
 * Wheel speed shifts per level using the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { createStage, type Stage } from '../_shared/canvas';
import { createLoop, type Loop } from '../_shared/loop';
import {
  PALETTE,
  drawBackdrop,
  drawText,
  fillGlowCircle,
  withAlpha,
  Particles,
} from '../_shared/theme';

const META = {
  id: 'knife-hit',
  name: 'Knife Hit',
  category: 'precision' as const,
  scoreRange: { min: 0, max: 5000 },
  higherIsBetter: true,
};

const HIT_TOLERANCE = 0.22; // radians

function mount(ctx: GameContext): GameInstance {
  const stage: Stage = createStage(ctx.container);
  const { canvas } = stage;
  const particles = new Particles();

  const cx = stage.width / 2;
  const cy = stage.height * 0.42;
  const wheelR = Math.min(stage.width, stage.height) * 0.22;

  let angle = 0;
  let speed = 0.0022;
  let score = 0;
  let over = false;
  let throwing = false;
  let knifeY = stage.height - 60;
  const stuck: number[] = []; // angles (relative to wheel) of stuck knives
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
    drawBackdrop(c, stage.width, stage.height, PALETTE.amber);

    // Wheel.
    c.save();
    c.translate(cx, cy);
    c.rotate(angle);
    fillGlowCircle(c, 0, 0, wheelR, PALETTE.amber, 18);
    c.fillStyle = withAlpha(PALETTE.bgTop, 0.3);
    c.beginPath();
    c.arc(0, 0, wheelR * 0.5, 0, Math.PI * 2);
    c.fill();
    // Stuck knives.
    for (const a of stuck) {
      c.save();
      c.rotate(a);
      c.fillStyle = PALETTE.white;
      c.fillRect(-3, wheelR, 6, 40);
      c.fillStyle = PALETTE.ink;
      c.fillRect(-4, wheelR + 30, 8, 14);
      c.restore();
    }
    c.restore();

    // Flying / waiting knife.
    const ky = throwing ? knifeY : stage.height - 60;
    c.save();
    c.fillStyle = PALETTE.cyan;
    c.shadowColor = PALETTE.cyan;
    c.shadowBlur = 12;
    c.fillRect(cx - 3, ky, 6, 44);
    c.restore();

    particles.render(c);
    drawText(c, String(score), cx, 44, { size: 36, color: PALETTE.white, glow: PALETTE.amber });
  };

  const frame = (_now: number, dtMs: number): void => {
    angle += speed * dtMs;
    particles.update(dtMs);
    if (throwing) {
      knifeY -= dtMs * 1.4;
      if (knifeY <= cy + wheelR) {
        // Knife lands; its angle relative to the wheel is the bottom (PI/2) minus rotation.
        const landed = ((Math.PI / 2 - angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        for (const a of stuck) {
          const diff = Math.abs(((landed - a + Math.PI) % (Math.PI * 2)) - Math.PI);
          if (diff < HIT_TOLERANCE) {
            particles.burst(cx, cy + wheelR, PALETTE.red, 26, 0.5);
            finish();
            return;
          }
        }
        stuck.push(landed);
        score += 1;
        ctx.onScore(score);
        particles.burst(cx, cy + wheelR, PALETTE.cyan, 14, 0.32);
        throwing = false;
        knifeY = stage.height - 60;
        // Vary speed/direction each few hits.
        if (score % 5 === 0) {
          speed = (0.0018 + ctx.rng() * 0.0024) * (ctx.rng() < 0.5 ? 1 : -1);
        }
      }
    }
    draw();
  };

  const onPointer = (): void => {
    if (over || throwing) return;
    throwing = true;
    knifeY = stage.height - 60;
  };

  const detach = (): void => {
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('mousedown', onPointer);
  };

  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('mousedown', onPointer);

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

const knifeHit: GameModule = { meta: META, mount };
export default knifeHit;
