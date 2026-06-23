# Requirements Document

## Introduction

The Telegram Mini Game Platform is a web application that doubles as a Telegram bot and Telegram Mini App. Users browse a vertical, swipeable feed of lightweight mini-games (Reels-style), play any game instantly from the feed, compete solo or with friends and groups, and track their standing on friend and global leaderboards. The platform launches with 20 challenging, addictive mini-games and is monetized primarily through advertising rather than direct user charges. The system is built with a React frontend, a NestJS backend, and a MongoDB database, and is fully containerized with Docker for both development and production environments.

This document defines the functional and non-functional requirements for the platform using EARS patterns and INCOSE quality rules.

## Glossary

- **Platform**: The complete Telegram Mini Game Platform, including frontend, backend, and database components.
- **Game_Feed**: The vertical, swipeable feed component that presents one mini-game preview per screen, navigated by swipe or scroll gestures.
- **Game**: A single playable mini-game unit with defined rules, scoring, and a preview asset.
- **Mini_App**: The Telegram Mini App (Web App) surface that renders the Platform inside the Telegram client.
- **Telegram_Bot**: The Telegram bot that serves as an entry point to the Mini_App and handles commands, deep links, and group sharing.
- **Game_Engine**: The frontend runtime responsible for loading, running, and reporting results for a Game.
- **Backend_API**: The NestJS service layer exposing HTTP and WebSocket endpoints to the frontend.
- **Score_Service**: The Backend_API component responsible for validating, recording, and aggregating game scores.
- **Leaderboard_Service**: The Backend_API component responsible for computing and serving rankings.
- **Global_Leaderboard**: A ranking of all players worldwide for a given Game or aggregate metric.
- **Friend_Leaderboard**: A ranking limited to a player and their Telegram contacts who use the Platform.
- **Match_Service**: The Backend_API component responsible for creating, joining, and resolving multiplayer game sessions.
- **Multiplayer_Session**: A shared game instance in which two or more players compete on the same Game.
- **Ad_Service**: The Backend_API component responsible for requesting, displaying, and recording advertisement impressions and rewards.
- **Player**: An authenticated user identified by their Telegram account.
- **Telegram_Auth_Data**: The signed initialization data provided by the Telegram client used to authenticate a Player.
- **Session_Token**: A signed token issued by the Backend_API that authenticates subsequent Player requests.
- **Score**: A numeric result a Player achieves in a single Game play session.
- **Reward**: A virtual benefit (such as an extra life, retry, or cosmetic unlock) granted to a Player.
- **Game_Catalog**: The set of all Games available on the Platform.
- **Surface**: A Telegram context in which the Platform is reachable, namely a private chat with the Telegram_Bot, a group chat, a channel, or the Mini_App.
- **Inline_Game_Message**: A message produced by the Telegram_Bot (via the Telegram Games API / inline mode) that embeds a playable Game and a Play control directly inside a group chat, channel, or private chat.
- **Chat_Session**: A Multiplayer_Session whose membership is scoped to the members of a specific Telegram group or channel where an Inline_Game_Message was posted.

## Requirements

### Requirement 1: Telegram Authentication

**User Story:** As a Player, I want to be authenticated automatically through my Telegram account, so that I can start playing without creating a separate account.

#### Acceptance Criteria

1. WHEN the Mini_App is opened inside the Telegram client, THE Backend_API SHALL receive the Telegram_Auth_Data from the frontend.
2. WHEN Telegram_Auth_Data is received, THE Backend_API SHALL verify the cryptographic signature of the Telegram_Auth_Data using the bot token.
3. IF the Telegram_Auth_Data signature is invalid, THEN THE Backend_API SHALL reject the authentication request and return an authentication error.
4. IF the Telegram_Auth_Data timestamp is older than 86400 seconds, THEN THE Backend_API SHALL reject the authentication request and return an authentication error.
5. WHEN Telegram_Auth_Data is verified successfully, THE Backend_API SHALL create or update a Player record keyed by the Telegram user identifier.
6. WHEN a Player record is created or updated, THE Backend_API SHALL issue a Session_Token to the frontend.
7. WHEN a request includes a Session_Token, THE Backend_API SHALL validate the Session_Token before processing the request.
8. IF a request includes an expired or invalid Session_Token, THEN THE Backend_API SHALL return an authentication error with HTTP status 401.

