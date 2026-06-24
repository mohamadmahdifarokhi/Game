/**
 * Word Guess (gameId: word-guess, category: word).
 *
 * A Wordle-style deduction game: guess the hidden 5-letter word in six tries.
 * After each guess, tiles flag exact (green) and present (amber) letters. Solve
 * for a big bonus that scales with remaining guesses. The secret word is chosen
 * from a built-in list via the seeded `ctx.rng`.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const META: GameModule['meta'] = {
  id: 'word-guess',
  name: 'Word Guess',
  category: 'word',
  scoreRange: { min: 0, max: 10000 },
  higherIsBetter: true,
};

const WORDS = [
  'crane', 'slate', 'pride', 'flame', 'ghost', 'brick', 'shine', 'plant',
  'chair', 'globe', 'storm', 'frost', 'mango', 'pearl', 'quilt', 'realm',
  'tiger', 'vapor', 'whale', 'zebra', 'arrow',
  'beach', 'cloud', 'dwarf', 'eagle', 'fairy', 'grape', 'honey', 'ivory',
];
const VALID = new Set([...WORDS, 'about', 'other', 'which', 'their', 'there', 'sound', 'water', 'words', 'stone', 'rinse']);
const MAX_GUESSES = 6;
const LEN = 5;

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const secret = WORDS[Math.floor(rng() * WORDS.length)];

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

  const gridEl = document.createElement('div');
  gridEl.style.cssText = `display:grid;grid-template-rows:repeat(${MAX_GUESSES},1fr);gap:6px;`;
  root.appendChild(gridEl);

  const form = document.createElement('form');
  form.style.cssText = 'display:flex;gap:8px;width:min(320px,90vw);';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = LEN;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'guess');
  input.style.cssText = [
    'flex:1',
    'padding:12px',
    'border:none',
    'border-radius:10px',
    'font-size:18px',
    'letter-spacing:4px',
    'text-transform:uppercase',
    'outline:none',
    `color:${PALETTE.white}`,
    'background:rgba(255,255,255,0.06)',
    `box-shadow:inset 0 0 0 1px ${withAlpha(PALETTE.cyan, 0.4)}`,
  ].join(';');
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = 'Guess';
  submit.style.cssText = [
    'padding:12px 18px',
    'border:none',
    'border-radius:10px',
    'font-weight:800',
    'cursor:pointer',
    `color:${PALETTE.bgTop}`,
    `background:linear-gradient(95deg,${PALETTE.cyan},${PALETTE.violet})`,
  ].join(';');
  form.append(input, submit);
  root.appendChild(form);

  const guesses: string[] = [];
  let over = false;

  const finish = (solved: boolean): void => {
    if (over) return;
    over = true;
    input.disabled = true;
    submit.disabled = true;
    const score = solved ? 1000 + (MAX_GUESSES - guesses.length) * 1500 : 0;
    status.textContent = solved ? 'Solved! 🎉' : `It was ${secret.toUpperCase()}`;
    onScore(score);
    onGameOver({ score });
  };

  const scoreLetters = (guess: string): string[] => {
    const result = new Array<string>(LEN).fill('absent');
    const counts = new Map<string, number>();
    for (const ch of secret) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    for (let i = 0; i < LEN; i += 1) {
      if (guess[i] === secret[i]) {
        result[i] = 'correct';
        counts.set(guess[i], (counts.get(guess[i]) ?? 0) - 1);
      }
    }
    for (let i = 0; i < LEN; i += 1) {
      if (result[i] === 'correct') continue;
      const left = counts.get(guess[i]) ?? 0;
      if (left > 0) {
        result[i] = 'present';
        counts.set(guess[i], left - 1);
      }
    }
    return result;
  };

  const render = (): void => {
    if (!over) status.textContent = `Guess ${guesses.length + 1}/${MAX_GUESSES}`;
    gridEl.replaceChildren();
    for (let r = 0; r < MAX_GUESSES; r += 1) {
      const row = document.createElement('div');
      row.style.cssText = `display:grid;grid-template-columns:repeat(${LEN},44px);gap:6px;`;
      const guess = guesses[r];
      const flags = guess ? scoreLetters(guess) : null;
      for (let c = 0; c < LEN; c += 1) {
        const tile = document.createElement('div');
        const ch = guess ? guess[c].toUpperCase() : '';
        let bg = withAlpha(PALETTE.white, 0.05);
        if (flags) {
          bg =
            flags[c] === 'correct'
              ? PALETTE.green
              : flags[c] === 'present'
                ? PALETTE.amber
                : withAlpha(PALETTE.ink, 0.5);
        }
        tile.textContent = ch;
        tile.style.cssText = [
          'width:44px',
          'height:44px',
          'display:flex',
          'align-items:center',
          'justify-content:center',
          'font-size:22px',
          'font-weight:800',
          'border-radius:8px',
          `color:${PALETTE.white}`,
          `background:${bg}`,
        ].join(';');
        row.appendChild(tile);
      }
      gridEl.appendChild(row);
    }
  };

  const onSubmit = (e: Event): void => {
    e.preventDefault();
    if (over) return;
    const guess = input.value.trim().toLowerCase();
    input.value = '';
    if (guess.length !== LEN || !VALID.has(guess)) {
      status.textContent = 'Not in word list';
      return;
    }
    guesses.push(guess);
    render();
    if (guess === secret) {
      finish(true);
    } else if (guesses.length >= MAX_GUESSES) {
      finish(false);
    }
  };
  form.addEventListener('submit', onSubmit);

  container.replaceChildren(root);
  render();
  onReady();

  return {
    pause(): void {},
    resume(): void {},
    destroy(): void {
      over = true;
      form.removeEventListener('submit', onSubmit);
      container.replaceChildren();
    },
  };
}

const wordGuess: GameModule = { meta: META, mount };
export default wordGuess;
