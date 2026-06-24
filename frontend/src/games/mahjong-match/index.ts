/**
 * Tile Match (gameId: mahjong-match, category: puzzle).
 *
 * A grid of symbol tiles; tap two matching tiles to clear them before the timer
 * runs out. Clearing the whole board wins a big time bonus. Tile layout is
 * shuffled from the seeded `ctx.rng` (always an even number of each symbol so
 * the board is fully clearable).
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'mahjong-match',
  name: 'Tile Match',
  category: 'puzzle',
  scoreRange: { min: 0, max: 50000 },
  higherIsBetter: true,
};

const COLS = 4;
const ROWS = 4; // 16 cells → 8 pairs
const SYMBOLS = ['🐱', '🐶', '🦊', '🐸', '🐵', '🐼', '🐯', '🦁'];
const ROUND_MS = 60_000;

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

  const boardEl = document.createElement('div');
  boardEl.style.cssText = [
    'display:grid',
    `grid-template-columns:repeat(${COLS},1fr)`,
    'gap:8px',
    'width:min(320px,86vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  const total = COLS * ROWS;
  const symbols: string[] = [];
  for (let i = 0; i < total / 2; i += 1) {
    const s = SYMBOLS[i % SYMBOLS.length];
    symbols.push(s, s);
  }
  for (let i = symbols.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [symbols[i], symbols[j]] = [symbols[j], symbols[i]];
  }

  const cleared = new Array<boolean>(total).fill(false);
  let firstPick = -1;
  let busy = false;
  let score = 0;
  let remainingMs = ROUND_MS;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const finish = (won: boolean): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    if (won) score += Math.floor(remainingMs / 100) * 10;
    onScore(score);
    onGameOver({ score });
  };

  const allCleared = (): boolean => cleared.every((v) => v);

  const render = (): void => {
    status.textContent = over
      ? allCleared()
        ? `Cleared! · ${score}`
        : `Time! · ${score}`
      : `Score ${score} · ${(remainingMs / 1000).toFixed(0)}s`;
    boardEl.replaceChildren();
    symbols.forEach((sym, i) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      const isOpen = i === firstPick;
      const done = cleared[i];
      cell.textContent = done ? '' : isOpen ? sym : '?';
      cell.disabled = done;
      const accent = done ? PALETTE.ink : isOpen ? PALETTE.amber : PALETTE.cyan;
      cell.style.cssText = [
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'font-size:28px',
        'border:none',
        'border-radius:12px',
        done ? 'cursor:default' : 'cursor:pointer',
        done ? 'opacity:0.15' : 'opacity:1',
        `color:${PALETTE.white}`,
        `background:${withAlpha(accent, 0.22)}`,
        `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.5)}`,
      ].join(';');
      cell.addEventListener('click', () => pick(i));
      boardEl.appendChild(cell);
    });
  };

  const pick = (i: number): void => {
    if (over || busy || cleared[i] || i === firstPick) return;
    if (firstPick === -1) {
      firstPick = i;
      render();
      return;
    }
    // Second pick.
    if (symbols[i] === symbols[firstPick]) {
      cleared[i] = true;
      cleared[firstPick] = true;
      score += 200;
      onScore(score);
      firstPick = -1;
      render();
      if (allCleared()) finish(true);
    } else {
      const open = firstPick;
      firstPick = i;
      busy = true;
      render();
      setTimeout(() => {
        firstPick = -1;
        busy = false;
        if (!over) render();
        void open;
      }, 600);
    }
  };

  container.replaceChildren(root);
  render();
  onReady();
  timer = setInterval(() => {
    if (over) return;
    remainingMs -= 250;
    if (remainingMs <= 0) {
      remainingMs = 0;
      finish(false);
      return;
    }
    render();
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

const mahjongMatch: GameModule = { meta: META, mount };
export default mahjongMatch;
