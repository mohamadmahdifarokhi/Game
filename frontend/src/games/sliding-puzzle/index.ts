/**
 * Tile Slide (gameId: sliding-puzzle, category: puzzle).
 *
 * A 3×3 sliding-tile puzzle. Tap a tile adjacent to the blank to slide it.
 * Restore the numeric order to win a big bonus; the score combines a solve
 * bonus with an efficiency bonus for fewer moves and a time bonus. The shuffle
 * is generated from the seeded `ctx.rng` (always solvable, via legal moves).
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'sliding-puzzle',
  name: 'Tile Slide',
  category: 'puzzle',
  scoreRange: { min: 0, max: 20000 },
  higherIsBetter: true,
};

const SIZE = 3;
const N = SIZE * SIZE;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:18px',
    'padding:24px',
    'box-sizing:border-box',
    'width:100%',
    'height:100%',
    `background:linear-gradient(160deg,${PALETTE.bgTop},${PALETTE.bgBottom})`,
    "font-family:'Segoe UI',system-ui,sans-serif",
    `color:${PALETTE.white}`,
  ].join(';');

  const status = document.createElement('div');
  status.style.cssText = 'font-size:18px;font-weight:800;letter-spacing:0.3px;';
  root.appendChild(status);

  const board = document.createElement('div');
  board.style.cssText = [
    'display:grid',
    `grid-template-columns:repeat(${SIZE},1fr)`,
    'gap:8px',
    'width:min(300px,80vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(board);

  // Solved state: 1..8 then 0 (blank).
  let tiles: number[] = Array.from({ length: N }, (_v, i) => (i + 1) % N);
  let moves = 0;
  let elapsed = 0;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const blankIndex = (): number => tiles.indexOf(0);
  const neighbors = (i: number): number[] => {
    const r = Math.floor(i / SIZE);
    const c = i % SIZE;
    const out: number[] = [];
    if (r > 0) out.push(i - SIZE);
    if (r < SIZE - 1) out.push(i + SIZE);
    if (c > 0) out.push(i - 1);
    if (c < SIZE - 1) out.push(i + 1);
    return out;
  };

  // Shuffle by applying many random legal moves (guarantees solvable).
  const shuffle = (): void => {
    for (let k = 0; k < 80; k += 1) {
      const b = blankIndex();
      const opts = neighbors(b);
      const pick = opts[Math.floor(rng() * opts.length)];
      [tiles[b], tiles[pick]] = [tiles[pick], tiles[b]];
    }
  };

  const isSolved = (): boolean => tiles.every((v, i) => v === (i + 1) % N);

  const finish = (solved: boolean): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    let score = 0;
    if (solved) {
      const timeBonus = Math.max(0, 5000 - Math.floor(elapsed / 100) * 10);
      const moveBonus = Math.max(0, 3000 - moves * 40);
      score = 10000 + timeBonus + moveBonus;
    }
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over
      ? isSolved()
        ? 'Solved! 🎉'
        : 'Done'
      : `Moves ${moves} · ${(elapsed / 1000).toFixed(0)}s`;
    board.replaceChildren();
    tiles.forEach((value, i) => {
      const cell = document.createElement(value === 0 ? 'div' : 'button');
      if (value === 0) {
        cell.style.cssText = 'border-radius:12px;background:transparent;';
      } else {
        const accent = [PALETTE.cyan, PALETTE.violet, PALETTE.pink, PALETTE.amber][value % 4];
        (cell as HTMLButtonElement).type = 'button';
        cell.textContent = String(value);
        cell.style.cssText = [
          'display:flex',
          'align-items:center',
          'justify-content:center',
          'font-size:28px',
          'font-weight:800',
          'border:none',
          'border-radius:12px',
          'cursor:pointer',
          `color:${PALETTE.white}`,
          `background:linear-gradient(150deg,${withAlpha(accent, 0.9)},${withAlpha(accent, 0.5)})`,
          `box-shadow:0 0 16px ${withAlpha(accent, 0.4)},inset 0 0 0 1px ${withAlpha(PALETTE.white, 0.15)}`,
        ].join(';');
        cell.addEventListener('click', () => tryMove(i));
      }
      board.appendChild(cell);
    });
  };

  const tryMove = (i: number): void => {
    if (over) return;
    const b = blankIndex();
    if (neighbors(i).includes(b)) {
      [tiles[b], tiles[i]] = [tiles[i], tiles[b]];
      moves += 1;
      onScore(moves);
      render();
      if (isSolved()) finish(true);
    }
  };

  shuffle();
  // Extremely unlikely, but ensure we don't start solved.
  if (isSolved()) shuffle();

  container.replaceChildren(root);
  render();
  onReady();
  timer = setInterval(() => {
    if (!over) {
      elapsed += 250;
      render();
    }
  }, 250);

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

const slidingPuzzle: GameModule = { meta: META, mount };
export default slidingPuzzle;
