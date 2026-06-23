# Implementation Plan: Telegram Mini Game Platform

## Overview

This plan builds the platform incrementally: monorepo scaffolding and Docker first, then MongoDB schemas, then backend bounded-context modules (Auth, Catalog, Score/anti-cheat, Leaderboard, Match, Ad, Bot), then the React feed + Game SDK/engine, then the 20 launch games, and finally end-to-end wiring. Each step builds on the previous and ends integrated — no orphaned code.

Stack: NestJS + TypeScript (Jest) backend, React + TypeScript (Vite/Vitest) frontend, MongoDB + Mongoose, Socket.IO, Telegraf, Docker.

Property-based tests use **fast-check** with a minimum of 100 iterations each, and every property test is tagged with:
`// Feature: telegram-mini-game-platform, Property {number}: {property_text}`

## Tasks

- [x] 1. Scaffold monorepo, backend/frontend apps, and Docker topology
  - [x] 1.1 Create monorepo structure and NestJS + React app skeletons
    - Set up workspace layout: `backend/` (NestJS), `frontend/` (React + Vite), shared `packages/shared-types/` for cross-cutting TS contracts (GameModule SDK, DTOs)
    - Configure TypeScript, ESLint, Jest (backend) and Vitest (frontend), and install `fast-check` in both test setups
    - Add npm scripts for build/test/lint in each app
    - _Requirements: 13.1, 13.2_

  - [x] 1.2 Author Dockerfiles and dev/prod compose files
    - Write `backend/Dockerfile` and `frontend/Dockerfile`
    - Write `docker-compose.dev.yml` and `docker-compose.prod.yml` that start frontend, backend, and MongoDB together, sourcing config from environment variables
    - Add `.env.example` documenting required variables (bot token, JWT secret, Mongo URI, ad provider keys)
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_

  - [x] 1.3 Implement fail-fast configuration validation on startup
    - Create a typed config module that loads/validates required secrets from environment variables and exits non-zero with the missing key name(s) when any are absent
    - Wire it into the Nest bootstrap so production startup fails fast on missing secrets
    - _Requirements: 13.7, 13.8_

  - [x] 1.4 Write property test for startup secret validation
    - **Property 30: Startup fails on missing required secrets**
    - **Validates: Requirements 13.8**

  - [x] 1.5 Write smoke tests for Docker artifacts
    - Assert Dockerfiles and dev/prod compose files exist and reference all three services
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_

- [x] 2. Define MongoDB schemas and repositories
  - [x] 2.1 Implement Mongoose schemas for all collections
    - Define `players`, `games`, `scores`, `leaderboard_entries`, `multiplayer_sessions`, `ad_impressions`, `rejected_scores` schemas with the indexes specified in the design (unique `telegramId`, unique `joinRef`, leaderboard compound index, etc.)
    - Wrap writes so any failure surfaces an error to the caller and never reports false success
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

  - [x] 2.2 Write property test for write-failure propagation
    - **Property 17: Write failures never report success**
    - **Validates: Requirements 14.4**

- [x] 3. Implement Auth module
  - [x] 3.1 Implement Telegram initData HMAC validation
    - Parse initData, build data_check_string, derive secret key from bot token, compare hash via constant-time equality, and reject stale `auth_date` (> 86400s)
    - Return `INVALID_SIGNATURE` / `EXPIRED_AUTH_DATA` errors
    - Expose `POST /auth/telegram` accepting `{ initData }`
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

  - [x] 3.2 Write property test for initData verification
    - **Property 1: Telegram initData verification accepts valid and rejects tampered or stale data**
    - **Validates: Requirements 1.2, 1.3, 1.4**

  - [x] 3.3 Implement Player upsert and session token issuance
    - On verified auth, upsert a Player keyed by Telegram id (enforce uniqueness, resolve concurrent upserts to existing record) and issue a JWT Session_Token; return `{ sessionToken, player }`
    - _Requirements: 1.5, 1.6, 14.1, 14.3_

  - [x] 3.8 Write property test for player identity uniqueness
    - **Property 3: Player identity is unique per Telegram id**
    - **Validates: Requirements 1.5, 14.3**

  - [x] 3.4 Implement JwtAuthGuard and session validation
    - Validate `Authorization: Bearer` tokens on protected routes; return 401 `INVALID_SESSION` for expired/invalid tokens
    - _Requirements: 1.7, 1.8_

  - [x] 3.5 Write property test for session token round-trip and rejection
    - **Property 2: Session token round-trip and rejection**
    - **Validates: Requirements 1.6, 1.7, 1.8**

  - [x] 3.6 Implement friends/sync endpoint
    - Persist the player's platform-using Telegram contacts for Friend_Leaderboard membership
    - _Requirements: 10.1_

  - [x] 3.7 Write unit test for auth endpoint initData intake
    - Verify the endpoint receives and parses initData and returns the expected error shapes
    - _Requirements: 1.1_

