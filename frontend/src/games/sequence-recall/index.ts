/**
 * Number Recall (gameId: sequence-recall, category: memory).
 *
 * A grid briefly reveals numbered tiles, then hides the numbers. Tap the tiles
 * in ascending order from memory. Each cleared board adds another tile. One
 * wrong tap ends the run. Score is the longest sequence recalled. Tile layout
 * comes from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'sequence-recall',
  name: 'Number Recall',
  category: 'memory',
  scoreRange: { min: 0, max: 100 },
  higherIsBetter: true,
};

const GRID = 4;
const CELLS = GRID * GRID;
const SHOW_MS = 2200;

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
    'gap:8px',
    'width:min(320px,86vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  let count = 3;
  let positions: number[] = []; // cell index for value 1..count
  let nextExpected = 1;
  let revealed = true;
  let over = false;
  let score = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const startRound = (): void => {
    nextExpected = 1;
    revealed = true;
    const cells = Array.from({ length: CELLS }, (_v, i) => i);
    // Shuffle via rng (Fisher-Yates).
    for (let i = cells.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    positions = cells.slice(0, count);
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
        ? 'Memorize…'
        : `Tap ${nextExpected}`;
    boardEl.replaceChildren();
    for (let i = 0; i < CELLS; i += 1) {
      const value = positions.indexOf(i) + 1; // 0 if not part of sequence
      const cell = document.createElement('button');
      cell.type = 'button';
      const active = value > 0;
      const accent = active ? PALETTE.cyan : PALETTE.ink;
      cell.style.cssText = [
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'font-size:24px',
        'font-weight:800',
        'border:none',
        'border-radius:12px',
        'cursor:pointer',
        `color:${PALETTE.white}`,
        `background:${active ? withAlpha(PALETTE.cyan, 0.25) : withAlpha(PALETTE.white, 0.04)}`,
        `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.4)}`,
      ].join(';');
      if (active && (revealed || value < nextExpected)) {
        cell.textContent = String(value);
      }
      cell.addEventListener('click', () => tap(i));
      boardEl.appendChild(cell);
    }
  };

  const tap = (cell: number): void => {
    if (over || revealed) return;
    const value = positions.indexOf(cell) + 1;
    if (value === nextExpected) {
      nextExpected += 1;
      if (nextExpected > count) {
        score = count;
        onScore(score);
        count += 1;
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

const sequenceRecall: GameModule = { meta: META, mount };
export default sequenceRecall;
