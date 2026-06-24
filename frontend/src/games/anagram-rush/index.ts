/**
 * Anagram Rush (gameId: anagram-rush, category: word).
 *
 * Scrambled letters of a hidden word appear; tap them in order to unscramble it
 * before the timer runs out. Each solved word adds points and a fresh scramble.
 * Words are chosen from a built-in list via the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'anagram-rush',
  name: 'Anagram Rush',
  category: 'word',
  scoreRange: { min: 0, max: 50000 },
  higherIsBetter: true,
};

const WORDS = [
  'planet', 'rocket', 'garden', 'pencil', 'window', 'orange', 'silver',
  'forest', 'castle', 'dragon', 'island', 'guitar', 'jungle', 'magnet',
  'pirate', 'rabbit', 'sunset', 'turtle', 'violet', 'wizard', 'anchor',
  'bridge', 'candle', 'dolphin', 'feather', 'harbor',
];
const ROUND_MS = 60_000;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:16px',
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

  const answerEl = document.createElement('div');
  answerEl.style.cssText = [
    'min-height:44px',
    'font-size:28px',
    'font-weight:800',
    'letter-spacing:6px',
    `color:${PALETTE.lime}`,
    `text-shadow:0 0 14px ${withAlpha(PALETTE.lime, 0.6)}`,
  ].join(';');
  root.appendChild(answerEl);

  const rackEl = document.createElement('div');
  rackEl.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;justify-content:center;';
  root.appendChild(rackEl);

  let word = '';
  let scrambled: string[] = [];
  let picked: number[] = [];
  let score = 0;
  let remainingMs = ROUND_MS;
  let over = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const scramble = (w: string): string[] => {
    const arr = w.split('');
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    // Avoid an accidental already-solved scramble.
    if (arr.join('') === w && w.length > 1) {
      [arr[0], arr[1]] = [arr[1], arr[0]];
    }
    return arr;
  };

  const newRound = (): void => {
    word = WORDS[Math.floor(rng() * WORDS.length)];
    scrambled = scramble(word);
    picked = [];
    render();
  };

  const finish = (): void => {
    if (over) return;
    over = true;
    if (timer !== null) clearInterval(timer);
    onGameOver({ score });
  };

  const render = (): void => {
    status.textContent = over
      ? `Game over · ${score}`
      : `Score ${score} · ${(remainingMs / 1000).toFixed(0)}s`;
    answerEl.textContent = picked.map((i) => scrambled[i].toUpperCase()).join('');
    rackEl.replaceChildren();
    scrambled.forEach((ch, i) => {
      const used = picked.includes(i);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.textContent = ch.toUpperCase();
      tile.disabled = used;
      const accent = used ? PALETTE.ink : PALETTE.cyan;
      tile.style.cssText = [
        'width:46px',
        'height:46px',
        'font-size:22px',
        'font-weight:800',
        'border:none',
        'border-radius:10px',
        used ? 'cursor:default' : 'cursor:pointer',
        used ? 'opacity:0.35' : 'opacity:1',
        `color:${PALETTE.white}`,
        `background:${withAlpha(accent, 0.25)}`,
        `box-shadow:inset 0 0 0 1px ${withAlpha(accent, 0.5)}`,
      ].join(';');
      tile.addEventListener('click', () => pick(i));
      rackEl.appendChild(tile);
    });
  };

  const pick = (i: number): void => {
    if (over || picked.includes(i)) return;
    picked.push(i);
    const current = picked.map((p) => scrambled[p]).join('');
    if (current.length === word.length) {
      if (current === word) {
        score += 100 + word.length * 50;
        onScore(score);
        newRound();
      } else {
        // Wrong arrangement: reset the picks for another try.
        picked = [];
      }
    }
    render();
  };

  newRound();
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
      if (timer !== null) clearInterval(timer);
      container.replaceChildren();
    },
  };
}

const anagramRush: GameModule = { meta: META, mount };
export default anagramRush;