- [x] 4. Implement Game Catalog module
  - [x] 4.1 Implement catalog service, DTOs, and endpoints
    - Implement `GET /games?cursor=&limit=` (cursor pagination, exclude disabled, order by rank then gameId) and `GET /games/:gameId`
    - Return metadata: id, name, description, category, previewAssetRef, rank, enabled, scoreRange, minPlayTimeMs
    - Support adding new games without modifying existing records
    - _Requirements: 5.2, 5.3, 5.4, 5.5_

  - [x] 4.2 Write property test for catalog metadata completeness
    - **Property 10: Catalog metadata completeness**
    - **Validates: Requirements 5.2**

  - [x] 4.3 Write property test for catalog ordering
    - **Property 11: Catalog ordering by configurable rank**
    - **Validates: Requirements 5.3**

  - [x] 4.4 Write property test for disabled-game exclusion
    - **Property 12: Disabled games are excluded**
    - **Validates: Requirements 5.4**

  - [x] 4.5 Write property test for additive game insertion
    - **Property 13: Adding a game is additive**
    - **Validates: Requirements 5.5**

  - [x] 4.6 Seed the 20-game catalog
    - Write a seed script inserting all 20 launch `games` documents (ids, categories, scoreRange, minPlayTimeMs, rank, enabled)
    - _Requirements: 5.1_

  - [x] 4.7 Write smoke test for catalog seed
    - Assert the seeded catalog contains at least 20 enabled games
    - _Requirements: 5.1_

- [x] 5. Implement Score Service with anti-cheat validation
  - [x] 5.1 Implement score submission validation pipeline
    - Implement `POST /scores`: validate session, known/enabled game, signature over `(playerId|gameId|score|playTimeMs|nonce)` with single-use nonce, score within `[scoreMin, scoreMax]`, and `playTimeMs > minPlayTimeMs`
    - On range/playtime/signature failure, record a `rejected_scores` event and return the matching reason
    - _Requirements: 6.1, 6.2, 6.3, 15.1, 15.2, 15.3, 15.4_

  - [x] 5.2 Write property test for the score validation gate
    - **Property 14: Score submission validation gate**
    - **Validates: Requirements 6.2, 6.3, 15.1, 15.2, 15.3, 15.4**

  - [x] 5.3 Implement score persistence and personal-best tracking
    - Persist accepted scores (playerId, gameId, score, playTimeMs, createdAt); update personal best only when the new score strictly exceeds the prior best; expose personal-best lookup
    - _Requirements: 6.4, 6.5, 14.2_

  - [x] 5.4 Write property test for running-maximum personal best
    - **Property 15: Personal best is the running maximum**
    - **Validates: Requirements 6.4, 6.5**

  - [x] 5.5 Write property test for score persistence round-trip
    - **Property 16: Score persistence round-trip**
    - **Validates: Requirements 14.2**

  - [x] 5.6 Write unit test for solo completion submission path
    - Verify a completed solo session submits the result to the Score Service
    - _Requirements: 6.1_

  - [x] 5.7 Implement server-authoritative game sessions
    - Add `POST /scores/session/start` that issues a signed `sessionId` bound to `(playerId, gameId)` with a server-generated `serverSeed` and an issued-at timestamp; persist open sessions with a short TTL
    - Require every score submission to reference a valid, unexpired, unused `sessionId`; reject submissions whose `sessionId` is missing, expired, already consumed, or bound to a different player/game (`INVALID_SESSION` / `SESSION_CONSUMED` / `SESSION_MISMATCH`) and record a `rejected_scores` event
    - Feed `serverSeed` to the client so all in-game randomness derives from it (deterministic, seed-based RNG)
    - _Requirements: 6.2, 15.1_

  - [x] 5.8 Write property test for session-gated score submission
    - **Property 31: A score is accepted only with a valid, unexpired, single-use server session bound to the same player and game**
    - **Validates: Requirements 6.2, 15.1**

  - [x] 5.9 Implement replay-based score recomputation for deterministic games
    - Extend the submission payload to carry a compact `inputLog` (timestamped input events) instead of trusting the raw score
    - Share the deterministic game-rule core (TypeScript) between client and server; on the server, re-run the game with `serverSeed` + `inputLog` to recompute the authoritative score
    - Accept the submission only when the recomputed score matches the claimed score within tolerance and the input timing is internally consistent; otherwise record a `rejected_scores` event with reason `REPLAY_MISMATCH`
    - Gate this path behind a per-game `validationMode` flag (`replay` for deterministic games, `heuristic` for physics/non-deterministic games) on the `games` document
    - _Requirements: 6.2, 15.1, 15.2_

  - [x] 5.10 Write property test for replay validation
    - **Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected**
    - **Validates: Requirements 6.2, 15.1, 15.2**

  - [x] 5.11 Implement heuristic anomaly detection and rate limiting
    - Add per-player submission rate limiting and per-game heuristic checks: impossible score-per-second, sub-human sustained reaction times, and score deltas that exceed a configured jump threshold versus the player history
    - Flag (do not hard-reject) borderline submissions with an `anomalyScore`; record the reason on `rejected_scores` / a `flagged_scores` event
    - _Requirements: 15.1, 15.2, 15.3, 15.4_

  - [x] 5.12 Write property test for anomaly heuristics
    - **Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes**
    - **Validates: Requirements 15.1, 15.2, 15.3, 15.4**

  - [x] 5.13 Implement statistical shadow-ban quarantine
    - Maintain a rolling per-game score distribution; route submissions beyond a configured high percentile (e.g. p99.9) into a quarantined leaderboard partition rather than the public board, leaving them invisible to the submitter
    - Provide an admin review path to confirm (ban) or clear (promote to public) quarantined scores
    - _Requirements: 9.1, 9.3, 15.2_

  - [x] 5.14 Write property test for shadow-ban quarantine isolation
    - **Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted**
    - **Validates: Requirements 9.1, 9.3, 15.2**

