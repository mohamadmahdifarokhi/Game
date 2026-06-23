# Design Document

## Overview

The Telegram Mini Game Platform is a full-stack application delivered as both a Telegram Mini App (Web App) and a standalone web app, backed by a NestJS API and a MongoDB datastore. Players authenticate transparently through Telegram, browse a Reels-style vertical feed of lightweight mini-games, play any game instantly in-feed, compete solo or in multiplayer/group sessions, and climb friend and global leaderboards. Monetization is advertising-only (interstitial + rewarded); core gameplay is always free.

This document describes the architecture, module boundaries, runtime contracts, data models, anti-cheat strategy, monetization flow, the 20-game launch catalog with a common Game SDK, the Dockerized deployment topology, and the correctness properties that drive property-based testing.

### Design Goals

- **Instant, frictionless play**: feed-first UX, sub-2s game start, ≤2MB game payloads, asset caching.
- **Uniform game integration**: every mini-game implements one `GameModule` SDK contract so it plugs into the feed, scoring, leaderboards, and sharing identically.
- **Trustworthy leaderboards**: server-side anti-cheat (score range, minimum play time, signed submissions) before any score affects rankings.
- **Social by default**: deep links, group result sharing, friend and global leaderboards with daily/weekly/all-time ranges.
- **Operational reproducibility**: Docker compositions for dev and prod, env-based config with fail-fast on missing secrets.

### Technology Choices

| Concern | Choice | Rationale |
|---|---|---|
| Frontend | React + TypeScript, Vite | Fast builds, code-splitting per game, works inside Telegram WebView and standalone |
| Feed/animation | CSS scroll-snap + virtualized container | Native-feeling vertical paging, low overhead |
| Game runtime | Canvas/WebGL via a shared `GameModule` SDK | Lightweight, framework-agnostic games loaded as dynamic chunks |
| Backend | NestJS (modular) + TypeScript | First-class module/DI structure maps cleanly to bounded contexts |
| Realtime | WebSocket gateway (Socket.IO) | Multiplayer sessions, live ranking updates |
| Database | MongoDB + Mongoose | Flexible documents for heterogeneous games, fast leaderboard reads via indexes |
| Bot | Telegraf (Telegram Bot API) | Commands, deep links, inline result sharing |
| Ads | Pluggable `AdProvider` (AdsGram default) | Telegram-native rewarded/interstitial inventory; abstraction allows swap |
| Auth | Telegram `initData` HMAC validation + JWT session | No separate accounts; stateless session tokens |
| Deploy | Docker + docker-compose (dev/prod) | Consistent, reproducible environments |

## Architecture

### System Context

```mermaid
graph TB
    subgraph Telegram
        TGClient[Telegram Client]
        TGBotAPI[Telegram Bot API]
    end
    subgraph Frontend[React Frontend]
        Feed[Game_Feed]
        Engine[Game_Engine + Game SDK]
        ApiClient[API/WS Client]
    end
    subgraph Backend[NestJS Backend_API]
        Auth[Auth Module]
        Catalog[Game Catalog Module]
        Score[Score Service]
        Leader[Leaderboard Service]
        Match[Match Service - WS]
        Ad[Ad Service]
        Bot[Telegram Bot Module]
    end
    DB[(MongoDB)]
    AdNet[Ad Network - AdsGram]

    TGClient -->|opens Mini App + initData| Frontend
    TGClient <-->|commands / deep links| TGBotAPI
    TGBotAPI <--> Bot
    ApiClient -->|HTTPS REST| Auth
    ApiClient -->|HTTPS REST| Catalog
    ApiClient -->|HTTPS REST| Score
    ApiClient -->|HTTPS REST| Leader
    ApiClient -->|HTTPS REST| Ad
    ApiClient <-->|WebSocket| Match
    Engine -->|impression/reward| Ad
    Frontend <-->|ad render| AdNet
    Ad -->|reward callback verify| AdNet
    Auth --> DB
    Catalog --> DB
    Score --> DB
    Leader --> DB
    Match --> DB
    Ad --> DB
    Bot --> DB
```

### Request Lifecycle (high level)

