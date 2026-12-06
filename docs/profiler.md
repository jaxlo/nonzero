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

`context` is `{ features, scene, camera, renderer, clock, avatars, cameraBoom, level, floor, ball, onFrame, dayStart }` (`ball` is the tracker of `client/ball.js`: `ball.current()` gives the ball to draw this frame), built in `main.js` just above that list. `onFrame(fn)` has `fn({ frameMs, simMs, sceneMs, renderMs })` called at the start of every frame, before anything is drawn (dynamic resolution uses it; so should a uniform that follows time). A module that needs something else adds the field to `context` in `main.js` and to the list in the header of `client/features.js`, which documents the pattern. Existing examples: `registerResolution` (`client/resolution.js`), `registerWireframe` (`client/renderer.js`), `registerCamera` (`client/camera.js`), `registerCollisionView` (`client/collision-view.js`), `registerWorld` (`client/world.js`). The order of the lines is the order of the controls in the panel. Tests: `register-features`.

| URL parameter | Effect |
|---|---|
| `set=name:value,name:value` | presets features: booleans as `1`/`0`, choices by option, ranges as a number. A bad value throws and an unknown name is a `console.error`, so either lands in the report's `errors`. |
| `panel` | opens the profiler panel at start (nobody can press P in a headless browser) |

Features so far:

