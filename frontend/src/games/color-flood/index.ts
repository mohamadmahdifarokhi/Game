/**
 * Color Flood (gameId: color-flood, category: puzzle).
 *
 * Flood-fill the board from the top-left corner: each turn pick a color and the
 * connected region adopts it, absorbing neighbours. Fill the whole board in as
 * few moves as possible. Score rewards solving with moves to spare. The board
 * is generated from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, ACCENTS, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'color-flood',
  name: 'Color Flood',
  category: 'puzzle',
  scoreRange: { min: 0, max: 20000 },
  higherIsBetter: true,
};

const SIZE = 12;
const COLORS = 5;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;
  const palette = ACCENTS.slice(0, COLORS);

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
    `grid-template-columns:repeat(${SIZE},1fr)`,
    'gap:2px',
    'width:min(320px,86vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  const controls = document.createElement('div');
  controls.style.cssText = 'display:flex;gap:10px;';
  root.appendChild(controls);

  const cells: number[] = Array.from({ length: SIZE * SIZE }, () =>
    Math.floor(rng() * COLORS),
  );
  const maxMoves = 25;
  let moves = 0;
  let over = false;

  const flood = (newColor: number): void => {
    const start = cells[0];
    if (start === newColor) return;
    const stack = [0];
    const seen = new Set<number>();
    while (stack.length > 0) {
      const idx = stack.pop() as number;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (cells[idx] !== start) continue;
      cells[idx] = newColor;
      const r = Math.floor(idx / SIZE);
      const c = idx % SIZE;
      if (r > 0) stack.push(idx - SIZE);
      if (r < SIZE - 1) stack.push(idx + SIZE);
      if (c > 0) stack.push(idx - 1);
      if (c < SIZE - 1) stack.push(idx + 1);
    }
  };

  const isComplete = (): boolean => cells.every((v) => v === cells[0]);

  const finish = (): void => {
    if (over) return;
    over = true;
    const won = isComplete();
    const score = won ? 5000 + Math.max(0, maxMoves - moves) * 600 : moves * 50;
    onGameOver({ score });
  };

  const renderBoard = (): void => {
    status.textContent = over
      ? isComplete()
        ? 'Flooded! 🎉'
        : 'Out of moves'
      : `Moves ${moves}/${maxMoves}`;
    boardEl.replaceChildren();
    for (const v of cells) {
      const cell = document.createElement('div');
      cell.style.cssText = `border-radius:3px;background:${palette[v]};`;
      boardEl.appendChild(cell);
    }
  };

  const pick = (color: number): void => {
    if (over) return;
    if (cells[0] === color) return;
    flood(color);
    moves += 1;
    onScore(moves);
    renderBoard();
    if (isComplete() || moves >= maxMoves) finish();
  };

  palette.forEach((color, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', `color ${i + 1}`);
    btn.style.cssText = [
      'width:44px',
      'height:44px',
      'border:none',
      'border-radius:50%',
      'cursor:pointer',
      `background:${color}`,
      `box-shadow:0 0 14px ${withAlpha(color, 0.6)},inset 0 0 0 2px ${withAlpha(PALETTE.white, 0.25)}`,
    ].join(';');
    btn.addEventListener('click', () => pick(i));
    controls.appendChild(btn);
  });

  container.replaceChildren(root);
  renderBoard();
  onReady();

  return {
    pause(): void {},
    resume(): void {},
    destroy(): void {
      over = true;
      container.replaceChildren();
    },
  };
}

const colorFlood: GameModule = { meta: META, mount };
export default colorFlood;
