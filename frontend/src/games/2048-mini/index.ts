/**
 * 2048 Mini — puzzle game (catalog id `2048-mini`).
 *
 * Code-split `GameModule` chunk: swipe/arrow-merge tiles on a 4x4 board; the
 * score is the running sum of merge values. All randomness derives from the
 * engine-provided seeded `ctx.rng` so sessions are deterministic/replayable.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import {
  type Board,
  type Direction,
  addRandomTile,
  hasMoves,
  move,
  startBoard,
} from './logic';

const TILE_COLORS: Record<number, string> = {
  0: 'rgba(148,163,184,0.08)',
  2: '#1e293b',
  4: '#27406b',
  8: '#2563eb',
  16: '#4f46e5',
  32: '#7c3aed',
  64: '#a21caf',
  128: '#c026d3',
  256: '#db2777',
  512: '#e11d48',
  1024: '#ea580c',
  2048: '#f59e0b',
};

const TILE_GLOW: Record<number, string> = {
  8: 'rgba(37,99,235,0.6)',
  16: 'rgba(79,70,229,0.6)',
  32: 'rgba(124,58,237,0.6)',
  64: 'rgba(162,28,175,0.6)',
  128: 'rgba(192,38,211,0.7)',
  256: 'rgba(219,39,119,0.7)',
  512: 'rgba(225,29,72,0.7)',
  1024: 'rgba(234,88,12,0.8)',
  2048: 'rgba(245,158,11,0.9)',
};

class Game2048 implements GameInstance {
  private board: Board;
  private score = 0;
  private over = false;
  private paused = false;

  private readonly root: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private touchStart: { x: number; y: number } | null = null;
  private readonly onTouchStart: (e: TouchEvent) => void;
  private readonly onTouchEnd: (e: TouchEvent) => void;

  constructor(private readonly ctx: GameContext) {
    this.board = startBoard(ctx.rng);

    this.root = document.createElement('div');
    this.root.className = 'g2048-root';
    this.root.style.cssText =
      "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;width:100%;height:100%;font-family:'Segoe UI',system-ui,sans-serif;user-select:none;touch-action:none;background:linear-gradient(160deg,#0b1020,#161a35);";

    const title = document.createElement('div');
    title.textContent = '2048';
    title.style.cssText =
      'font-size:34px;font-weight:800;letter-spacing:2px;color:#f8fafc;text-shadow:0 0 18px rgba(245,158,11,0.6);';
    this.root.appendChild(title);

    this.grid = document.createElement('div');
    this.grid.className = 'g2048-grid';
    this.grid.style.cssText =
      'display:grid;grid-template-columns:repeat(4,64px);grid-template-rows:repeat(4,64px);gap:8px;background:rgba(148,163,184,0.08);padding:8px;border-radius:14px;box-shadow:0 8px 40px rgba(0,0,0,0.45),inset 0 0 0 1px rgba(148,163,184,0.12);';
    this.root.appendChild(this.grid);

    ctx.container.appendChild(this.root);
    this.render();

    this.onKeyDown = (e: KeyboardEvent) => {
      const dir = keyToDirection(e.key);
      if (dir) {
        e.preventDefault();
        this.applyMove(dir);
      }
    };
    this.onTouchStart = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      this.touchStart = { x: t.clientX, y: t.clientY };
    };
    this.onTouchEnd = (e: TouchEvent) => {
      if (!this.touchStart) {
        return;
      }
      const t = e.changedTouches[0];
      const dx = t.clientX - this.touchStart.x;
      const dy = t.clientY - this.touchStart.y;
      this.touchStart = null;
      const dir = swipeToDirection(dx, dy);
      if (dir) {
        this.applyMove(dir);
      }
    };

    window.addEventListener('keydown', this.onKeyDown);
    this.root.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.root.addEventListener('touchend', this.onTouchEnd, { passive: true });

    ctx.onReady();
  }

  private applyMove(dir: Direction): void {
    if (this.over || this.paused) {
      return;
    }
    const { board, gained, moved } = move(this.board, dir);
    if (!moved) {
      return;
    }
    this.board = addRandomTile(board, this.ctx.rng);
    this.score += gained;
    this.ctx.onScore(this.score);
    this.render();

    if (!hasMoves(this.board)) {
      this.finish();
    }
  }

  private finish(): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.ctx.onGameOver({ score: this.score });
  }

  private render(): void {
    this.grid.replaceChildren();
    for (const value of this.board) {
      const cell = document.createElement('div');
      const glow = TILE_GLOW[value];
      cell.style.cssText = `display:flex;align-items:center;justify-content:center;border-radius:10px;font-weight:800;font-size:${
        value >= 1024 ? '20px' : '26px'
      };color:${value >= 8 ? '#f8fafc' : '#cbd5e1'};background:${
        TILE_COLORS[value] ?? '#0f172a'
      };${glow ? `box-shadow:0 0 18px ${glow},inset 0 0 0 1px rgba(255,255,255,0.08);` : 'box-shadow:inset 0 0 0 1px rgba(148,163,184,0.1);'}transition:transform .08s ease;`;
      cell.textContent = value === 0 ? '' : String(value);
      this.grid.appendChild(cell);
    }
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.removeEventListener('touchstart', this.onTouchStart);
    this.root.removeEventListener('touchend', this.onTouchEnd);
    this.root.remove();
  }
}

function keyToDirection(key: string): Direction | null {
  switch (key) {
    case 'ArrowLeft':
    case 'a':
      return 'left';
    case 'ArrowRight':
    case 'd':
      return 'right';
    case 'ArrowUp':
    case 'w':
      return 'up';
    case 'ArrowDown':
    case 's':
      return 'down';
    default:
      return null;
  }
}

function swipeToDirection(dx: number, dy: number): Direction | null {
  const threshold = 24;
  if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
    return null;
  }
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? 'right' : 'left';
  }
  return dy > 0 ? 'down' : 'up';
}

const gameModule: GameModule = {
  meta: {
    id: '2048-mini',
    name: '2048 Mini',
    category: 'puzzle',
    // Board value sum can climb high; bound generously for client sanity.
    scoreRange: { min: 0, max: 1_000_000 },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new Game2048(ctx);
  },
};

export default gameModule;
