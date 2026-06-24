/**
 * Typing Sprint (gameId: typing-sprint, category: word).
 *
 * Words scroll up one at a time; type each word and press space/enter before
 * the timer expires to bank it. Each correct word adds points scaled by length
 * and remaining time. The word stream comes from the seeded `ctx.rng`. The run
 * ends when the round timer hits zero.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'typing-sprint',
  name: 'Typing Sprint',
  category: 'word',
  scoreRange: { min: 0, max: 100000 },
  higherIsBetter: true,
};

const WORDS = [
  'quick', 'brown', 'jumps', 'lazy', 'river', 'cloud', 'stone', 'flame',
  'bright', 'sprint', 'galaxy', 'pixel', 'rocket', 'frozen', 'shadow', 'thunder',
  'crystal', 'voyage', 'meadow', 'puzzle', 'rhythm', 'orbit', 'cipher', 'nebula',
];
const ROUND_MS = 45_000;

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
  status.style.cssText = 'font-size:18px;font-weight:800;';
  root.appendChild(status);

  const wordEl = document.createElement('div');
  wordEl.style.cssText = [
    'font-size:40px',
    'font-weight:800',
    'letter-spacing:3px',
    `color:${PALETTE.cyan}`,
    `text-shadow:0 0 16px ${withAlpha(PALETTE.cyan, 0.6)}`,
    'min-height:50px',
  ].join(';');
  root.appendChild(wordEl);

  const input = document.createElement('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'type the word');
  input.style.cssText = [
    'width:min(320px,90vw)',
    'padding:14px',
    'border:none',
    'border-radius:12px',
    'font-size:20px',
    'text-align:center',
    'outline:none',
    `color:${PALETTE.white}`,
    'background:rgba(255,255,255,0.06)',
    `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.violet, 0.4)}`,
  ].join(';');
  root.appendChild(input);

  let current = '';
  let score = 0;
  let streak = 0;
  let remainingMs = ROUND_MS;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const nextWord = (): void => {
    current = WORDS[Math.floor(rng() * WORDS.length)];
    wordEl.textContent = current.toUpperCase();
    input.value = '';
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    input.disabled = true;
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over
      ? `Game over · ${score}`
      : `Score ${score} · ${(remainingMs / 1000).toFixed(0)}s${streak > 1 ? ` · ${streak}x` : ''}`;
    // Highlight matching prefix.
    const typed = input.value.toLowerCase();
    if (current.startsWith(typed)) {
      input.style.boxShadow = `inset 0 0 0 1px ${withAlpha(PALETTE.lime, 0.6)}`;
    } else {
      input.style.boxShadow = `inset 0 0 0 1px ${withAlpha(PALETTE.red, 0.6)}`;
    }
  };

  const onInput = (): void => {
    if (over) return;
    const typed = input.value.trim().toLowerCase();
    if (typed === current) {
      streak += 1;
      score += current.length * 10 + Math.floor(remainingMs / 1000) + streak * 5;
      onScore(score);
      nextWord();
    } else if (!current.startsWith(input.value.toLowerCase())) {
      streak = 0;
    }
    render();
  };
  input.addEventListener('input', onInput);

  nextWord();
  container.replaceChildren(root);
  render();
  onReady();
  // Focus so typing works immediately (no-op in headless tests).
  try {
    input.focus();
  } catch {
    /* ignore */
  }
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
    pause(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
    resume(): void {
      if (!over && timer === null) {
        timer = setInterval(() => {
          if (over) return;
          remainingMs -= 250;
          if (remainingMs <= 0) finish();
          else render();
        }, 250);
      }
    },
    destroy(): void {
      over = true;
      input.removeEventListener('input', onInput);
      if (timer !== null) clearInterval(timer);
      container.replaceChildren();
    },
  };
}

const typingSprint: GameModule = { meta: META, mount };
export default typingSprint;
