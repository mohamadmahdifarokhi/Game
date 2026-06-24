/**
 * Mini Sudoku (gameId: sudoku-mini, category: puzzle).
 *
 * A 4×4 Latin-square puzzle (rows, columns, and 2×2 boxes each hold 1–4). A few
 * cells are pre-filled; tap an empty cell then a number to fill it. Solve the
 * board for a time-scaled bonus. The base solution and the removed cells derive
 * from the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'sudoku-mini',
  name: 'Mini Sudoku',
  category: 'puzzle',
  scoreRange: { min: 0, max: 20000 },
  higherIsBetter: true,
};

const N = 4;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  // Base solved 4×4 Latin square, then permute via rng to vary puzzles.
  const base = [
    [1, 2, 3, 4],
    [3, 4, 1, 2],
    [2, 1, 4, 3],
    [4, 3, 2, 1],
  ];
  // Relabel digits with a random permutation of 1..4.
  const perm = [1, 2, 3, 4];
  for (let i = perm.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const solution = base.map((row) => row.map((v) => perm[v - 1]));

  // Remove ~8 cells to create the puzzle.
  const given: boolean[][] = Array.from({ length: N }, () => new Array<boolean>(N).fill(true));
  let removed = 0;
  let guard = 0;
  while (removed < 8 && guard < 200) {
    guard += 1;
    const r = Math.floor(rng() * N);
    const c = Math.floor(rng() * N);
    if (given[r][c]) {
      given[r][c] = false;
      removed += 1;
    }
  }

  const grid: number[][] = solution.map((row, r) =>
    row.map((v, c) => (given[r][c] ? v : 0)),
  );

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

  const boardEl = document.createElement('div');
  boardEl.style.cssText = [
    'display:grid',
    `grid-template-columns:repeat(${N},1fr)`,
    'gap:4px',
    'width:min(280px,80vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  const pad = document.createElement('div');
  pad.style.cssText = 'display:flex;gap:10px;';
  root.appendChild(pad);

  let selected = -1;
  let elapsed = 0;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const conflict = (r: number, c: number, v: number): boolean => {
    if (v === 0) return false;
    for (let i = 0; i < N; i += 1) {
      if (i !== c && grid[r][i] === v) return true;
      if (i !== r && grid[i][c] === v) return true;
    }
    const br = Math.floor(r / 2) * 2;
    const bc = Math.floor(c / 2) * 2;
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        const rr = br + dr;
        const cc = bc + dc;
        if ((rr !== r || cc !== c) && grid[rr][cc] === v) return true;
      }
    }
    return false;
  };

  const solved = (): boolean => {
    for (let r = 0; r < N; r += 1) {
      for (let c = 0; c < N; c += 1) {
        if (grid[r][c] !== solution[r][c]) return false;
      }
    }
    return true;
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    const score = 5000 + Math.max(0, 15000 - Math.floor(elapsed / 1000) * 100);
    onScore(score);
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over ? 'Solved! 🎉' : `Time ${(elapsed / 1000).toFixed(0)}s`;
    boardEl.replaceChildren();
    for (let r = 0; r < N; r += 1) {
      for (let c = 0; c < N; c += 1) {
        const idx = r * N + c;
        const v = grid[r][c];
        const isGiven = given[r][c];
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.disabled = isGiven;
        cell.textContent = v === 0 ? '' : String(v);
        const sel = idx === selected;
        const bad = !isGiven && conflict(r, c, v);
        const accent = isGiven ? PALETTE.ink : bad ? PALETTE.red : sel ? PALETTE.amber : PALETTE.cyan;
        cell.style.cssText = [
          'display:flex',
          'align-items:center',
          'justify-content:center',
          'font-size:24px',
          'font-weight:800',
          'border:none',
          'border-radius:8px',
          isGiven ? 'cursor:default' : 'cursor:pointer',
          `color:${isGiven ? PALETTE.white : PALETTE.amber}`,
          `background:${withAlpha(accent, sel ? 0.4 : 0.18)}`,
          `box-shadow:inset 0 0 0 ${sel ? 2 : 1}px ${withAlpha(accent, 0.7)}`,
        ].join(';');
        cell.addEventListener('click', () => {
          if (!isGiven && !over) {
            selected = idx;
            render();
          }
        });
        boardEl.appendChild(cell);
      }
    }
  };

  const place = (v: number): void => {
    if (over || selected < 0) return;
    const r = Math.floor(selected / N);
    const c = selected % N;
    if (given[r][c]) return;
    grid[r][c] = grid[r][c] === v ? 0 : v;
    render();
    if (solved()) finish();
  };

  for (let v = 1; v <= N; v += 1) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = String(v);
    btn.style.cssText = [
      'width:48px',
      'height:48px',
      'font-size:22px',
      'font-weight:800',
      'border:none',
      'border-radius:10px',
      'cursor:pointer',
      `color:${PALETTE.bgTop}`,
      `background:linear-gradient(150deg,${PALETTE.cyan},${PALETTE.violet})`,
    ].join(';');
    btn.addEventListener('click', () => place(v));
    pad.appendChild(btn);
  }

  container.replaceChildren(root);
  render();
  onReady();
  timer = setInterval(() => {
    if (!over) {
      elapsed += 1000;
      render();
    }
  }, 1000);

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

const sudokuMini: GameModule = { meta: META, mount };
export default sudokuMini;
