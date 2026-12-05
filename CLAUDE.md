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
npm test            # everything under test/ with node --test (~15 s; test/bake.test.js, which bakes every asset once and the test yard twice, is among the slowest files)
npm run bake        # the colormap, the avatar, assets/*.js and scenes/*.js -> public/baked/ (the level, meshes, preview sheets, reports); see "Assets and the bake"
npm run build       # the bake, then vite build -> dist/
npm run prod        # node src/prod.js: dist/ and the WebSocket on one port ($PORT, default 8080); build first
```

Single file: `node --test test/prediction.test.js`. To filter by name, combine `--test-name-pattern` with a single file only. Across the whole glob, a file whose tests are all filtered out still runs its top-level `before` hook (an in-process server) but never its `after`, so the command never exits.

Container: `podman build -t nonzero-prod .` then `podman run --rm -p 8080:8080 localhost/nonzero-prod` (the Containerfile runs the bake, the build and `src/prod.js`).

Production knobs: `PORT`, and `NONZERO_DIST_DIR` to serve built files from another directory (the prod test uses it).

## Looking at the game

An agent cannot open a browser window, but it can take a picture of one. `scripts/shot.mjs` loads a URL in headless Firefox and writes a PNG of the whole page (the WebGL canvas and the DOM on top of it) plus a JSON report next to it. Use it after any change that is judged by eye, and open the PNG with the Read tool; a file having been written proves nothing.

Run this as **one** shell command (shell variables do not survive between tool calls), from the repository root:

```bash
OUT=$(mktemp -d)                 # pictures and logs go here, never into the repository
npm run build
PORT=9100 node src/prod.js > "$OUT/server.log" 2>&1 &
SERVER=$!                        # the PID of OUR server
sleep 1
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug' --out "$OUT/shot.png" --wait 3000
kill "$SERVER"                   # stop it by PID; never pkill or killall
echo "$OUT"
```

Then read `$OUT/shot.png` and `$OUT/shot.json`. Keep the server on a line of its own, as above: in `cd somewhere && node src/prod.js &` the `&` puts the whole `&&` list into a subshell, `$!` is that subshell, and killing it leaves the server running on its port (it happened; `ss -ltnp` shows who holds a port). Replace 9100 with a port from the range you were given; never use 8080, 8787 or 5173 (`npm run dev` is tied to the last two, so use the build plus `src/prod.js` as above). A screenshot takes about 1.5 s on top of `--wait`.

`node scripts/shot.mjs --url <url> --out <file.png> [--wait <ms>] [--size <W>x<H>]`

- `--wait` (default 3000) is how long the page runs after its load event before the picture is taken. `--size` (default 1280x720) is the viewport.
- The script starts its own Firefox with `--no-remote` and a throwaway profile, and stops only that process. It gives up after 30 s on any single step. Do not kill it with SIGKILL, or its Firefox is orphaned; SIGTERM and Ctrl+C clean up.
- It works on any URL, also pages that are not the game (`file:///...` included).
- `FIREFOX=/path/to/firefox` overrides the binary. `npm test` never starts Firefox.

The report (`<file>.json`):

| Field | Meaning |
|---|---|
| `errors` | `console.error` calls and uncaught exceptions. A shader that fails to compile lands here with its GLSL log (Three.js logs it), as does a bad `cam`/`script` parameter. **Must be empty.** The script also prints them. Raw WebGL mistakes (a wrong attribute, buffer size or enum) do NOT arrive here: Firefox's "WebGL warning" lines never reach the script. Those show only as `state.glError`. |
| `console` | every other console line, prefixed with its level |
| `state` | the result of `window.debugState()`, or `null` if the page does not define it (the game defines it only with `?debug`) |
| `tookMs`, `url`, `width`, `height`, `waitMs` | what was run |

### Debug URL parameters

Defined in `src/client/debug.js`. All of them are ignored unless the URL contains `debug`. (`set=` and `panel`, described under "Features and the profiler" below, work with or without it.)

| Parameter | Effect |
|---|---|
| `debug` | defines `window.debugState()` (built at the bottom of `src/client/main.js`) |
| `cam=x,y,z,tx,ty,tz` | fixes the camera at `(x,y,z)` looking at `(tx,ty,tz)` instead of following the player |
| `script=w:2,wq:3,-:1,r:0.5` | replaces keyboard and mouse with scripted input for the local player |

A script is a comma-separated list of `<letters>:<seconds>` steps, played in order from the moment the server's welcome arrives; afterwards the player stands still. Letters: `w a s d` are the movement keys, `q` / `e` turn left / right at 90 degrees per second (they stand in for the mouse), `r` presses R once at the start of the step, `-` holds nothing. Steps are counted in ticks, so a script always produces the same inputs.

`state` holds: `connected`, `playerId`, `spawn`, `level` (`{ name, hash }` of the level this page predicts on), `levelProblem` (null, or the sentence the HUD shows in red: no baked level, or a level that is not the server's), `position`, `velocity`, `grounded`, `yaw`, `camera` (the camera's position, after camera collision), `scriptDone`, `remotes` (id to drawn position of every other player, fake players included as `fake-N`), `corrections`, `largestMismatch`, `pending`, `hud` (the HUD text), `features` (name to current value of every registered feature), `profiler` (`frameMs`, `simMs`, `sceneMs`, `renderMs` averaged over half a second, plus `gpuMs`, `drawCalls`, `triangles`; null in the first half second), `avatars` (`figures`: the baked figure is being drawn, false means capsules; `drawn`: players drawn in the last frame, the local one included; `clip`: the local player's animation, `idle`, `run` or `fall`), `world` (what is drawn: `level`, the level's name or `null` for the demo assets; `triangles`; `dayFraction`; `lightIntensity`; empty while loading), `drawCalls`, `triangles`, `gpu`, `glError` (`gl.getError()`: 0 when WebGL has no complaint, otherwise the FIRST error since the previous read, as a WebGL constant: 1280 INVALID_ENUM, 1281 INVALID_VALUE, 1282 INVALID_OPERATION, 1285 OUT_OF_MEMORY, 1286 INVALID_FRAMEBUFFER_OPERATION). When a new feature has something worth checking, add a field there; keep the hooks themselves few.

Geometry to aim the camera with: +Y is up, yaw 0 faces +Z, and a standing player's centre is 1.02 above the ground give or take a millimetre (the capsule hovers `CHARACTER_SKIN` above the ground, and a standing player's height is left alone within `CHARACTER_SNAP_TOLERANCE`). On the baked level, players spawn standing at one of the spawn points in `baked/scenes/<LEVEL_NAME>.json`, and `state.spawn` says which. Without a baked level (see "The level" below) both sides run on the flat floor: it spans -20 to 20 on x and z with its top at y = 0, and players spawn at random within 4 units of the origin at y = 2, from where they drop about a metre. The level is `testyard` (`scenes/testyard.js` has a plan): a slab from -20 to 20 on x and z with its top at y = 0, six spawn points on a ring of 3 m around the origin, all facing +Z, and the named points and eight camera views (`overview`, `ramp`, `kerb`, `doorway`, `alley`, `kiosk`, `boulders`, `lamps`) listed in `baked/scenes/testyard.json`: `cam=` takes a view's `position` then its `target`.