### Requirement 2: Reels-Style Game Feed

**User Story:** As a Player, I want to scroll through a vertical feed of games like Reels, so that I can quickly discover games I want to play.

#### Acceptance Criteria

1. WHEN a Player opens the Platform, THE Game_Feed SHALL display one Game preview occupying the full viewport.
2. WHEN a Player performs a vertical swipe or scroll gesture, THE Game_Feed SHALL advance to the next Game preview in the feed.
3. WHEN a Player performs a reverse vertical swipe or scroll gesture, THE Game_Feed SHALL return to the previous Game preview in the feed.
4. WHEN a Game preview becomes visible in the Game_Feed, THE Game_Feed SHALL display the Game name, a preview asset, and the Player personal best Score for that Game.
5. WHILE a Player is viewing a Game preview, THE Game_Feed SHALL display a control to start the Game immediately.
6. WHEN a Player reaches the last loaded Game preview, THE Game_Feed SHALL request additional Game previews from the Backend_API.
7. THE Game_Feed SHALL preload the next Game preview asset before the Player reaches it.

### Requirement 3: Instant Game Play From Feed

**User Story:** As a Player, I want to play a game immediately from the feed when I like it, so that I do not have to navigate away or wait.

#### Acceptance Criteria

1. WHEN a Player activates the start control on a Game preview, THE Game_Engine SHALL load and start the selected Game within the current view.
2. WHEN a Game starts, THE Game_Engine SHALL display the Game rules or a starting prompt to the Player.
3. WHEN a Game session ends, THE Game_Engine SHALL display the Player final Score for that session.
4. WHEN a Game session ends, THE Game_Engine SHALL present controls to replay the Game and to return to the Game_Feed.
5. WHEN a Player returns to the Game_Feed from a Game, THE Game_Feed SHALL restore the feed position the Player previously viewed.

### Requirement 4: Lightweight and Fast Game Loading

**User Story:** As a Player, I want games to load quickly and run smoothly, so that I stay engaged without waiting.

#### Acceptance Criteria

1. WHEN a Player activates the start control on a Game preview, THE Game_Engine SHALL begin the Game session within 2000 milliseconds on a connection of at least 5 megabits per second.
2. THE initial download payload of any single Game SHALL NOT exceed 2 megabytes.
3. WHILE a Game is running on a device that supports 60 frames per second, THE Game_Engine SHALL render the Game at a minimum of 30 frames per second.
4. WHERE a Game asset has been loaded previously in the current session, THE Game_Engine SHALL reuse the cached asset instead of downloading it again.

### Requirement 5: Game Catalog

**User Story:** As a Player, I want access to a variety of challenging games at launch, so that I have enough content to stay engaged.

#### Acceptance Criteria

1. THE Game_Catalog SHALL contain at least 20 distinct Games at launch.
2. THE Backend_API SHALL provide metadata for each Game including a unique identifier, name, description, category, and preview asset reference.
3. WHEN the frontend requests the Game_Catalog, THE Backend_API SHALL return the list of available Games ordered by a configurable ranking value.
4. WHERE a Game is marked as disabled, THE Backend_API SHALL exclude that Game from the Game_Catalog returned to Players.
5. THE Backend_API SHALL support adding new Games to the Game_Catalog without requiring changes to existing Game records.

### Requirement 6: Solo Play and Personal Scoring

**User Story:** As a Player, I want to play games solo and see my own score, so that I can track my personal progress.

#### Acceptance Criteria

