import type { GameCategory } from './game-sdk.js';
import type { InputLog, ValidationMode } from './replay.js';

/** Public-facing player representation. */
export interface PlayerDTO {
  id: string;
  telegramId: number;
  username?: string;
  firstName?: string;
  photoUrl?: string;
}

/** A single feed preview card payload. */
export interface GamePreview {
  gameId: string;
  name: string;
  description: string;
  category: GameCategory;
  previewAssetUrl: string;
  personalBest: number | null;
}

/** Full catalog game record. */
export interface GameDTO {
  id: string;
  name: string;
  description: string;
  category: GameCategory;
  previewAssetRef: string;
  rank: number;
  enabled: boolean;
  scoreRange: { min: number; max: number };
  minPlayTimeMs: number;
  /**
   * Anti-cheat validation strategy for the game (task 5.9). `replay` games have
   * their score recomputed server-side from `serverSeed` + `inputLog`;
   * `heuristic` games use range/play-time/signature checks only. Optional in the
   * shared shape; the backend defaults it to `heuristic`.
   */
  validationMode?: ValidationMode;
}

export interface CatalogPage {
  items: GamePreview[];
  nextCursor: string | null;
}

export interface AuthResponse {
  sessionToken: string;
  player: PlayerDTO;
}

export interface ScoreSubmission {
  gameId: string;
  score: number;
  playTimeMs: number;
  sessionNonce: string;
  signature: string;
  /**
   * Signed server-authoritative session id issued by
   * `POST /scores/session/start` and bound to `(playerId, gameId)`. Required by
   * the backend for solo submissions; the session is single-use and
   * short-lived. Optional in this shared shape until the client wires session
   * start into the engine.
   */
  serverSessionId?: string;
  /**
   * Compact, ordered log of timestamped input events for the play session
   * (task 5.9). Required for `replay`-mode games: the server re-runs the shared
   * deterministic rule with the session `serverSeed` + this log to recompute the
   * authoritative score instead of trusting `score`. Omitted for
   * `heuristic`-mode games.
   */
  inputLog?: InputLog;
}

/** Request body for `POST /scores/session/start`. */
export interface StartSessionRequest {
  gameId: string;
}

/**
 * Response from `POST /scores/session/start`. The client must echo `sessionId`
 * on its score submission and derive all in-game randomness from `serverSeed`.
 */
export interface StartSessionResponse {
  sessionId: string;
  serverSeed: string;
  issuedAt: number;
  expiresAt: number;
}

export interface ScoreSubmissionResult {
  recorded: boolean;
  personalBest: number;
  isNewBest: boolean;
}

export type LeaderboardScope = 'global' | 'friends';
export type LeaderboardRange = 'daily' | 'weekly' | 'alltime';

export interface LeaderboardEntry {
  playerId: string;
  username?: string;
  score: number;
  rank: number;
  achievedAt: string;
}

export interface LeaderboardResponse {
  scope: LeaderboardScope;
  range: LeaderboardRange;
  top: LeaderboardEntry[];
  me: { rank: number; score: number } | null;
}

export type AdType = 'interstitial' | 'rewarded';

export interface Reward {
  type: string;
  amount: number;
}
