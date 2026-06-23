/**
 * Word Chain (gameId: word-chain, category: word).
 *
 * Form valid words from a rolling set of letters before the timer expires
 * (design "The 20 Launch Games" #10). Score rewards each accepted word by its
 * length; higher is better. A small built-in dictionary keeps the chunk tiny
 * and the validation deterministic.
 *
 * Implemented as its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). Lightweight DOM game: the letter rack is dealt from the engine's
 * seeded RNG (fairness/replays), `onReady` fires on mount, `onScore` streams
 * the running total, and `onGameOver` ends the session when time runs out.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const GAME_DURATION_MS = 60_000;
const TICK_MS = 1_000;
const RACK_SIZE = 7;
const VOWELS = 'aeiou';
const CONSONANTS = 'bcdfghjklmnpqrstvwxyz';

// Small built-in dictionary keeps the chunk lightweight and validation offline.
const DICTIONARY = new Set([
  'cat', 'dog', 'sun', 'run', 'rain', 'star', 'note', 'tone', 'stone', 'rose',
  'tear', 'rate', 'tale', 'late', 'seat', 'east', 'team', 'meat', 'mean', 'name',
  'game', 'tame', 'time', 'lime', 'line', 'mine', 'dine', 'side', 'ride', 'rise',
  'wise', 'wine', 'nice', 'rice', 'race', 'care', 'cart', 'dart', 'part', 'part',
  'port', 'sort', 'sore', 'core', 'code', 'mode', 'made', 'mad', 'sad', 'tan',
  'ten', 'net', 'set', 'sit', 'sip', 'tip', 'top', 'pot', 'pit', 'pat',
  'tea', 'sea', 'ear', 'are', 'art', 'rat', 'tar', 'oat', 'eat', 'ate',
]);

const meta: GameModule['meta'] = {
  id: 'word-chain',
  name: 'Word Chain',
  category: 'word',
  scoreRange: { min: 0, max: 9999 },
  higherIsBetter: true,
};

function dealRack(rng: () => number): string[] {
  const rack: string[] = [];
  // Guarantee at least two vowels so words are formable.
  for (let i = 0; i < 2; i += 1) {
    rack.push(VOWELS[Math.floor(rng() * VOWELS.length)]);
  }
  while (rack.length < RACK_SIZE) {
    rack.push(CONSONANTS[Math.floor(rng() * CONSONANTS.length)]);
  }
  // Shuffle the rack so vowels are not always first.
  for (let i = rack.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [rack[i], rack[j]] = [rack[j], rack[i]];
  }
  return rack;
}

/** A word is valid if it is in the dictionary AND buildable from the rack. */
export function isValidWord(word: string, rack: readonly string[], dictionary: ReadonlySet<string>): boolean {
  const normalized = word.trim().toLowerCase();
  if (normalized.length < 3 || !dictionary.has(normalized)) {
    return false;
  }
  const available = new Map<string, number>();
  for (const letter of rack) {
    available.set(letter, (available.get(letter) ?? 0) + 1);
  }
  for (const letter of normalized) {
    const count = available.get(letter) ?? 0;
    if (count <= 0) {
      return false;
    }
    available.set(letter, count - 1);
  }
  return true;
}

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const rack = dealRack(rng);

  const root = document.createElement('div');
  root.className = 'word-chain';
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
  status.className = 'word-chain__status';
  status.style.cssText = [
    'font-size:18px',
    'font-weight:800',
    'letter-spacing:0.3px',
    `color:${PALETTE.white}`,
    `text-shadow:0 0 12px ${withAlpha(PALETTE.lime, 0.5)}`,
  ].join(';');
  root.appendChild(status);

  const rackEl = document.createElement('div');
  rackEl.className = 'word-chain__rack';
  rackEl.textContent = rack.join(' ').toUpperCase();
  rackEl.style.cssText = [
    'font-size:30px',
    'font-weight:800',
    'letter-spacing:8px',
    'padding:14px 22px',
    'border-radius:16px',
    `color:${PALETTE.cyan}`,
    'background:linear-gradient(160deg,#1c2347,#111634)',
    `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.cyan, 0.3)}, 0 0 22px ${withAlpha(PALETTE.cyan, 0.35)}`,
    `text-shadow:0 0 14px ${withAlpha(PALETTE.cyan, 0.7)}`,
  ].join(';');
  root.appendChild(rackEl);

  const form = document.createElement('form');
  form.className = 'word-chain__form';
  form.style.cssText = ['display:flex', 'gap:10px', 'width:min(360px,100%)'].join(';');
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'word-chain__input';
  input.setAttribute('aria-label', 'word entry');
  input.autocomplete = 'off';
  input.style.cssText = [
    'flex:1',
    'padding:12px 14px',
    'border:none',
    'border-radius:12px',
    'font-size:16px',
    'outline:none',
    `color:${PALETTE.white}`,
    'background:rgba(255,255,255,0.06)',
    `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.violet, 0.4)}`,
  ].join(';');
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = 'Submit';
  submit.style.cssText = [
    'padding:12px 18px',
    'border:none',
    'border-radius:12px',
    'font-size:16px',
    'font-weight:800',
    'cursor:pointer',
    `color:${PALETTE.white}`,
    `background:linear-gradient(160deg,${withAlpha(PALETTE.violet, 0.85)},${withAlpha(PALETTE.pink, 0.7)})`,
    `box-shadow:0 0 20px ${withAlpha(PALETTE.violet, 0.6)}`,
  ].join(';');
  form.append(input, submit);
  root.appendChild(form);

  let score = 0;
  let timeLeftMs = GAME_DURATION_MS;
  let over = false;
  const used = new Set<string>();
  let intervalHandle: ReturnType<typeof setInterval> | null = null;

  function renderStatus(message = ''): void {
    const seconds = Math.ceil(timeLeftMs / 1000);
    status.textContent = `Score ${score} · ${seconds}s${message ? ` · ${message}` : ''}`;
  }

  function submitWord(): void {
    if (over) {
      return;
    }
    const word = input.value.trim().toLowerCase();
    input.value = '';
    if (used.has(word)) {
      renderStatus('already used');
      return;
    }
    if (isValidWord(word, rack, DICTIONARY)) {
      used.add(word);
      score += word.length;
      onScore(score);
      renderStatus('+' + word.length);
    } else {
      renderStatus('invalid');
    }
  }

  function onSubmit(event: Event): void {
    event.preventDefault();
    submitWord();
  }
  form.addEventListener('submit', onSubmit);

  function finish(): void {
    if (over) {
      return;
    }
    over = true;
    if (intervalHandle !== null) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
    input.disabled = true;
    submit.disabled = true;
    renderStatus('time!');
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
      form.removeEventListener('submit', onSubmit);
      if (intervalHandle !== null) {
        clearInterval(intervalHandle);
        intervalHandle = null;
      }
      container.replaceChildren();
    },
  };
}

const wordChain: GameModule = { meta, mount };

export default wordChain;