- [x] 6. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Implement Leaderboard module
  - [x] 7.1 Implement leaderboard aggregation and query endpoint
    - Maintain `leaderboard_entries` updated on new personal bests; implement `GET /leaderboards/:gameId?scope=&range=`
    - Sort by `(score desc, achievedAt asc)`; compute requester rank and score; support daily/weekly/alltime range buckets
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5_

  - [x] 7.2 Write property test for global ordering and requester rank
    - **Property 22: Global leaderboard ordering and requester rank**
    - **Validates: Requirements 9.1, 9.2, 9.3**

  - [x] 7.3 Write property test for tie-breaking by earliest achievement
    - **Property 23: Leaderboard tie-breaking by earliest achievement**
    - **Validates: Requirements 9.5**

  - [x] 7.4 Write property test for time-range filtering
    - **Property 24: Leaderboard time-range filtering**
    - **Validates: Requirements 9.4**

  - [x] 7.5 Implement friend-scoped leaderboard
    - Restrict membership to requester + platform-using contacts; return requester alone when no contacts qualify; include requester rank
    - _Requirements: 10.1, 10.2, 10.3_

  - [x] 7.6 Write property test for friend leaderboard membership and rank
    - **Property 25: Friend leaderboard membership and rank**
    - **Validates: Requirements 10.1, 10.2, 10.3**

- [x] 8. Implement Match module (WebSocket multiplayer)
  - [x] 8.1 Implement session creation and join logic
    - Build `/match` Socket.IO gateway with `create` (unique sessionId + joinRef) and `join` (allowed only in LOBBY and below maxPlayers, else `STARTED`/`FULL`/`NOT_FOUND`)
    - _Requirements: 7.1, 7.2, 7.3_

  - [x] 8.2 Write property test for unique join reference
    - **Property 18: Multiplayer session creation yields a unique join reference**
    - **Validates: Requirements 7.1**

  - [x] 8.3 Write property test for join admission rules
    - **Property 19: Join is allowed only when open and not full**
    - **Validates: Requirements 7.2, 7.3**

  - [x] 8.4 Implement session submission, resolution, and disconnect handling
    - Accept per-player score submissions through the Score Service anti-cheat pipeline; rank submitters descending, mark non-submitters/disconnects INCOMPLETE and last, transition to RESOLVED, broadcast ranking to all participants
    - _Requirements: 7.4, 7.5, 7.6, 7.7_

  - [x] 8.5 Write property test for session resolution
    - **Property 20: Session resolution ranks submitters and tolerates non-submitters**
    - **Validates: Requirements 7.4, 7.5, 7.7**

  - [x] 8.6 Write integration test for end-to-end multiplayer flow
    - Drive create → join → submit → resolve across two Socket.IO clients and assert `sessionResult` reaches all participants
    - _Requirements: 7.6_

