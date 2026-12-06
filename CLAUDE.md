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
npm run dev         # game server on :8787 + Vite dev server on :5173 (via concurrently); does not bake, run `npm run bake` first
npm run server      # game server only (same as npm start)
npm test            # everything under test/ with node --test (~20 s)
npm run bake        # the colormap, the avatar, assets/**.js and scenes/*.js -> public/baked/ (meshes, preview sheets, reports); docs/bake.md
npm run build       # the bake, then vite build -> dist/
npm run prod        # node src/prod.js: dist/ and the WebSocket on one port ($PORT, default 8080); build first
node scripts/look.mjs --scene sump --box -6,10,8,42 --out "$OUT/a.png"   # a preview sheet of one box of a baked scene; docs/looking.md
node scripts/look.mjs --asset kit/shell --params '{"floors":8}' --out "$OUT/b.png"   # one asset with params
node scripts/shot.mjs --url 'http://127.0.0.1:<port>/?debug' --out "$OUT/c.png"     # a screenshot of the running game; docs/looking.md
node scripts/blockout-svg.mjs --out "$OUT"                                         # the Sump's blockout as plans
node scripts/walk.mjs --point catwalk-balcony-north --yaw=3.1416 --script='w:3,-:0.3'  # a player walked over the baked level in Node; docs/looking.md
```

Single file: `node --test test/prediction.test.js`. To filter by name, combine `--test-name-pattern` with a single file only. Across the whole glob, a file whose tests are all filtered out still runs its top-level `before` hook (an in-process server) but never its `after`, so the command never exits.

Container: `podman build -t nonzero-prod .` then `podman run --rm -p 8080:8080 localhost/nonzero-prod` (the Containerfile runs the bake, the build and `src/prod.js`).

Production knobs: `PORT`, and `NONZERO_DIST_DIR` to serve built files from another directory (the prod test uses it, and so does trying a scene other than `LEVEL_NAME`: docs/bake.md, "The Sump scene").

Ports: `npm run dev` is tied to 8787 and 5173, and `npm run prod` defaults to 8080. When several agents share the machine, use `npm run build` and `PORT=<your port> node src/prod.js`, start the server on a line of its own, and stop it by its PID (`kill "$SERVER"`), never with pkill or killall. Temporary files go under `mktemp -d`, never into the repository.

## Manuals

The long-form documentation lives in `docs/`; this file is the standing guidance and the map.

| File | What is in it |
|---|---|
| `docs/authoring.md` | The contract for writing assets and scene fragments: units, axes, the asset module, the SDF and thin APIs, the palette with a use for every name, the kit, the Sump's fragments, budgets, level rules, worked examples. Give it to anyone (or any model) who writes geometry. |
| `docs/looking.md` | Seeing what you made: the bake's preview sheets and reports, `scripts/look.mjs` for a box of a scene or an asset with params, `scripts/shot.mjs` for screenshots of the game (debug URL parameters, the `debugState()` report, what a healthy run looks like, things that look like bugs and are not). |
| `docs/profiler.md` | Runtime features (`set=`), the profiler panel, and what has been measured with it. |
| `docs/bake.md` | How the bake works: assets and groups, scenes, the cache, the sandbox, the Sump scene and its fragments, the avatar stage, the blockout, and the traps of the mesher. |
| `design.md` | The design record: decisions D1 to D22, amendments A1 to A8, the plaza layout (section 6). |

Judge anything visual by eye: bake or screenshot it and open the PNG with the Read tool. A file having been written proves nothing.

## Architecture

### Layers under `src/`

- `shared/` is imported by both sides and is the point of the design: anything that affects a player's motion lives here so client prediction and server authority run the same code. `constants.js` (every shared tunable, with reasoning; the render-only tunables for correction smoothing and the clock estimate sit at the top of `client/smoothing.js` and `client/clock.js`), `level.js` (a baked collision mesh as a level: welding, the hash, spawn points), `physics.js` (builds the world from a level, mesh or boxes, and a player's character), `orientation.js`, `movement.js`, `rules.js` (the per-tick sequence), `input.js`, `protocol.js`, `timestep.js`.
  Also here: `daytime.js` (design.md D1, D14, D22: `dayFraction(serverTime, dayStart)`, `directionalLight(fraction)` which is the sun by day and a moon opposite it at night, `colormapKeyframes`; the day length is `DAY_LENGTH_SECONDS` in `constants.js`), and the two baked file formats, `mesh-format.js` and `colormap-format.js`.
- `server/`: `game.js` is the transport-free simulation (`createGame()` with a plain `tick()`), `loop.js` the stoppable timer, `network.js` wires any `ws.WebSocketServer` to the game, `input-queue.js` the per-player input policy, `players.js` the registry (and where a player spawns), `load-level.js` reads the baked level from disk, `ball.js` the soccer ball (design.md D30: a dynamic body on the server only, which players push and which cannot push them; `test/ball.test.js` proves the second). `index.js` is the dev entry (standalone WebSocket server on `WS_PORT`).
- `src/prod.js` is the production entry: one HTTP server for `dist/` plus WebSocket upgrades on `WS_PATH`, reusing the same three server modules. Only static serving and shutdown live here.
- `client/`: `main.js` wires everything; `ball.js` extrapolates the server's ball to the estimated server time, for whatever draws it; `movers.js` draws the ball and the street-cleaner robot (D31), whose pose is a pure function of the server time on the scene's `robot-route-*` points (`createRoute`); `loop.js` runs fixed ticks inside requestAnimationFrame and times the stages of a frame; `prediction.js`, `smoothing.js`, `clock.js`, `remote-players.js`, `input.js`, `network.js`, `renderer.js`, `hud.js`, `physics.js`, `load-level.js` (fetches the baked level), `camera.js` (camera collision), `collision-view.js` (the `collisionMesh` feature); `avatars.js` draws every player (local and remote) as an instance of one mesh and picks each one's animation, see docs/bake.md, "The avatar"; `debug.js` holds the `?debug` hooks (fixed camera, scripted input), see docs/looking.md. The drawn world is `world.js` (loading, features, the time of day), `world-material.js` (the world and sky shaders, and the lighting code the avatars share), `world-geometry.js` (vertex data from a baked mesh) and `halos.js` (the glow around emissive faces), see "The world shader" below. The measuring tools are `features.js` (the registry of runtime switches), `profiler.js` (the panel, key P), `resolution.js` (the dynamic-resolution decision, no DOM) and `gpu-timer.js`, see docs/profiler.md.
- `bake/` runs only in Node at build time and is never imported by the client or the server: `sdf.js`, `palette.js`, `random.js` and `mesher.js` (with `qef.js` for sharp corners and `simplify-planar.js` for flat walls) turn asset code into triangles, `thin.js` writes triangles directly for what a grid cannot hold, `asset.js` is the step from one asset module to its meshes, `scene.js` the step from a scene's data to the level's two meshes, `preview.js`, `report.js` and `png.js` show the result. See docs/bake.md and docs/looking.md. The one piece the game shares with it is `shared/mesh-format.js` (and `scene.js` reads the player's size from `shared/constants.js`). `rig.js` and `quat.js` pose the avatar and `avatar.js` bakes it (see docs/bake.md, "The avatar"), `colormap.js` builds the lighting table, and `blockout-check.js` holds the layout rules of the plaza's blockout (docs/bake.md, "The Sump blockout").
- Outside `src/`: `assets/` holds one module per asset (and `assets/avatar/`, the avatar's skeleton, clips and body parts, which the bake's avatar stage reads; it is not an asset module), `scenes/` holds scene data (`testyard.js` is a scene the bake turns into a level; `sump.blockout.js` is the measured blockout, a different kind of file), `scripts/bake.mjs` bakes the assets and the scenes into `public/baked/` (gitignored; Vite copies it into `dist/`), `scripts/shot.mjs` is the headless-Firefox screenshot tool, `scripts/walk.mjs` walks one player over the baked level in Node, tick by tick, with a debug script (docs/looking.md), `scripts/blockout-svg.mjs` draws a blockout as plans, and `scripts/is-main.mjs` is how each script knows it was run and not imported (it follows symlinks; use it in a new script).

### The per-tick contract (why prediction is exact)

Both sides run, at `FIXED_DT` (30 Hz), per player: `applyPlayerInput(character, input, spawn)` then `world.step()` then `settleAfterStep(character, spawn)` from `shared/rules.js`. Reset (R) happens before movement; falling below `FALL_RESET_Y` respawns after the step.

A player is a **character** (`createCharacter` in `shared/physics.js`): a capsule on a kinematic body, a Rapier `KinematicCharacterController`, and a velocity that our code owns. Rapier's solver never moves it and applies no gravity to it. Each tick `shared/movement.js` turns the horizontal velocity toward `direction * MOVEMENT_SPEED` (limited by `MOVEMENT_ACCELERATION`), asks the controller how far the capsule can travel through the static level (it slides along walls, climbs slopes up to 45 degrees and steps onto kerbs up to 0.35 m), sweeps the capsule down once to find the ground, and hands the result to the body with `setNextKinematicTranslation`; `world.step()` puts it there. Rules that hold this together:

- **The motion state is `{ x, y, z, vx, vy, vz }`**, read and written only through `getCharacterState` / `setCharacterState`. It is exactly what the wire carries, what prediction stores per input, compares and restores. There is no other per-player state: "on the ground" is `velocity.y === 0` (`isGrounded`), and gravity is integrated only while that is false. If you add state that affects motion (a jump timer, a grounded flag), it has to join this object and the wire format, or prediction stops being exact.
- **A tick depends on the motion state and that tick's input, and on nothing else.** The one thing that used to break this was the capsule's yaw: Rapier passes a body's rotation to its collider only inside `step()`, so the controller swept a capsule that still had the previous input's yaw, which a rewind does not restore. `applyMovementInput` therefore turns the collider right after the body (`propagateModifiedBodyPositionsToColliders`). Do not remove that line; `test/character.test.js` ("a correction is replayed exactly while the player is turning") fails without it.
- **Standing still is a fixed point.** With no input not one bit of the state changes from tick to tick, because a standing player's height is only corrected when it is off by more than `CHARACTER_SNAP_TOLERANCE`. The server sometimes applies an input twice (a held input); for a standing player that must change nothing.
- **Ladders are part of the level, not of the player** (design.md D28). `ladderAt(level.ladders, position)` in `shared/level.js` says whether a capsule is in a ladder's climb volume, and `shared/movement.js` then climbs instead of walking; nothing about climbing is stored. The ladders are in `level.hash`, and the world built from a level carries them as `world.ladders`.
- **Teleport only with `setCharacterState`.** It also moves the collider, which Rapier otherwise does only inside `step()`; the controller sweeps the collider, not the body.
- **A character collides with the static level and nothing else** (`QueryFilterFlags.ONLY_FIXED`), so players pass through each other (design.md D20) and a client needs no bodies for remote players.
- **The level is ONE collider** (`createPhysicsWorld(level)` builds one triangle mesh from a mesh level, or one compound from a level given as boxes; default `FLAT_FLOOR`). Rapier's shape queries walk a tree of all colliders, the other players' included, and with two or more level colliders the order of that walk decides ties, so a crowded server and a lone client drift apart (measured: 5 of 20 two-minute random walks). `test/character.test.js` has a seeded walk that fails if this is broken. A triangle mesh cannot go inside a compound, so a mesh level is the single collider by itself; never add a second static collider beside it.
- **Queries are free, colliders and bodies are not.** Camera collision sweeps a ball through the client's world every frame (`client/camera.js`); that is a read-only query filtered to the static level, and `test/camera.test.js` proves it leaves the simulation bit-identical. Anything that ADDS something to the client's world, or steps it, is a change to the netcode.
- **A new world is stepped once** inside `createPhysicsWorld`: queries see the world as of the last step, and before the first one they see nothing.
- Rapier's own snap-to-ground is off and the controller's gap is smaller than `CHARACTER_SKIN` on purpose; the header of `shared/movement.js` records the measurements behind both. Read it before "simplifying" the ground sweep.
- **Auto-step is checked after every move.** If the controller's move leaves the capsule inside the level, or puts a standing player on something more than `CHARACTER_STEP_HEIGHT` above the ground they stood on, the move is asked for again with auto-step off. Rapier's auto-step otherwise climbed blocks up to 0.45 m when rounding a corner, and left the capsule up to 5 cm inside the edge of blocks 0.45 to 0.7 m high. `test/character.test.js` walks at such blocks from 72 directions.
- **The ground sweep trusts only an upward-facing hit, and raises the capsule only when there is room above it.** Without the first, a capsule overlapping the side of a slab "stood" on it; without the second, a player walked through a ramp from underneath, where its underside meets the floor. Known and not fixed: wedged under a steep ceiling, Rapier's controller itself sometimes pushes the capsule up to 4 cm into the floor, and it can leave it a few centimetres inside an edge. The player is not trapped and walks out. A level should not offer such wedges: close the space under a ramp with a wall.

- The client sends **one input per tick** with a `seq` (its tick index). The server queue (`server/input-queue.js`) buffers `INPUT_BUFFER_TARGET` inputs before a player starts (until then the game applies nothing, so the character waits at its spawn), applies exactly one per tick, re-applies the previous one for up to `INPUT_HOLD_MAX_TICKS` when none arrived, then goes idle, and drops the oldest beyond `INPUT_QUEUE_MAX`. Held inputs have one-shot flags (`reset`) cleared.
- Every state message carries a per-recipient `ack`: the seq of that player's last applied input. The client (`client/prediction.js`) compares its stored prediction for that seq with the server's result; beyond `RECONCILE_POSITION_EPSILON` it rewinds position **and velocity** and replays the stored inputs after `ack`.
- Because the same WASM runs the same operations in the same order, the comparison is bit-exact on a healthy link. `test/prediction.test.js` and `test/acceptance.test.js` assert `largestMismatch === 0`; if you touch anything in `shared/` or the step order and those fail, the two sides have diverged.
- Corrections are returned to the loop, which shifts its interpolation origin and hands the delta to `client/smoothing.js`: the drawn player glides (time constant 80 ms) unless the correction exceeds `MAX_SMOOTHED_CORRECTION`, in which case it snaps. Physics is never smoothed. A tick that teleports the body (reset/respawn) is reported so the loop snaps the drawn position.
- Remote players have no body on the client. The roster comes from `welcome` / `playerJoined` / `playerLeft`; state carries only dynamics (`x y z vx vy vz yaw`). They are drawn at `clock.serverNow() - INTERPOLATION_DELAY` (200 ms) between bracketing snapshots, never extrapolated. `client/clock.js` estimates server time as the **minimum** of `arrival - serverTime` over a 2 s window, slewed at up to 5%; do not reintroduce an RTT/2 correction, it starves the interpolation.

### The level

The level is a baked scene, named by `LEVEL_NAME` in `shared/constants.js` (`'sump'`, the plaza; `testyard` is still baked, for trying things). The scene bake writes it to `public/baked/scenes/` (copied into `dist/baked/scenes/` by the build): `<name>.col.bin` is the collision mesh in the mesh file format, `<name>.json` holds `spawns: [{ x, y, z, yaw }]` (y is the height of the ground, the feet) among other things, and `<name>.mesh.bin` is what is drawn.

- **Server:** `server/load-level.js` reads the json and the `.col.bin` from `public/baked/scenes/` (dev entry) or `<dist>/baked/scenes/` (prod entry) and logs one line with the hash and the triangle count.
- **Client:** `client/load-level.js` fetches the same two files from `/baked/scenes/` before `main.js` creates the physics world.
- **Both** call `createLevel()` in `shared/level.js`, which welds the triangle soup into vertices and indices by a fixed rule and fingerprints the result (`level.hash`), and pass the level to `createPhysicsWorld`.
- **The check:** the welcome message carries the server's `level: { name, hash }`. `main.js` compares it with its own (`levelMismatch`). On a difference the HUD shows `LEVEL MISMATCH: ...` in red and the console gets an error (so it lands in a screenshot report's `errors`). The player is then corrected constantly; the cure is to rebuild and restart so both sides read the same files.
- **Fallback:** if the files are missing or damaged, either side runs on the flat floor (`FLAT_FLOOR`, identified as `flat-floor` / `built-in`). The server prints a starred `NO BAKED LEVEL` block, the page a console warning and a red HUD line. Both on the flat floor is a working game; one on it and one not is a level mismatch.
- **Spawns:** `server/players.js` picks one of the level's spawn points at random and places the character's centre `PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN` above it, so the player stands from the first tick. A level without spawn points uses the old rule (random near the origin, at `SPAWN_HEIGHT`). `spawn` in the welcome message is the character position either way, with the spawn point's `yaw` (0 without one): the client starts its input yaw (or a debug script's) from it, so the Sump's ring of spawns faces the Root.
- `FALL_RESET_Y` is still the constant -20: a level whose walkable ground goes below that needs it changed.

To try a level without the scene bake, write the two files yourself: `test/helpers/level-files.js` has `writeLevelFiles(directory, name, { boxes, spawns })`, which turns the box descriptions of `test/helpers/level.js` into a mesh. Point `NONZERO_DIST_DIR` at a copy of `dist/` with the files in `baked/scenes/`, and add `set=collisionMesh:1` to the URL to see the collision mesh.

Triangle meshes and the character, measured (the numbers are in the header of `shared/physics.js` and in the commit that added mesh levels): a character behaves on a mesh as on boxes; a flat floor cut into 0.5 m or 0.25 m squares costs no speed and causes no drift, because a walking capsule hovers above the ground and never touches its edges; Rapier's `FIX_INTERNAL_EDGES` flag is set and makes no difference to the character (it corrects contacts, and the controller uses shape casts).

### Orientation: single source of truth

`shared/orientation.js` is the only module allowed to turn a yaw or quaternion into a direction. Convention: right-handed, +Y up, yaw 0 faces +Z, `forward = (sin yaw, 0, cos yaw)`, `right = forward x up` (at yaw 0, right is -X), Euler order `YXZ`. The body's quaternion is the runtime truth: movement writes the input yaw with `setRotation`, reads it back, derives the ground basis, and `inputToMoveDirection` combines basis and WASD without trig. Pitch is camera-only. `assertValidBasis` throws in dev if a basis is not orthonormal. Run `test/orientation.test.js` after touching any of this.

### Wire format

Defined once in `shared/protocol.js` (JSON). The `welcome` message carries `dayStart`, the server time at which a day began (design.md D14); `client/world.js` derives the time of day from it and the clock estimate. It also carries `level: { name, hash }`, which the client compares with its own level (see "The level"). Emotes (design.md D27) travel outside the per-tick input, which they must not touch: the client sends `emote` once per key press, the server checks the id against `EMOTES` and a per-player `EMOTE_MIN_INTERVAL` and relays it to the others with its `serverTime`, and `client/remote-players.js` starts it when the interpolated timeline gets there; any non-zero velocity ends it, so there is no cancel message. Every `state` carries the ball after the players. `parseClientMessage()` is the only way client data enters the server: it returns `null` for anything malformed, booleans count only when literally `true`, and `MAX_CLIENT_MESSAGE_BYTES` caps message size at the socket. Any change to message shapes is a `feat(netcode)!` with a `BREAKING CHANGE` footer; old clients and servers cannot talk to each other.

### Networking: dev vs prod

- Dev: Vite on 5173 proxies `WS_PATH` (`/ws`) to the standalone game server on `WS_PORT` (8787). The client derives `ws://` or `wss://` from the page protocol (`deriveWebSocketUrl`), or uses `VITE_WS_URL` when set. Both servers accept upgrades only on `WS_PATH`.
- Prod: `src/prod.js` on `$PORT`, meant to sit behind a TLS reverse proxy; other upgrade paths get a 404; static paths are resolved and checked to stay inside `dist/`; hashed assets are cached immutably, `index.html` is `no-cache`; SIGINT/SIGTERM shut down with exit code 0.

