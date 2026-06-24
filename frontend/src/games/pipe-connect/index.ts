/**
 * Pipe Connect (gameId: pipe-connect, category: puzzle).
 *
 * Rotate pipe tiles on a grid to connect the source to the drain before the
 * timer runs out. Each connected level scores and lays out a fresh, harder
 * board. Layouts are generated from the seeded `ctx.rng`. Score combines solved
 * levels with a time bonus.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'pipe-connect',
  name: 'Pipe Connect',
  category: 'puzzle',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
};

const SIZE = 5;
const ROUND_MS = 45_000;

// Pipe connections per orientation. Bit flags: 1=up,2=right,4=down,8=left.
// Straight pipe (index 0/2) and elbow (1/3...) rotations.
type Tile = { kind: 'straight' | 'elbow'; rot: number };

const STRAIGHT_MASKS = [0b0101, 0b1010]; // vertical, horizontal
const ELBOW_MASKS = [0b0011, 0b0110, 0b1100, 0b1001]; // UR, RD, DL, LU

function maskOf(t: Tile): number {
  return t.kind === 'straight'
    ? STRAIGHT_MASKS[t.rot % 2]
    : ELBOW_MASKS[t.rot % 4];
}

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
    `grid-template-columns:repeat(${SIZE},1fr)`,
    'gap:4px',
    'width:min(320px,86vw)',
    'aspect-ratio:1/1',
  ].join(';');
  root.appendChild(boardEl);

  let tiles: Tile[] = [];
  let solvedRow: number[] = []; // connected cells
  let level = 1;
  let score = 0;
  let remainingMs = ROUND_MS;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  // Build a guaranteed path along the middle row, then randomize rotations.
  const buildBoard = (): void => {
    tiles = Array.from({ length: SIZE * SIZE }, () => ({
      kind: rng() < 0.5 ? 'straight' : 'elbow',
      rot: Math.floor(rng() * 4),
    }));
    const midRow = Math.floor(SIZE / 2);
    for (let c = 0; c < SIZE; c += 1) {
      tiles[midRow * SIZE + c] = { kind: 'straight', rot: 1 }; // horizontal
    }
    // Scramble the solution path rotations so the player must fix them.
    for (let c = 0; c < SIZE; c += 1) {
      tiles[midRow * SIZE + c].rot = Math.floor(rng() * 2) === 0 ? 0 : 1;
    }
  };

  // Trace connectivity along the middle row from left source to right drain.
  const computeConnected = (): number[] => {
    const midRow = Math.floor(SIZE / 2);
    const connected: number[] = [];
    for (let c = 0; c < SIZE; c += 1) {
      const idx = midRow * SIZE + c;
      const m = maskOf(tiles[idx]);
      // Need a horizontal connection (right & left, except endpoints).
      const needsLeft = c > 0;
      const needsRight = c < SIZE - 1;
      const okLeft = !needsLeft || (m & 0b1000) !== 0;
      const okRight = !needsRight || (m & 0b0010) !== 0;
      if (okLeft && okRight) connected.push(idx);
      else break;
    }
    return connected.length === SIZE ? connected : [];
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    onGameOver({ score });
  };

  const nextLevel = (): void => {
    level += 1;
    score += 1000 + Math.floor(remainingMs / 100);
    onScore(score);
    buildBoard();
    solvedRow = [];
    render();
  };

  const render = (): void => {
    status.textContent = over
      ? `Game over · ${score}`
      : `Lv ${level} · ${score} · ${(remainingMs / 1000).toFixed(0)}s`;
    boardEl.replaceChildren();
    tiles.forEach((t, i) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      const connected = solvedRow.includes(i);
      const color = connected ? PALETTE.lime : PALETTE.cyan;
      cell.style.cssText = [
        'border:none',
        'cursor:pointer',
        'border-radius:8px',
        'aspect-ratio:1/1',
        'position:relative',
        `background:${withAlpha(PALETTE.white, 0.05)}`,
        `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.white, 0.1)}`,
      ].join(';');
      // Draw the pipe with simple bars.
      const m = maskOf(t);
      const bar = (css: string): HTMLElement => {
        const b = document.createElement('div');
        b.style.cssText = `position:absolute;background:${color};box-shadow:0 0 8px ${withAlpha(color, 0.6)};` + css;
        return b;
      };
      const cx = 'left:44%;width:12%;';
      const cy = 'top:44%;height:12%;';
      if (m & 0b0001) cell.appendChild(bar(`${cx}top:0;height:50%;`));
      if (m & 0b0100) cell.appendChild(bar(`${cx}top:50%;height:50%;`));
      if (m & 0b1000) cell.appendChild(bar(`${cy}left:0;width:50%;`));
      if (m & 0b0010) cell.appendChild(bar(`${cy}left:50%;width:50%;`));
      cell.addEventListener('click', () => rotate(i));
      boardEl.appendChild(cell);
    });
  };

  const rotate = (i: number): void => {
    if (over) return;
    tiles[i].rot += 1;
    const conn = computeConnected();
    if (conn.length === SIZE) {
      solvedRow = conn;
      render();
      setTimeout(() => {
        if (!over) nextLevel();
      }, 350);
    } else {
      render();
    }
  };

  buildBoard();
  container.replaceChildren(root);
  render();
  onReady();
  timer = setInterval(() => {
    if (over) return;
    remainingMs -= 250;
    if (remainingMs <= 0) {
      remainingMs = 0;
      render();
      finish();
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

const pipeConnect: GameModule = { meta: META, mount };
export default pipeConnect;