- [x] 9. Implement Ad module
  - [x] 9.1 Implement ad eligibility, impression recording, and rewarded grants
    - Implement interstitial eligibility with per-player frequency capping, impression recording (gameId, playerId, adType, status), and rewarded grant only after provider verification; isolate ad failures from gameplay
    - Define the `AdProvider` abstraction with an AdsGram default implementation
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

  - [x] 9.2 Write property test for interstitial frequency capping
    - **Property 26: Interstitial frequency capping**
    - **Validates: Requirements 11.1, 11.2**

  - [x] 9.3 Write property test for rewarded-ad grant rules
    - **Property 27: Rewarded ads grant rewards only on completion**
    - **Validates: Requirements 11.3, 11.6**

  - [x] 9.4 Write property test for impression recording completeness
    - **Property 28: Impression recording completeness**
    - **Validates: Requirements 11.4, 11.5**

  - [x] 9.5 Write property test for ads never blocking gameplay
    - **Property 29: Ads never block core gameplay**
    - **Validates: Requirements 11.5, 11.6, 11.8**

- [x] 10. Implement Telegram Bot module
  - [x] 10.1 Implement deep-link encode/parse helpers
    - Implement `buildShareDeepLink` and `parseStartPayload` for `g_<gameId>` and `r_<refPlayerId>` payloads
    - _Requirements: 8.2, 8.4, 12.2_

  - [x] 10.2 Write property test for deep-link round-trip
    - **Property 21: Share/deep-link round-trip**
    - **Validates: Requirements 8.2, 8.3, 8.4, 12.2**

  - [x] 10.3 Implement bot commands and share message generation
    - Implement Telegraf `/start` (Web App button), `/start <payload>` (open at game), unknown-command help reply, and result-share message builder (game name, score, attribution deep link)
    - _Requirements: 8.1, 8.2, 8.3, 12.1, 12.2, 12.3_

  - [x] 10.4 Write unit tests for bot command replies
    - Verify `/start` returns a Mini App button and unknown commands return the command list
    - _Requirements: 12.1, 12.3_

- [x] 11. Checkpoint - Ensure all backend tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Implement frontend Game SDK and Game Engine
  - [x] 12.1 Define the GameModule SDK contract in shared types
    - Implement `GameModule`, `GameMeta`, `GameContext`, `GameResult`, `GameInstance`, `GameCategory` interfaces consumed by the engine and every game
    - _Requirements: 3.1, 5.5_

  - [x] 12.2 Implement the Game Engine runtime
    - Dynamic-import a GameModule chunk, mount into an in-feed container, show rules/start prompt, run the frame loop, measure authoritative `playTimeMs`, issue a per-session nonce, show final score with replay/back/share controls, and submit signed scores
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 6.1, 8.1_

  - [x] 12.3 Implement cache-aware AssetLoader and module caching
    - Reuse already-loaded assets/modules within a session instead of re-fetching
    - _Requirements: 4.4_

  - [x] 12.4 Write property test for cached asset reuse
    - **Property 9: Cached assets are reused**
    - **Validates: Requirements 4.4**

  - [x] 12.5 Write unit test for engine mount/result lifecycle
    - Verify the engine mounts the registered module, shows the prompt, and on end shows final score plus replay/return/share controls
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 8.1_

