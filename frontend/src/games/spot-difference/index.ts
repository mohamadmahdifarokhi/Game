/**
 * Odd One Out (gameId: spot-difference, category: memory).
 *
 * A grid of identical colored dots hides one tile in a slightly different
 * shade. Tap the odd one out before the timer expires. Each correct find adds
 * points and shrinks the color difference (harder). The odd tile and shade come
 * from the seeded `ctx.rng`. A wrong tap or running out of time ends the run.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'spot-difference',
  name: 'Odd One Out',
  category: 'memory',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
};

const ROUND_MS = 6000;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:14px',
    'padding:20px',
    'box-sizing:border-box',
    'width:100%',
    'height:100%',
    `background:linear-gradient(160deg,${PALETTE.bgTop},${PALETTE.bgBottom})`,
    "font-family:'Segoe UI',system-ui,sans-serif",
    `color:${PALETTE.white}`,
  ].join(';');

  const status = document.createElement('div');
  status.style.cssText = 'font-size:18px;font-weight:800;';
  root.appendChild(status);

  const bar = document.createElement('div');
  bar.style.cssText = `width:min(320px,86vw);height:8px;border-radius:4px;background:${withAlpha(PALETTE.white, 0.1)};overflow:hidden;`;
  const barFill = document.createElement('div');
  barFill.style.cssText = `height:100%;width:100%;background:${PALETTE.amber};transition:width 0.1s linear;`;
  bar.appendChild(barFill);
  root.appendChild(bar);

  const boardEl = document.createElement('div');
  root.appendChild(boardEl);

  let level = 1;
  let score = 0;
  let oddIndex = 0;
  let grid = 2;
  let remainingMs = ROUND_MS;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const baseHue = (): number => Math.floor(rng() * 360);

  const startRound = (): void => {
    grid = Math.min(6, 2 + Math.floor(level / 2));
    const total = grid * grid;
    oddIndex = Math.floor(rng() * total);
    remainingMs = ROUND_MS;
    const hue = baseHue();
    const baseColor = `hsl(${hue} 70% 55%)`;
    // Difference shrinks with level (harder).
    const delta = Math.max(6, 40 - level * 2);
    const oddColor = `hsl(${hue} 70% ${55 + delta}%)`;

    boardEl.style.cssText = [
      'display:grid',
      `grid-template-columns:repeat(${grid},1fr)`,
      'gap:6px',
      'width:min(320px,86vw)',
      'aspect-ratio:1/1',
    ].join(';');
    boardEl.replaceChildren();
    for (let i = 0; i < total; i += 1) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.style.cssText = [
        'border:none',
        'cursor:pointer',
        'border-radius:10px',
        `background:${i === oddIndex ? oddColor : baseColor}`,
      ].join(';');
      cell.addEventListener('click', () => tap(i));
      boardEl.appendChild(cell);
    }
    render();
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over ? `Game over · ${score}` : `Lv ${level} · ${score}`;
    barFill.style.width = `${(remainingMs / ROUND_MS) * 100}%`;
  };

  const tap = (i: number): void => {
    if (over) return;
    if (i === oddIndex) {
      score += 100 + Math.floor(remainingMs / 50);
      onScore(score);
      level += 1;
      startRound();
    } else {
      finish();
    }
  };

  container.replaceChildren(root);
  onReady();
  startRound();
  timer = setInterval(() => {
    if (over) return;
    remainingMs -= 100;
    if (remainingMs <= 0) {
      remainingMs = 0;
      render();
      finish();
      return;
    }
    render();
  }, 100);

  return {
    pause(): void {},
    resume(): void {},
    destroy(): void {
      over = true;
      if (timer !== null) clearInterval(timer);
      container.replaceChildren();
    },
  };
}

const spotDifference: GameModule = { meta: META, mount };
export default spotDifference;
