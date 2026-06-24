/**
 * Local demo data so the Reels feed is fully viewable and playable WITHOUT a
 * running backend. Used only as a dev/offline fallback: when `allowDevLogin` is
 * on and the backend can't be reached, the app drops into demo mode instead of
 * showing an auth/catalog error. Production builds (allowDevLogin = false) never
 * use this path.
 *
 * The list mirrors the backend catalog seed (all 52 launch games) so the
 * offline feed shows exactly what a live session would. Keep this in sync with
 * `backend/src/database/seed/games.seed-data.ts`.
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

/** All 52 launch games, in catalog rank order. Names match the catalog seed. */
const DEMO_GAMES: DemoGame[] = [
  // --- Wave 1 (1–20) -------------------------------------------------------
  { gameId: 'tap-rush', name: 'Tap Rush', category: 'reflex', description: 'Tap targets before they vanish — it only gets faster.' },
  { gameId: 'color-match', name: 'Color Match', category: 'reflex', description: 'Tap only when the block matches the target colour.' },
  { gameId: 'stack-tower', name: 'Stack Tower', category: 'precision', description: 'Drop blocks and stack them as high as you can.' },
  { gameId: 'flappy-dot', name: 'Flappy Dot', category: 'arcade', description: 'Tap to fly through the gaps without crashing.' },
  { gameId: '2048-mini', name: '2048 Mini', category: 'puzzle', description: 'Swipe to merge tiles toward a huge number.' },
  { gameId: 'memory-flip', name: 'Memory Flip', category: 'memory', description: 'Flip and match every pair against the clock.' },
  { gameId: 'reaction-time', name: 'Reaction Time', category: 'reflex', description: 'Tap the instant the screen flips to green.' },
  { gameId: 'snake-classic', name: 'Snake', category: 'arcade', description: 'Eat, grow, and don’t bite your own tail.' },
  { gameId: 'brick-breaker', name: 'Brick Breaker', category: 'arcade', description: 'Bounce the ball and smash every brick.' },
  { gameId: 'word-chain', name: 'Word Chain', category: 'word', description: 'Build valid words from the rolling letters.' },
  { gameId: 'math-blitz', name: 'Math Blitz', category: 'puzzle', description: 'Solve quick maths before the timer runs out.' },
  { gameId: 'rhythm-tap', name: 'Rhythm Tap', category: 'rhythm', description: 'Tap the falling notes on the beat.' },
  { gameId: 'maze-runner', name: 'Maze Runner', category: 'puzzle', description: 'Escape the maze as fast as you can.' },
  { gameId: 'balloon-pop', name: 'Balloon Pop', category: 'reflex', description: 'Pop only the right-coloured balloons.' },
  { gameId: 'sky-jump', name: 'Sky Jump', category: 'arcade', description: 'Bounce ever higher up the platforms.' },
  { gameId: 'simon-says', name: 'Simon Says', category: 'memory', description: 'Repeat the ever-growing sequence.' },
  { gameId: 'dodge-storm', name: 'Dodge Storm', category: 'reflex', description: 'Weave through the falling hazards and survive.' },
  { gameId: 'precision-ring', name: 'Precision Ring', category: 'precision', description: 'Tap when the marker lines up with the gate.' },
  { gameId: 'tile-tap', name: "Don't Tap White", category: 'precision', description: 'Hit the black tiles, never the white ones.' },
  { gameId: 'bubble-shoot', name: 'Bubble Shooter', category: 'arcade', description: 'Aim and match 3+ bubbles to clear them.' },
  // --- Wave 2 (21–50) ------------------------------------------------------
  { gameId: 'whack-a-mole', name: 'Whack-a-Mole', category: 'reflex', description: 'Bop the moles as they pop up — but never the bombs.' },
  { gameId: 'laser-dodge', name: 'Laser Dodge', category: 'reflex', description: 'Weave your orb through sweeping laser beams and survive.' },
  { gameId: 'quick-draw', name: 'Quick Draw', category: 'reflex', description: 'Wait for the signal, then tap faster than your shadow.' },
  { gameId: 'fruit-slash', name: 'Fruit Slash', category: 'reflex', description: 'Swipe to slice the flying fruit — dodge the bombs.' },
  { gameId: 'circle-pulse', name: 'Circle Pulse', category: 'reflex', description: 'Tap the instant the pulse aligns with the target ring.' },
  { gameId: 'space-shooter', name: 'Space Shooter', category: 'arcade', description: 'Steer your ship and blast descending invaders.' },
  { gameId: 'lane-runner', name: 'Lane Runner', category: 'arcade', description: 'Switch lanes to dodge obstacles in an endless dash.' },
  { gameId: 'asteroid-belt', name: 'Asteroid Belt', category: 'arcade', description: 'Pilot through a descending field of tumbling asteroids.' },
  { gameId: 'helix-drop', name: 'Helix Drop', category: 'arcade', description: 'Rotate the tower so the ball falls through every gap.' },
  { gameId: 'jetpack-dash', name: 'Jetpack Dash', category: 'arcade', description: 'Hold to fly, release to fall, thread the hazard gaps.' },
  { gameId: 'gravity-flip', name: 'Gravity Flip', category: 'arcade', description: 'Flip gravity to dodge spikes on the floor and ceiling.' },
  { gameId: 'tower-climb', name: 'Tower Climb', category: 'arcade', description: 'Leap left or right to the next platform and climb high.' },
  { gameId: 'knife-hit', name: 'Knife Hit', category: 'precision', description: 'Throw knives into the spinning wheel without a clash.' },
  { gameId: 'perfect-park', name: 'Perfect Park', category: 'precision', description: 'Drop the peg dead-centre on the target as it sweeps.' },
  { gameId: 'rope-cut', name: 'Rope Swing', category: 'precision', description: 'Release the swinging ball to fly through the target ring.' },
  { gameId: 'bounce-ball', name: 'Bounce Ball', category: 'precision', description: 'Keep the ball aloft on your paddle and grab the gems.' },
  { gameId: 'sliding-puzzle', name: 'Tile Slide', category: 'puzzle', description: 'Slide the tiles to restore the numbered order.' },
  { gameId: 'color-flood', name: 'Color Flood', category: 'puzzle', description: 'Flood the whole board to one colour in as few moves as you can.' },
  { gameId: 'number-merge', name: 'Number Drop', category: 'puzzle', description: 'Drop numbers into columns to merge and double them.' },
  { gameId: 'pipe-connect', name: 'Pipe Connect', category: 'puzzle', description: 'Rotate pipes to link the source to the drain before time runs out.' },
  { gameId: 'mahjong-match', name: 'Tile Match', category: 'puzzle', description: 'Find and clear every matching pair before the timer ends.' },
  { gameId: 'sudoku-mini', name: 'Mini Sudoku', category: 'puzzle', description: 'Fill the 4×4 grid so every row, column, and box holds 1–4.' },
  { gameId: 'sequence-recall', name: 'Number Recall', category: 'memory', description: 'Memorize the tiles, then tap them in ascending order.' },
  { gameId: 'spot-difference', name: 'Odd One Out', category: 'memory', description: 'Spot the single tile in a slightly different shade.' },
  { gameId: 'maze-memory', name: 'Path Memory', category: 'memory', description: 'Watch the safe path light up, then retrace it from memory.' },
  { gameId: 'word-guess', name: 'Word Guess', category: 'word', description: 'Crack the hidden five-letter word in six tries.' },
  { gameId: 'anagram-rush', name: 'Anagram Rush', category: 'word', description: 'Unscramble the letters into the hidden word against the clock.' },
  { gameId: 'typing-sprint', name: 'Typing Sprint', category: 'word', description: 'Type each word correctly before the sprint timer expires.' },
  { gameId: 'beat-runner', name: 'Beat Runner', category: 'rhythm', description: 'Tap the lanes in time with the streaming beat for combos.' },
  { gameId: 'piano-cascade', name: 'Piano Cascade', category: 'rhythm', description: 'Tap the black tiles as they fall — never the white space.' },
  // --- Wave 3: avatar showcase (51–52) -------------------------------------
  { gameId: 'ninja-run', name: 'Ninja Run', category: 'arcade', description: 'Dash, double-jump, and grab coins with your rooftop ninja.' },
  { gameId: 'hungry-blob', name: 'Hungry Blob', category: 'arcade', description: 'Steer your blob, swallow pellets and rivals, grow the biggest.' },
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