## Tests

All under `test/`, run by `npm test`:

- Unit tests against real Rapier worlds: `orientation`, `movement`, `rules`, `physics`, `character` (slopes, kerbs, walls and ledges on the synthetic level in `test/helpers/level.js`, and prediction against a crowded server on it; every test runs on the level as boxes and again as a triangle mesh from `test/helpers/mesh-level.js`, plain and finely cut, plus two about tessellation alone and one on rolling terrain, where no triangle is level or upright), `level` (welding, the hash, the mismatch sentence), `load-level` (server from disk, page by fetch, both fallbacks), `players` (spawn points), `camera` (camera collision, including that it cannot change the simulation and that no capsule blocks the boom), `input-queue`, `prediction`, `smoothing`, `clock`, `protocol`, `client-input` (EventTarget fakes), `client-network`, `debug` (URL parsing and scripted input), `shot` (the screenshot tool's command line only; no browser), `features`, `resolution` (made-up frame times), `gpu-timer` (a fake WebGL context), `register-features` (each module's register function against a real registry), `daytime`, `world-geometry`, `world` (the drawn world against a fake `fetch` serving real baked bytes: what enters the scene, each feature's define or uniform, the time of day; the GLSL itself is only checked by screenshots), `is-main` (the scripts started through a symlink). The profiler panel itself is DOM and has no unit test; it is checked with screenshots.
- `server.test.js` starts the real server in-process on a free port and talks to it with `ws` clients (`test/helpers/ws-client.js` has promise helpers). `prod.test.js` runs `src/prod.js` as a child process with `PORT=0` and a temporary dist directory, which holds a small level written by `test/helpers/level-files.js`.
- `acceptance.test.js` is the whole-system simulation in **virtual time**: real server and client stacks over a simulated link with seeded jitter and hitches. It encodes what "no jitter" means (zero corrections on an ideal link, one-tick corrections at most under jitter, no frozen or jumping remotes, bounded backlogs, respawns without corrections, zero corrections on a ramp and a kerb, and the same on a triangle-mesh level with spawn points). Add a scenario there when changing netcode behaviour; its client reproduces `client/loop.js` logic, so keep the two in step.
- Bake, asset and scene tests (`sdf`, `mesher`, `asset`, `scene`, `bake`, `greybox`, `kit`, `clip`, `palette`, `colormap` and more) are listed in docs/bake.md; avatar tests in docs/bake.md, "The avatar"; blockout tests: `blockout`, `blockout-svg`.

Gotchas: Rapier vectors are class instances, so compare fields rather than `assert.deepEqual` against a plain object. Rapier keeps positions as 32-bit floats: a body placed at y = 1.02 reads back as 1.0199999809265137, so compare with `Math.fround` or a tolerance. Node cannot deliver signals on Windows, so the prod exit-code test is skipped there. Server tests pass `log: () => {}` to `createGame` to keep output quiet. `PORT=0` means "any free port" and `prod.js` logs the real one; parse the variable explicitly, never with `Number(x) || default`, which turns 0 into the default. On Windows a wildcard bind on a port can succeed while another process already holds `127.0.0.1` on it, so a "Listening" line does not prove the port is yours.

## World rendering

### The world shader

How the level is drawn (design.md section 2, D1, D2, D4, D16, D22). The headers of the three client modules are the documentation; this is the map and the traps.

- `client/world.js` fetches `colormap.bin` into a `Data3DTexture` and `scenes/<level>.mesh.bin` into ONE mesh with ONE `ShaderMaterial`, adds the sky, and hides the wireframe floor. Without a level file it draws the three demo assets on the wireframe floor. Each frame it turns the server clock and `dayStart` into a day fraction and writes the light, the two colormap keyframes with their blend, and the sky and fog colours into uniforms. The level's name is `LEVEL_NAME`, passed in from `main.js`, so what is drawn and what is collided with are the same scene.
- `client/world-geometry.js`: non-indexed vertices, each carrying its FACE: normal (3 signed bytes), palette index and a random byte (a hash of the face's plane, so one flat wall is one tone).
- `client/world-material.js`: lighting per face in the vertex stage; four `texelFetch` reads there give the face's colour on the two light bands around its light, for the two keyframes being blended. The fragment stage reads no texture: one hash of the world position (surface noise), one dither threshold that picks one of the two colours, fog. `flat` varyings. The sky is one screen-covering triangle at the far plane, drawn last.

Things that are easy to get wrong:

- Colours go to the screen as the colormap holds them (sRGB bytes). Do not add `colorspace_fragment`, tone mapping, or `THREE.Color` uniforms (they convert).
- The modes are `#define`s (`LIGHTING`, `GRAIN`, `NOISE`, `FOG`), changed with `setDefine()`, never a uniform tested or multiplied by 0 per pixel: switching a feature off must remove its cost, or the profiler measures nothing.
- The shader uses 5 of the 32 light rows (`LIGHT_BANDS` = 4) and dithers between neighbours. With all 32 the dither would be invisible. The look constants (`LIGHT_BANDS`, `SKY_FILL`, `NOISE_CELL`, `FOG_DENSITY`) are at the top of `world-material.js`; the colours (lit, shade, tints, sky, fog per time of day) are `MOODS` in `src/bake/colormap.js` and need `npm run bake`.
- At sunset and sunrise the light's direction jumps to the other side of the sky while its intensity is exactly 0 (D22). The sky-fill term in the shader is what keeps shapes readable at that moment; it grows while the directional light is weak (`skyFill()` in `world-material.js`), or the ground at dawn and dusk is darker than at midnight.
- A world mesh may be translated but not rotated or scaled: the shader uses the stored normal as it is.
- The wireframe view replaces the world's shader with a plain one and hides the sky and the halos.
- The avatars are lit by the world's code on the world's uniform objects (`createLightUniforms()`, `FACE_LIGHT_GLSL`, `SURFACE_PIXEL_GLSL`), so a change to the lighting reaches them too; a player's colour (suit and hat) is the nearest `player.*` palette entry and its skin tone the nearest `skin.*` entry (design.md D26).
- Halos (`client/halos.js`, D17) are found at load from the emissive faces of the level mesh (colormap alpha 255), clustered in 2 m cubes, at most 256, one instanced draw with additive blending after everything opaque.

## Assets and the bake (map)

World geometry is code (SDF trees and thin primitives) baked into triangles at build time, never in the browser (design.md D5 to D8, A1 to A3). docs/bake.md is the manual and docs/authoring.md the authors' contract. The essentials:

- `assets/<name>.js` or `assets/<group>/<name>.js` (named `group/name`): `export default { cellSize?, soft?, simplify?, collisionCellSize?, collision?, build(params, rng) }`, `build` pure. Groups: `grey/` (the greybox), `kit/` (the structural kit), `props/` (the blockout's props, stubs for now), and one per zone of the Sump. Files starting with `_` are helpers; `assets/avatar/` is the avatar stage's source.
- `scenes/<name>.js` is scene data (`placements`, `spawns`, `points`, `cameraViews`). `scenes/sump.js` composes the plaza from the blockout's greybox and one fragment per zone in `scenes/sump/` (`src/bake/greybox.js`); `scenes/sump.blockout.js` is the measured layout, with its rules in `src/bake/blockout-check.js`.
- `src/bake/palette.js` is the material vocabulary. Indices are baked into files: append, never insert or reorder.
- Each asset gets `public/baked/<name>.png` (four views, a 2 m figure for scale) and `<name>.json` (the report); each scene `public/baked/scenes/<name>.png` and `.col.png`. Magenta on a sheet is a face seen from behind: a fault.
- The bake's checks stop it with a sentence: an unknown material, an asset that throws, a placement of a missing asset, a spawn without ground or headroom, a point or camera target outside the scene. Budgets (300 000 triangles to draw, 100 000 to collide with per scene) are warnings.

Gotchas that cost time before:

- The sharp mesher is exact for boxes on any grid and turned about one axis; it bevels edges oblique to all three axes, merges two parallel faces closer than one cell into one slant, and loses anything thinner than two cells (use `src/bake/thin.js` for cables, railings, signs, grating). docs/bake.md has the measurements.
- A union tests every child's box at every sample: cost grows with parts times volume. Use `repeat()` for rows of windows, not a loop of 400 boxes.
- An asset that stands on the ground reaches 0.5 m below y = 0, so it meets the ground slab in a clean line.
- Thin geometry is never collided with; give a railing a `collisionTree`. A scene's collision mesh is the placed meshes laid over each other, not their union.
- `--watch` does not reload the bake code, helper modules an asset imports, or the fragments `scenes/sump.js` imports: restart it after editing those.
- `npm test` bakes into temporary directories only; it bakes every asset once with its defaults and the test yard, not the Sump. `npm run bake` is what checks the Sump. A cold `npm run bake` takes about 40 s (the Sump scene about 20 s of it), a warm one under 1 s; the Sump is 297 000 triangles to draw and 15 000 to collide with.

## History

The code comments used to cite a design doc, `netcode.md`, which was deleted in commit `eaa5f8a`; `git show 623d813:netcode.md` still prints it. The current implementation follows it except that the wire format is JSON (not binary) and there is no lag compensation or prediction of other players' bodies. The `dev` branch history from `docs: add CLAUDE.md describing the as-found architecture` onward records the rework commit by commit, including the measured before/after numbers in the commit messages.

