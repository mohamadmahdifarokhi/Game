/**
 * Math Blitz — puzzle game (catalog id `math-blitz`).
 *
 * Code-split `GameModule` chunk: answer as many arithmetic problems as possible
 * before a short countdown expires. The score is the count of correct answers.
 * The problem stream comes from the engine-provided seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';
import {
  type BlitzState,
  type Problem,
  answer as applyAnswer,
  generateProblem,
  initialState,
} from './logic';

const ROUND_MS = 30_000;
const TICK_MS = 100;

class MathBlitzGame implements GameInstance {
  private state: BlitzState = initialState();
  private problem: Problem;
  private remainingMs = ROUND_MS;
  private timer: ReturnType<typeof setInterval> | null = null;
  private over = false;
  private paused = false;

  private readonly root: HTMLElement;
  private readonly questionEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly timeEl: HTMLElement;
  private readonly choicesEl: HTMLElement;

  constructor(private readonly ctx: GameContext) {
    this.problem = generateProblem(ctx.rng);

    this.root = document.createElement('div');
    this.root.className = 'mblitz-root';
    this.root.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:18px',
      'padding:28px 24px',
      'border-radius:20px',
      'font-family:"Segoe UI",system-ui,sans-serif',
      'user-select:none',
      `background:linear-gradient(160deg,${PALETTE.bgTop},${PALETTE.bgBottom})`,
      `color:${PALETTE.white}`,
      `box-shadow:0 18px 48px rgba(0,0,0,0.55),0 0 0 1px ${withAlpha(PALETTE.indigo, 0.35)}`,
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = [
      'display:flex',
      'gap:24px',
      'font-size:16px',
      'font-weight:700',
      'letter-spacing:0.5px',
    ].join(';');
    this.scoreEl = document.createElement('span');
    this.scoreEl.style.cssText = [
      'padding:6px 14px',
      'border-radius:999px',
      `background:${withAlpha(PALETTE.cyan, 0.12)}`,
      `color:${PALETTE.cyan}`,
      `box-shadow:0 0 14px ${withAlpha(PALETTE.cyan, 0.35)}`,
    ].join(';');
    this.timeEl = document.createElement('span');
    this.timeEl.style.cssText = [
      'padding:6px 14px',
      'border-radius:999px',
      `background:${withAlpha(PALETTE.amber, 0.12)}`,
      `color:${PALETTE.amber}`,
      `box-shadow:0 0 14px ${withAlpha(PALETTE.amber, 0.35)}`,
    ].join(';');
    header.append(this.scoreEl, this.timeEl);

    this.questionEl = document.createElement('div');
    this.questionEl.style.cssText = [
      'font-size:44px',
      'font-weight:800',
      `color:${PALETTE.white}`,
      `text-shadow:0 0 18px ${withAlpha(PALETTE.violet, 0.7)}`,
      'letter-spacing:1px',
    ].join(';');

    this.choicesEl = document.createElement('div');
    this.choicesEl.style.cssText = 'display:grid;grid-template-columns:repeat(2,120px);gap:14px;';

    this.root.append(header, this.questionEl, this.choicesEl);
    ctx.container.appendChild(this.root);

    this.render();
    this.startTimer();
    ctx.onReady();
  }

  private startTimer(): void {
    this.timer = setInterval(() => {
      if (this.paused || this.over) {
        return;
      }
      this.remainingMs -= TICK_MS;
      if (this.remainingMs <= 0) {
        this.remainingMs = 0;
        this.finish();
      }
      this.renderHeader();
    }, TICK_MS);
  }

  private choose(choice: number): void {
    if (this.over || this.paused) {
      return;
    }
    this.state = applyAnswer(this.state, choice, this.problem);
    this.ctx.onScore(this.state.score);
    this.problem = generateProblem(this.ctx.rng);
    this.render();
  }

  private finish(): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.stopTimer();
    this.ctx.onGameOver({ score: this.state.score });
  }

  private renderHeader(): void {
    this.scoreEl.textContent = `Score: ${this.state.score}`;
    this.timeEl.textContent = `Time: ${(this.remainingMs / 1000).toFixed(1)}s`;
  }

  private render(): void {
    this.renderHeader();
    this.questionEl.textContent = `${this.problem.a} ${this.problem.operator} ${this.problem.b} = ?`;
    this.choicesEl.replaceChildren();
    let i = 0;
    for (const choice of this.problem.choices) {
      const accent = [PALETTE.cyan, PALETTE.violet, PALETTE.pink, PALETTE.lime][i % 4];
      i += 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = String(choice);
      btn.style.cssText = [
        'padding:16px',
        'font-size:24px',
        'font-weight:800',
        'border:none',
        'border-radius:14px',
        'cursor:pointer',
        'transition:transform 0.08s ease,box-shadow 0.15s ease',
        `color:${PALETTE.white}`,
        `background:linear-gradient(150deg,${withAlpha(accent, 0.9)},${withAlpha(accent, 0.55)})`,
        `box-shadow:0 0 18px ${withAlpha(accent, 0.5)},inset 0 0 0 1px ${withAlpha(PALETTE.white, 0.15)}`,
      ].join(';');
      btn.addEventListener('click', () => this.choose(choice));
      this.choicesEl.appendChild(btn);
    }
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  destroy(): void {
    this.stopTimer();
    this.root.remove();
  }
}

const gameModule: GameModule = {
  meta: {
    id: 'math-blitz',
    name: 'Math Blitz',
    category: 'puzzle',
    // Score is the number of correct answers within the round.
    scoreRange: { min: 0, max: 500 },
    higherIsBetter: true,
  },
  mount(ctx: GameContext): GameInstance {
    return new MathBlitzGame(ctx);
  },
};

export default gameModule;