1. WHEN a Player completes a solo Game session, THE Game_Engine SHALL submit the achieved Score to the Score_Service.
2. WHEN the Score_Service receives a Score submission, THE Score_Service SHALL validate that the submission includes a valid Session_Token and a known Game identifier.
3. IF a Score submission fails validation, THEN THE Score_Service SHALL reject the submission and return a validation error.
4. WHEN a valid Score is recorded, THE Score_Service SHALL update the Player personal best Score for that Game IF the new Score exceeds the existing personal best.
5. WHEN a Player views a Game for which they have a recorded Score, THE Backend_API SHALL return the Player personal best Score for that Game.

### Requirement 7: Multiplayer and Group Play

**User Story:** As a Player, I want to play games with friends or in a group, so that I can compete socially.

#### Acceptance Criteria

1. WHEN a Player chooses to start a Multiplayer_Session for a Game, THE Match_Service SHALL create a Multiplayer_Session and return a shareable join reference.
2. WHEN a Player opens a valid join reference, THE Match_Service SHALL add the Player to the corresponding Multiplayer_Session IF the Multiplayer_Session has not started and is not full.
3. IF a Player opens a join reference for a Multiplayer_Session that has already started or is full, THEN THE Match_Service SHALL deny entry and return a descriptive error.
4. WHILE a Multiplayer_Session is in progress, THE Match_Service SHALL accept Score submissions from each participating Player for that session.
5. WHEN all participating Players in a Multiplayer_Session have submitted a final Score, THE Match_Service SHALL determine the session ranking by Score in descending order.
6. WHEN a Multiplayer_Session ranking is determined, THE Backend_API SHALL return the session ranking to each participating Player.
7. IF a participating Player disconnects before submitting a final Score, THEN THE Match_Service SHALL record that Player session result as incomplete and proceed to resolve the Multiplayer_Session.

### Requirement 8: Result Sharing to Telegram Groups

**User Story:** As a Player, I want to share my results with friends in a Telegram group, so that I can challenge them and show my achievements.

#### Acceptance Criteria

1. WHEN a Game session ends, THE Game_Engine SHALL present a control to share the result to a Telegram chat.
2. WHEN a Player activates the share control, THE Telegram_Bot SHALL generate a shareable message containing the Game name, the Player Score, and a deep link to play the Game.
3. WHEN a recipient opens the deep link from a shared message, THE Telegram_Bot SHALL open the Mini_App at the shared Game.
4. THE shared message SHALL include a deep link that identifies the originating Player for attribution.

### Requirement 9: Global Leaderboard

**User Story:** As a Player, I want to see my worldwide ranking and the scores that exist globally, so that I am motivated to improve.

#### Acceptance Criteria

1. WHEN a Player requests the Global_Leaderboard for a Game, THE Leaderboard_Service SHALL return the top-ranked Players for that Game ordered by Score in descending order.
2. WHEN a Player requests the Global_Leaderboard for a Game, THE Leaderboard_Service SHALL return the requesting Player rank and Score for that Game.
3. WHEN a new Score is recorded that exceeds the Player previous personal best, THE Leaderboard_Service SHALL update the Player position in the Global_Leaderboard for that Game.
4. THE Leaderboard_Service SHALL support Global_Leaderboard time ranges of daily, weekly, and all-time.
5. WHEN two Players have an equal Score on the Global_Leaderboard, THE Leaderboard_Service SHALL rank the Player who achieved the Score earlier higher.

### Requirement 10: Friend Leaderboard

**User Story:** As a Player, I want to see how I rank against my friends, so that I can compete with people I know.

#### Acceptance Criteria

1. WHEN a Player requests the Friend_Leaderboard for a Game, THE Leaderboard_Service SHALL return rankings limited to the Player and the Player Telegram contacts who use the Platform.
2. WHEN a Player requests the Friend_Leaderboard for a Game, THE Leaderboard_Service SHALL return the requesting Player rank within that Friend_Leaderboard.
3. WHERE a Player has no contacts who use the Platform, THE Leaderboard_Service SHALL return a Friend_Leaderboard containing only the requesting Player.

### Requirement 11: Advertising-Based Monetization

