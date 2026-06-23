/**
 * Local demo data so the Reels feed is fully viewable and playable WITHOUT a
 * running backend. Used only as a dev/offline fallback: when `allowDevLogin` is
 * on and the backend can't be reached, the app drops into demo mode instead of
 * showing an auth/catalog error. Production builds (allowDevLogin = false) never
 * use this path.
 */
import type { GamePreview, PlayerDTO } from '@tmg/shared-types';

/** A synthetic player so the session can proceed without authenticating. */
export const DEMO_PLAYER: PlayerDTO = {
  id: 'demo-player',
  telegramId: 0,
  username: 'demo',
  firstName: 'Demo',
};

/** 1x1 transparent PNG — avoids a broken poster request behind the live preview. */
const BLANK =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface DemoGame {
  gameId: string;
  name: string;
  category: GamePreview['category'];
  description: string;
}

/** The 20 launch games, in a punchy feed order. Names match the catalog seed. */
const DEMO_GAMES: DemoGame[] = [
  { gameId: 'tap-rush', name: 'Tap Rush', category: 'reflex', description: 'Tap targets before they vanish — it only gets faster.' },
  { gameId: 'flappy-dot', name: 'Flappy Dot', category: 'arcade', description: 'Tap to fly through the gaps without crashing.' },
  { gameId: 'stack-tower', name: 'Stack Tower', category: 'precision', description: 'Drop blocks and stack them as high as you can.' },
  { gameId: 'snake-classic', name: 'Snake', category: 'arcade', description: 'Eat, grow, and don’t bite your own tail.' },
  { gameId: '2048-mini', name: '2048 Mini', category: 'puzzle', description: 'Swipe to merge tiles toward a huge number.' },
  { gameId: 'dodge-storm', name: 'Dodge Storm', category: 'reflex', description: 'Weave through the falling hazards and survive.' },
  { gameId: 'color-match', name: 'Color Match', category: 'reflex', description: 'Tap only when the block matches the target colour.' },
  { gameId: 'brick-breaker', name: 'Brick Breaker', category: 'arcade', description: 'Bounce the ball and smash every brick.' },
  { gameId: 'reaction-time', name: 'Reaction Time', category: 'reflex', description: 'Tap the instant the screen flips to green.' },
  { gameId: 'sky-jump', name: 'Sky Jump', category: 'arcade', description: 'Bounce ever higher up the platforms.' },
  { gameId: 'balloon-pop', name: 'Balloon Pop', category: 'reflex', description: 'Pop only the right-coloured balloons.' },
  { gameId: 'precision-ring', name: 'Precision Ring', category: 'precision', description: 'Tap when the marker lines up with the gate.' },
  { gameId: 'memory-flip', name: 'Memory Flip', category: 'memory', description: 'Flip and match every pair against the clock.' },
  { gameId: 'math-blitz', name: 'Math Blitz', category: 'puzzle', description: 'Solve quick maths before the timer runs out.' },
  { gameId: 'tile-tap', name: "Don't Tap White", category: 'precision', description: 'Hit the black tiles, never the white ones.' },
  { gameId: 'bubble-shoot', name: 'Bubble Shooter', category: 'arcade', description: 'Aim and match 3+ bubbles to clear them.' },
  { gameId: 'simon-says', name: 'Simon Says', category: 'memory', description: 'Repeat the ever-growing sequence.' },
  { gameId: 'maze-runner', name: 'Maze Runner', category: 'puzzle', description: 'Escape the maze as fast as you can.' },
  { gameId: 'rhythm-tap', name: 'Rhythm Tap', category: 'rhythm', description: 'Tap the falling notes on the beat.' },
  { gameId: 'word-chain', name: 'Word Chain', category: 'word', description: 'Build valid words from the rolling letters.' },
];

/** Demo catalog rendered by the feed when running without a backend. */
export const DEMO_CATALOG: GamePreview[] = DEMO_GAMES.map((g) => ({
  gameId: g.gameId,
  name: g.name,
  description: g.description,
  category: g.category,
  previewAssetUrl: BLANK,
  personalBest: null,
}));
