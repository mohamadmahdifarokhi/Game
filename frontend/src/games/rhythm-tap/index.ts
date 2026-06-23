/**
 * Rhythm Tap (gameId: rhythm-tap, category: rhythm).
 *
 * Notes fall down lanes and the player taps the matching lane as each note
 * reaches the hit line (design "The 20 Launch Games" #12). Hitting consecutive
 * notes builds a combo that multiplies points; higher is better.
 *
 * Implemented as its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). Lightweight DOM game: the note chart (lane + timing) is generated
 * from the engine's seeded RNG (fairness/replays), `onReady` fires on mount,
 * `onScore` streams the running score, and `onGameOver` ends the session once
 * every note has passed the hit line.
 */
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { PALETTE, withAlpha } from '../_shared/theme';

const LANES = 4;
const NOTE_COUNT = 24;
const SPAWN_INTERVAL_MS = 700;
const FALL_MS = 1_600;
const TICK_MS = 50;
const HIT_WINDOW_MS = 200;
const BASE_POINTS = 50;

const meta: GameModule['meta'] = {
  id: 'rhythm-tap',
  name: 'Rhythm Tap',
  category: 'rhythm',
  scoreRange: { min: 0, max: NOTE_COUNT * BASE_POINTS * NOTE_COUNT },
  higherIsBetter: true,
};

interface Note {
  lane: number;
  /** Time (ms from start) the note should be hit at the hit line. */
  hitAtMs: number;
  resolved: boolean;
  el: HTMLElement;
}

function mount(ctx: GameContext): GameInstance {
  const { container, rng, onReady, onScore, onGameOver } = ctx;

  const root = document.createElement('div');
  root.className = 'rhythm-tap';
  root.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:16px',
    'padding:20px',
    'box-sizing:border-box',
    'width:100%',
    'height:100%',
    'background:linear-gradient(160deg,#0b1020,#161a35)',
    "font-family:'Segoe UI',system-ui,sans-serif",
    `color:${PALETTE.white}`,
  ].join(';');

  const status = document.createElement('div');
  status.className = 'rhythm-tap__status';
  status.style.cssText = [
    'font-size:18px',
    'font-weight:800',
    'letter-spacing:0.3px',
    `color:${PALETTE.white}`,
    `text-shadow:0 0 12px ${withAlpha(PALETTE.pink, 0.5)}`,
  ].join(';');
  root.appendChild(status);

  const lanesEl = document.createElement('div');
  lanesEl.className = 'rhythm-tap__lanes';
  lanesEl.style.cssText = [
    'display:grid',
    'grid-template-columns:repeat(4,1fr)',
    'gap:10px',
    'width:min(360px,100%)',
    'flex:1',
    'min-height:280px',
  ].join(';');
  root.appendChild(lanesEl);

  // Neon accent per lane (visual only).
  const LANE_COLORS = [PALETTE.cyan, PALETTE.violet, PALETTE.pink, PALETTE.amber];

  // Pre-generate the deterministic chart from the seeded RNG.
  const chart = Array.from({ length: NOTE_COUNT }, (_unused, i) => ({
    lane: Math.floor(rng() * LANES),
    hitAtMs: (i + 1) * SPAWN_INTERVAL_MS + FALL_MS,
  }));

  let score = 0;
  let combo = 0;
  let elapsedMs = 0;
  let over = false;
  let spawnCursor = 0;
  const liveNotes: Note[] = [];
  let intervalHandle: ReturnType<typeof setInterval> | null = null;

  const laneButtons = Array.from({ length: LANES }, (_unused, lane) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rhythm-tap__lane';
    button.dataset.lane = String(lane);
    button.setAttribute('aria-label', `lane ${lane + 1}`);
    button.style.cssText = [
      'position:relative',
      'border:none',
      'border-radius:14px',
      'cursor:pointer',
      'overflow:hidden',
      `background:linear-gradient(180deg,${withAlpha(LANE_COLORS[lane], 0.06)},${withAlpha(LANE_COLORS[lane], 0.16)})`,
      `box-shadow:inset 0 0 0 1px ${withAlpha(LANE_COLORS[lane], 0.35)}, inset 0 -4px 18px ${withAlpha(LANE_COLORS[lane], 0.4)}`,
    ].join(';');
    button.addEventListener('click', () => onLaneTap(lane));
    lanesEl.appendChild(button);
    return button;
  });

  function renderStatus(): void {
    status.textContent = `Score ${score} · combo ${combo}`;
  }

  function onLaneTap(lane: number): void {
    if (over) {
      return;
    }
    // Find the nearest unresolved note in this lane within the hit window.
    let best: Note | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const note of liveNotes) {
      if (note.resolved || note.lane !== lane) {
        continue;
      }
      const delta = Math.abs(note.hitAtMs - elapsedMs);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = note;
      }
    }

    if (best && bestDelta <= HIT_WINDOW_MS) {
      best.resolved = true;
      best.el.remove();
      combo += 1;
      score += BASE_POINTS * combo;
      onScore(score);
      renderStatus();
    } else {
      // A mistimed tap breaks the combo.
      combo = 0;
      renderStatus();
    }
  }

  function spawnDueNotes(): void {
    while (
      spawnCursor < chart.length &&
      chart[spawnCursor].hitAtMs - FALL_MS <= elapsedMs
    ) {
      const planned = chart[spawnCursor];
      const el = document.createElement('div');
      el.className = 'rhythm-tap__note';
      el.dataset.lane = String(planned.lane);
      const noteColor = LANE_COLORS[planned.lane];
      el.style.cssText = [
        'position:absolute',
        'top:8px',
        'left:50%',
        'transform:translateX(-50%)',
        'width:70%',
        'height:30px',
        'border-radius:10px',
        `background:linear-gradient(160deg,${noteColor},${withAlpha(noteColor, 0.6)})`,
        `box-shadow:0 0 18px ${withAlpha(noteColor, 0.85)}`,
      ].join(';');
      laneButtons[planned.lane].appendChild(el);
      liveNotes.push({ lane: planned.lane, hitAtMs: planned.hitAtMs, resolved: false, el });
      spawnCursor += 1;
    }
  }

  function expireMissedNotes(): void {
    for (const note of liveNotes) {
      if (!note.resolved && elapsedMs - note.hitAtMs > HIT_WINDOW_MS) {
        note.resolved = true;
        note.el.remove();
        combo = 0;
      }
    }
  }

  function allResolved(): boolean {
    return spawnCursor >= chart.length && liveNotes.every((note) => note.resolved);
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
    renderStatus();
    onGameOver({ score });
  }

  function tick(): void {
    if (over) {
      return;
    }
    elapsedMs += TICK_MS;
    spawnDueNotes();
    expireMissedNotes();
    if (allResolved()) {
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
      container.replaceChildren();
    },
  };
}

const rhythmTap: GameModule = { meta, mount };

export default rhythmTap;