**User Story:** As a platform operator, I want to monetize through advertising rather than direct user charges, so that Players are not charged directly while the Platform generates revenue.

#### Acceptance Criteria

1. WHEN a Player completes a Game session, THE Ad_Service SHALL be eligible to present an interstitial advertisement subject to the configured frequency limit.
2. THE Ad_Service SHALL NOT present an interstitial advertisement more frequently than the configured minimum interval between advertisements.
3. WHERE a Player chooses to watch a rewarded advertisement, THE Ad_Service SHALL grant the associated Reward after the advertisement completes.
4. WHEN an advertisement is displayed, THE Ad_Service SHALL record an impression event with the Game identifier, the Player identifier, and the advertisement type.
5. IF an interstitial advertisement fails to load, THEN THE Ad_Service SHALL allow the Player to continue gameplay without the advertisement and SHALL record a load-failure event.
6. IF a rewarded advertisement fails to load, THEN THE Ad_Service SHALL withhold the associated Reward, SHALL allow the Player to continue core gameplay, and SHALL record a load-failure event.
7. THE Platform SHALL provide all core gameplay functionality without requiring any direct monetary payment from a Player.
8. THE Platform SHALL maintain full core gameplay functionality regardless of advertisement revenue or advertisement availability.

### Requirement 12: Telegram Bot Entry and Commands

**User Story:** As a Player, I want to start the platform from the Telegram bot, so that I can access games directly within Telegram.

#### Acceptance Criteria

1. WHEN a Player sends the start command to the Telegram_Bot, THE Telegram_Bot SHALL reply with a message containing a control to open the Mini_App.
2. WHEN a Player sends the start command with a deep-link parameter that identifies a Game, THE Telegram_Bot SHALL provide a control that opens the Mini_App at the identified Game.
3. IF a Player sends an unrecognized command to the Telegram_Bot, THEN THE Telegram_Bot SHALL reply with a message listing the available commands.

### Requirement 13: Containerized Deployment

**User Story:** As a developer, I want the platform to run in Docker for both development and production, so that environments are consistent and reproducible.

#### Acceptance Criteria

1. THE Platform SHALL provide a Docker container definition for the React frontend.
2. THE Platform SHALL provide a Docker container definition for the NestJS Backend_API.
3. THE Platform SHALL provide a Docker container definition or service reference for the MongoDB database.
4. THE Platform SHALL provide a development Docker composition that starts the frontend, Backend_API, and MongoDB together.
5. THE Platform SHALL provide a production Docker composition that starts the frontend, Backend_API, and MongoDB together.
6. WHEN the development Docker composition is started, THE Platform SHALL load configuration values from environment variables.
7. THE production Docker composition SHALL read all secrets from environment variables rather than from committed files.
8. IF a required secret is not available from environment variables when the production Docker composition starts, THEN THE Backend_API SHALL fail startup and SHALL report the missing configuration.

### Requirement 14: Data Persistence and Integrity

**User Story:** As a platform operator, I want player data and scores to be stored reliably, so that progress and rankings are not lost.

#### Acceptance Criteria

1. WHEN a Player record is created, THE Backend_API SHALL persist the Player record in MongoDB.
2. WHEN a Score is recorded, THE Backend_API SHALL persist the Score in MongoDB with the Player identifier, Game identifier, Score value, and creation timestamp.
3. THE Backend_API SHALL enforce uniqueness of Player records by Telegram user identifier.
4. IF a write operation to MongoDB fails, THEN THE Backend_API SHALL return an error to the caller and SHALL NOT report the operation as successful.

### Requirement 15: Anti-Cheat Score Validation

**User Story:** As a platform operator, I want submitted scores to be validated, so that leaderboards reflect legitimate play.

#### Acceptance Criteria