A script cannot choose its spawn point: the server picks one of the six at random, so a route is only what you meant when `state.spawn` is the spawn it was written for. Rerun until it is. Routes that were used to check the merged game (each ended with 0 corrections): from either spawn at x = 0, `script=-:1,w:1.6` goes through the doorway; from either at x = -2.6, `script=-:1,d:0.95,w:1.5` goes up the ramp and stops at the platform's far railing (y = 4.02); from either at x = 2.6, `script=-:1,a:0.5,s:1.3` steps onto the kerb (y = 1.32); from the spawn at (2.6, 1.5), `script=-:1,w:0.83,a:0.94` ends in the alley with its back to a block and the camera pulled in to 1.5 m.

```bash
# Overview of the whole floor from above and behind (-Z side)
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=0,25,-25,0,0,0' --out "$OUT/overview.png"

# Walk forward half a second, then a full circle to the left; look once the script is done
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&script=w:0.5,wq:4' --out "$OUT/walk.png" --wait 6000

# Walk backwards off the -Z edge, fall, and respawn (side view of the edge; works from every spawn of the test yard)
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=30,6,-24,0,-6,-24&script=-:1,s:2.6' --out "$OUT/fall.png" --wait 8000

# The profiler panel open, 200 fake players, the wireframe-only view, half resolution
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&panel&cam=0,25,-25,0,0,0&set=fakePlayers:200,wireframe:1,resolution:0.5' --out "$OUT/crowd.png" --wait 5000

# The level at midnight, from a fixed camera; then the same at dusk with the other lighting lookup and no grain
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=-5,3,-7,4,3,9&set=timeOfDay:fixed,dayFraction:0.75' --out "$OUT/night.png"
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=-5,3,-7,4,3,9&set=timeOfDay:fixed,dayFraction:0.47,lighting:multiply,grain:off' --out "$OUT/dusk-multiply.png"

# Two players: start the one being watched first, in the background, with the LONGER wait
# (a client is gone as soon as its own picture is taken), then photograph it from the other.
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&script=-:2,w:0.5,wq:4' --out "$OUT/walker.png" --wait 12000 &
WALKER=$!
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=0,25,-25,0,0,0' --out "$OUT/watcher.png" --wait 5000
wait "$WALKER"                   # not a bare `wait`: that would also wait for the server
```

What a healthy run looks like: `errors` is empty, `state.glError` is 0, `state.connected` is true, `state.levelProblem` is null, and `state.corrections` and `state.largestMismatch` are exactly 0 whatever the script does (walking, turning, R, falling off), with any number of other players moving around. A player at rest has `state.grounded` true and a velocity of exactly 0.

Things that look like bugs and are not:

- The HUD starts with a red `NO BAKED LEVEL "testyard": flat floor`, and `state.levelProblem` says the same, when `baked/scenes/` holds no level: nothing was baked (`npm run dev` does not bake; run `npm run bake` first). The game then runs on the flat floor on both sides, as it always did. A red `LEVEL MISMATCH` is a real problem: see "The level".
- Against a wall the follow camera sits close behind the player's head, and with the player's back to the wall it is inside the capsule, whose wireframe then fills the picture. That is camera collision doing its job (`set=cameraCollision:0` shows the alternative).
- Players walk straight through each other. That is the design (design.md D20), and it is why a crowd causes no corrections.
- Four Firefoxes at once load this machine enough to add real jitter. Two at a time is fine.
- On a busy machine a single client sometimes shows 1 to 3 corrections, each about one tick of motion (0.33 while walking, 0.08 while falling onto the floor at start-up). One frame of 60 ms or more, or a stalled server tick, is enough. Measured on 2026-12-05 with other agents working on the machine (load average 3 to 9): 5 of 32 runs of the code before the profiler existed, 7 of 50 runs with it. Rerun on a quiet machine before suspecting the code.
- A large crowd of fake players is a load of its own (1000 figures are 1.4 million triangles), and `resolution:auto` may dip while it is on screen. Do not combine a big crowd with a script when checking that corrections stay 0.
- A player's arms fly up a quarter of a second after it walks off an edge, and briefly at every spawn (start-up, R, after falling out): a player drops in from 1 m, which takes 0.4 s, so the figure hangs in its standing pose first and shows `fall` for the last 0.15 s. Both are the animation doing its job (`fall` after a quarter of a second in the air; a jump across the map is not a run). Kerbs and ramps do not trigger it: a walking player stays on the ground there.
- `[client] Pointer lock failed` appears in `errors` only if something clicks the canvas: a headless window has no focus, so pointer lock, mouse look and Esc cannot be exercised here. Scripted input bypasses `client/input.js` entirely; the real key handlers are covered by `test/client-input.test.js`.

Facts about headless Firefox 161 on the development machine: WebGL2 runs on the real GPU (`state.gpu` reads "Intel(R) HD Graphics, or similar"; "llvmpipe" there would mean software rendering) while the page is composited in software; `requestAnimationFrame` is capped at 60 Hz, so the HUD's FPS cannot show headroom above that; `performance.now()` is rounded to 1 ms, so the profiler's CPU stages are averages of zeros and ones (fine over half a second, meaningless for one frame); no GPU timer extension is available with a default profile (the profiler shows `gpu n/a`), but setting `webgl.enable-privileged-extensions` in the profile exposes `EXT_disjoint_timer_query`, which `client/gpu-timer.js` accepts.

A second rasteriser, for shaders: `LIBGL_ALWAYS_SOFTWARE=1 node scripts/shot.mjs ...` makes the same Firefox draw with llvmpipe (`state.gpu` then says so). Its frame times mean nothing and corrections are common, but the picture is computed with other arithmetic than the Intel GPU's, which shows whatever depends on the last bit of an interpolated value. On 2026-12-05 it showed the world's surface noise torn into streaks on faces that the GPU drew cleanly (`NOISE_INSET` in `client/world-material.js`). After changing a shader that rounds a position or compares one with a threshold, take a close-up both ways (`grain:off,fog:0` leaves only the surface noise) and compare.

Checked this way on 2026-12-05 (replacing manual checks 1, 2 and part of 3 and 5 in handoff.md section 7): the scene renders, two clients connect and each draws the other at the other's exact position, corrections stay 0 while walking and turning, R and falling off the floor both return the player to its spawn without a correction, a window blur stops a held key, and Ctrl+R is left to the browser. Repeated after the move to the kinematic character controller: walking, turning, R and falling off all end grounded at y = 1.02 with 0 corrections, also with two players moving at once. Still unchecked: pointer lock and mouse look, Esc while moving, behaviour under network throttling, and the container image.

### Features and the profiler

Anything that can be switched or tuned while the game runs is a **feature**: a named boolean, choice or range registered in `src/client/features.js` (its header documents the whole API). Registering one gives it a control in the profiler panel and a URL override. New visual work should register a feature for every effect, so its cost can be measured by switching it off (design.md D15):

```js
features.boolean('fog', true, (on) => { material.uniforms.fogOn.value = on })
```

The callback runs once at registration and on every change.

**Where to register.** Not inline in `client/main.js`. A module that has features exports ONE register function that takes the context object, and `main.js` calls it on a line of its own:

