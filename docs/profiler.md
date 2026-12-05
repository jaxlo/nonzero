# Features and the profiler

Runtime switches, the profiler panel, and what has been measured with them. Screenshots of the game are in docs/looking.md.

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
| `wireframe` | `0` (default), `1` | wireframe-only view through `scene.overrideMaterial`. Custom vertex shaders are bypassed, so the avatars stand in their bind pose in it: at the right place, facing the right way, not animated. Three.js counts a wireframe as lines; the panel and `debugState` count them back as triangles (`drawnTriangles()` in `client/profiler.js`). |
| `fakePlayers` | `0` (default) to `1000` | client-side crowd fed into `client/remote-players.js` like real remotes (`client/fake-players.js`). Rendering only: no network, no physics, and no level: they wander a flat plane at y = 1, through walls and under the platform. They count in the HUD's player number. |
| `avatars` | `1` (default), `0` | `1` draws every player as the baked, animated figure; `0` draws the collision capsule with a nose for the facing, as a wireframe (`client/avatars.js`). Either way all players are one draw call. Without the baked avatar files it is capsules whatever the value. |
| `cameraCollision` | `1` (default), `0` | keeps the follow camera out of walls (`client/camera.js`, design.md D18). Off puts the camera at its full distance whatever is in the way. No effect on a fixed `cam=`. |
| `collisionMesh` | `0` (default), `1` | draws the collision mesh the physics world was built from, each triangle coloured by the way it faces (`client/collision-view.js`). Nothing to draw on the flat floor. |
| `lighting` | `colormap` (default), `multiply` | how light picks a face's colour (design.md D4): looked up in the colormap, so shade changes hue, or the lit colour times a factor. A compile-time `#define`, two programs. |
| `worldNoise` | `1` (default), `0` | the noise anchored to surfaces: a hash of the world position per pixel plus a random tone per facet. A compile-time `#define` (`NOISE`): off removes the hash from the shader, so the difference is its cost. |
| `worldNoiseStrength` | `0` to `2`, default `0.8` | how far the noise moves a pixel between two light bands. |
| `grain` | `off`, `bayer` (default), `white`, `pulse` | the screen-space dither threshold (D2): none (hard bands), a static 4 x 4 Bayer matrix, white noise that changes every frame, the Bayer matrix shifted four times a second. World and sky share it. |
| `fog` | `1` (default), `0` | distance fog toward the keyframe's fog colour. A compile-time `#define` (`FOG`), like `worldNoise`. |
| `halos` | `1` (default), `0` | the additive glow around emissive faces (`client/halos.js`, design.md D17): one instanced square per cluster of lit faces of the level, found at load, faint by day and full at night. Off, its mesh is not drawn. `debugState().world.halos` is how many there are. |
| `timeOfDay` | `server` (default), `fixed` | follow the server's clock, or hold `dayFraction`. |
| `dayFraction` | `0` to `1`, default `0.25` | the held time of day: 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight. Ignored while `timeOfDay` is `server`. |

The panel (`client/profiler.js`, key P) shows a frame-time graph, `frame` (frame to frame, everything included), the CPU stages `sim` / `scene` / `render` timed in `client/loop.js`, `gpu`, draw calls and triangles, and the scale with the drawing-buffer size. `render` is the CPU cost of `renderer.render()`, not the GPU's drawing time. A long `frame` with short stages means GPU-bound or waiting for vsync. Dynamic resolution cannot tell a slow GPU from a slow CPU: when draw calls are the bottleneck it lowers the scale without gaining anything.

Measured in headless Firefox on the development machine (2026-12-05, capsule-and-line remotes, 2 draw calls each): 200 fake players were 406 draw calls, about 2.3 ms in `render` and 1.1 ms of GPU time; 1000 were 2006 draw calls, about 10 ms and 6.9 ms; both still 60 FPS.

The same day with everything merged (the test yard, the world shader, instanced avatars of 1364 triangles each): the whole picture is 3 draw calls whatever the crowd (the level, all players, the sky). 200 fake players are 279 000 triangles and 1000 are 1.37 million; both ran at 60 FPS with `scene` plus `render` under 1 ms of CPU, on a quiet machine (load average 2). Earlier the same day, with other agents' browsers sharing the GPU, 1000 figures ranged from 16.7 to 129 ms a frame: measure a big crowd alone.
