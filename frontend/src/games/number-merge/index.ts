/**
 * Number Drop (gameId: number-merge, category: puzzle).
 *
 * Numbers drop into a set of columns; tap a column to drop the current number
 * there. When equal numbers stack adjacently they merge and double. The score
 * is the highest value reached plus merge points. The number stream comes from
 * the seeded `ctx.rng`. The run ends when a column overflows.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'number-merge',
  name: 'Number Drop',
  category: 'puzzle',
  scoreRange: { min: 0, max: 1000000 },
  higherIsBetter: true,
};

const COLS = 5;
const MAX_HEIGHT = 7;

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

  const next = document.createElement('div');
  next.style.cssText = 'font-size:15px;color:' + PALETTE.amber + ';font-weight:700;';
  root.appendChild(next);

  const boardEl = document.createElement('div');
  boardEl.style.cssText = [
    'display:grid',
    `grid-template-columns:repeat(${COLS},1fr)`,
    'gap:6px',
    'width:min(320px,90vw)',
    'flex:1 1 auto',
    'align-items:end',
  ].join(';');
  root.appendChild(boardEl);

  const columns: number[][] = Array.from({ length: COLS }, () => []);
  let score = 0;
  let over = false;

  const nextValue = (): number => {
    const choices = [2, 2, 2, 4, 4, 8];
    return choices[Math.floor(rng() * choices.length)];
  };
  let current = nextValue();

  const tileColor = (v: number): string => {
    const accents = [PALETTE.cyan, PALETTE.blue, PALETTE.violet, PALETTE.pink, PALETTE.amber, PALETTE.lime, PALETTE.green];
    return accents[Math.min(accents.length - 1, Math.log2(v) - 1)];
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    onGameOver({ score });
  };

  const mergeColumn = (col: number): void => {
    const stack = columns[col];
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i] === stack[i - 1]) {
          stack[i - 1] = stack[i] * 2;
          stack.splice(i, 1);
          score += stack[i - 1];
          merged = true;
          break;
        }
      }
    }
  };

  const drop = (col: number): void => {
    if (over) return;
    columns[col].push(current);
    mergeColumn(col);
    onScore(score);
    if (columns[col].length > MAX_HEIGHT) {
      render();
      finish();
      return;
    }
    current = nextValue();
    render();
  };

  const render = (): void => {
    const best = columns.reduce((m, c) => Math.max(m, ...c, 0), 0);
    status.textContent = over ? `Game over · ${score}` : `Score ${score} · Best ${best}`;
    next.textContent = `Next: ${current}`;
    boardEl.replaceChildren();
    for (let c = 0; c < COLS; c += 1) {
      const colEl = document.createElement('button');
      colEl.type = 'button';
      colEl.setAttribute('aria-label', `column ${c + 1}`);
      colEl.style.cssText = [
        'display:flex',
        'flex-direction:column-reverse',
        'gap:4px',
        'border:none',
        'cursor:pointer',
        'background:' + withAlpha(PALETTE.white, 0.05),
        'border-radius:8px',
        'padding:4px',
        `min-height:${MAX_HEIGHT * 40}px`,
        'justify-content:flex-start',
      ].join(';');
      for (const v of columns[c]) {
        const t = document.createElement('div');
        const color = tileColor(v);
        t.textContent = String(v);
        t.style.cssText = [
          'height:34px',
          'display:flex',
          'align-items:center',
          'justify-content:center',
          'font-weight:800',
          'border-radius:6px',
          `color:${PALETTE.bgTop}`,
          `background:${color}`,
          `box-shadow:0 0 10px ${withAlpha(color, 0.5)}`,
        ].join(';');
        colEl.appendChild(t);
      }
      colEl.addEventListener('click', () => drop(c));
      boardEl.appendChild(colEl);
    }
  };

  container.replaceChildren(root);
  render();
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

const numberMerge: GameModule = { meta: META, mount };
export default numberMerge;
