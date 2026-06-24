/**
 * Path Memory (gameId: maze-memory, category: memory).
 *
 * A safe path lights up across a grid, then hides. Recreate it by tapping cells
 * in order from the start to the exit. Each cleared path adds a step and scores;
 * one wrong step ends the run. The path is generated from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'maze-memory',
  name: 'Path Memory',
  category: 'memory',
  scoreRange: { min: 0, max: 100 },
  higherIsBetter: true,
};

const GRID = 5;
const SHOW_MS = 2500;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:16px',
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

  const boardEl = document.createElement('div');
  boardEl.style.cssText = [
    'display:grid',
    `grid-template-columns:repeat(${GRID},1fr)`,
    'gap:6px',
    'width:min(320px,86vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  let pathLen = 4;
  let path: number[] = [];
  let progress = 0;
  let revealed = true;
  let score = 0;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  // Generate a connected path from the top row to the bottom row.
  const buildPath = (): number[] => {
    const cells: number[] = [];
    let r = 0;
    let c = Math.floor(rng() * GRID);
    cells.push(r * GRID + c);
    while (cells.length < pathLen && r < GRID - 1) {
      // Move down, or sideways occasionally.
      const roll = rng();
      if (roll < 0.6) {
        r += 1;
      } else if (roll < 0.8 && c > 0) {
        c -= 1;
      } else if (c < GRID - 1) {
        c += 1;
      } else {
        r += 1;
      }
      const idx = r * GRID + c;
      if (!cells.includes(idx)) cells.push(idx);
    }
    return cells;
  };

  const startRound = (): void => {
    path = buildPath();
    progress = 0;
    revealed = true;
    render();
    timer = setTimeout(() => {
      revealed = false;
      render();
    }, SHOW_MS);
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearTimeout(timer);
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over
      ? `Game over · ${score}`
      : revealed
        ? 'Memorize the path…'
        : `Retrace (${progress}/${path.length})`;
    boardEl.replaceChildren();
    for (let i = 0; i < GRID * GRID; i += 1) {
      const cell = document.createElement('button');
      cell.type = 'button';
      const onPath = path.includes(i);
      const stepIndex = path.indexOf(i);
      const lit = revealed && onPath;
      const done = !revealed && onPath && stepIndex < progress;
      const accent = lit || done ? PALETTE.lime : PALETTE.ink;
      cell.style.cssText = [
        'border:none',
        'cursor:pointer',
        'border-radius:10px',
        'aspect-ratio:1/1',
        `background:${lit || done ? withAlpha(PALETTE.lime, 0.5) : withAlpha(PALETTE.white, 0.05)}`,
        `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.4)}`,
      ].join(';');
      cell.addEventListener('click', () => tap(i));
      boardEl.appendChild(cell);
    }
  };

  const tap = (i: number): void => {
    if (over || revealed) return;
    if (i === path[progress]) {
      progress += 1;
      if (progress >= path.length) {
        score = pathLen - 3;
        onScore(score);
        pathLen += 1;
        render();
        timer = setTimeout(() => {
          if (!over) startRound();
        }, 500);
      } else {
        render();
      }
    } else {
      finish();
    }
  };

  container.replaceChildren(root);
  onReady();
  startRound();

  return {
    pause(): void {},
    resume(): void {},
    destroy(): void {
      over = true;
      if (timer !== null) clearTimeout(timer);
      container.replaceChildren();
    },
  };
}

const mazeMemory: GameModule = { meta: META, mount };
export default mazeMemory;