1. Telegram client opens the Mini App; the frontend reads `window.Telegram.WebApp.initData` and POSTs it to `/auth/telegram`.
2. The Auth module validates the HMAC signature and freshness, upserts the Player, and returns a JWT `Session_Token`.
3. The frontend loads the catalog (`GET /games`), renders the feed, and lazy-loads each `GameModule` chunk on demand.
4. On game completion, the Game_Engine submits a signed score to the Score Service, which runs anti-cheat validation, persists the score, and triggers leaderboard updates.
5. Multiplayer sessions are coordinated over WebSocket via the Match Service.
6. Ads are requested through the Ad Service/provider at eligible moments; impressions and rewards are recorded.

### Backend Module Map (bounded contexts)

```mermaid
graph LR
    AuthM[AuthModule] --> PlayerRepo
    CatalogM[GameCatalogModule] --> GameRepo
    ScoreM[ScoreModule] --> ScoreRepo
    ScoreM --> GameRepo
    ScoreM --> LeaderM[LeaderboardModule]
    LeaderM --> LeaderRepo
    MatchM[MatchModule] --> SessionRepo
    MatchM --> ScoreM
    AdM[AdModule] --> AdRepo
    BotM[TelegramBotModule] --> PlayerRepo
    AuthM -.JWT guard.-> CatalogM
    AuthM -.JWT guard.-> ScoreM
    AuthM -.JWT guard.-> LeaderM
    AuthM -.WS guard.-> MatchM
    AuthM -.JWT guard.-> AdM
```

Each module owns its Mongoose schema(s) and exposes a service; cross-module access goes through injected services (never direct repo sharing) to keep contexts decoupled (addresses separation-of-concerns goals).

## Components and Interfaces

### Frontend Components

#### Game_Feed
- Full-viewport vertical pager using CSS scroll-snap with a virtualized window (renders current ± 1 slides).
- Each slide (`GamePreviewCard`) shows: game name, preview asset (image/looping video/canvas thumb), the player's personal best, and a Start control.
- Maintains `feedPosition` (index) and restores it after returning from a game (Req 3.5).
- Preloads the next preview asset and prefetches the next `GameModule` chunk before the player reaches it (Req 2.7, 4.4).
- Infinite scroll: when nearing the last loaded preview, requests the next page from `GET /games?cursor=` (Req 2.6).

```typescript
interface FeedState {
  items: GamePreview[];
  position: number;           // current slide index
  cursor: string | null;      // pagination cursor
  hasMore: boolean;
}

interface GamePreview {
  gameId: string;
  name: string;
  description: string;
  category: string;
  previewAssetUrl: string;
  personalBest: number | null;
}
```

