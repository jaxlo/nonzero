# Looking at the game, and at meshes

How an agent (or a person without a GPU at hand) sees what it made. Three tools, from cheapest to most expensive:

1. the bake's own preview sheets and reports (`npm run bake`), one per asset and per scene: "Looking at a mesh";
2. `scripts/look.mjs`, a sheet of one box of a baked scene or of one asset with chosen params: "Looking at part of a scene";
3. `scripts/shot.mjs`, a screenshot of the running game in headless Firefox: "Looking at the game".

And one that draws nothing: `scripts/walk.mjs` walks a player over the baked level in Node, with the code the server runs, and prints where they went: "Walking in Node".

Read every picture you make with the Read tool. A file having been written proves nothing.

## Looking at a mesh

Generated geometry is checked without a browser (design.md A6). For an asset under `assets/`, run `npm run bake` and open `public/baked/<name>.png` with the Read tool; the numbers are the `report` field of `public/baked/<name>.json`. For a scene under `scenes/`, the same command writes `public/baked/scenes/<name>.png` (what is drawn) and `<name>.col.png` (what is collided with), 1600 x 1200. A whole scene on one sheet is small: for a closer look at one corner use `scripts/look.mjs` (below). For any other mesh, call the modules directly, as below. Three pure-Node modules under `src/bake/` take a mesh `{ positions: Float32Array, materials: Uint8Array }` (9 floats per triangle, not indexed, metres, +Y up, counter-clockwise from outside; one palette index per triangle):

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

The avatar has sheets of its own in `public/baked/avatar/`: `avatar.png` is the bind pose and `avatar.<clip>.png` (idle, run, fall, wave, pushups, climb) shows four moments of a clip standing in a diagonal row; see docs/bake.md, "The avatar".

