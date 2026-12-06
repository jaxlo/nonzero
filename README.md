# nonzero

A small multiplayer third-person sandbox in the browser, built as a readable
reference for authoritative-server netcode:

- **Three.js** renders, **Rapier** (`@dimforge/rapier3d-compat`) simulates
  physics on both the browser and a **Node.js** server, and the two talk over
  **WebSockets**.
- Plain ES modules, no framework, no build step beyond Vite for the client.
- Every module starts with a comment explaining what it does and, more
  importantly, why. The code is meant to be learned from.

## Running

```bash
npm ci              # install
npm run dev         # game server on :8787 + Vite dev server on http://localhost:5173
npm test            # unit, integration and acceptance tests (node --test, no extra dependency)

npm run bake        # turn assets/*.js into meshes, preview pictures and reports under public/baked/
npm run build       # the bake, then the production client build into dist/
npm run prod        # one process serving dist/ and the game on :8080 (PORT to change)
```

Container (Podman or Docker):

```bash
podman build -t nonzero-prod .
podman run --rm -p 8080:8080 localhost/nonzero-prod
```

Open two browser windows to see multiplayer. Controls: click the canvas to
capture the mouse, **WASD** to move, mouse to look, **Space** to jump, **R** to respawn at your
spawn point, **Esc** to release the mouse. Walking off the edge of the floor
also respawns you. The top-right HUD shows frame rate, player count, ping,
and two netcode diagnostics: how many times the server has corrected your
predicted position, and how many of your inputs it has not acknowledged yet.

**P** opens the profiler panel: a frame-time graph, the CPU time of each
stage of a frame, draw calls, the resolution scale, and a control for every
switchable feature (resolution, a wireframe-only view, and up to 1000 fake
players that exist only in your browser, for measuring what a crowd costs to
draw). Opening it frees the mouse for the controls; click the game to carry
on. See "Features and the profiler" in [CLAUDE.md](CLAUDE.md).

## How it works

The server owns the truth. Clients only ever send **inputs** ("during tick 812
I held W and faced 1.3 rad"); the server applies them to its physics world and
broadcasts everyone's position ten times a second.

To make your own movement feel instant despite the round trip, the client runs
the same movement code on its own copy of your player (**prediction**) and
remembers every input it applied. Each input carries a sequence number; the
server applies each exactly once and acknowledges the last one in every state
message. The client compares its stored prediction for that exact input with
the server's result. If they differ, it rewinds to the server's state and
replays the inputs the server has not seen yet (**reconciliation**). Because
both sides run identical code on identical inputs, they normally agree to the
last bit, and corrections only happen for a real cause: inputs that arrived
late or not at all. Small corrections are hidden by letting the drawn player
glide for a few frames; physics itself is never fudged.

A player is a capsule moved by Rapier's kinematic character controller: each
tick the shared movement code asks it how far the capsule can travel through
the static level, so players slide along walls, walk up slopes of up to 45
degrees and step onto kerbs of up to 0.35 m. Gravity is integrated by the
same code. Players collide with the level only and pass through each other,
which is what keeps prediction exact in a crowd: a client never needs to know
where anyone else is to work out its own motion.

Other players are not predicted. They are drawn 200 ms in the past,
interpolated between the two server snapshots that bracket that moment
(**entity interpolation**), so ten updates a second look like continuous
motion.

Read the modules in this order to follow the whole path:

1. `src/shared/constants.js` – every shared tunable, with the reasoning for each value (the render-only tunables for smoothing and the clock sit at the top of `src/client/smoothing.js` and `src/client/clock.js`)
2. `src/shared/physics.js`, `orientation.js`, `movement.js`, `rules.js` – what a player is and what a tick does to one, identically on both sides
3. `src/server/input-queue.js`, `game.js` – how the server consumes inputs and acknowledges them
4. `src/client/prediction.js` – prediction and replay reconciliation
5. `src/client/smoothing.js`, `clock.js`, `remote-players.js` – what the viewer sees
6. `src/client/loop.js`, `main.js`, `src/server/index.js`, `src/prod.js` – the wiring

Three.js uses a right-handed, Y-up coordinate system: X right, Y up, Z toward
the viewer. In this project yaw = 0 faces +Z, and `shared/orientation.js` is
the only module allowed to turn an angle into a direction.

## Tests

`npm test` runs everything under `test/` with Node's built-in runner:

- unit tests for orientation, movement, the gameplay rules, the input queue,
  prediction, smoothing and the clock estimate, all against real Rapier worlds;
- `test/character.test.js`, the character on a small synthetic level: a
  30 degree ramp, a slope too steep to climb, a kerb, a wall and a ledge, and
  a predicted client that must match a crowded server to the last bit on it;
- an end-to-end test that starts the real server in-process and talks to it
  with real WebSocket clients, plus a test that runs `src/prod.js` as a child
  process (static files, upgrade routing, shutdown);
- `test/acceptance.test.js`, a whole-system simulation in virtual time:
  real server and client stacks joined by a link with configurable delay,
  seeded jitter and hitches. It asserts zero corrections on an ideal link,
  only tiny and rare corrections under 80 ms +/- 60 ms, no frozen or jumping
  remote players, bounded input backlogs, and that R and falling off the
  world respawn on both sides without a correction.

## Known limitations and follow-ups

- No reconnect: if the connection drops the page must be reloaded.
- The wire format is JSON. It is a few KB/s per player; a binary encoding is
  the obvious next optimisation once that matters.
- Players pass through each other. Nothing can push a player, and nothing
  moves but players; solid crowds or props would need the client to predict
  bodies it does not have today.
- There is no jump. The game plays on a baked triangle-mesh level when one
  has been baked into `baked/scenes/` (the server and the page load the same
  collision file, and the page checks that they did); without one, both fall
  back to a flat floor and the HUD says so. The level is the Sump
  (`scenes/sump.js`, design.md section 6), a plaza of about 90 by 70 m on
  four levels around a dead cooling stack with a fig grown through it.
- With 200 players moving the server's tick takes about as long as the tick
  itself (measured with bots: design.md section 6, "As implemented"); state
  is still serialised once per recipient.
- In a tight wedge between the floor and a steep surface above it (under a
  ramp, where its underside meets the floor) the character controller can
  press the capsule a few centimetres into the floor. The player is not
  trapped, but levels should close such wedges with a wall.
- The interpolation delay for remote players is fixed at 200 ms; a link with
  more than ~100 ms of jitter will occasionally make them pause briefly.
- There is no authentication or per-client rate limiting beyond the bounded
  input queue and message size cap.