| Name | Values | Effect |
|---|---|---|
| `resolution` | `auto` (default), `1`, `0.85`, `0.7`, `0.6`, `0.5` | drawing-buffer scale. `auto` is dynamic resolution (`client/resolution.js`): one step down when the median frame of the last second is over 36 ms, one step up when under 22 ms; a step up that is undone a second later is not tried again for 30 s (under vsync, 48 and 50 Hz displays would otherwise flip every second). On a display of 45 Hz or less the scale can go down but never back up (a perfect frame there is longer than 22 ms). A number pins it; pin it when comparing frame times. |
| `wireframe` | `0` (default), `1` | wireframe-only view through `scene.overrideMaterial`. Custom vertex shaders are bypassed, so the avatars stand in their bind pose in it: at the right place, facing the right way, not animated. Three.js counts a wireframe as lines; the panel and `debugState` count them back as triangles (`drawnTriangles()` in `client/profiler.js`). |
| `cameraDistance` | `2` to `8` m, default `8` | how far behind the player the follow camera wants to be (`client/camera.js`). The height above the player scales with it (3 m at 8 m), so the camera looks down at the same angle at every setting. No effect on a fixed `cam=`. |
| `cameraCollision` | `1` (default), `0` | keeps the follow camera out of walls (`client/camera.js`, design.md D18). Off puts the camera at its full distance whatever is in the way. No effect on a fixed `cam=`. |
| `collisionMesh` | `0` (default), `1` | draws the collision mesh the physics world was built from, each triangle coloured by the way it faces (`client/collision-view.js`). Nothing to draw on the flat floor. |
| `lighting` | `colormap` (default), `multiply` | how light picks a face's colour (design.md D4): looked up in the colormap, so shade changes hue, or the lit colour times a factor. A compile-time `#define`, two programs. |
| `worldNoise` | `1` (default), `0` | the noise anchored to surfaces: a hash of the world position per pixel plus a random tone per facet. A compile-time `#define` (`NOISE`): off removes the hash from the shader, so the difference is its cost. |
| `worldNoiseStrength` | `0` to `2`, default `0.6` | how far the noise moves a pixel between two light bands. |
| `worldNoiseLayers` | `0` (default) to `1` | two coarser cells of noise (0.25 m and 1.5 m) under the speckle (design.md D25): where they are dark the speckle is darker and up to 45% of it turns to grime, so dirt pools in blotches. At `0` the `NOISE_LAYERS` define is off and the two hashes are gone; any other value compiles them in. |
| `edgeGrime` | `1` (default), `0` | grime in a ragged band along the creases of every mesh (D25): each world vertex carries its distance to its triangle's crease edges (folds of 30 degrees or more; `client/world-geometry.js`), so every pixel knows its distance to the nearest one. A compile-time `#define` (`EDGE_GRIME`). The crease distances are built the first time the switch is on, and only for the level: about 0.35 s and 6 bytes a vertex (5 MB) on the Sump, spent at load because the switch is on by default; `set=edgeGrime:0` saves both. |
| `edgeGrimeWidth` | `0.001` to `0.01` m, default `0.005` | how wide that band is. |
| `heightGrime` | `1` (default), `0` | grime that thickens toward the bottom of the world (D25): from nothing at y = 0.5 m to its most at y = -1 (the Sump's court floor), a quarter as much on faces that point up. A compile-time `#define` (`HEIGHT_GRIME`). |
| `plantGlow` | `0` (default) to `1` | how far foliage (every palette entry of the families leaf, moss, lichen, algae, vine, fern and grass) glows toward its full-bright colour, the noon keyframe's brightest row (D25). Shows mostly at night. At `0` the `PLANT_GLOW` define is off. |
| `nightDarkness` | `0` (default) to `1` | darkens the night (D25, reopening D11's "not a bright-to-dark swing"): faces are looked up on lower rows of the night keyframe, so its blue shade is kept, and their colour fades by up to half. Neon is left alone, the figures darken with the world, and the sky and the fog fade with it. A uniform; it acts in proportion to how much of the hour is night (none from dawn to dusk, all at midnight). |
| `grain` | `1` (default), `0` | the screen-space dither (D2, D24): a static 4 x 4 Bayer matrix picks each pixel's light band; off, every pixel takes the nearer band (hard steps). A compile-time `#define` (`GRAIN`) shared by the world, the sky, the halos and the figures. The white-noise and pulsing modes were removed on 2026-12-06 (D24). |
| `fog` | `1` (default), `0` | distance fog toward the keyframe's fog colour. A compile-time `#define` (`FOG`), like `worldNoise`. |
| `halos` | `1` (default), `0` | the additive glow around emissive faces (`client/halos.js`, design.md D17): one instanced square per cluster of lit faces of the level, found at load, faint by day and full at night. Off, its mesh is not drawn. `debugState().world.halos` is how many there are. |
| `timeOfDay` | `server` (default), `fixed` | follow the server's clock, or hold `dayFraction`. |
| `dayFraction` | `0` to `1`, default `0.25` | the held time of day: 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight. Ignored while `timeOfDay` is `server`. |

The panel (`client/profiler.js`, key P) shows a frame-time graph, `frame` (frame to frame, everything included), the CPU stages `sim` / `scene` / `render` timed in `client/loop.js`, `gpu`, draw calls and triangles, and the scale with the drawing-buffer size. `render` is the CPU cost of `renderer.render()`, not the GPU's drawing time. A long `frame` with short stages means GPU-bound or waiting for vsync. Dynamic resolution cannot tell a slow GPU from a slow CPU: when draw calls are the bottleneck it lowers the scale without gaining anything.

The two measurements below used the client-side fake players, a crowd the profiler could spawn without a network; they were removed on 2026-12-06 (design.md D24), and a crowd is now measured with real or headless clients.

Measured in headless Firefox on the development machine (2026-12-05, capsule-and-line remotes, 2 draw calls each): 200 fake players were 406 draw calls, about 2.3 ms in `render` and 1.1 ms of GPU time; 1000 were 2006 draw calls, about 10 ms and 6.9 ms; both still 60 FPS.

The same day with everything merged (the test yard, the world shader, instanced avatars of 1364 triangles each): the whole picture is 3 draw calls whatever the crowd (the level, all players, the sky). 200 fake players are 279 000 triangles and 1000 are 1.37 million; both ran at 60 FPS with `scene` plus `render` under 1 ms of CPU, on a quiet machine (load average 2). Earlier the same day, with other agents' browsers sharing the GPU, 1000 figures ranged from 16.7 to 129 ms a frame: measure a big crowd alone.