```js
// src/client/fog.js
export function registerFog({ features, scene, onFrame }) {
  features.boolean('fog', true, (on) => { /* ... */ })
}

// src/client/main.js: one import, and one line at the end of the list under "Features"
registerFog(context)
```

`context` is `{ features, scene, camera, renderer, clock, remotePlayers, avatars, cameraBoom, level, floor, onFrame, dayStart }`, built in `main.js` just above that list. `onFrame(fn)` has `fn({ frameMs, simMs, sceneMs, renderMs })` called at the start of every frame, before anything is drawn (dynamic resolution uses it; so should a uniform that follows time). A module that needs something else adds the field to `context` in `main.js` and to the list in the header of `client/features.js`, which documents the pattern. Existing examples: `registerResolution` (`client/resolution.js`), `registerWireframe` (`client/renderer.js`), `registerFakePlayers` (`client/fake-players.js`), `registerAvatars` (`client/avatars.js`), `registerCameraCollision` (`client/camera.js`), `registerCollisionView` (`client/collision-view.js`), `registerWorld` (`client/world.js`). The order of the lines is the order of the controls in the panel. Tests: `register-features`.

| URL parameter | Effect |
|---|---|
| `set=name:value,name:value` | presets features: booleans as `1`/`0`, choices by option, ranges as a number. A bad value throws and an unknown name is a `console.error`, so either lands in the report's `errors`. |
| `panel` | opens the profiler panel at start (nobody can press P in a headless browser) |

Features so far:

| Name | Values | Effect |
|---|---|---|
| `resolution` | `auto` (default), `1`, `0.85`, `0.7`, `0.6`, `0.5` | drawing-buffer scale. `auto` is dynamic resolution (`client/resolution.js`): one step down when the median frame of the last second is over 36 ms, one step up when under 22 ms; a step up that is undone a second later is not tried again for 30 s (under vsync, 48 and 50 Hz displays would otherwise flip every second). On a display of 45 Hz or less the scale can go down but never back up (a perfect frame there is longer than 22 ms). A number pins it; pin it when comparing frame times. |
| `wireframe` | `0` (default), `1` | wireframe-only view through `scene.overrideMaterial`. Custom vertex shaders are bypassed, so the avatars stand in their bind pose in it: at the right place, facing the right way, not animated. |
| `fakePlayers` | `0` (default) to `1000` | client-side crowd fed into `client/remote-players.js` like real remotes (`client/fake-players.js`). Rendering only: no network, no physics, and no level: they wander a flat plane at y = 1, through walls and under the platform. They count in the HUD's player number. |
| `avatars` | `1` (default), `0` | `1` draws every player as the baked, animated figure; `0` draws the collision capsule with a nose for the facing, as a wireframe (`client/avatars.js`). Either way all players are one draw call. Without the baked avatar files it is capsules whatever the value. |
| `cameraCollision` | `1` (default), `0` | keeps the follow camera out of walls (`client/camera.js`, design.md D18). Off puts the camera at its full distance whatever is in the way. No effect on a fixed `cam=`. |
| `collisionMesh` | `0` (default), `1` | draws the collision mesh the physics world was built from, each triangle coloured by the way it faces (`client/collision-view.js`). Nothing to draw on the flat floor. |
| `lighting` | `colormap` (default), `multiply` | how light picks a face's colour (design.md D4): looked up in the colormap, so shade changes hue, or the lit colour times a factor. A compile-time `#define`, two programs. |
| `worldNoise` | `1` (default), `0` | the noise anchored to surfaces: a hash of the world position per pixel plus a random tone per facet. |
| `worldNoiseStrength` | `0` to `2`, default `0.8` | how far the noise moves a pixel between two light bands. |
| `grain` | `off`, `bayer` (default), `white`, `pulse` | the screen-space dither threshold (D2): none (hard bands), a static 4 x 4 Bayer matrix, white noise that changes every frame, the Bayer matrix shifted four times a second. World and sky share it. |
| `fog` | `1` (default), `0` | distance fog toward the keyframe's fog colour. |
| `timeOfDay` | `server` (default), `fixed` | follow the server's clock, or hold `dayFraction`. |
| `dayFraction` | `0` to `1`, default `0.25` | the held time of day: 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight. Ignored while `timeOfDay` is `server`. |

The panel (`client/profiler.js`, key P) shows a frame-time graph, `frame` (frame to frame, everything included), the CPU stages `sim` / `scene` / `render` timed in `client/loop.js`, `gpu`, draw calls and triangles, and the scale with the drawing-buffer size. `render` is the CPU cost of `renderer.render()`, not the GPU's drawing time. A long `frame` with short stages means GPU-bound or waiting for vsync. Dynamic resolution cannot tell a slow GPU from a slow CPU: when draw calls are the bottleneck it lowers the scale without gaining anything.

Measured in headless Firefox on the development machine (2026-12-05, capsule-and-line remotes, 2 draw calls each): 200 fake players were 406 draw calls, about 2.3 ms in `render` and 1.1 ms of GPU time; 1000 were 2006 draw calls, about 10 ms and 6.9 ms; both still 60 FPS.

The same day with everything merged (the test yard, the world shader, instanced avatars of 1364 triangles each): the whole picture is 3 draw calls whatever the crowd (the level, all players, the sky). 200 fake players are 279 000 triangles and 1000 are 1.37 million; both ran at 60 FPS with `scene` plus `render` under 1 ms of CPU, on a quiet machine (load average 2). Earlier the same day, with other agents' browsers sharing the GPU, 1000 figures ranged from 16.7 to 129 ms a frame: measure a big crowd alone.

## Looking at a mesh

