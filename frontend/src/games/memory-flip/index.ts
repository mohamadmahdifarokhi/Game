/**
 * Memory Flip (gameId: memory-flip, category: memory).
 *
 * Flip cards two at a time and match pairs before the timer runs out
 * (design "The 20 Launch Games" #6). Score rewards matched pairs plus a
 * time bonus for finishing the board early; higher is better.
 *
 * Implemented as its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). It is a lightweight DOM game: it uses the engine-provided seeded
 * RNG for the board layout (fairness/replays), calls `onReady` once mounted
 * (Req 3.1/4.1 baseline), streams the live score via `onScore` (Req 3.3), and
 * ends the session through `onGameOver` (Req 3.3).
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const GAME_DURATION_MS = 60_000;
const TICK_MS = 1_000;
const PAIRS = 6;
const MATCH_POINTS = 100;
const TIME_BONUS_PER_SECOND = 5;
const MISMATCH_HIDE_MS = 700;
const SYMBOLS = ['🍎', '🍌', '🍇', '🍒', '🥝', '🍑', '🍍', '🍓'];

const meta: GameModule['meta'] = {
  id: 'memory-flip',
  name: 'Memory Flip',
  category: 'memory',
  scoreRange: { min: 0, max: PAIRS * MATCH_POINTS + (GAME_DURATION_MS / 1000) * TIME_BONUS_PER_SECOND },
  higherIsBetter: true,
};

/** Fisher-Yates shuffle driven by the engine's seeded RNG (deterministic). */
function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const deck = shuffle(
    SYMBOLS.slice(0, PAIRS).flatMap((symbol) => [symbol, symbol]),
    rng,
  );

  const root = document.createElement('div');
  root.className = 'memory-flip';
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:18px',
    'padding:24px',
    'box-sizing:border-box',
    'width:100%',
    'height:100%',
    'background:linear-gradient(160deg,#0b1020,#161a35)',
    "font-family:'Segoe UI',system-ui,sans-serif",
    `color:${PALETTE.white}`,
  ].join(';');

  const status = document.createElement('div');
  status.className = 'memory-flip__status';
  status.style.cssText = [
    'font-size:18px',
    'font-weight:800',
    'letter-spacing:0.3px',
    `color:${PALETTE.white}`,
    `text-shadow:0 0 12px ${withAlpha(PALETTE.cyan, 0.5)}`,
  ].join(';');
  root.appendChild(status);

  const board = document.createElement('div');
  board.className = 'memory-flip__board';
  board.style.cssText = [
    'display:grid',
    'grid-template-columns:repeat(4,1fr)',
    'gap:12px',
    'width:min(360px,100%)',
  ].join(';');
  root.appendChild(board);

  // Per-card accent colour from the neon palette (visual only).
  const CARD_ACCENTS = [
    PALETTE.cyan,
    PALETTE.violet,
    PALETTE.pink,
    PALETTE.amber,
    PALETTE.lime,
    PALETTE.blue,
  ];

  function styleCardDown(button: HTMLButtonElement): void {
    button.style.cssText = [
      'aspect-ratio:1/1',
      'border:none',
      'border-radius:14px',
      'font-size:28px',
      'cursor:pointer',
      'background:linear-gradient(160deg,#1c2347,#111634)',
      `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.cyan, 0.25)}, 0 6px 16px rgba(0,0,0,0.45)`,
      'transition:transform 120ms ease, box-shadow 160ms ease',
      'transform:scale(1)',
    ].join(';');
  }

  function styleCardUp(button: HTMLButtonElement, accent: string): void {
    button.style.cssText = [
      'aspect-ratio:1/1',
      'border:none',
      'border-radius:14px',
      'font-size:28px',
      'cursor:default',
      `background:linear-gradient(160deg,${withAlpha(accent, 0.35)},${withAlpha(accent, 0.12)})`,
      `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.7)}, 0 0 18px ${withAlpha(accent, 0.55)}`,
      'transition:transform 120ms ease, box-shadow 160ms ease',
      'transform:scale(1.04)',
    ].join(';');
  }

  function styleCardMatched(button: HTMLButtonElement, accent: string): void {
    button.style.cssText = [
      'aspect-ratio:1/1',
      'border:none',
      'border-radius:14px',
      'font-size:28px',
      'cursor:default',
      `background:linear-gradient(160deg,${withAlpha(PALETTE.green, 0.4)},${withAlpha(accent, 0.15)})`,
      `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.green, 0.8)}, 0 0 22px ${withAlpha(PALETTE.green, 0.6)}`,
      'transition:transform 120ms ease, box-shadow 160ms ease',
      'transform:scale(1)',
    ].join(';');
  }

  let score = 0;
  let matched = 0;
  let timeLeftMs = GAME_DURATION_MS;
  let firstIndex: number | null = null;
  let busy = false;
  let over = false;
  let intervalHandle: ReturnType<typeof setInterval> | null = null;
  let hideHandle: ReturnType<typeof setTimeout> | null = null;

  const cards = deck.map((symbol, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'memory-flip__card';
    button.dataset.symbol = symbol;
    button.dataset.index = String(index);
    button.setAttribute('aria-label', `card ${index + 1}`);
    button.textContent = '';
    styleCardDown(button);
    button.addEventListener('click', () => onCardClick(index));
    board.appendChild(button);
    return button;
  });

  function renderStatus(): void {
    const seconds = Math.ceil(timeLeftMs / 1000);
    status.textContent = `Score ${score} · ${matched}/${PAIRS} pairs · ${seconds}s`;
  }

  function reveal(index: number): void {
    cards[index].textContent = deck[index];
    cards[index].classList.add('memory-flip__card--up');
    styleCardUp(cards[index], CARD_ACCENTS[index % CARD_ACCENTS.length]);
    cards[index].disabled = true;
  }

  function hide(index: number): void {
    cards[index].textContent = '';
    cards[index].classList.remove('memory-flip__card--up');
    styleCardDown(cards[index]);
    cards[index].disabled = false;
  }

  function onCardClick(index: number): void {
    if (over || busy || index === firstIndex) {
      return;
    }
    reveal(index);

    if (firstIndex === null) {
      firstIndex = index;
      return;
    }

    const first = firstIndex;
    if (deck[first] === deck[index]) {
      matched += 1;
      score += MATCH_POINTS;
      cards[first].classList.add('memory-flip__card--matched');
      cards[index].classList.add('memory-flip__card--matched');
      styleCardMatched(cards[first], CARD_ACCENTS[first % CARD_ACCENTS.length]);
      styleCardMatched(cards[index], CARD_ACCENTS[index % CARD_ACCENTS.length]);
      firstIndex = null;
      onScore(score);
      renderStatus();
      if (matched === PAIRS) {
        finish();
      }
      return;
    }

    busy = true;
    hideHandle = setTimeout(() => {
      hide(first);
      hide(index);
      firstIndex = null;
      busy = false;
    }, MISMATCH_HIDE_MS);
  }

  function finish(): void {
    if (over) {
      return;
    }
    over = true;
    if (intervalHandle !== null) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
    if (hideHandle !== null) {
      clearTimeout(hideHandle);
      hideHandle = null;
    }
    if (matched === PAIRS) {
      score += Math.floor(timeLeftMs / 1000) * TIME_BONUS_PER_SECOND;
      onScore(score);
    }
    renderStatus();
    onGameOver({ score });
  }

  function tick(): void {
    if (over) {
      return;
    }
    timeLeftMs = Math.max(0, timeLeftMs - TICK_MS);
    renderStatus();
    if (timeLeftMs <= 0) {
      finish();
    }
  }

  container.replaceChildren(root);
  renderStatus();
  onReady();
  intervalHandle = setInterval(tick, TICK_MS);

  return {
    pause(): void {
      if (intervalHandle !== null) {
        clearInterval(intervalHandle);
        intervalHandle = null;
      }
    },
    resume(): void {
      if (!over && intervalHandle === null) {
        intervalHandle = setInterval(tick, TICK_MS);
      }
    },
    destroy(): void {
      over = true;
      if (intervalHandle !== null) {
        clearInterval(intervalHandle);
        intervalHandle = null;
      }
      if (hideHandle !== null) {
        clearTimeout(hideHandle);
        hideHandle = null;
      }
      container.replaceChildren();
    },
  };
}

const memoryFlip: GameModule = { meta, mount };

export default memoryFlip;