- [x] 13. Implement the Reels-style Game Feed
  - [x] 13.1 Implement feed container, navigation, and preview card
    - Full-viewport vertical pager (scroll-snap, virtualized current ± 1); `GamePreviewCard` shows name, preview asset, personal best, and a Start control; bounded next/prev navigation
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 13.2 Write property test for feed navigation round-trip
    - **Property 4: Feed navigation round-trip**
    - **Validates: Requirements 2.2, 2.3**

  - [x] 13.3 Write property test for preview content completeness
    - **Property 5: Preview content completeness**
    - **Validates: Requirements 2.4**

  - [x] 13.4 Implement pagination, preloading, and feed-position restore
    - Request the next page via cursor when reaching the last loaded preview; preload the next preview asset/chunk; restore feed position on return from a game
    - _Requirements: 2.6, 2.7, 3.5_

  - [x] 13.5 Write property test for end-of-feed pagination
    - **Property 6: Feed pagination on reaching the end**
    - **Validates: Requirements 2.6**

  - [x] 13.6 Write property test for next-asset preloading
    - **Property 7: Next preview asset is preloaded**
    - **Validates: Requirements 2.7**

  - [x] 13.7 Write property test for feed-position restoration
    - **Property 8: Feed position is restored after play**
    - **Validates: Requirements 3.5**

  - [x] 13.8 Implement API/WS client and Telegram auth bootstrap
    - Read `window.Telegram.WebApp.initData`, POST to `/auth/telegram`, store the session token, attach it to REST/WS calls, and wire the share control to the bot share flow
    - _Requirements: 1.1, 8.1_

- [x] 14. Implement the 20 launch mini-games
  - [x] 14.1 Implement reflex games (tap-rush, color-match, reaction-time, balloon-pop, dodge-storm)
    - Each implements `GameModule` as a code-split chunk with seeded RNG and score reporting
    - _Requirements: 5.1, 5.5, 3.1, 4.4_

  - [x] 14.2 Implement arcade games (flappy-dot, snake-classic, brick-breaker, sky-jump, bubble-shoot)
    - Each implements `GameModule` as a code-split chunk
    - _Requirements: 5.1, 5.5, 3.1, 4.4_

  - [x] 14.3 Implement puzzle games (2048-mini, math-blitz, maze-runner)
    - Each implements `GameModule` as a code-split chunk
    - _Requirements: 5.1, 5.5, 3.1, 4.4_

  - [x] 14.4 Implement precision games (stack-tower, precision-ring, tile-tap)
    - Each implements `GameModule` as a code-split chunk
    - _Requirements: 5.1, 5.5, 3.1, 4.4_

  - [x] 14.5 Implement memory, word, and rhythm games (memory-flip, simon-says, word-chain, rhythm-tap)
    - Each implements `GameModule` as a code-split chunk
    - _Requirements: 5.1, 5.5, 3.1, 4.4_

  - [x] 14.6 Write per-game bundle-size smoke test
    - Assert each per-game chunk is at most 2 MB
    - _Requirements: 4.2_

- [x] 15. Integration and wiring
  - [x] 15.1 Register all backend modules and guards in the root module
    - Wire Auth, Catalog, Score, Leaderboard, Match, Ad, and Bot modules with JWT/WS guards into the Nest application
    - _Requirements: 1.7, 5.3, 6.1, 7.1, 9.1, 11.1, 12.1_

  - [x] 15.2 Wire the frontend end-to-end flow
    - Connect feed → engine → score submission → leaderboard display → ad eligibility → share, registering all 20 game chunks in the catalog-to-engine loader
    - _Requirements: 2.1, 3.1, 6.1, 8.1, 9.1, 11.1_

  - [x] 15.3 Write integration test for Player/Score persistence against MongoDB
    - Create then read back Player and Score records against a containerized MongoDB
    - _Requirements: 14.1, 14.2_

  - [x] 15.4 Write integration test for dev Docker composition config binding
    - Boot the dev composition and assert configuration binds from environment variables
    - _Requirements: 13.6_

- [x] 16. Implement multi-surface availability (bot, group, channel, inline)
  - [x] 16.1 Implement inline game messages and surface-aware launch
    - Register the Game with the Telegram Games API; implement Telegraf inline-query and `callback_game` handlers so an `Inline_Game_Message` with a Play control can be posted in private chats, groups, and channels
    - Resolve the launching player and originating Surface (private/group/channel) from the callback context; open the Game for that player and attribute the score to them within the originating Surface
    - Detect missing bot permissions in a Surface and reply to the requester with the missing permission instead of failing silently
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.7_

  - [x] 16.2 Write property test for surface-agnostic launch and attribution
    - **Property 35: Every catalog game launches from each supported surface and the resulting score is attributed to the launching player and originating surface**
    - **Validates: Requirements 16.4, 16.5, 16.6, 16.8**

  - [x] 16.3 Implement single-player-identity attribution across surfaces
    - Ensure scores from any surface resolve to the one Player record keyed by Telegram user id; associate group/channel scores with both the Player and the originating `Chat_Session`
    - _Requirements: 16.6, 16.8_

  - [x] 16.4 Write unit test for inline message Play control
    - Verify an inline/group/channel request yields an `Inline_Game_Message` carrying a working Play control
    - _Requirements: 16.1, 16.2, 16.3_

