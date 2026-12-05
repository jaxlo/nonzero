# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

nonzero is a browser multiplayer third-person sandbox that doubles as a readable reference implementation of authoritative-server netcode. Three.js renders, Rapier (`@dimforge/rapier3d-compat`) simulates physics on **both** the browser and a Node.js server, and the two talk over WebSockets (`ws` on the server, the browser's native `WebSocket` on the client). Plain ES modules, no TypeScript, no linter, no UI framework.

## Standing constraints from the maintainers

- **No new dependencies**, not even dev ones. Tests use Node's built-in `node:test` and `node:assert`. Do not move packages between `dependencies` and `devDependencies` either.
- **No UI frameworks** (no React or similar). The HUD is plain DOM in `src/client/hud.js`.
- **Conventional Commits**: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, with a scope where useful and `!` plus a `BREAKING CHANGE:` footer for wire-format or tunable changes. One concern per commit; every commit must pass `npm test`.
- **Teaching-level comments.** Every module opens with a header that explains what it does and why it is designed that way; non-obvious numbers get a sentence. Keep that standard when editing, and update the header when the design changes.

## Commands

```bash
npm ci              # install from the lockfile
npm run dev         # game server on :8787 + Vite dev server on :5173 (via concurrently)
npm run server      # game server only (same as npm start)
npm test            # everything under test/ with node --test (~5 s)
npm run build       # vite build -> dist/
npm run prod        # node src/prod.js: dist/ and the WebSocket on one port ($PORT, default 8080); build first
```

Single file: `node --test test/prediction.test.js`. To filter by name, combine `--test-name-pattern` with a single file only. Across the whole glob, a file whose tests are all filtered out still runs its top-level `before` hook (an in-process server) but never its `after`, so the command never exits.

Container: `podman build -t nonzero-prod .` then `podman run --rm -p 8080:8080 localhost/nonzero-prod` (the Containerfile runs the build and `src/prod.js`).

Production knobs: `PORT`, and `NONZERO_DIST_DIR` to serve built files from another directory (the prod test uses it).

## Architecture

### Layers under `src/`

- `shared/` is imported by both sides and is the point of the design: anything that affects a body's motion lives here so client prediction and server authority run the same code. `constants.js` (every shared tunable, with reasoning; the render-only tunables for correction smoothing and the clock estimate sit at the top of `client/smoothing.js` and `client/clock.js`), `physics.js` (world factory), `orientation.js`, `movement.js`, `rules.js` (the per-tick sequence), `input.js`, `protocol.js`, `timestep.js`.
- `server/`: `game.js` is the transport-free simulation (`createGame()` with a plain `tick()`), `loop.js` the stoppable timer, `network.js` wires any `ws.WebSocketServer` to the game, `input-queue.js` the per-player input policy, `players.js` the registry. `index.js` is the dev entry (standalone WebSocket server on `WS_PORT`).
- `src/prod.js` is the production entry: one HTTP server for `dist/` plus WebSocket upgrades on `WS_PATH`, reusing the same three server modules. Only static serving and shutdown live here.
- `client/`: `main.js` wires everything; `loop.js` runs fixed ticks inside requestAnimationFrame; `prediction.js`, `smoothing.js`, `clock.js`, `remote-players.js`, `input.js`, `network.js`, `renderer.js`, `hud.js`, `physics.js`, `player.js`.

### The per-tick contract (why prediction is exact)

Both sides run, at `FIXED_DT` (30 Hz), per player: `applyPlayerInput(body, input, spawn)` then `world.step()` then `settleAfterStep(body, spawn)` from `shared/rules.js`. Reset (R) happens before movement; falling below `FALL_RESET_Y` respawns after the step. Movement sets the body's horizontal velocity directly toward `direction * MOVEMENT_SPEED`, limited by `MOVEMENT_ACCELERATION`; the capsule has zero friction and locked rotations so nothing but this code moves or turns it.

- The client sends **one input per tick** with a `seq` (its tick index). The server queue (`server/input-queue.js`) buffers `INPUT_BUFFER_TARGET` inputs before a player starts (the body is created disabled and enabled when inputs flow), applies exactly one per tick, re-applies the previous one for up to `INPUT_HOLD_MAX_TICKS` when none arrived, then goes idle, and drops the oldest beyond `INPUT_QUEUE_MAX`. Held inputs have one-shot flags (`reset`) cleared.
- Every state message carries a per-recipient `ack`: the seq of that player's last applied input. The client (`client/prediction.js`) compares its stored prediction for that seq with the server's result; beyond `RECONCILE_POSITION_EPSILON` it rewinds position **and velocity** and replays the stored inputs after `ack`.
- Because the same WASM runs the same operations in the same order, the comparison is bit-exact on a healthy link. `test/prediction.test.js` and `test/acceptance.test.js` assert `largestMismatch === 0`; if you touch anything in `shared/` or the step order and those fail, the two sides have diverged.
- Corrections are returned to the loop, which shifts its interpolation origin and hands the delta to `client/smoothing.js`: the drawn player glides (time constant 80 ms) unless the correction exceeds `MAX_SMOOTHED_CORRECTION`, in which case it snaps. Physics is never smoothed. A tick that teleports the body (reset/respawn) is reported so the loop snaps the drawn position.
- Remote players have no body on the client. The roster comes from `welcome` / `playerJoined` / `playerLeft`; state carries only dynamics (`x y z vx vy vz yaw`). They are drawn at `clock.serverNow() - INTERPOLATION_DELAY` (200 ms) between bracketing snapshots, never extrapolated. `client/clock.js` estimates server time as the **minimum** of `arrival - serverTime` over a 2 s window, slewed at up to 5%; do not reintroduce an RTT/2 correction, it starves the interpolation.

### Orientation: single source of truth

`shared/orientation.js` is the only module allowed to turn a yaw or quaternion into a direction. Convention: right-handed, +Y up, yaw 0 faces +Z, `forward = (sin yaw, 0, cos yaw)`, `right = forward x up` (at yaw 0, right is -X), Euler order `YXZ`. The body's quaternion is the runtime truth: movement writes the input yaw with `setRotation`, reads it back, derives the ground basis, and `inputToMoveDirection` combines basis and WASD without trig. Pitch is camera-only. `assertValidBasis` throws in dev if a basis is not orthonormal. Run `test/orientation.test.js` after touching any of this.

### Wire format

Defined once in `shared/protocol.js` (JSON). `parseClientMessage()` is the only way client data enters the server: it returns `null` for anything malformed, booleans count only when literally `true`, and `MAX_CLIENT_MESSAGE_BYTES` caps message size at the socket. Any change to message shapes is a `feat(netcode)!` with a `BREAKING CHANGE` footer; old clients and servers cannot talk to each other.

### Networking: dev vs prod

- Dev: Vite on 5173 proxies `WS_PATH` (`/ws`) to the standalone game server on `WS_PORT` (8787). The client derives `ws://` or `wss://` from the page protocol (`deriveWebSocketUrl`), or uses `VITE_WS_URL` when set. Both servers accept upgrades only on `WS_PATH`.
- Prod: `src/prod.js` on `$PORT`, meant to sit behind a TLS reverse proxy; other upgrade paths get a 404; static paths are resolved and checked to stay inside `dist/`; hashed assets are cached immutably, `index.html` is `no-cache`; SIGINT/SIGTERM shut down with exit code 0.

## Tests

All under `test/`, run by `npm test`:

- Unit tests against real Rapier worlds: `orientation`, `movement`, `rules`, `physics`, `input-queue`, `prediction`, `smoothing`, `clock`, `protocol`, `client-input` (EventTarget fakes), `client-network`.
- `server.test.js` starts the real server in-process on a free port and talks to it with `ws` clients (`test/helpers/ws-client.js` has promise helpers). `prod.test.js` runs `src/prod.js` as a child process with `PORT=0` and a temporary dist directory.
- `acceptance.test.js` is the whole-system simulation in **virtual time**: real server and client stacks over a simulated link with seeded jitter and hitches. It encodes what "no jitter" means (zero corrections on an ideal link, one-tick corrections at most under jitter, no frozen or jumping remotes, bounded backlogs, respawns without corrections). Add a scenario there when changing netcode behaviour; its client reproduces `client/loop.js` logic, so keep the two in step.

Gotchas: Rapier vectors are class instances, so compare fields rather than `assert.deepEqual` against a plain object. Node cannot deliver signals on Windows, so the prod exit-code test is skipped there. Server tests pass `log: () => {}` to `createGame` to keep output quiet. `PORT=0` means "any free port" and `prod.js` logs the real one; parse the variable explicitly, never with `Number(x) || default`, which turns 0 into the default. On Windows a wildcard bind on a port can succeed while another process already holds `127.0.0.1` on it, so a "Listening" line does not prove the port is yours.

## History

The code comments used to cite a design doc, `netcode.md`, which was deleted in commit `eaa5f8a`; `git show 623d813:netcode.md` still prints it. The current implementation follows it except that the wire format is JSON (not binary) and there is no lag compensation or prediction of other players' bodies. The `dev` branch history from `docs: add CLAUDE.md describing the as-found architecture` onward records the rework commit by commit, including the measured before/after numbers in the commit messages.
