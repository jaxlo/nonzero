# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

nonzero is a browser multiplayer third-person game. Three.js renders, Rapier (`@dimforge/rapier3d-compat`) simulates physics on **both** the client and a Node.js server, and the two talk over WebSockets (`ws` on the server, the browser's native `WebSocket` on the client). Plain ES modules (`"type": "module"`), no TypeScript, no linter, no test runner (`npm test` is the npm placeholder and exits 1). The README's "Go backend" line is stale: the server is Node.

## Commands

```bash
npm ci              # install from the lockfile
npm run dev         # game server on :8787 + Vite dev server on :5173 (via concurrently)
npm run server      # game server only (same as npm start)
npm run build       # vite build -> dist/
npm run prod        # node src/prod.js: serves dist/ AND the WebSocket on one port ($PORT, default 8080); run the build first
```

Verification is three standalone Node scripts. Each prints `ok:` / `FAIL:` lines and exits non-zero on any failure:

```bash
node scripts/verify-orientation.mjs   # orientation convention + WASD->impulse directions; pure math, no server
node scripts/verify-reconcile.mjs     # reconciler scenarios against a real Rapier world; no server
node scripts/smoke-multiplayer.mjs    # end-to-end with two ws clients; needs `npm run server` already running
```

The smoke script connects to `ws://localhost:8787` with no path, so it works against the dev server (`src/server/index.js`, which accepts any path) but not against `npm run prod` (which only upgrades `/ws`).

Container (Podman, see Containerfile):

```bash
podman build -t nonzero-prod .
podman run --rm -p 8080:8080 localhost/nonzero-prod
```

## Architecture

### Three layers under `src/`

- `shared/` is imported by both sides and is the point of the design: client prediction and server authority run the *same* world factory, movement, orientation, input, timestep and protocol code, tuned from `shared/constants.js`.
- `server/` is the authoritative simulation; `server/index.js` is the dev entry.
- `client/` is the browser; `client/main.js` is the entry loaded by `index.html`.
- `src/prod.js` is the production entry: one HTTP server that serves `dist/` and accepts WebSocket upgrades on `/ws`. It does **not** import `server/network.js`; it re-implements the connection, input, ping and heartbeat handling inline. A change to connection handling must be made in both `server/network.js` and `src/prod.js`.

### Simulation model

Authoritative server, client-side prediction, replay-based reconciliation, entity interpolation for remote players.

- Fixed timestep on both sides at `TICK_RATE_HZ` (30) via `FixedTimestepAccumulator`; `world.step()` is never called with a variable dt. Both loops clamp the frame delta and cap steps per frame.
- Server tick: `applyMovementInput(body, player.input)` for every player, `world.step()`, broadcast state every `BROADCAST_EVERY_TICKS` (10 Hz). The server re-applies each player's *last received* input every tick until a new one arrives. From an input message it reads only the four WASD booleans and `yaw`; it ignores `tick` and `playerId`.
- Client tick: sample input, `applyMovementInput`, `world.step()`, record `{tick, input, state, time}` in the reconciler, send input every `INPUT_SEND_EVERY_TICKS` (10 Hz).
- Movement is impulse-based with no damping and no velocity cap, so holding a key accelerates without bound. `MOVEMENT_SPEED` is an impulse scale factor despite its "units per second" comment. Because velocity carries between ticks, state broadcasts include it and reconciliation restores it.
- Reconciliation (`client/reconcile.js`) is **clock-matched, not tick-matched**. Client and server tick counters are independent, so an incoming state is matched to the history entry nearest in client time using the offset from `client/clock.js` (EWMA of `clientNow - serverTime`, corrected by RTT/2 measured with 1 Hz ping/pong). The state's `tick` is used only to drop stale or out-of-order states. The first state always snaps; after that, within `SNAP_POSITION_THRESHOLD` the history is culled, otherwise position and velocity snap to authority and the buffered inputs replay. Rotation is never corrected. Some comments (for example the header of `shared/constants.js`) still describe the older tick-indexed scheme.
- Remote players (`client/remote-players.js`) have no physics body on the client. They are meshes interpolated between buffered snapshots at `serverNow - INTERPOLATION_DELAY`, clamped to the newest snapshot (no extrapolation).
- The two Rapier worlds are not mirrors: the server world holds every player as a colliding dynamic body; the client world holds only the floor and the local player's body.
- The wire format is JSON and is defined only in `shared/protocol.js` (`input`, `state`, `welcome`, `playerLeft`, `ping`, `pong`).

### Orientation: single source of truth

`shared/orientation.js` is the only module allowed to know how a yaw or quaternion maps to a direction. Convention (right-handed, +Y up, as the README notes): yaw=0 faces +Z, `forward = (sin yaw, 0, cos yaw)`, `right = forward x up` (so at yaw=0, right is -X), Euler order `YXZ`.

At runtime the player body's quaternion is the source of truth for facing: `applyMovementInput` writes the input yaw into the body with `setRotation`, reads it back, derives the ground basis, and `inputToImpulse` combines that basis with WASD using no trig. Bodies are created with `lockRotations()` so physics cannot alter it. Pitch is camera-only and is never written to the body. `assertValidBasis` throws in dev (Vite `DEV`, or `NODE_ENV !== 'production'` in Node) if a basis is not orthonormal. Do not add `Math.sin(yaw)` / `Math.cos(yaw)` anywhere else; go through `orientation.js` and run `verify-orientation.mjs` after touching it.

`client/input.js` keeps two yaws. The live mouse yaw drives the camera and mesh every frame; `sentYaw` is committed only on send ticks and is what prediction uses, so client and server integrate with the same yaw between packets.

### Networking: dev vs prod

- Dev: two processes. The game server listens on `WS_PORT` (8787) and accepts any path. Vite on 5173 proxies `/ws` to `ws://localhost:8787` (`vite.config.js`).
- Prod: one process (`src/prod.js`) on `$PORT` (default 8080). Only upgrades on `/ws` are accepted; other upgrade paths are destroyed. Meant to sit behind a TLS reverse proxy.
- Client URL (`defaultUrl` in `client/network.js`): `VITE_WS_URL` if set, otherwise `wss://<page host>/ws` whenever `location` exists. There is no `ws://` branch for plain-HTTP pages, so under `npm run dev` the browser targets `wss://localhost:5173/ws`, which the HTTP-only Vite server cannot serve. Verified with a Node WebSocket client against the running dev servers: `ws://localhost:5173/ws` connects and receives a welcome, `wss://localhost:5173/ws` errors. The comment above `defaultUrl` describing a `ws://` dev case is out of date.
- 8787 is also hardcoded in `vite.config.js`, `scripts/smoke-multiplayer.mjs` and the `createNetwork` fallback; changing `WS_PORT` alone is not enough.

### Constants that don't propagate

`shared/constants.js` is meant to be the single place for tunables, but `PLAYER_CAPSULE_RADIUS`, `PLAYER_CAPSULE_HALF_HEIGHT` and `SNAP_ROTATION_THRESHOLD` are not imported anywhere. The capsule is hardcoded as 0.5 / 0.5 in `shared/physics.js` and as `CapsuleGeometry(0.5, 1, ...)` in `client/player.js` and `client/remote-players.js`; the visual floor size is hardcoded in `client/renderer.js`.

## Historical design doc

Comments throughout cite "netcode.md §N". That file was deleted in commit `eaa5f8a`; read it with:

```bash
git show 623d813:netcode.md
```

Treat it as the original design reference (Gambetta / Source-style prediction and reconciliation), not as a description of current behavior: the implementation uses clock matching rather than tick matching, JSON rather than binary, and no visual error smoothing. Comments mentioning "step 1 (no networking)" come from its build order and are also stale.
