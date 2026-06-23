/**
 * Score submission client + signer (Req 6.1, anti-cheat signed submission).
 *
 * The Game_Engine measures an authoritative `playTimeMs`, issues a per-session
 * nonce, asks a {@link ScoreSigner} to sign the canonical payload, then hands a
 * complete {@link ScoreSubmission} to a {@link ScoreSubmitter}. This module
 * provides:
 *   - `HttpScoreSubmitter` — POSTs the signed submission to `POST /scores`,
 *   - `createScoreSigner` — an HMAC-SHA256 signer over the canonical string
 *     `playerId|gameId|score|playTimeMs|nonce`, matching the backend's
 *     `canonicalScorePayload` (see `backend/src/score/score.logic.ts`).
 *
 * The signing secret is injected (e.g. from `VITE_SCORE_SIGNING_SECRET`); key
 * provisioning is an infra concern and intentionally external to this code.
 */
import type { ScoreSubmission, ScoreSubmissionResult } from '@tmg/shared-types';
import { ApiClient } from './client';
import type {
  ScoreSignaturePayload,
  ScoreSigner,
  ScoreSubmitter,
} from '../engine/game-engine';

/** Submits signed scores to the backend Score Service via `POST /scores`. */
export class HttpScoreSubmitter implements ScoreSubmitter {
  constructor(private readonly client: ApiClient) {}

  submit(submission: ScoreSubmission): Promise<ScoreSubmissionResult> {
    return this.client.post<ScoreSubmissionResult>('/scores', submission);
  }
}

/**
 * Canonical signed string for a score (mirrors the backend exactly):
 * `playerId|gameId|score|playTimeMs|nonce`.
 */
export function canonicalScorePayload(payload: ScoreSignaturePayload): string {
  return [
    payload.playerId,
    payload.gameId,
    payload.score,
    payload.playTimeMs,
    payload.nonce,
  ].join('|');
}

/** Encodes a byte buffer as a lowercase hex string. */
function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Minimal SubtleCrypto surface the signer relies on (keeps it testable). */
type SubtleLike = Pick<SubtleCrypto, 'importKey' | 'sign'>;

function resolveSubtle(explicit?: SubtleLike): SubtleLike | undefined {
  if (explicit) {
    return explicit;
  }
  const cryptoObj =
    typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
  return cryptoObj?.subtle;
}

export interface ScoreSignerOptions {
  /** Shared HMAC secret (e.g. from VITE_SCORE_SIGNING_SECRET). */
  secret: string;
  /** Injectable SubtleCrypto for testing; defaults to globalThis.crypto.subtle. */
  subtle?: SubtleLike;
}

/**
 * Creates an HMAC-SHA256 score signer (hex digest) over the canonical payload.
 * Throws if no Web Crypto SubtleCrypto implementation is available.
 */
export function createScoreSigner(options: ScoreSignerOptions): ScoreSigner {
  const subtle = resolveSubtle(options.subtle);
  if (!subtle) {
    throw new Error('createScoreSigner requires Web Crypto (crypto.subtle) support.');
  }
  const encoder = new TextEncoder();
  let keyPromise: Promise<CryptoKey> | null = null;

  const importKey = (): Promise<CryptoKey> => {
    if (!keyPromise) {
      keyPromise = subtle.importKey(
        'raw',
        encoder.encode(options.secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      ) as Promise<CryptoKey>;
    }
    return keyPromise;
  };

  return {
    async sign(payload: ScoreSignaturePayload): Promise<string> {
      const key = await importKey();
      const data = encoder.encode(canonicalScorePayload(payload));
      const signature = await subtle.sign('HMAC', key, data);
      return toHex(signature);
    },
  };
}