- [x] 17. Implement chat-scoped sessions and concurrency/scalability
  - [x] 17.1 Implement Chat_Session creation and unbounded score intake
    - Create a `Chat_Session` bound to the originating group/channel when an `Inline_Game_Message` is posted; accept score submissions from any number of participating players through the anti-cheat pipeline; keep this ranking distinct from the per-player real-time multiplayer session of section 8
    - _Requirements: 17.1, 17.2, 17.5_

  - [x] 17.2 Write property test for unbounded chat-session participation
    - **Property 36: A chat session accepts and ranks score submissions from an arbitrary number of distinct players without dropping any submission**
    - **Validates: Requirements 17.1, 17.2, 17.3**

  - [x] 17.3 Implement paginated chat-scoped leaderboard
    - Maintain a chat-scoped ranking per `(gameId, surface)`; expose a paginated ranking endpoint ordered by `(score desc, achievedAt asc)` and return the requester rank within the `Chat_Session`
    - _Requirements: 17.3, 17.4, 17.6_

  - [x] 17.4 Write property test for chat-scoped ranking and pagination
    - **Property 37: Chat-scoped rankings are correctly ordered, paginated without gaps or duplicates, and report the requester rank**
    - **Validates: Requirements 17.4, 17.6**

  - [x] 17.5 Make backend instances stateless and add a shared real-time backplane
    - Externalize session/`Chat_Session` state to a shared store (Redis) and add a Socket.IO Redis adapter pub/sub backplane so players on different instances share one session and receive all broadcasts
    - Document the load-balancer topology for running multiple stateless Backend_API instances
    - _Requirements: 18.1, 18.2, 18.5_

  - [x] 17.6 Implement conflict-free concurrent leaderboard updates
    - Use atomic upserts / conditional updates so concurrent score submissions to the same leaderboard never lose or double-count entries
    - _Requirements: 18.3_

  - [x] 17.7 Write property test for concurrent leaderboard integrity
    - **Property 38: Concurrent score submissions to one leaderboard produce a final ranking equal to applying them serially (no lost or double-counted updates)**
    - **Validates: Requirements 18.3**

  - [x] 17.8 Write load/performance smoke test for ranking latency
    - Drive the configured target concurrent load and assert chat-scoped/global ranking responses meet the p95 latency budget (500 ms)
    - _Requirements: 18.4_

- [x] 18. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP; they cover property, unit, integration, and smoke tests.
- Each property-based test runs a minimum of 100 fast-check iterations and is tagged `// Feature: telegram-mini-game-platform, Property {number}: {property_text}`.
- All 30 correctness properties are mapped to dedicated optional sub-tasks; environment-dependent criteria (performance, frame rate, bundle size, seed counts, Docker/IaC) use smoke/integration/performance tests per the design's Testing Strategy.
- Each task references specific requirements for traceability, and checkpoints ensure incremental validation.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1", "12.1"] },
    { "id": 2, "tasks": ["1.4", "1.5", "2.2", "3.1", "4.1", "9.1", "10.1", "12.2", "12.3"] },
    { "id": 3, "tasks": ["3.2", "3.3", "4.2", "4.3", "4.4", "4.5", "4.6", "5.1", "9.2", "9.3", "9.4", "9.5", "10.2", "10.3", "12.4", "12.5", "13.1", "13.8"] },
    { "id": 4, "tasks": ["3.8", "3.4", "3.6", "3.7", "4.7", "5.2", "5.3", "8.1", "10.4", "13.2", "13.3", "13.4", "14.1", "14.2", "14.3", "14.4", "14.5"] },
    { "id": 5, "tasks": ["3.5", "5.4", "5.5", "5.6", "7.1", "7.5", "8.2", "8.3", "8.4", "13.5", "13.6", "13.7", "14.6"] },
    { "id": 6, "tasks": ["7.2", "7.3", "7.4", "7.6", "8.5", "8.6", "15.1", "15.2", "16.1", "16.3", "16.4", "17.1", "17.3", "17.5", "17.6"] },
    { "id": 7, "tasks": ["15.3", "15.4", "16.2", "17.2", "17.4", "17.7", "17.8"] }
  ]
}
```
