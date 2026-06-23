/**
 * Simon Says (gameId: simon-says, category: memory).
 *
 * Repeat the growing sequence of color pads; each correct full repeat extends
 * the sequence by one (design "The 20 Launch Games" #16). Score is the longest
 * sequence reproduced; higher is better.
 *
 * Implemented as its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). Lightweight DOM game: the sequence is generated from the engine's
 * seeded RNG (fairness/replays), `onReady` fires on mount, `onScore` streams
 * the current sequence length, and `onGameOver` ends the session.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const PAD_COUNT = 4;
const MAX_SEQUENCE = 64;
const FLASH_MS = 400;
const GAP_MS = 200;
const PAD_LABELS = ['green', 'red', 'yellow', 'blue'];

const meta: GameModule['meta'] = {
  id: 'simon-says',
  name: 'Simon Says',
  category: 'memory',
  scoreRange: { min: 0, max: MAX_SEQUENCE },
  higherIsBetter: true,
};

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.className = 'simon-says';
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:20px',
    'padding:24px',
    'box-sizing:border-box',
    'width:100%',
    'height:100%',
    'background:linear-gradient(160deg,#0b1020,#161a35)',
    "font-family:'Segoe UI',system-ui,sans-serif",
    `color:${PALETTE.white}`,
  ].join(';');

  const status = document.createElement('div');
  status.className = 'simon-says__status';
  status.style.cssText = [
    'font-size:18px',
    'font-weight:800',
    'letter-spacing:0.3px',
    `color:${PALETTE.white}`,
    `text-shadow:0 0 12px ${withAlpha(PALETTE.violet, 0.5)}`,
  ].join(';');
  root.appendChild(status);

  const padWrap = document.createElement('div');
  padWrap.className = 'simon-says__pads';
  padWrap.style.cssText = [
    'display:grid',
    'grid-template-columns:repeat(2,1fr)',
    'gap:16px',
    'width:min(320px,100%)',
  ].join(';');
  root.appendChild(padWrap);

  // Neon accent per pad (matches the green/red/yellow/blue labels).
  const PAD_COLORS = [PALETTE.green, PALETTE.red, PALETTE.amber, PALETTE.blue];

  function stylePadIdle(button: HTMLButtonElement, accent: string): void {
    button.style.cssText = [
      'aspect-ratio:1/1',
      'border:none',
      'border-radius:18px',
      'cursor:pointer',
      `background:linear-gradient(160deg,${withAlpha(accent, 0.28)},${withAlpha(accent, 0.08)})`,
      `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.4)}, 0 6px 16px rgba(0,0,0,0.45)`,
      'transition:transform 120ms ease, box-shadow 160ms ease',
      'transform:scale(1)',
    ].join(';');
  }

  function stylePadActive(button: HTMLButtonElement, accent: string): void {
    button.style.cssText = [
      'aspect-ratio:1/1',
      'border:none',
      'border-radius:18px',
      'cursor:pointer',
      `background:linear-gradient(160deg,${withAlpha(accent, 0.85)},${withAlpha(accent, 0.45)})`,
      `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.95)}, 0 0 28px ${withAlpha(accent, 0.85)}`,
      'transition:transform 120ms ease, box-shadow 160ms ease',
      'transform:scale(1.05)',
    ].join(';');
  }

  const sequence: number[] = [];
  let inputIndex = 0;
  let acceptingInput = false;
  let score = 0;
  let over = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const pads = Array.from({ length: PAD_COUNT }, (_unused, pad) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'simon-says__pad';
    button.dataset.pad = String(pad);
    button.setAttribute('aria-label', PAD_LABELS[pad]);
    stylePadIdle(button, PAD_COLORS[pad]);
    button.addEventListener('click', () => onPadPress(pad));
    padWrap.appendChild(button);
    return button;
  });

  function schedule(fn: () => void, delay: number): void {
    const handle = setTimeout(() => {
      timers.delete(handle);
      if (!over) {
        fn();
      }
    }, delay);
    timers.add(handle);
  }

  function clearTimers(): void {
    for (const handle of timers) {
      clearTimeout(handle);
    }
    timers.clear();
  }

  function renderStatus(text: string): void {
    status.textContent = `Score ${score} · ${text}`;
  }

  function flash(pad: number): void {
    pads[pad].classList.add('simon-says__pad--active');
    stylePadActive(pads[pad], PAD_COLORS[pad]);
    schedule(() => {
      pads[pad].classList.remove('simon-says__pad--active');
      stylePadIdle(pads[pad], PAD_COLORS[pad]);
    }, FLASH_MS);
  }

  function playSequence(): void {
    acceptingInput = false;
    inputIndex = 0;
    renderStatus('watch');
    sequence.forEach((pad, step) => {
      const start = step * (FLASH_MS + GAP_MS);
      schedule(() => flash(pad), start);
    });
    schedule(() => {
      acceptingInput = true;
      renderStatus('your turn');
    }, sequence.length * (FLASH_MS + GAP_MS));
  }

  function nextRound(): void {
    if (sequence.length >= MAX_SEQUENCE) {
      finish();
      return;
    }
    sequence.push(Math.floor(rng() * PAD_COUNT));
    playSequence();
  }

  function onPadPress(pad: number): void {
    if (over || !acceptingInput) {
      return;
    }
    flash(pad);

    if (pad !== sequence[inputIndex]) {
      finish();
      return;
    }

    inputIndex += 1;
    if (inputIndex === sequence.length) {
      score = sequence.length;
      onScore(score);
      acceptingInput = false;
      schedule(nextRound, FLASH_MS + GAP_MS);
    }
  }

  function finish(): void {
    if (over) {
      return;
    }
    over = true;
    acceptingInput = false;
    clearTimers();
    renderStatus('game over');
    onGameOver({ score });
  }

  container.replaceChildren(root);
  renderStatus('watch');
  onReady();
  schedule(nextRound, GAP_MS);

  return {
    pause(): void {
      acceptingInput = false;
    },
    resume(): void {
      if (!over) {
        acceptingInput = true;
      }
    },
    destroy(): void {
      over = true;
      acceptingInput = false;
      clearTimers();
      container.replaceChildren();
    },
  };
}

const simonSays: GameModule = { meta, mount };

export default simonSays;