1. WHEN a Score is submitted, THE Score_Service SHALL verify that the submitted Score is within the configured valid range for the corresponding Game.
2. IF a submitted Score exceeds the configured maximum valid value for the Game, THEN THE Score_Service SHALL reject the Score and record a rejected-score event.
3. WHEN a Score is submitted, THE Score_Service SHALL verify that the elapsed play time reported for the session is greater than the configured minimum play time for the Game.
4. IF the reported elapsed play time is less than the configured minimum play time for the Game, THEN THE Score_Service SHALL reject the Score and record a rejected-score event.

### Requirement 16: Multi-Surface Availability (Bot, Group, Channel, Mini App)

**User Story:** As a Player, I want to find and play games everywhere in Telegram — in a private chat with the bot, inside groups, and from channels — so that I can play without leaving the context I am already in.

#### Acceptance Criteria

1. WHEN a Player sends a play request to the Telegram_Bot in a private chat, THE Telegram_Bot SHALL return an Inline_Game_Message or a Mini_App control that starts a Game.
2. WHEN the Telegram_Bot is added to a group and a Player requests a Game in that group, THE Telegram_Bot SHALL post an Inline_Game_Message that any group member can launch.
3. WHEN an Inline_Game_Message is posted in a channel, THE Telegram_Bot SHALL provide a Play control that opens the Game for the Player who activates it.
4. WHEN a Player activates the Play control on an Inline_Game_Message, THE Game_Engine SHALL start the Game for that Player and attribute the resulting Score to that Player within the originating Surface.
5. THE Platform SHALL support launching every Game in the Game_Catalog from each supported Surface (private chat, group, channel, Mini_App) without per-Surface code changes to individual Games.
6. WHEN a Game launched from a group or channel ends, THE Score_Service SHALL associate the Score with both the Player and the originating Chat_Session for chat-scoped ranking.
7. WHERE the Telegram_Bot lacks the permissions required to post in a Surface, THE Telegram_Bot SHALL report the missing permission to the requester rather than failing silently.
8. WHEN the same Player plays the same Game from different Surfaces, THE Score_Service SHALL attribute all resulting Scores to the single Player record identified by their Telegram user identifier.

### Requirement 17: Chat-Scoped Sessions and Unbounded Participation

**User Story:** As a Player in a busy group or channel, I want any number of people to play the same game and see how everyone ranks, so that large communities can compete together without limits.

#### Acceptance Criteria

1. WHEN an Inline_Game_Message is posted in a group or channel, THE Match_Service SHALL create a Chat_Session that accepts an unbounded number of participating Players.
2. WHILE a Chat_Session is active, THE Match_Service SHALL accept Score submissions from every participating Player regardless of the total participant count.
3. WHEN a Player submits a Score within a Chat_Session, THE Leaderboard_Service SHALL update a chat-scoped ranking for that Game and Surface.
4. WHEN a Player views an Inline_Game_Message after submitting a Score, THE Leaderboard_Service SHALL return the chat-scoped ranking and the Player rank within that Chat_Session.
5. THE Match_Service SHALL keep the per-Player real-time multiplayer ranking of Requirement 7 distinct from the unbounded chat-scoped ranking of this requirement.
6. WHERE a Chat_Session participant count is large, THE Leaderboard_Service SHALL return chat-scoped rankings in paginated pages ordered by Score in descending order.

### Requirement 18: Concurrency and Scalability

**User Story:** As a platform operator, I want the platform to remain responsive as the number of concurrent players grows, so that popular games and large groups do not degrade the experience.

#### Acceptance Criteria

1. THE Backend_API SHALL be deployable as multiple stateless instances behind a load balancer.
2. WHERE multiple Backend_API instances are running, THE Match_Service SHALL coordinate real-time session and Chat_Session state through a shared store so that Players connected to different instances participate in the same session.
3. WHEN concurrent Score submissions target the same leaderboard, THE Leaderboard_Service SHALL update rankings without losing or double-counting submissions.
4. THE Leaderboard_Service SHALL serve a chat-scoped or global ranking request within 500 milliseconds at the 95th percentile under the configured target concurrent load.
5. WHERE the real-time transport scales across instances, THE Match_Service SHALL use a shared pub/sub backplane so that session broadcasts reach all participants regardless of instance.