Tests: `png`, `report` and `preview` (the last reads the sheet's pixels back; hand-built boxes come from `test/helpers/box-mesh.js`).

## Looking at part of a scene, or an asset with params: scripts/look.mjs

The bake's own sheets show each asset with its DEFAULT params and each scene whole; a plaza 90 m across is a few pixels per prop. `scripts/look.mjs` draws a sheet of exactly what you want to see, without a browser, and writes nothing but the picture:

```bash
OUT=$(mktemp -d)
npm run bake                                         # the scene must be baked first
# The part of the baked Sump inside x -6..8, z 10..42 (the alley), every height:
node scripts/look.mjs --scene sump --box -6,10,8,42 --out "$OUT/alley.png"
# The court with the roof lifted off: only what lies between y = -5 and y = 8:
node scripts/look.mjs --scene sump --box -15,-15,15,15 --y -5,8 --out "$OUT/court.png"
# What a player collides with there instead of what is drawn:
node scripts/look.mjs --scene sump --box -15,-15,15,15 --collision --out "$OUT/court.col.png"
# One asset, baked in memory with params and a seed; prints its triangle counts, bounds and warnings:
node scripts/look.mjs --asset kit/shell --params '{"width":20,"floors":8,"windows":"ribbon"}' --seed 3 --out "$OUT/shell.png"
echo "$OUT"
```

- `--box x0,z0,x1,z1` is in metres, either corner first; `--y y0,y1` limits the height too. `--size WxH` changes the sheet (default 1600x1200).
- Triangles that cross the box are CUT at its sides (`src/bake/clip.js`), so a wall the box slices through shows its inside. On these sheets that inside is drawn in dark grey, as a section, not in the magenta that marks a fault on an asset's own sheet. Magenta on a `--asset` sheet is still a fault.
- `--scene` reads `public/baked/scenes/<name>.mesh.bin` (or `.col.bin`): what the last `npm run bake` wrote. Re-bake after editing.
- To find the coordinates of a zone, read its volumes in `scenes/sump.blockout.js` (or draw the plans: `node scripts/blockout-svg.mjs --out "$OUT"`). Remember that +X is WEST: on a plan with north up, +X is to the left.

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

## Walking in Node: scripts/walk.mjs

A screenshot shows where a player ended up but not why, and costs seconds a try. `scripts/walk.mjs` loads the level the server loads (`public/baked/scenes/`, or `--dir`), stands one player on a scene point or any spot, plays a script in the format of the `script=` URL parameter below (letters `w a s d q e j r`, `-`) tick by tick through `shared/rules.js`, and prints the feet, the velocity, whether the player stands and which ladder holds them, at the end of every step (or every `--every` ticks).

```bash
# From the catwalk balcony, up the Root's ladder and into the server room
node scripts/walk.mjs --point catwalk-balcony-north --yaw=3.1416 --script='w:3,-:0.3'
# From any spot (the feet), printing every tick
node scripts/walk.mjs --at=-27.6,9,38.3 --yaw=0 --script='w:2,q:2,w:0.3,s:1.5' --every 1
```

- Write a value that starts with a minus sign as `--name=value`, and the script too (it may start with `-`): Node's argument parser takes `-27.6` for an option.
- The player sees only the static level, as a real one does: not the ball (a server-only body) and not the other players.
- A route that works here works in the game from the same spot, tick for tick: the server runs this code. That makes it the way to write a `script=` for `scripts/shot.mjs` (a script starts at the spawn point; `state.spawn` says which one). For a route that must start at one particular spawn, serve a copy of `dist/` whose `baked/scenes/sump.json` lists only that spawn (`NONZERO_DIST_DIR`; the spawns are not part of the level's hash).
- `walk()` is exported, so a scratch script can drive thousands of runs (every railing from 72 directions) in one process. `test/walk.test.js` shows the call.

Checked this way on 2026-12-06 (design.md D23, D28, D29): the balcony to the server room and back down; the alley's ladder to nowhere; the rain tank's ladder, where it found a climber stuck at the top (fixed in `shared/movement.js`); and jumps into every railing.

## Debug URL parameters

Defined in `src/client/debug.js`. All of them are ignored unless the URL contains `debug`. (`set=` and `panel`, described in docs/profiler.md, work with or without it.)

| Parameter | Effect |
|---|---|
| `debug` | defines `window.debugState()` (built at the bottom of `src/client/main.js`) |
| `cam=x,y,z,tx,ty,tz` | fixes the camera at `(x,y,z)` looking at `(tx,ty,tz)` instead of following the player |
| `script=w:2,wq:3,-:1,r:0.5` | replaces keyboard and mouse with scripted input for the local player |

A script is a comma-separated list of `<letters>:<seconds>` steps, played in order from the moment the server's welcome arrives; afterwards the player stands still. Letters: `w a s d` are the movement keys, `q` / `e` turn left / right at 90 degrees per second (they stand in for the mouse), `r` presses R, `j` presses Space (a jump) and `1` / `2` press an emote key (wave, push-ups) once at the start of the step, `-` holds nothing. Steps are counted in ticks, so a script always produces the same inputs.

`state` holds: `connected`, `playerId`, `spawn`, `level` (`{ name, hash }` of the level this page predicts on), `levelProblem` (null, or the sentence the HUD shows in red: no baked level, or a level that is not the server's), `position`, `velocity`, `grounded`, `yaw`, `camera` (the camera's position, after camera collision), `scriptDone`, `remotes` (id to drawn position of every other player), `ball` (the ball as drawn: the server's newest state extrapolated to the estimated server time, null before the first state), `corrections`, `largestMismatch`, `pending`, `hud` (the HUD text), `features` (name to current value of every registered feature), `profiler` (`frameMs`, `simMs`, `sceneMs`, `renderMs` averaged over half a second, plus `gpuMs`, `drawCalls`, `triangles`; null in the first half second), `avatars` (`drawn`: players drawn in the last frame, the local one included, 0 without the baked figure; `clip`: the local player's animation, `idle`, `run`, `fall`, `climb`, `wave` or `pushups`), `movers` (`robot`: the street cleaner's pose `{ x, y, z, yaw, speed }`, or null before the clock has synced or on a level without its route; `ballDrawn`: whether the ball is shown), `world` (what is drawn: `level`, the level's name or `null` for the demo assets; `triangles`; `halos`, how many neon halos the level has; `dayFraction`; `lightIntensity`; empty while loading), `drawCalls`, `triangles` (wireframes included), `gpu`, `glError` (`gl.getError()`: 0 when WebGL has no complaint, otherwise the FIRST error since the previous read, as a WebGL constant: 1280 INVALID_ENUM, 1281 INVALID_VALUE, 1282 INVALID_OPERATION, 1285 OUT_OF_MEMORY, 1286 INVALID_FRAMEBUFFER_OPERATION). When a new feature has something worth checking, add a field there; keep the hooks themselves few.

Geometry to aim the camera with: +Y is up, yaw 0 faces +Z, and a standing player's centre is 1.02 above the ground give or take a millimetre (the capsule hovers `CHARACTER_SKIN` above the ground, and a standing player's height is left alone within `CHARACTER_SNAP_TOLERANCE`). On the baked level, players spawn standing at one of the spawn points in `baked/scenes/<LEVEL_NAME>.json`, and `state.spawn` says which. Without a baked level (see "The level" in CLAUDE.md) both sides run on the flat floor: it spans -20 to 20 on x and z with its top at y = 0, and players spawn at random within 4 units of the origin at y = 2, from where they drop about a metre. The level is `sump`, the plaza of design.md section 6: twelve spawn points on a ring of 8 m round the Root on the court floor (y = -1), and some fifty camera views (one per zone at least) listed in `baked/scenes/sump.json`: `cam=` takes a view's `position` then its `target`. The routes below were written for the test yard (`scenes/testyard.js` has a plan: a slab from -20 to 20 on x and z, six spawns on a ring of 3 m); to replay them, serve the test yard under the Sump's name (docs/bake.md, "The Sump scene").

A script cannot choose its spawn point: the server picks one of the six at random, so a route is only what you meant when `state.spawn` is the spawn it was written for. Rerun until it is. Routes that were used to check the merged game (each ended with 0 corrections): from either spawn at x = 0, `script=-:1,w:1.6` goes through the doorway; from either at x = -2.6, `script=-:1,d:0.95,w:1.5` goes up the ramp and stops at the platform's far railing (y = 4.02); from either at x = 2.6, `script=-:1,a:0.5,s:1.3` steps onto the kerb (y = 1.32); from the spawn at (2.6, 1.5), `script=-:1,w:0.83,a:0.94` ends in the alley with its back to a block and the camera pulled in to 1.5 m.

```bash
# Overview of the whole floor from above and behind (-Z side)
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=0,25,-25,0,0,0' --out "$OUT/overview.png"

# Walk forward half a second, then a full circle to the left; look once the script is done
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&script=w:0.5,wq:4' --out "$OUT/walk.png" --wait 6000

# Walk backwards off the -Z edge, fall, and respawn (side view of the edge; on the test yard, from every spawn)
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=30,6,-24,0,-6,-24&script=-:1,s:2.6' --out "$OUT/fall.png" --wait 8000

# The profiler panel open, the wireframe-only view, half resolution
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&panel&cam=0,25,-25,0,0,0&set=wireframe:1,resolution:0.5' --out "$OUT/crowd.png" --wait 5000

# The level at midnight, from a fixed camera; then the same at dusk with the other lighting lookup and no grain
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=-5,3,-7,4,3,9&set=timeOfDay:fixed,dayFraction:0.75' --out "$OUT/night.png"
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=-5,3,-7,4,3,9&set=timeOfDay:fixed,dayFraction:0.47,lighting:multiply,grain:0' --out "$OUT/dusk-multiply.png"

# Two players: start the one being watched first, in the background, with the LONGER wait
# (a client is gone as soon as its own picture is taken), then photograph it from the other.
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&script=-:2,w:0.5,wq:4' --out "$OUT/walker.png" --wait 12000 &
WALKER=$!
node scripts/shot.mjs --url 'http://127.0.0.1:9100/?debug&cam=0,25,-25,0,0,0' --out "$OUT/watcher.png" --wait 5000
wait "$WALKER"                   # not a bare `wait`: that would also wait for the server
```

What a healthy run looks like: `errors` is empty, `state.glError` is 0, `state.connected` is true, `state.levelProblem` is null, and `state.corrections` and `state.largestMismatch` are exactly 0 whatever the script does (walking, turning, R, falling off), with any number of other players moving around. A player at rest has `state.grounded` true and a velocity of exactly 0.

Things that look like bugs and are not:

- The HUD starts with a red `NO BAKED LEVEL "sump": flat floor`, and `state.levelProblem` says the same, when `baked/scenes/` holds no level: nothing was baked (`npm run dev` does not bake; run `npm run bake` first). The game then runs on the flat floor on both sides, as it always did. A red `LEVEL MISMATCH` is a real problem: see "The level" in CLAUDE.md.
- Against a wall the follow camera sits close behind the player's head, and with the player's back to the wall it can end up in or just behind the figure's head, so the head and hat fill the picture or, from inside, vanish (back faces are not drawn). That is camera collision doing its job (`set=cameraCollision:0` shows the alternative).
- Players walk straight through each other. That is the design (design.md D20), and it is why a crowd causes no corrections.
- Four Firefoxes at once load this machine enough to add real jitter. Two at a time is fine.
- On a busy machine a single client sometimes shows 1 to 3 corrections, each about one tick of motion (0.33 while walking, 0.08 while falling onto the floor at start-up). One frame of 60 ms or more, or a stalled server tick, is enough. Measured on 2026-12-05 with other agents working on the machine (load average 3 to 9): 5 of 32 runs of the code before the profiler existed, 7 of 50 runs with it. Rerun on a quiet machine before suspecting the code.
- A player's arms fly up a quarter of a second after it walks off an edge, and briefly at every spawn (start-up, R, after falling out): a player drops in from 1 m, which takes 0.4 s, so the figure hangs in its standing pose first and shows `fall` for the last 0.15 s. Both are the animation doing its job (`fall` after a quarter of a second in the air; a jump across the map is not a run). Kerbs and ramps do not trigger it: a walking player stays on the ground there.
- `[client] Pointer lock failed` appears in `errors` only if something clicks the canvas: a headless window has no focus, so pointer lock, mouse look and Esc cannot be exercised here. Scripted input bypasses `client/input.js` entirely; the real key handlers are covered by `test/client-input.test.js`.

Facts about headless Firefox 161 on the development machine: WebGL2 runs on the real GPU (`state.gpu` reads "Intel(R) HD Graphics, or similar"; "llvmpipe" there would mean software rendering) while the page is composited in software; `requestAnimationFrame` is capped at 60 Hz, so the HUD's FPS cannot show headroom above that; `performance.now()` is rounded to 1 ms, so the profiler's CPU stages are averages of zeros and ones (fine over half a second, meaningless for one frame); no GPU timer extension is available with a default profile (the profiler shows `gpu n/a`), but setting `webgl.enable-privileged-extensions` in the profile exposes `EXT_disjoint_timer_query`, which `client/gpu-timer.js` accepts.

A second rasteriser, for shaders: `LIBGL_ALWAYS_SOFTWARE=1 node scripts/shot.mjs ...` makes the same Firefox draw with llvmpipe (`state.gpu` then says so). Its frame times mean nothing and corrections are common, but the picture is computed with other arithmetic than the Intel GPU's, which shows whatever depends on the last bit of an interpolated value. On 2026-12-05 it showed the world's surface noise torn into streaks on faces that the GPU drew cleanly (`NOISE_INSET` in `client/world-material.js`). After changing a shader that rounds a position or compares one with a threshold, take a close-up both ways (`grain:0,fog:0` leaves only the surface noise) and compare.

Checked this way on 2026-12-05 (replacing manual checks 1, 2 and part of 3 and 5 in handoff.md section 7): the scene renders, two clients connect and each draws the other at the other's exact position, corrections stay 0 while walking and turning, R and falling off the floor both return the player to its spawn without a correction, a window blur stops a held key, and Ctrl+R is left to the browser. Repeated after the move to the kinematic character controller: walking, turning, R and falling off all end grounded at y = 1.02 with 0 corrections, also with two players moving at once. Still unchecked: pointer lock and mouse look, Esc while moving, behaviour under network throttling, and the container image.