#### Game_Engine + Game SDK
- Loads a `GameModule` (dynamic import of the game's chunk), mounts it into an in-feed container, and brokers all platform interactions so individual games stay tiny and uniform.
- Enforces the runtime contract: start prompt/rules, frame loop, end-of-session result, replay/back controls (Req 3.1–3.4).
- Tracks authoritative `playTimeMs` (engine-measured, not game-reported) and a per-session nonce for signed submission (anti-cheat, Req 15).
- Caches loaded modules and assets for session reuse (Req 4.4).

The Game SDK is the single contract every one of the 20 games implements:

```typescript
// Implemented by every mini-game; the only integration surface a game author needs.
interface GameModule {
  readonly meta: GameMeta;
  // Called by Game_Engine to start a play session in the provided container.
  mount(ctx: GameContext): GameInstance;
}

interface GameMeta {
  id: string;                 // stable game id, matches catalog
  name: string;
  category: GameCategory;
  // Declared scoring bounds the engine/server use for sanity (server is source of truth).
  scoreRange: { min: number; max: number };
  higherIsBetter: boolean;
}

interface GameContext {
  container: HTMLElement;
  assets: AssetLoader;        // cache-aware asset loading (Req 4.4)
  rng: () => number;          // seeded RNG for fairness/replays
  onReady: () => void;        // engine starts the <2s timer baseline
  onScore: (current: number) => void; // live score (used for multiplayer streams)
  onGameOver: (result: GameResult) => void;
}

interface GameResult {
  score: number;
  // engine overrides playTimeMs with its own measurement before submission
  meta?: Record<string, number | string | boolean>;
}

interface GameInstance {
  pause(): void;
  resume(): void;
  destroy(): void;            // engine calls on back/replay to free memory
}

type GameCategory =
  | 'reflex' | 'puzzle' | 'arcade' | 'memory' | 'precision' | 'word' | 'rhythm';
```

This uniform contract is what lets the feed, scoring, leaderboards, and sharing treat all 20 games identically (Req 5.5: new games add a `GameModule` + catalog record, no changes to existing games).

### Backend Modules and HTTP/WS Contracts

#### Auth Module (Req 1, 14.3)
Validates Telegram `initData` and issues/validates session tokens.

initData validation algorithm (server-side):
1. Parse the `initData` query string into key/value pairs; extract and remove `hash`.
2. Build `data_check_string` = keys sorted alphabetically, joined as `key=value` with `\n`.
3. `secret_key = HMAC_SHA256("WebAppData", bot_token)`.
4. Computed `hash = HMAC_SHA256(data_check_string, secret_key)` (hex).
5. Compare via constant-time equality with the provided `hash`; reject if mismatch (Req 1.3).
6. Reject if `auth_date` is older than 86400s (Req 1.4).

> Source pattern: [Telegram Web App data validation](https://stackoverflow.com/a/78441046). Content was rephrased for compliance with licensing restrictions.

```
POST /auth/telegram
  body:    { initData: string }
  200:     { sessionToken: string, player: PlayerDTO }
  401:     { error: 'INVALID_SIGNATURE' | 'EXPIRED_AUTH_DATA' }

# All protected routes use Authorization: Bearer <sessionToken>
# JwtAuthGuard validates token -> 401 INVALID_SESSION on failure (Req 1.7, 1.8)
```

A `friends/sync` endpoint records the player's Telegram contacts that also use the platform (populated when the client shares contact context), enabling Friend_Leaderboard membership (Req 10).

#### Game Catalog Module (Req 5)
```
GET /games?cursor=<id>&limit=<n>
  200: { items: GamePreview[], nextCursor: string | null }
  # excludes disabled games (Req 5.4), ordered by rank (Req 5.3)

GET /games/:gameId
  200: GameDTO  (id, name, description, category, previewAssetRef, rank, enabled, scoreRange, minPlayTimeMs)
  404: { error: 'GAME_NOT_FOUND' }
```

#### Score Service (Req 6, 14.2, 15)
```
POST /scores
  body: {
    gameId: string,
    score: number,
    playTimeMs: number,        // engine-measured
    sessionNonce: string,      // issued per play session
    signature: string          // HMAC over (playerId|gameId|score|playTimeMs|nonce)
  }
  201: { recorded: true, personalBest: number, isNewBest: boolean }
  400: { error: 'VALIDATION_ERROR', reason: 'UNKNOWN_GAME' | 'BAD_SIGNATURE'
                  | 'SCORE_OUT_OF_RANGE' | 'PLAYTIME_TOO_SHORT' }
  401: { error: 'INVALID_SESSION' }
```

Validation pipeline (ordered; first failure rejects and, for anti-cheat failures, records a `rejected-score` event):
1. Valid session token (Req 6.2, 1.7).
2. Known, enabled game id (Req 6.2).
3. Signature matches the per-session nonce (anti-cheat signed submission; nonce single-use to block replay).
4. `scoreRange.min ≤ score ≤ scoreRange.max` (Req 15.1, 15.2).
5. `playTimeMs > game.minPlayTimeMs` (Req 15.3, 15.4).
6. Persist score (Req 14.2); update personal best only if it strictly exceeds prior best (Req 6.4); trigger leaderboard update (Req 9.3).

#### Leaderboard Service (Req 9, 10)
```
GET /leaderboards/:gameId?scope=global|friends&range=daily|weekly|alltime
  200: {
    scope, range,
    top: LeaderboardEntry[],     // descending by score (Req 9.1)
    me: { rank: number, score: number } | null  // (Req 9.2, 10.2)
  }
```
- Tie-break: equal scores rank the earlier achiever higher (Req 9.5) via compound sort `(score desc, achievedAt asc)`.
- `friends` scope restricts membership to the requester + their platform-using contacts (Req 10.1); returns the requester alone when no contacts qualify (Req 10.3).
- Ranges are computed against a `leaderboard_entries` collection keyed by `(gameId, range bucket)`; `alltime` uses personal-best entries, `daily`/`weekly` use best-in-window entries.

#### Match Service (Req 7) — WebSocket gateway
```
WS namespace: /match
  -> create   { gameId, maxPlayers }      => { sessionId, joinRef }     (Req 7.1)
  -> join     { joinRef }                 => { sessionId, players[] }
                                             | error NOT_JOINABLE       (Req 7.2, 7.3)
  -> start    { sessionId }               => broadcast 'started'
  -> submit   { sessionId, score, playTimeMs, signature } (Req 7.4)
  <- 'player_finished' { playerId }
  <- 'ranking' { ranking: RankedResult[] } // when all finished or resolved (Req 7.5, 7.6)
  on disconnect: mark participant INCOMPLETE and resolve session (Req 7.7)
```
Session states: `LOBBY -> IN_PROGRESS -> RESOLVED`. Join allowed only in `LOBBY` and when `players < maxPlayers`. Each multiplayer score reuses the Score Service anti-cheat pipeline.

#### Ad Service (Req 11)
Pluggable provider abstraction; AdsGram is the default implementation.
```
POST /ads/interstitial/eligibility   { gameId } => { eligible: boolean }   (Req 11.1, 11.2)
POST /ads/impression  { gameId, adType, status: 'shown'|'load_failed' } => { recorded: true }  (Req 11.4, 11.5, 11.6)
POST /ads/reward      { gameId, adProviderToken } => { granted: boolean, reward?: Reward }      (Req 11.3, 11.6)
```
- Frequency limit: server tracks `lastInterstitialAt` per player; eligibility is false within the configured minimum interval (Req 11.2).
- Rewarded grant occurs only after provider confirms completion (server-side verification of `adProviderToken`); failure withholds reward but never blocks gameplay (Req 11.3, 11.6).
- Core gameplay never depends on ad availability (Req 11.7, 11.8) — ad calls are best-effort and isolated from the game loop.

```typescript
interface AdProvider {
  verifyRewardCompletion(token: string, playerId: string): Promise<boolean>;
}
```

#### Telegram Bot Module (Req 8, 12)
- `/start` → reply with a Web App button opening the Mini_App (Req 12.1).
- `/start <payload>` where payload encodes `g_<gameId>` (and optional `r_<refPlayerId>`) → button opens Mini_App at that game (Req 12.2, 8.3).
- Unknown command → reply listing available commands (Req 12.3).
- Result sharing: builds an inline message with game name, score, and a deep link `t.me/<bot>?startapp=g_<gameId>_r_<playerId>` for attribution (Req 8.1, 8.2, 8.4).

```typescript
function buildShareDeepLink(botUsername: string, gameId: string, refPlayerId: string): string;
function parseStartPayload(payload: string): { gameId?: string; refPlayerId?: string };
```

## Data Models

MongoDB collections (Mongoose schemas). All write paths surface errors to the caller and never report false success (Req 14.4).

### players
```typescript
{
  _id: ObjectId,
  telegramId: number,          // unique index (Req 14.3)
  username?: string,
  firstName?: string,
  photoUrl?: string,
  contacts: number[],          // telegramIds of platform-using contacts (Req 10)
  createdAt: Date,
  updatedAt: Date
}
// indexes: { telegramId: 1 } unique
```

### games
```typescript
{
  _id: string,                 // stable gameId (e.g., "tap-rush")
  name: string,
  description: string,
  category: GameCategory,
  previewAssetRef: string,
  rank: number,                // configurable ordering (Req 5.3)
  enabled: boolean,            // disabled excluded from catalog (Req 5.4)
  scoreRange: { min: number, max: number },  // anti-cheat (Req 15.1)
  higherIsBetter: boolean,
  minPlayTimeMs: number,       // anti-cheat (Req 15.3)
  createdAt: Date
}
// indexes: { enabled: 1, rank: 1 }
```

### scores
```typescript
{
  _id: ObjectId,
  playerId: ObjectId,
  gameId: string,
  score: number,
  playTimeMs: number,
  sessionId?: ObjectId,        // set for multiplayer
  createdAt: Date              // tie-break + range bucketing (Req 9.5, 14.2)
}
// indexes: { gameId: 1, score: -1, createdAt: 1 }, { playerId: 1, gameId: 1 }
```

### leaderboard_entries  (aggregates for fast reads, Req 9, 10)
```typescript
{
  _id: ObjectId,
  gameId: string,
  playerId: ObjectId,
  telegramId: number,          // enables friend filtering without joins
  range: 'daily' | 'weekly' | 'alltime',
  bucket: string,              // e.g., '2024-06-10' (daily), '2024-W24' (weekly), 'ALL'
  bestScore: number,
  achievedAt: Date,
  updatedAt: Date
}
// indexes: { gameId: 1, range: 1, bucket: 1, bestScore: -1, achievedAt: 1 } (unique on gameId,playerId,range,bucket)
```

### multiplayer_sessions  (Req 7)
```typescript
{
  _id: ObjectId,
  gameId: string,
  joinRef: string,             // unique shareable token
  hostPlayerId: ObjectId,
  maxPlayers: number,
  state: 'LOBBY' | 'IN_PROGRESS' | 'RESOLVED',
  participants: [{
    playerId: ObjectId,
    finalScore?: number,
    status: 'JOINED' | 'FINISHED' | 'INCOMPLETE'
  }],
  ranking?: { playerId: ObjectId, rank: number, score: number | null }[],
  createdAt: Date,
  resolvedAt?: Date
}
// indexes: { joinRef: 1 } unique
```

### ad_impressions  (Req 11.4)
```typescript
{
  _id: ObjectId,
  playerId: ObjectId,
  gameId: string,
  adType: 'interstitial' | 'rewarded',
  status: 'shown' | 'load_failed' | 'rewarded',
  rewardGranted?: boolean,
  createdAt: Date
}
// indexes: { playerId: 1, createdAt: -1 }
```

### rejected_scores  (anti-cheat audit, Req 15.2, 15.4)
```typescript
{
  _id: ObjectId,
  playerId: ObjectId,
  gameId: string,
  submittedScore: number,
  reason: 'SCORE_OUT_OF_RANGE' | 'PLAYTIME_TOO_SHORT' | 'BAD_SIGNATURE',
  createdAt: Date
}
```

## The 20 Launch Games

All 20 implement the `GameModule` SDK and plug into the feed/scoring/leaderboards uniformly. Each is small (≤2MB payload), one-thumb, instantly understandable, and score-maximizing for leaderboard competition.

| # | gameId | Name | Category | Core loop / challenge | Score metric |
|---|---|---|---|---|---|
| 1 | tap-rush | Tap Rush | reflex | Tap targets before they vanish; speeds up | targets hit |
| 2 | color-match | Color Match | reflex | Tap when moving block matches the target color | correct matches |
| 3 | stack-tower | Stack Tower | precision | Drop blocks to stack; trim misaligned overhang | tower height |
| 4 | flappy-dot | Flappy Dot | arcade | Tap to fly through gaps | gaps passed |
| 5 | 2048-mini | 2048 Mini | puzzle | Swipe-merge tiles to reach high values | board value |
| 6 | memory-flip | Memory Flip | memory | Flip and match pairs against a timer | pairs / time bonus |
| 7 | reaction-time | Reaction Time | reflex | Tap the instant the screen turns green | inverse latency |
| 8 | snake-classic | Snake | arcade | Eat, grow, avoid self-collision | length |
| 9 | brick-breaker | Brick Breaker | arcade | Bounce ball to clear bricks | bricks cleared |
| 10 | word-chain | Word Chain | word | Form valid words from rolling letters | word score |
| 11 | math-blitz | Math Blitz | puzzle | Solve quick arithmetic under a timer | correct answers |
| 12 | rhythm-tap | Rhythm Tap | rhythm | Tap to the beat on falling notes | combo score |
| 13 | maze-runner | Maze Runner | puzzle | Tilt/swipe to exit a maze fast | inverse time |
| 14 | balloon-pop | Balloon Pop | reflex | Pop only the correct-colored balloons | correct pops |
| 15 | sky-jump | Sky Jump | arcade | Bounce upward on platforms (Doodle-style) | height |
| 16 | simon-says | Simon Says | memory | Repeat the growing sequence | sequence length |
| 17 | dodge-storm | Dodge Storm | reflex | Dodge falling hazards as long as possible | survival time |
| 18 | precision-ring | Precision Ring | precision | Tap when the rotating marker aligns with the gate | rings cleared |
| 19 | tile-tap | Don't Tap White | precision | Tap black tiles, avoid white, speeds up | tiles tapped |
| 20 | bubble-shoot | Bubble Shooter | arcade | Aim and match 3+ bubbles to clear | bubbles cleared |

Adding game #21 later requires only a new `GameModule` chunk + a `games` document (Req 5.5).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The following properties were derived from the acceptance criteria via the prework analysis and consolidated to remove redundancy. Each is universally quantified and intended for property-based testing with **fast-check**. Logic that is environment-dependent (performance, frame rate, bundle size), pure configuration/IaC (Docker), or one-shot wiring is excluded and covered by smoke/integration/unit tests as noted in the Testing Strategy.

### Property 1: Telegram initData verification accepts valid and rejects tampered or stale data

*For any* set of Telegram initData fields signed with a given bot token, verification succeeds when the signature matches and `now - auth_date <= 86400`; and *for any* mutation of any field, the hash, or an `auth_date` older than 86400 seconds, verification fails with an authentication error.

**Validates: Requirements 1.2, 1.3, 1.4**

### Property 2: Session token round-trip and rejection

*For any* verified player, validating the issued Session_Token recovers claims identifying that player; and *for any* token whose `exp` is in the past or whose signature is corrupted, validation rejects it as a 401 authentication error.

**Validates: Requirements 1.6, 1.7, 1.8**

### Property 3: Player identity is unique per Telegram id

*For any* sequence of successful authentications sharing the same Telegram user id, exactly one Player record exists keyed by that id, and its identity is stable across the sequence.

**Validates: Requirements 1.5, 14.3**

### Property 4: Feed navigation round-trip

*For any* feed list and current index that is not at a boundary, advancing to the next preview and then reversing returns to the original index, and advancing/reversing always stays within `[0, length-1]`.

**Validates: Requirements 2.2, 2.3**

### Property 5: Preview content completeness

*For any* game and the requesting player's personal best for it, the rendered preview contains the game name, the preview asset reference, and that personal best score.

**Validates: Requirements 2.4**

### Property 6: Feed pagination on reaching the end

*For any* loaded feed with a non-null `nextCursor`, when the active index reaches the last loaded preview, the controller issues exactly one request for additional previews using that cursor.

**Validates: Requirements 2.6**

### Property 7: Next preview asset is preloaded

*For any* feed position that has a successor, the successor's preview asset is requested for preload before the player activates it.

**Validates: Requirements 2.7**

### Property 8: Feed position is restored after play

*For any* feed index, entering a game from that position and then returning to the feed restores the same index.

**Validates: Requirements 3.5**

### Property 9: Cached assets are reused

*For any* sequence of game-asset requests, a request for an asset already loaded in the current session resolves from cache and triggers no additional network fetch.

**Validates: Requirements 4.4**

### Property 10: Catalog metadata completeness

*For any* game returned in the catalog, the response includes a unique identifier, name, description, category, and preview asset reference, each non-empty.

**Validates: Requirements 5.2**

### Property 11: Catalog ordering by configurable rank

*For any* set of enabled games, the catalog response is ordered non-decreasingly by `rank`, with `gameId` as a stable secondary key.

**Validates: Requirements 5.3**

### Property 12: Disabled games are excluded

*For any* set of games with arbitrary `disabled` flags, the catalog response contains no game whose `disabled` is true and every enabled game otherwise eligible for the page.

**Validates: Requirements 5.4**

### Property 13: Adding a game is additive

*For any* existing catalog and any new game inserted, every pre-existing game record is unchanged and the catalog subsequently includes the new game.

**Validates: Requirements 5.5**

### Property 14: Score submission validation gate

*For any* score submission, it is accepted only if the game id is known **and** `scoreMin <= score <= scoreMax` **and** `playTimeMs > minPlayTimeMs`; otherwise it is rejected with the corresponding reason (`INVALID_GAME`, `SCORE_OUT_OF_RANGE`, or `PLAY_TIME_TOO_SHORT`), and range or play-time rejections record a rejected-score event.

**Validates: Requirements 6.2, 6.3, 15.1, 15.2, 15.3, 15.4**

### Property 15: Personal best is the running maximum

*For any* sequence of accepted scores for a given player and game, the stored personal best equals the maximum of those scores; submitting a score not exceeding the current best never changes it, and querying the personal best returns that maximum.

**Validates: Requirements 6.4, 6.5**

### Property 16: Score persistence round-trip

*For any* accepted score submission, the persisted Score document, when read back, contains the player identifier, game identifier, score value, and creation timestamp matching the submission.

**Validates: Requirements 14.2**

### Property 17: Write failures never report success

*For any* score or player write that fails at the database layer, the operation returns an error to the caller and does not report the write as successful.

**Validates: Requirements 14.4**

### Property 18: Multiplayer session creation yields a unique join reference

*For any* sequence of session-create requests, each produces a distinct `sessionId` and a distinct `joinRef`, and each `joinRef` resolves to exactly its originating session.

**Validates: Requirements 7.1**

### Property 19: Join is allowed only when open and not full

*For any* multiplayer session, a join is accepted (adding the player and increasing participant count by one) if and only if the session status is `open` and the participant count is below `maxPlayers`; otherwise the join is denied with a descriptive reason (`STARTED`, `FULL`, or `NOT_FOUND`).

**Validates: Requirements 7.2, 7.3**

### Property 20: Session resolution ranks submitters and tolerates non-submitters

*For any* multiplayer session, when resolution occurs the participants who submitted are ranked by score in descending order, participants who never submitted (including disconnects) are marked `incomplete` and ranked last, and the session reaches the `resolved` state.

**Validates: Requirements 7.4, 7.5, 7.7**

### Property 21: Share/deep-link round-trip

*For any* game id and originating player id, parsing the deep link produced for a share or `/start` parameter recovers exactly that game id and player id.

**Validates: Requirements 8.2, 8.3, 8.4, 12.2**

### Property 22: Global leaderboard ordering and requester rank

*For any* set of recorded scores for a game, the global leaderboard entries are sorted by score in descending order, and the returned requester rank equals the requester's position within that complete ordering.

**Validates: Requirements 9.1, 9.2, 9.3**

### Property 23: Leaderboard tie-breaking by earliest achievement

*For any* set of scores containing ties, among players with equal scores the one whose `achievedAt` is earlier receives the smaller (higher) rank.

**Validates: Requirements 9.5**

### Property 24: Leaderboard time-range filtering

*For any* set of scores and a requested range of daily, weekly, or all-time, every returned entry's qualifying `achievedAt` falls within the corresponding window (all-time imposes no bound).

**Validates: Requirements 9.4**

### Property 25: Friend leaderboard membership and rank

*For any* set of players and contacts, every friend-leaderboard entry's player belongs to the set of the requester plus the requester's contacts who are registered players, the requester rank equals their position within that scoped ordering, and when the requester has no platform contacts the leaderboard contains only the requester.

**Validates: Requirements 10.1, 10.2, 10.3**

### Property 26: Interstitial frequency capping

*For any* impression history and current time, an interstitial is eligible if and only if the elapsed time since the last interstitial is greater than or equal to the configured minimum interval.

**Validates: Requirements 11.1, 11.2**

### Property 27: Rewarded ads grant rewards only on completion

*For any* ad outcome, a reward is granted if and only if the ad type is rewarded and the outcome is `completed`; on a rewarded load failure the reward is withheld.

**Validates: Requirements 11.3, 11.6**

### Property 28: Impression recording completeness

*For any* displayed advertisement, the recorded impression contains the game identifier, the player identifier, and the advertisement type; and *for any* load failure, a load-failure event is recorded.

**Validates: Requirements 11.4, 11.5**

### Property 29: Ads never block core gameplay

*For any* advertisement type and outcome — including load failures and unavailability — the player is allowed to continue core gameplay.

**Validates: Requirements 11.5, 11.6, 11.8**

### Property 30: Startup fails on missing required secrets

*For any* subset of the required secrets that is absent from the environment at production startup, the Backend_API fails to start and reports the missing configuration key(s).

**Validates: Requirements 13.8**

## Error Handling

### Authentication Errors

- Invalid/tampered `initData` or stale `auth_date` → `401 Unauthorized` with `AUTH_INVALID` / `AUTH_EXPIRED` (Req 1.3, 1.4).
- Missing, malformed, or expired `Session_Token` → `401 Unauthorized` with `AUTH_TOKEN_INVALID` (Req 1.8).
- All auth failures are logged without echoing secret material (bot token, raw token).

### Validation Errors

- Unknown `gameId` → `422` with `INVALID_GAME` (Req 6.2, 6.3).
- Score outside `[scoreMin, scoreMax]` → `422` with `SCORE_OUT_OF_RANGE`; a rejected-score event is recorded (Req 15.1, 15.2).
- `playTimeMs <= minPlayTimeMs` → `422` with `PLAY_TIME_TOO_SHORT`; a rejected-score event is recorded (Req 15.3, 15.4).

### Multiplayer Errors

- Join to a started, full, or unknown session → `joinDenied` event with `STARTED` / `FULL` / `NOT_FOUND` (Req 7.3).
- Participant disconnect → mark `incomplete`, attempt session resolution; never block other participants (Req 7.7).

### Persistence Errors

- Any failed MongoDB write surfaces an error to the caller; the operation is never reported as successful, and no partial success is acknowledged (Req 14.4).
- Unique-index violations on `Player.tgId` are treated as a concurrent upsert and resolved to the existing record (Req 14.3).

### Advertising Errors

- Interstitial load failure → continue gameplay, record `load_failure` (Req 11.5).
- Rewarded load failure → withhold reward, continue gameplay, record `load_failure` (Req 11.6).
- Ad subsystem errors are isolated so they can never interrupt or gate gameplay (Req 11.8).

### Configuration Errors

- Missing required secret at production startup → fail fast with a clear message naming the missing key; the process exits non-zero (Req 13.8).

## Testing Strategy

The platform uses a dual approach: **property-based tests** for universal correctness and **example/integration/smoke tests** for concrete scenarios, infrastructure, and environment-dependent behavior.

### Property-Based Testing

- **Library**: `fast-check` (with Jest on the backend, Vitest on the frontend). PBT is not implemented from scratch.
- **Iterations**: each property test runs a minimum of 100 generated cases.
- **Tagging**: each property test is tagged with a comment referencing its design property, in the format:
  `// Feature: telegram-mini-game-platform, Property {number}: {property_text}`
- **Coverage**: each of the 30 correctness properties above is implemented by a single property-based test. Generators model players, games (with anti-cheat bounds), score sequences (including ties and timestamps), feed lists/indices, multiplayer participant sets (including non-submitters), ad impression histories, and deep-link inputs. External dependencies (MongoDB, Telegram API, ad network) are mocked so the pure logic under test can run hundreds of iterations cheaply; Property 16 and 17 use an in-memory or mocked repository with injectable failures.

Generators must include edge cases by construction: empty contact lists (Prop 25), scores exactly at `scoreMin`/`scoreMax` and play time exactly at `minPlayTimeMs` (Prop 14), `auth_date` exactly at the 86400-second boundary (Prop 1), full and just-below-full sessions (Prop 19), and non-ASCII/special characters in names and share text (Prop 5, 10, 21).

### Unit and Example Tests

Concrete behaviors not suited to universal quantification:

- Auth endpoint receives and parses `initData` (Req 1.1).
- Feed renders one full-viewport preview and a start control (Req 2.1, 2.5).
- Game engine mounts the registered module, shows the rules/prompt, and on end shows final score plus replay/return/share controls (Req 3.1–3.4, 8.1).
- Solo completion submits the result to Score_Service (Req 6.1).
- Resolved multiplayer session emits `sessionResult` to all participants (Req 7.6).
- Bot `/start` replies with a Mini App button; unknown commands reply with the command list (Req 12.1, 12.3).

### Integration Tests

- Player and Score persistence against a real (containerized) MongoDB: create then read back (Req 14.1, and end-to-end form of 14.2).
- Dev Docker composition boots and binds configuration from environment variables (Req 13.6).
- End-to-end multiplayer flow across two Socket.IO clients (create → join → submit → resolve).

### Smoke and Configuration Tests

- Catalog seed contains at least 20 enabled games (Req 5.1).
- Each per-game bundle chunk is at most 2 MB (Req 4.2), enforced as a CI bundle-size assertion.
- Dockerfiles for frontend, Backend_API, and MongoDB reference exist, and dev/prod compose files start all three services (Req 13.1–13.5).
- Production configuration sources secrets from environment variables, not committed files (Req 13.7).

### Performance Tests (non-PBT)

Environment-dependent criteria are verified with targeted performance checks rather than property tests:

- Game session begins within 2000 ms on a ≥5 Mbps connection (Req 4.1).
- Running games render at ≥30 FPS on 60 FPS-capable devices (Req 4.3).

### Why Some Criteria Are Not Property-Tested

Performance/timing (4.1, 4.3), bundle size (4.2), seed counts (5.1), Docker/IaC definitions (13.1–13.7), and pure wiring/UI presence criteria do not have meaningful "for all inputs" behavior — their outcome does not vary with generated input — so they use smoke, integration, snapshot, or example tests instead, per the testing guidance.
