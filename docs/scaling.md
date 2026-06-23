# Scaling the Backend_API: Stateless Instances + Shared Real-Time Backplane

This document describes how to run multiple **stateless** `Backend_API`
instances behind a load balancer, and the shared infrastructure that makes that
safe. It implements Requirement 18 (Concurrency and Scalability), specifically:

- **18.1** — the `Backend_API` is deployable as multiple stateless instances
  behind a load balancer.
- **18.2** — real-time session / `Chat_Session` state is coordinated through a
  shared store so players on different instances participate in the same
  session.
- **18.5** — the real-time transport uses a shared pub/sub backplane so session
  broadcasts reach all participants regardless of which instance they are
  connected to.

## TL;DR

Set `REDIS_URL` and run as many `Backend_API` replicas as you need behind a
load balancer. Without `REDIS_URL`, the backend runs single-instance with
in-process state (the default; no Redis needed for development or tests).

## Topology

```
                          ┌─────────────────────────┐
                          │      Load Balancer       │
                          │  (HTTP + WebSocket/WSS)   │
                          └─────────────┬────────────┘
                  ┌─────────────────────┼─────────────────────┐
                  │                     │                     │
          ┌───────▼───────┐     ┌───────▼───────┐     ┌───────▼───────┐
          │ Backend_API #1 │     │ Backend_API #2 │     │ Backend_API #N │
          │  (stateless)   │     │  (stateless)   │     │  (stateless)   │
          └───┬────────┬───┘     └───┬────────┬───┘     └───┬────────┬───┘
              │        │             │        │             │        │
        Socket.IO   nonce      Socket.IO   nonce      Socket.IO   nonce
        adapter +   state      adapter +   state      adapter +   state
        pub/sub                pub/sub                pub/sub
              │        │             │        │             │        │
              └────────┴──────┬──────┴────────┴──────┬──────┴────────┘
                              │                      │
                       ┌──────▼──────┐        ┌──────▼──────┐
                       │    Redis     │        │   MongoDB    │
                       │ (backplane + │        │  (durable    │
                       │  nonce TTL)  │        │   state)     │
                       └──────────────┘        └──────────────┘
```

### Components

| Component        | Role                                                                                       | Shared? |
| ---------------- | ------------------------------------------------------------------------------------------ | ------- |
| Load balancer    | Distributes HTTP and WebSocket connections across instances                                | n/a     |
| `Backend_API` ×N | Stateless app instances. Hold no authoritative in-memory state when `REDIS_URL` is set     | No      |
| Redis            | Socket.IO pub/sub backplane **and** single-use nonce store (keys with TTL)                 | Yes     |
| MongoDB          | Durable state: players, scores, sessions, `Chat_Session`, leaderboard aggregates           | Yes     |

## Why each instance must be stateless

For a load balancer to route any request to any instance, no instance may hold
state that another instance needs. Two pieces of in-process state are
externalized when `REDIS_URL` is configured:

1. **Socket.IO broadcasts.** By default, a `server.to(room).emit(...)` only
   reaches sockets connected to the *same* process. Two players in the same
   multiplayer session may be connected to different instances, so a `started`
   or `ranking` broadcast would miss participants. The
   [`@socket.io/redis-adapter`](https://socket.io/docs/v4/redis-adapter/)
   publishes these emits over Redis pub/sub so every instance re-emits them to
   its local sockets — broadcasts reach all participants (Req 18.2, 18.5).

2. **Single-use nonces.** The Score Service rejects replays by tracking
   consumed `(playerId, nonce)` pairs. An in-process `Set` is invisible to other
   instances, so a replay could be accepted on a different instance. The
   Redis-backed nonce store records consumed nonces as keys with a TTL, shared
   across instances (Req 18.2).

Durable domain state (scores, sessions, `Chat_Session` documents, leaderboard
aggregates) already lives in the shared MongoDB, so it is consistent across
instances regardless of `REDIS_URL`.

## Configuration

`REDIS_URL` is an **optional** setting. It is intentionally **not** one of the
required secrets (`REQUIRED_SECRET_KEYS`), so the backend does not fail-fast
when it is absent.

| `REDIS_URL`     | Behaviour                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------- |
| **absent**      | Single-instance mode. In-process Socket.IO adapter + in-memory nonce store. Default for dev/tests. |
| **set**         | Stateless mode. Socket.IO Redis adapter + Redis nonce store. Safe to run N instances behind an LB. |

```bash
# Example
REDIS_URL=redis://redis:6379
```

If `REDIS_URL` is set but the connection fails at startup, the backend logs a
warning and falls back to in-process behaviour rather than crashing. In a
multi-instance deployment you should treat that warning as a deployment error,
because cross-instance guarantees are lost until Redis is reachable.

## Load balancer requirements

- **WebSocket upgrades.** The load balancer must forward the HTTP `Upgrade`
  handshake so Socket.IO can establish WebSocket connections (enable WebSocket
  proxying; for nginx, proxy `Upgrade`/`Connection` headers).
- **Sticky sessions are optional.** With the Redis adapter, broadcasts work
  regardless of which instance a client lands on. If you allow Socket.IO's
  HTTP long-polling fallback, enable sticky sessions (e.g. IP hash) so a
  client's polling requests reach the same instance during a session; if you
  force the WebSocket transport only, stickiness is not required.
- **Health checks.** Point the load balancer health check at the backend's
  HTTP health route so unhealthy instances are removed from rotation.
- **Timeouts.** Set idle/read timeouts above the Socket.IO ping interval so
  active WebSocket connections are not dropped.

## Running multiple instances

Scale the `backend` service horizontally and point every replica at the same
Redis and MongoDB. With Docker Compose:

```bash
docker compose -f docker-compose.prod.yml up -d --scale backend=3
```

(Provide `REDIS_URL` in the environment and add a Redis service reachable by
the backend replicas; place the load balancer / reverse proxy in front of the
`backend` replicas.) Under an orchestrator (Kubernetes, ECS, etc.) the same
holds: run N replicas of the stateless backend Deployment/Service, all sharing
one Redis and one MongoDB, behind the platform load balancer.

## What stays in MongoDB vs. Redis

- **MongoDB (durable):** players, scores, rejected-score audit, multiplayer
  sessions, `Chat_Session` documents, leaderboard aggregates. The source of
  truth; survives restarts.
- **Redis (ephemeral, shared coordination):** Socket.IO pub/sub messages and
  consumed nonces (with TTL). Loss of Redis affects cross-instance real-time
  coordination and replay protection, not durable domain data.
