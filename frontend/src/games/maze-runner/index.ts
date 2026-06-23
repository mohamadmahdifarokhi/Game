/**
 * Maze Runner — puzzle game (catalog id `maze-runner`).
 *
 * Code-split `GameModule` chunk: navigate from the top-left to the bottom-right
 * of a seeded maze as fast as possible. Scoring is inverse time (faster is
 * better). The maze layout derives from the engine-provided seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';
import {
  type Maze,
  type Move,
  applyMove,
  atExit,
  generateMaze,
  scoreForTime,
} from './logic';

const GRID = 8;
const CELL_PX = 32;
const WALL = `2px solid ${withAlpha(PALETTE.cyan, 0.85)}`;
const NO_WALL = '2px solid transparent';

class MazeRunnerGame implements GameInstance {
  private readonly maze: Maze;
  private pos: { x: number; y: number };
  private readonly startTime: number;
  private over = false;
  private paused = false;
  private pausedAccum = 0;
  private pauseStart: number | null = null;

  private readonly root: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private touchStart: { x: number; y: number } | null = null;
  private readonly onTouchStart: (e: TouchEvent) => void;
  private readonly onTouchEnd: (e: TouchEvent) => void;

  constructor(private readonly ctx: GameContext) {
    this.maze = generateMaze(GRID, GRID, ctx.rng);
    this.pos = { ...this.maze.start };
    this.startTime = Date.now();

    this.root = document.createElement('div');
    this.root.className = 'maze-root';
    this.root.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:8px',
      'padding:24px',
      'border-radius:20px',
      'font-family:"Segoe UI",system-ui,sans-serif',
      'user-select:none',
      'touch-action:none',
      `background:linear-gradient(160deg,${PALETTE.bgTop},${PALETTE.bgBottom})`,
      `box-shadow:0 18px 48px rgba(0,0,0,0.55),0 0 0 1px ${withAlpha(PALETTE.cyan, 0.3)}`,
    ].join(';');

    this.grid = document.createElement('div');
    this.grid.style.cssText = `display:grid;grid-template-columns:repeat(${GRID},${CELL_PX}px);grid-template-rows:repeat(${GRID},${CELL_PX}px);background:${withAlpha(PALETTE.indigo, 0.08)};border-radius:12px;padding:4px;box-shadow:inset 0 0 24px ${withAlpha(PALETTE.indigo, 0.25)};`;
    this.root.appendChild(this.grid);
    ctx.container.appendChild(this.root);

    this.render();

    this.onKeyDown = (e: KeyboardEvent) => {
      const move = keyToMove(e.key);
      if (move) {
        e.preventDefault();
        this.tryMove(move);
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
      const move = swipeToMove(t.clientX - this.touchStart.x, t.clientY - this.touchStart.y);
      this.touchStart = null;
      if (move) {
        this.tryMove(move);
      }
    };

    window.addEventListener('keydown', this.onKeyDown);
    this.root.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.root.addEventListener('touchend', this.onTouchEnd, { passive: true });

    ctx.onReady();
  }

  private tryMove(move: Move): void {
    if (this.over || this.paused) {
      return;
    }
    const next = applyMove(this.maze, this.pos, move);
    if (next.x === this.pos.x && next.y === this.pos.y) {
      return;
    }
    this.pos = next;
    this.render();

    // Live "score" reflects current inverse-time so the engine sees progress.
    this.ctx.onScore(scoreForTime(this.elapsedMs()));

    if (atExit(this.maze, this.pos)) {
      this.finish();
    }
  }

  private elapsedMs(): number {
    return Date.now() - this.startTime - this.pausedAccum;
  }

  private finish(): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.ctx.onGameOver({ score: scoreForTime(this.elapsedMs()) });
  }

  private render(): void {
    this.grid.replaceChildren();
    for (let y = 0; y < this.maze.height; y += 1) {
      for (let x = 0; x < this.maze.width; x += 1) {
        const cell = this.maze.cells[y * this.maze.width + x];
        const div = document.createElement('div');
        const isPlayer = x === this.pos.x && y === this.pos.y;
        const isExit = x === this.maze.exit.x && y === this.maze.exit.y;
        const background = isPlayer
          ? `radial-gradient(circle,${PALETTE.cyan},${withAlpha(PALETTE.blue, 0.9)})`
          : isExit
            ? `radial-gradient(circle,${PALETTE.lime},${withAlpha(PALETTE.green, 0.9)})`
            : 'transparent';
        const glow = isPlayer
          ? `box-shadow:0 0 14px ${withAlpha(PALETTE.cyan, 0.9)}`
          : isExit
            ? `box-shadow:0 0 14px ${withAlpha(PALETTE.lime, 0.9)}`
            : 'box-shadow:none';
        div.style.cssText = [
          'box-sizing:border-box',
          `border-top:${cell.top ? WALL : NO_WALL}`,
          `border-right:${cell.right ? WALL : NO_WALL}`,
          `border-bottom:${cell.bottom ? WALL : NO_WALL}`,
          `border-left:${cell.left ? WALL : NO_WALL}`,
          `background:${background}`,
          glow,
        ].join(';');
        this.grid.appendChild(div);
      }
    }
  }

  pause(): void {
    if (this.paused || this.over) {
      return;
    }
    this.paused = true;
    this.pauseStart = Date.now();
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    if (this.pauseStart !== null) {
      this.pausedAccum += Date.now() - this.pauseStart;
      this.pauseStart = null;
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.removeEventListener('touchstart', this.onTouchStart);
    this.root.removeEventListener('touchend', this.onTouchEnd);
    this.root.remove();
  }
}

function keyToMove(key: string): Move | null {
  switch (key) {
    case 'ArrowUp':
    case 'w':
      return 'up';
    case 'ArrowDown':
    case 's':
      return 'down';
    case 'ArrowLeft':
    case 'a':
      return 'left';
    case 'ArrowRight':
    case 'd':
      return 'right';
    default:
      return null;
  }
}

function swipeToMove(dx: number, dy: number): Move | null {
  const threshold = 20;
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
    id: 'maze-runner',
    name: 'Maze Runner',
    category: 'puzzle',
    // Inverse-time score; bounded generously for client-side sanity.
    scoreRange: { min: 0, max: 1_000_000 },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new MazeRunnerGame(ctx);
  },
};

export default gameModule;