Generated geometry is checked without a browser (design.md A6). For an asset under `assets/`, run `npm run bake` and open `public/baked/<name>.png` with the Read tool; the numbers are the `report` field of `public/baked/<name>.json`. For a scene under `scenes/`, the same command writes `public/baked/scenes/<name>.png` (what is drawn) and `<name>.col.png` (what is collided with), 1600 x 1200. A whole scene on one sheet is small: for a closer look at one corner, decode `<name>.mesh.bin` with `decodeMesh` from `src/shared/mesh-format.js`, keep the triangles whose centre is in the area you care about, and give those to `renderViews` (expect magenta where the cut opens a solid, such as the ground slab's edge). For any other mesh, call the modules directly, as below. Three pure-Node modules under `src/bake/` take a mesh `{ positions: Float32Array, materials: Uint8Array }` (9 floats per triangle, not indexed, metres, +Y up, counter-clockwise from outside; one palette index per triangle):

- `preview.js`: `renderViews(mesh, { paletteRGB, width, height })` returns a PNG contact sheet (1024x768 by default; `paletteRGB` is 768 bytes).
- `report.js`: `analyseMesh(mesh)` returns the numbers.
- `png.js`: `encodePNG(width, height, rgba)`, the encoder the sheet is written with.

```bash
OUT=$(mktemp -d)
node --input-type=module -e "
import fs from 'node:fs'
import { renderViews } from './src/bake/preview.js'
import { analyseMesh } from './src/bake/report.js'
import { boxMesh } from './test/helpers/box-mesh.js'
const mesh = boxMesh([-1, 0, -1], [1, 2, 1])        // stands in for any mesh
const paletteRGB = new Uint8Array(768).fill(200)    // 256 RGB triples
fs.writeFileSync('$OUT/cube.png', renderViews(mesh, { paletteRGB }))
console.log(analyseMesh(mesh))
"
echo "$OUT"
```

Open the PNG with the Read tool. How to read the sheet:

- Four orthographic views at one shared scale: FRONT (camera on +Z, +X to the right), SIDE (camera on +X, +Z to the left), TOP (+X right, +Z down the page), BACK 3/4 (from the back-left, above: the only view of the -Z and -X faces).
- The orange capsule is the player, 2 m tall and 1 m wide, standing on the ground beside the front-left corner of the mesh. Grid squares on the ground (a single line in FRONT and SIDE) are 1 m, or 10 m when the scene is wider than 40 m. The axes at the origin are one grid square long: X red, Y green, Z blue.
- The light is fixed in the world: top faces are brightest, then +Z, +X, -X, -Z, and bottom faces darkest.
- **Magenta** is a face seen from behind: inside-out winding, or a hole you are looking into.
- A dark line marks a step in depth, so a part in front of another of the same colour stays visible.

What the report flags: `components > 1` (a floating part), `closed: false` with `openEdges` (edges walked more often one way than the other: the rim of a hole, a fin, a flipped triangle), `signedVolume < 0` (inside-out), `touchesGround: false` (lowest point more than 5 cm from y = 0), `degenerateTriangles`, and `bounds` for size and centring. `pinchedEdges` is not an error: it counts edges where two sheets of a closed surface touch, which the mesher produces when two parts meet along an edge or a wall is thinner than a grid cell; look at the spot in the picture.

The avatar has sheets of its own in `public/baked/avatar/`: `avatar.png` is the bind pose and `avatar.<clip>.png` (idle, run, fall) shows four moments of a clip standing in a diagonal row; see "The avatar".

Tests: `png`, `report` and `preview` (the last reads the sheet's pixels back; hand-built boxes come from `test/helpers/box-mesh.js`).

## Architecture

### Layers under `src/`

- `shared/` is imported by both sides and is the point of the design: anything that affects a player's motion lives here so client prediction and server authority run the same code. `constants.js` (every shared tunable, with reasoning; the render-only tunables for correction smoothing and the clock estimate sit at the top of `client/smoothing.js` and `client/clock.js`), `level.js` (a baked collision mesh as a level: welding, the hash, spawn points), `physics.js` (builds the world from a level, mesh or boxes, and a player's character), `orientation.js`, `movement.js`, `rules.js` (the per-tick sequence), `input.js`, `protocol.js`, `timestep.js`.
  Also here: `daytime.js` (design.md D1, D14, D22: `dayFraction(serverTime, dayStart)`, `directionalLight(fraction)` which is the sun by day and a moon opposite it at night, `colormapKeyframes`; the day length is `DAY_LENGTH_SECONDS` in `constants.js`), and the two baked file formats, `mesh-format.js` and `colormap-format.js`.
- `server/`: `game.js` is the transport-free simulation (`createGame()` with a plain `tick()`), `loop.js` the stoppable timer, `network.js` wires any `ws.WebSocketServer` to the game, `input-queue.js` the per-player input policy, `players.js` the registry (and where a player spawns), `load-level.js` reads the baked level from disk. `index.js` is the dev entry (standalone WebSocket server on `WS_PORT`).
- `src/prod.js` is the production entry: one HTTP server for `dist/` plus WebSocket upgrades on `WS_PATH`, reusing the same three server modules. Only static serving and shutdown live here.
- `client/`: `main.js` wires everything; `loop.js` runs fixed ticks inside requestAnimationFrame and times the stages of a frame; `prediction.js`, `smoothing.js`, `clock.js`, `remote-players.js`, `input.js`, `network.js`, `renderer.js`, `hud.js`, `physics.js`, `load-level.js` (fetches the baked level), `camera.js` (camera collision), `collision-view.js` (the `collisionMesh` feature); `avatars.js` draws every player (local, remote and fake) as an instance of one mesh and picks each one's animation, see "The avatar"; `debug.js` holds the `?debug` hooks (fixed camera, scripted input), see "Looking at the game". The drawn world is `world.js` (loading, features, the time of day), `world-material.js` (the world and sky shaders) and `world-geometry.js` (vertex data from a baked mesh), see "The world shader". The measuring tools are `features.js` (the registry of runtime switches), `profiler.js` (the panel, key P), `resolution.js` (the dynamic-resolution decision, no DOM), `gpu-timer.js` and `fake-players.js`, see "Features and the profiler".
- `bake/` runs only in Node at build time and is never imported by the client or the server: `sdf.js`, `palette.js`, `random.js` and `mesher.js` (with `qef.js` for sharp corners and `simplify-planar.js` for flat walls) turn asset code into triangles, `thin.js` writes triangles directly for what a grid cannot hold, `asset.js` is the step from one asset module to its meshes, `scene.js` the step from a scene's data to the level's two meshes, `preview.js`, `report.js` and `png.js` show the result. See "Assets and the bake" and "Looking at a mesh". The one piece the game shares with it is `shared/mesh-format.js` (and `scene.js` reads the player's size from `shared/constants.js`). `rig.js` and `quat.js` pose the avatar and `avatar.js` bakes it (see "The avatar"), `colormap.js` builds the lighting table, and `blockout-check.js` holds the layout rules of the plaza's blockout (see "The Sump blockout").
- Outside `src/`: `assets/` holds one module per asset (and `assets/avatar/`, the avatar's skeleton, clips and body parts, which the bake's avatar stage reads; it is not an asset module), `scenes/` holds scene data (`testyard.js` is a scene the bake turns into a level; `sump.blockout.js` is the measured blockout, a different kind of file), `scripts/bake.mjs` bakes the assets and the scenes into `public/baked/` (gitignored; Vite copies it into `dist/`), `scripts/shot.mjs` is the headless-Firefox screenshot tool, `scripts/blockout-svg.mjs` draws a blockout as plans, and `scripts/is-main.mjs` is how each script knows it was run and not imported (it follows symlinks; use it in a new script).

### The per-tick contract (why prediction is exact)

Both sides run, at `FIXED_DT` (30 Hz), per player: `applyPlayerInput(character, input, spawn)` then `world.step()` then `settleAfterStep(character, spawn)` from `shared/rules.js`. Reset (R) happens before movement; falling below `FALL_RESET_Y` respawns after the step.

A player is a **character** (`createCharacter` in `shared/physics.js`): a capsule on a kinematic body, a Rapier `KinematicCharacterController`, and a velocity that our code owns. Rapier's solver never moves it and applies no gravity to it. Each tick `shared/movement.js` turns the horizontal velocity toward `direction * MOVEMENT_SPEED` (limited by `MOVEMENT_ACCELERATION`), asks the controller how far the capsule can travel through the static level (it slides along walls, climbs slopes up to 45 degrees and steps onto kerbs up to 0.35 m), sweeps the capsule down once to find the ground, and hands the result to the body with `setNextKinematicTranslation`; `world.step()` puts it there. Rules that hold this together:

- **The motion state is `{ x, y, z, vx, vy, vz }`**, read and written only through `getCharacterState` / `setCharacterState`. It is exactly what the wire carries, what prediction stores per input, compares and restores. There is no other per-player state: "on the ground" is `velocity.y === 0` (`isGrounded`), and gravity is integrated only while that is false. If you add state that affects motion (a jump timer, a grounded flag), it has to join this object and the wire format, or prediction stops being exact.
- **A tick depends on the motion state and that tick's input, and on nothing else.** The one thing that used to break this was the capsule's yaw: Rapier passes a body's rotation to its collider only inside `step()`, so the controller swept a capsule that still had the previous input's yaw, which a rewind does not restore. `applyMovementInput` therefore turns the collider right after the body (`propagateModifiedBodyPositionsToColliders`). Do not remove that line; `test/character.test.js` ("a correction is replayed exactly while the player is turning") fails without it.
- **Standing still is a fixed point.** With no input not one bit of the state changes from tick to tick, because a standing player's height is only corrected when it is off by more than `CHARACTER_SNAP_TOLERANCE`. The server sometimes applies an input twice (a held input); for a standing player that must change nothing.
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

The level is a baked scene, named by `LEVEL_NAME` in `shared/constants.js` (`'testyard'`). The scene bake writes it to `public/baked/scenes/` (copied into `dist/baked/scenes/` by the build): `<name>.col.bin` is the collision mesh in the mesh file format, `<name>.json` holds `spawns: [{ x, y, z, yaw }]` (y is the height of the ground, the feet) among other things, and `<name>.mesh.bin` is what is drawn.

- **Server:** `server/load-level.js` reads the json and the `.col.bin` from `public/baked/scenes/` (dev entry) or `<dist>/baked/scenes/` (prod entry) and logs one line with the hash and the triangle count.
- **Client:** `client/load-level.js` fetches the same two files from `/baked/scenes/` before `main.js` creates the physics world.
- **Both** call `createLevel()` in `shared/level.js`, which welds the triangle soup into vertices and indices by a fixed rule and fingerprints the result (`level.hash`), and pass the level to `createPhysicsWorld`.
- **The check:** the welcome message carries the server's `level: { name, hash }`. `main.js` compares it with its own (`levelMismatch`). On a difference the HUD shows `LEVEL MISMATCH: ...` in red and the console gets an error (so it lands in a screenshot report's `errors`). The player is then corrected constantly; the cure is to rebuild and restart so both sides read the same files.
- **Fallback:** if the files are missing or damaged, either side runs on the flat floor (`FLAT_FLOOR`, identified as `flat-floor` / `built-in`). The server prints a starred `NO BAKED LEVEL` block, the page a console warning and a red HUD line. Both on the flat floor is a working game; one on it and one not is a level mismatch.
- **Spawns:** `server/players.js` picks one of the level's spawn points at random and places the character's centre `PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN` above it, so the player stands from the first tick. A level without spawn points uses the old rule (random near the origin, at `SPAWN_HEIGHT`). `spawn` in the welcome message is the character position either way. Spawn `yaw` is read and not used yet.
- `FALL_RESET_Y` is still the constant -20: a level whose walkable ground goes below that needs it changed.

To try a level without the scene bake, write the two files yourself: `test/helpers/level-files.js` has `writeLevelFiles(directory, name, { boxes, spawns })`, which turns the box descriptions of `test/helpers/level.js` into a mesh. Point `NONZERO_DIST_DIR` at a copy of `dist/` with the files in `baked/scenes/`, and add `set=collisionMesh:1` to the URL to see the collision mesh.

Triangle meshes and the character, measured (the numbers are in the header of `shared/physics.js` and in the commit that added mesh levels): a character behaves on a mesh as on boxes; a flat floor cut into 0.5 m or 0.25 m squares costs no speed and causes no drift, because a walking capsule hovers above the ground and never touches its edges; Rapier's `FIX_INTERNAL_EDGES` flag is set and makes no difference to the character (it corrects contacts, and the controller uses shape casts).

### Orientation: single source of truth

`shared/orientation.js` is the only module allowed to turn a yaw or quaternion into a direction. Convention: right-handed, +Y up, yaw 0 faces +Z, `forward = (sin yaw, 0, cos yaw)`, `right = forward x up` (at yaw 0, right is -X), Euler order `YXZ`. The body's quaternion is the runtime truth: movement writes the input yaw with `setRotation`, reads it back, derives the ground basis, and `inputToMoveDirection` combines basis and WASD without trig. Pitch is camera-only. `assertValidBasis` throws in dev if a basis is not orthonormal. Run `test/orientation.test.js` after touching any of this.

### Wire format

Defined once in `shared/protocol.js` (JSON). The `welcome` message carries `dayStart`, the server time at which a day began (design.md D14); `client/world.js` derives the time of day from it and the clock estimate. It also carries `level: { name, hash }`, which the client compares with its own level (see "The level"). `parseClientMessage()` is the only way client data enters the server: it returns `null` for anything malformed, booleans count only when literally `true`, and `MAX_CLIENT_MESSAGE_BYTES` caps message size at the socket. Any change to message shapes is a `feat(netcode)!` with a `BREAKING CHANGE` footer; old clients and servers cannot talk to each other.

### Networking: dev vs prod

- Dev: Vite on 5173 proxies `WS_PATH` (`/ws`) to the standalone game server on `WS_PORT` (8787). The client derives `ws://` or `wss://` from the page protocol (`deriveWebSocketUrl`), or uses `VITE_WS_URL` when set. Both servers accept upgrades only on `WS_PATH`.
- Prod: `src/prod.js` on `$PORT`, meant to sit behind a TLS reverse proxy; other upgrade paths get a 404; static paths are resolved and checked to stay inside `dist/`; hashed assets are cached immutably, `index.html` is `no-cache`; SIGINT/SIGTERM shut down with exit code 0.

## Tests

All under `test/`, run by `npm test`:

- Unit tests against real Rapier worlds: `orientation`, `movement`, `rules`, `physics`, `character` (slopes, kerbs, walls and ledges on the synthetic level in `test/helpers/level.js`, and prediction against a crowded server on it; every test runs on the level as boxes and again as a triangle mesh from `test/helpers/mesh-level.js`, plain and finely cut, plus two about tessellation alone and one on rolling terrain, where no triangle is level or upright), `level` (welding, the hash, the mismatch sentence), `load-level` (server from disk, page by fetch, both fallbacks), `players` (spawn points), `camera` (camera collision, including that it cannot change the simulation and that no capsule blocks the boom), `input-queue`, `prediction`, `smoothing`, `clock`, `protocol`, `client-input` (EventTarget fakes), `client-network`, `debug` (URL parsing and scripted input), `shot` (the screenshot tool's command line only; no browser), `features`, `resolution` (made-up frame times), `gpu-timer` (a fake WebGL context), `fake-players` (against the real `remote-players.js`), `register-features` (each module's register function against a real registry), `daytime`, `world-geometry`, `world` (the drawn world against a fake `fetch` serving real baked bytes: what enters the scene, each feature's define or uniform, the time of day; the GLSL itself is only checked by screenshots), `is-main` (the scripts started through a symlink). The profiler panel itself is DOM and has no unit test; it is checked with screenshots.
- `server.test.js` starts the real server in-process on a free port and talks to it with `ws` clients (`test/helpers/ws-client.js` has promise helpers). `prod.test.js` runs `src/prod.js` as a child process with `PORT=0` and a temporary dist directory, which holds a small level written by `test/helpers/level-files.js`.
- `acceptance.test.js` is the whole-system simulation in **virtual time**: real server and client stacks over a simulated link with seeded jitter and hitches. It encodes what "no jitter" means (zero corrections on an ideal link, one-tick corrections at most under jitter, no frozen or jumping remotes, bounded backlogs, respawns without corrections, zero corrections on a ramp and a kerb, and the same on a triangle-mesh level with spawn points). Add a scenario there when changing netcode behaviour; its client reproduces `client/loop.js` logic, so keep the two in step.

Gotchas: Rapier vectors are class instances, so compare fields rather than `assert.deepEqual` against a plain object. Rapier keeps positions as 32-bit floats: a body placed at y = 1.02 reads back as 1.0199999809265137, so compare with `Math.fround` or a tolerance. Node cannot deliver signals on Windows, so the prod exit-code test is skipped there. Server tests pass `log: () => {}` to `createGame` to keep output quiet. `PORT=0` means "any free port" and `prod.js` logs the real one; parse the variable explicitly, never with `Number(x) || default`, which turns 0 into the default. On Windows a wildcard bind on a port can succeed while another process already holds `127.0.0.1` on it, so a "Listening" line does not prove the port is yours.

## Assets and the bake

World geometry is written as code and turned into triangles at build time, never in the browser (design.md D5 to D8, A1, A2). The header comments of the files below are the documentation; this is the map.

```bash
npm run bake              # bake assets/*.js and scenes/*.js into public/baked/ (gitignored); skips what has not changed
npm run bake -- --watch   # the same, then re-bake when a file in assets/ or scenes/ is saved
```

- `assets/<name>.js`: one asset per file, the file name is its name. `export default { cellSize?, soft?, simplify?, collisionCellSize?, collision?, build(params, rng) }`; `build` must be pure (no `Math.random`, no clock) and returns an SDF tree, or `{ tree, thin, collisionTree }` with any of the three left out. `soft: true` is for organic shapes: every edge rounded, every facet kept. Without it corners and creases are sharp and flat areas are merged into few triangles (`simplify: false` keeps them unmerged). `thin` is a mesh (or an array of meshes) from `src/bake/thin.js`, drawn as it is and never collided with. What a player collides with is the meshed `tree` itself, unless the asset says otherwise: `collisionTree` is a simpler shape to collide with, `collisionCellSize` meshes the collision on its own grid, and `collision: false` on the module means nothing collides. The header of `src/bake/asset.js` explains this. Worked examples: `boulder` (organic, soft), `kiosk` and `wall` (cut-outs), `lamp-post` (thin shapes on a fine grid, with a plain post as its `collisionTree`), `ramp` and `kerb` (a slope and a step), `ground` and `block` (large flat things on a coarse grid), `railing` (thin geometry with a low wall as its `collisionTree`) and `cable` (thin geometry only).
- `scenes/<name>.js`: one scene per file, plain data: `export default { name, placements: [{ asset, at: [x, y, z], yaw, params, seed }], spawns: [{ x, y, z, yaw }], points: { name: { x, y, z } }, cameraViews: [{ name, position, target }] }`. A spawn's `y` is the ground (the feet), not the capsule's centre. A file with a second dot in its name (`sump.blockout.js`) is not a scene. `testyard` is the level to try things on: a 40 m slab with a ramp, a kerb, a doorway, an alley, the kiosk, boulders, lamps, a railing and a cable; its header has a plan.
- `src/bake/scene.js`: one scene, from its data to ONE visual mesh and ONE collision mesh in world space, with no files involved. `buildScene(scene, assets)` runs every `build()` and returns the scene's `hash` (cheap); `meshScene(built)` returns `{ mesh, collision, info, warnings }` (expensive). Each distinct (asset, params, seed) is built and meshed once; a placement is a moved copy. The visual mesh is sorted into 16 m chunks and `info.chunks.ranges` lists each chunk's run of triangles with the box around it, so a client can later draw only some runs (design.md D10). The checks are functions that return problems as sentences: `checkPlacements` (every placement names an existing asset, with a position of three numbers and a whole-number seed), `checkSpawns` (every spawn stands on the collision mesh at the height it states, with 2 m of room a capsule wide, and not inside a solid), `checkBounds` (no spawn, point or camera target outside the scene, and every position in the data is three numbers), and `checkBudget` (a warning above 300 000 triangles to draw or 100 000 to collide with). `checkSpawns({ spawns: [...] }, collision)` is also a handy probe in a test: "can a player stand here?".
- `src/bake/sdf.js`: the node constructors (primitives, operators, transforms) and the recursive evaluator, plus bounds, `hashTree` and `thinFeatures`. Units are metres, +Y up, angles in radians; parameters come first, child nodes last, and a primitive's material name last.
- `src/bake/palette.js`: the material names. Assets name materials, never colours; an unknown name is a bake error. Add entries at the end.
- `src/bake/thin.js` (design.md A3): `tube`, `cablePath`, `panel`, `railing`, `grating`, plus `mergeMeshes` and `transformMesh`. They take a material name (or a palette index) and return a mesh for `thin`.
- `src/bake/random.js`: the seeded PRNG and noise that asset code uses instead of `Math.random`.
- `src/bake/mesher.js`: `meshTree(tree, { cellSize, soft, simplify })`, 0.25 m cells unless the asset sets `cellSize`. One vertex per grid cell, placed by `src/bake/qef.js` where the surface planes found on the cell's edges meet (dual contouring, design.md D6), so a corner in the asset code is a corner in the mesh; then `src/bake/simplify-planar.js` merges flat same-material areas (a box is 12 triangles, the kiosk 264 instead of 7120). `soft: true` is the older surface nets: the vertex at the mean of the crossings, nothing merged. Output is `{ positions, materials }`: nine floats and one palette index per triangle, counter-clockwise from outside.
- `src/bake/asset.js`: one asset, from its module's default export to its mesh, with no files involved. `buildAsset(asset, { params, seed })` runs `build()` and returns `{ tree, thin, cellSize, soft, simplify, collisionTree, collisionCellSize, bounds, hash, cacheable }` (cheap; `tree`, `thin` and `collisionTree` are null when the asset has none); `meshAsset(built)` returns `{ mesh, collision, warnings }` (expensive; `collision` is null when nothing collides, and the very same object as the meshed tree when the asset asks for nothing else); `bakeAsset(asset, { params, seed })` is both. Change HOW an asset becomes triangles here or in the mesher. Everything `meshAsset` reads from `built` must be covered by `built.hash`.
- `src/shared/mesh-format.js`: `encodeMesh` / `decodeMesh` for the `.mesh.bin` files (shared, because the client will read them).
- `scripts/bake.mjs`: the command above, orchestration only (find the asset and scene modules, the cache, the files); `bakeAll()` bakes the assets and `bakeScenes()` the scenes. Per asset it writes `<name>.mesh.bin`, the preview sheet `<name>.png` and `<name>.json` (cache hash, warnings, `collisionTriangles` and the mesh `report`); see "Looking at a mesh" for how to read them. Its cache key covers the asset's `hash` from `buildAsset` (the trees, the thin geometry, the cell sizes and the mesher options) and the source of the bake code itself (hashed once, when the process starts), so there is no version number to bump. An asset whose tree contains a `custom()` node is baked on every run: a function cannot be fingerprinted, since what it captures or calls can change without its source text changing.
- Per scene it writes, into `public/baked/scenes/`: `<name>.mesh.bin` (to draw), `<name>.col.bin` (to collide with, same format), `<name>.json` (`{ name, bounds, spawns, points, cameraViews }` for the game, plus `triangles`, `collisionTriangles`, `chunks`, `warnings` and the cache `hash`), the sheets `<name>.png` and `<name>.col.png`, and `<name>.variants.json`, the scene's variant cache (not for the game). A scene is re-baked when its own data changes, when any asset it places changes, or when the bake code changes; a change to an asset it does not place leaves it alone. It meshes its assets itself, with each placement's params and seed, and does not read the per-asset files. Meshing is per variant (asset, params, seed) and cached in `<name>.variants.json`, so a re-bake after moving a placement or editing a camera view meshes nothing, and after editing an asset only that asset's variants; merging, the checks and the two sheets are redone every time. A failed check stops the bake with the problem as the error, and nothing new is written for that scene.
- `scripts/bake-colormap.mjs`: the colormap stage, run by the command before the assets. It writes `public/baked/colormap.bin` (the lighting table of `src/bake/colormap.js` built from the palette, plus the sky and fog colours; format in `src/shared/colormap-format.js`) and `colormap.png`, a picture of the table. Always rewritten; `bakeAll()` does not call it.
- `public/baked/assets.txt` and `public/baked/scenes/scenes.txt`: the asset and scene names of the last run. A name on a list that has no file any more gets its output deleted at the start of the next run, so a deleted or renamed asset or scene does not linger. The bake deletes only what these lists name; other files in `public/baked/` are left alone.

`npm run bake` runs the script under Node's permission model (design.md A8; the flags are in `package.json`): asset and scene code can read only the repository, write only `public/baked/`, and start no process or worker; an attempt stops the bake with "Access to this API has been restricted". The network is not closed, because Node 22 has no switch for it, and `process.env` and `process.kill` are not restricted either: do not bake untrusted assets with secrets in the environment. `node scripts/bake.mjs` started directly (the tests, the Containerfile) is not sandboxed. The flag needs Node 22.13 or later.

`npm run build` and the Containerfile run the bake first, so the files are served at `/baked/<name>.mesh.bin` and `/baked/scenes/<name>.mesh.bin`, `.col.bin` and `.json`. The asset meshes are not loaded by the game (only as a stand-in when no level is baked). The level is: both sides load its collision files from `baked/scenes/` (see "The level" under Architecture), and the client draws `/baked/scenes/<level>.mesh.bin` with `/baked/colormap.bin` (see "The world shader"). `npm run dev` does NOT run the bake: run `npm run bake` once first, or the game runs on the flat floor with a red HUD line, the players are capsules, and the console says why.

Things that are easy to get wrong:

- The mesher finds the surface from the sign of the field alone, never from its value (distances inside a union are wrong near seams), measures normals only within a hair of the surface for the same reason, and its grid points sit half a cell off the round numbers plus a small nudge so that no sample lands exactly on a surface. All three are explained at the top of `mesher.js`; `test/mesher.test.js` has a test for each failure they prevent (grooves between stacked boxes, a skin over a flush cut, saw-toothed material boundaries, a seam that leaves triangles behind after simplification). Run it after touching the mesher.
- Sharp is not unconditional; the header of `mesher.js` ("Sharp edges, and where they are not") has the measurements. What an asset author needs: a box is exact wherever it stands and however it is turned about one axis (a building about the vertical, a ramp about a horizontal), but an edge that is oblique to all three axes keeps bevels of a few centimetres; a point where the solid thins to nothing (the ends of a ramp's toe on the ground, two turned blocks crossing at a narrow angle) is exact on round numbers and off them can bake with a bump of up to 9 cm; two parallel faces closer together than one cell can land in the same cell, share its vertex and bake as one slant (keep steps at least a cell apart); a round part only a few cells thick comes out as a coarse polygon. Where turned blocks cross, the report can also count a few `degenerateTriangles`: a triangle without area along a crease, which keeps the mesh closed and is never drawn.
- The grid cannot hold anything thinner than about two cells unless it is square to the grid; the bake prints a warning for thin primitives but cannot see a thin wall left between two cuts. Thin walls and blocks that meet at shallow angles show up as `pinchedEdges` in the report.
- A soft asset rounds everything (measured on a box on round numbers at 25 cm cells: 9 cm off each edge, 14 cm off each corner). That is the look for rocks and wrong for anything built.
- An asset that stands on the ground should reach about 0.5 m BELOW y = 0 (`ramp`, `kerb`, `wall`, `block` do). In a scene it then passes through the ground slab and the two meet in a clean line; an asset that ends exactly at y = 0 leaves a second, coincident floor under itself, and a ramp's thin end is where the mesher is weakest (see the bump at a ramp's toe above). The mesh report says `touchesGround: false` for such an asset; that is expected.
- A scene's collision mesh is the placed assets' meshes laid over each other, not their union: the ground slab runs on under every wall. "There is ground at this height" therefore does not mean "there is room here", which is why `checkSpawns` also counts surfaces above the spawn.
- Thin geometry is never collided with. Something thin that must stop a player (a railing) needs a `collisionTree`; something walked on (a grating) needs a solid floor from another asset.
- The collision mesh keeps placement order and the visual mesh is sorted into chunks, so triangle N of one is not triangle N of the other.
- A union tests every child's bounding box at every sample, so cost grows with the number of parts times the volume. Meshing the three demo assets takes 4 to 32 ms each (the whole bake of one, with its preview sheet, 0.1 to 0.2 s); a 40 m x 40 m slab takes 0.35 s, over half of it simplification; a union of 400 boxes over 60 m x 60 m takes 23 s (12 s soft), of which merging its 506 000 triangles into 12 000 is 0.6 s. Sharp meshing costs 2 to 8 times what surface nets did.
- `npm test` bakes into temporary directories only, never into `public/baked/`.
- `--watch` does not pick up edits to the bake code itself (`src/bake/`, the mesher included): the running process keeps the modules it loaded. Restart it after such an edit. Its output is stamped with the code it really ran, so the next fresh `npm run bake` redoes everything.

Tests: `sdf`, `mesher` (sharp corners, simplified triangle counts and the measured limits), `qef`, `simplify-planar`, `mesh-format`, `palette`, `random`, `thin`, `asset`, `colormap`, `colormap-format` (the file and the stage that writes it), `scene` (hand-sized boxes, then the real test yard: every named point can be stood on, and the inside of every solid cannot), and `bake` (the script, including the cache, the removal of stale output, every asset in `assets/`, every scene in `scenes/`, and the sandbox with the flags read from `package.json`).

### The world shader

How the level is drawn (design.md section 2, D1, D2, D4, D16, D22). The headers of the three client modules are the documentation; this is the map and the traps.

- `client/world.js` fetches `colormap.bin` into a `Data3DTexture` and `scenes/<level>.mesh.bin` into ONE mesh with ONE `ShaderMaterial`, adds the sky, and hides the wireframe floor. Without a level file it draws the three demo assets on the wireframe floor. Each frame it turns the server clock and `dayStart` into a day fraction and writes the light, the two colormap keyframes with their blend, and the sky and fog colours into uniforms. The level's name is `LEVEL_NAME`, passed in from `main.js`, so what is drawn and what is collided with are the same scene.
- `client/world-geometry.js`: non-indexed vertices, each carrying its FACE: normal (3 signed bytes), palette index and a random byte (a hash of the face's plane, so one flat wall is one tone).
- `client/world-material.js`: lighting per face in the vertex stage; four `texelFetch` reads there give the face's colour on the two light bands around its light, for the two keyframes being blended. The fragment stage reads no texture: one hash of the world position (surface noise), one dither threshold that picks one of the two colours, fog. `flat` varyings. The sky is one screen-covering triangle at the far plane, drawn last.

Things that are easy to get wrong:

- Colours go to the screen as the colormap holds them (sRGB bytes). Do not add `colorspace_fragment`, tone mapping, or `THREE.Color` uniforms (they convert).
- The modes are `#define`s (`LIGHTING`, `GRAIN`), changed with `setDefine()`, never a uniform tested per pixel.
- The shader uses 5 of the 32 light rows (`LIGHT_BANDS` = 4) and dithers between neighbours. With all 32 the dither would be invisible. The look constants (`LIGHT_BANDS`, `SKY_FILL`, `NOISE_CELL`, `FOG_DENSITY`) are at the top of `world-material.js`; the colours (lit, shade, tints, sky, fog per time of day) are `MOODS` in `src/bake/colormap.js` and need `npm run bake`.
- At sunset and sunrise the light's direction jumps to the other side of the sky while its intensity is exactly 0 (D22). The sky-fill term in the shader is what keeps shapes readable at that moment.
- A world mesh may be translated but not rotated or scaled: the shader uses the stored normal as it is.
- The wireframe view replaces the world's shader with a plain one and hides the sky.

### The avatar

The player figure (design.md D12, A4) is built from code like the assets, but in its own stage of the bake, because it is one SDF per bone and comes with animations. The headers of the files are the documentation; this is the map.

- `assets/avatar/skeleton.js` (the joints), `animations.js` (idle, run, fall as functions of a phase) and `parts.js` (one SDF tree per bone, modelled in the bind pose; how the joints stay closed is explained there). The material `player` in a part is replaced by the player's own colour when drawn.
- `src/bake/avatar.js`: `bakeAvatar({ rig, parts, cellSize, clips, framesPerClip })` meshes each part through `asset.js` with `soft: true` (the soft mesher's rounding of every edge is the figure's bevel; meshed sharp it would be plain boxes, 180 triangles instead of 1364), runs `simplifyPlanar` on it, and returns `{ mesh, bones, pose, info, warnings }`: the figure in its bind pose, one bone index per triangle, the pose texture from `rig.js`, and the JSON description for the client. `poseMesh(mesh, bones, pose, row)` poses the mesh on the CPU, for pictures and tests.
- `scripts/bake-avatar.mjs`: the stage, called once from `bake.mjs`'s `main()` (not from `bakeAll`, and not cached; it takes 0.3 s). It writes `public/baked/avatar/`: `avatar.mesh.bin`, `avatar.bones.bin` (one byte per triangle), `avatar.pose.bin` (the pose texture as little-endian float32), `avatar.json`, and the pictures `avatar.png` and `avatar.<clip>.png`.
- `src/client/avatars.js`: loads those files and draws all players as instances of one `InstancedMesh` (capacity 1024). Per instance: the matrix (position and yaw), the colour, and one row of the pose texture; the vertex shader reads the bone's transform there with `texelFetch`. The API is immediate: `createFigure(color)` once per player, then `draw(figure, x, y, z, yaw, falling)` once per frame for every player that should be visible; `beginFrame(seconds)` empties the crowd at the start of a frame. The clip is chosen there from the drawn motion (`fall` after 0.25 s in the air, `run` above 1 m/s, else `idle`), the run advances with distance, and clips switch without a cross-fade. The lighting is one marked function in the shader, a stand-in until the avatar shares the world shader: the world's light of the moment (direction and intensity) and two tints per time of day, `shade` and `lit`, which `colormapTints()` in `client/world.js` averages from the colormap over the palette; `world.js` writes them, and the fog, into `avatars.lighting` every frame. So figures darken and turn bluer at night and fade into the fog, but they are multiplied, not looked up in the colormap: the night does not drain their colour as it drains the world's, the grain does not touch them, and the players' free RGB colours stay brighter and more saturated than the palette. Sharing the world shader is not a one-line change: the world's light picks a row of the colormap for a palette entry, and a player's colour is not a palette entry.

After changing a part or a clip: `npm run bake`, open the four pictures, and check that limbs stay attached, the visor faces +Z and the feet reach the ground line in `idle` and `run`. Then look at it in the game (`set=fakePlayers:200` with a close `cam` shows the run from every side).

Tests: `avatar` (the figure and the bake module), `bake-avatar` (the files), `avatars` (the client module against the real baked files, without a GPU; one test walks a real character over the kerb, the ramp and the ledge of `test/helpers/level.js` and checks the clips), `remote-players`, and `rig`.

### The Sump blockout

Not part of `npm run bake` and not drawn: the plaza of design.md section 6 as measured boxes, and its layout rules as code, to design against before any asset exists. The headers of the files are the documentation.

- `scenes/sump.blockout.js`: volumes, ramps, props, spawns, landmarks, camera points, `routes` (a walk between two landmarks that must stay on the surfaces of one zone; the trench from one end ramp to the other is the only one so far) and `zones`, each `{ summary, intent, assets: [{ kind, size, from?, note }] }`: what the zone is for and what has to be built for it.
- `src/bake/blockout-check.js`: the rules (`checks`, `checkBlockout(scene)`), twelve of them. One exemption to know about: nothing may roof a walkway below 6 m, except a volume marked `underpass: true` that is at most 3 m long on the plan and leaves 2.5 m under it (the footbridge over the trench). "Long" is the roof's shorter plan side, whichever way people walk, so do not mark anything else without reading the comment on `checkClearance`.
- `node scripts/blockout-svg.mjs --out <dir>` draws the plans.

Tests: `blockout`, `blockout-svg`.

## History

The code comments used to cite a design doc, `netcode.md`, which was deleted in commit `eaa5f8a`; `git show 623d813:netcode.md` still prints it. The current implementation follows it except that the wire format is JSON (not binary) and there is no lag compensation or prediction of other players' bodies. The `dev` branch history from `docs: add CLAUDE.md describing the as-found architecture` onward records the rework commit by commit, including the measured before/after numbers in the commit messages.
