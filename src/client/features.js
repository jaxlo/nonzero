// The feature registry: named switches that any client module can declare,
// and that the profiler panel and the page URL can flip.
//
// Why it exists: the visual design measures the cost of every feature instead
// of estimating it (design.md D15). That needs each feature to be something
// that can be turned off, or set to another mode, while the game runs. A
// module declares its switch once, here, and gets a control in the profiler
// panel (client/profiler.js) and a URL parameter for free.
//
// The whole API
// -------------
//   const features = createFeatures(location.search)   // once, in main.js
//
//   features.boolean('fog', true, (on) => { ... })
//   features.choice('lighting', ['colormap', 'multiply'], 'colormap', (mode) => { ... })
//   features.range('dayFraction', { min: 0, max: 1, step: 0.005 }, 0.25, (value) => { ... })
//
//   features.get('fog')            // the current value
//   features.set('fog', false)     // change it; this is what the panel calls
//   features.list()                // every feature with its value, for the panel
//   features.unknownOverrides()    // names in the URL that nobody registered
//
// Rules worth knowing:
//
// - The callback is called once at registration with the starting value, and
//   again on every change. So a module puts ALL of its "apply this value" code
//   in the callback and has a single code path for start-up and for changes.
// - A boolean's value is true/false, a choice's is one of its option strings,
//   a range's is a number between min and max (`step` is only the granularity
//   of the panel's slider).
// - set() throws on an unknown name or a value the feature cannot take.
//   Nothing is clamped or guessed: a silent fallback would let a measurement
//   or a screenshot be of something other than what was asked for.
//
// Setting features from the URL
// -----------------------------
//   ?set=wireframe:1,dayFraction:0.75,resolution:0.5
//
// One `set` parameter holds comma-separated `name:value` pairs. A boolean is
// written 1/0 (or true/false), a choice as its option, a range as a number.
// The value replaces the default the moment the feature registers. This is how
// a headless screenshot (scripts/shot.mjs) asks for a configuration. A bad
// value throws at registration; a misspelt NAME cannot be noticed until every
// module has registered, so main.js reports unknownOverrides() once it has
// called every register function.
//
// There is deliberately no persistence (localStorage) and no "subscribe"
// besides the one callback: nothing has needed them yet.
//
// Registering features
// --------------------
// A module that has features exports ONE function that registers all of them,
// and main.js calls it on a line of its own:
//
//   // client/fog.js
//   export function registerFog({ features, scene }) {
//     features.boolean('fog', true, (on) => { ... })
//   }
//
//   // client/main.js, in the list under "Features"
//   registerFog(context)
//
// `context` is one plain object, built in main.js, that every such function
// receives; each takes what it needs from it by destructuring:
//
//   features        this registry
//   scene, camera, renderer   the Three.js objects (client/renderer.js)
//   clock           the server-time estimate (client/clock.js)
//   cameraBoom      the camera's collision with the level (client/camera.js)
//   level           the static geometry the physics world was built from
//                   (shared/level.js, or the flat floor of shared/physics.js)
//   floor           the wireframe floor (client/renderer.js), for whoever
//                   draws something better in its place
//   dayStart()      server time at which a day began, from the welcome
//                   message; null until it has arrived (shared/daytime.js)
//   avatars         what draws every player (client/avatars.js)
//   ball            the soccer ball as the server last sent it; ball.current()
//                   gives it extrapolated to now, or null (client/ball.js)
//   onFrame(fn)     have fn({ frameMs, simMs, sceneMs, renderMs }) called at
//                   the start of every frame, before anything is drawn, with
//                   the timings of the frame that just ended. For work that
//                   must happen every frame (a uniform that follows time, the
//                   dynamic resolution). Listeners run in registration order.
//
// The reason for the pattern is that main.js then holds one line per module
// instead of each module's wiring, so two people adding features do not edit
// the same lines. If a module needs something that is not in the context, add
// the field in main.js and to this list. The existing ones to copy from:
// registerResolution (client/resolution.js, uses onFrame), registerWireframe
// (client/renderer.js), registerCameraCollision (client/camera.js),
// registerWorld (client/world.js, several features of one material).
// registerAvatars (client/avatars.js) registers no feature; it only uses
// onFrame to start every frame with an empty crowd.

const BOOLEAN_WORDS = { 1: true, true: true, 0: false, false: false }

/**
 * @param {string} [search]  the page's query string, e.g. location.search
 */
export function createFeatures(search = '') {
  const features = new Map() // name -> { name, type, value, onChange, ...type-specific fields }
  const overrides = parseOverrides(search) // name -> text, removed as features claim them

  function register(feature, initial, onChange) {
    const { name } = feature
    if (features.has(name)) throw new Error(`feature "${name}" is registered twice`)
    feature.onChange = onChange
    feature.value = overrides.has(name) ? fromText(feature, overrides.get(name)) : initial
    overrides.delete(name)
    check(feature, feature.value)
    features.set(name, feature)
    onChange(feature.value)
  }

  return {
    /** An on/off switch. */
    boolean(name, initial, onChange) {
      register({ name, type: 'boolean' }, initial, onChange)
    },

    /** One of a fixed list of strings. */
    choice(name, options, initial, onChange) {
      register({ name, type: 'choice', options }, initial, onChange)
    },

    /** A number from min to max inclusive. */
    range(name, { min, max, step = 1 }, initial, onChange) {
      register({ name, type: 'range', min, max, step }, initial, onChange)
    },

    get(name) {
      return find(features, name).value
    },

    set(name, value) {
      const feature = find(features, name)
      check(feature, value)
      if (value === feature.value) return
      feature.value = value
      feature.onChange(value)
    },

    /** Every feature in registration order: { name, type, value } plus `options` or `min`/`max`/`step`. */
    list() {
      return [...features.values()].map(({ onChange, ...rest }) => rest)
    },

    /** Names given in the URL's `set` parameter that no feature has claimed (so far). */
    unknownOverrides() {
      return [...overrides.keys()]
    },
  }
}

function find(features, name) {
  const feature = features.get(name)
  if (!feature) throw new Error(`no feature named "${name}"`)
  return feature
}

function parseOverrides(search) {
  const overrides = new Map()
  const text = new URLSearchParams(search).get('set')
  if (!text) return overrides
  for (const pair of text.split(',')) {
    const colon = pair.indexOf(':')
    if (colon < 1) throw new Error(`set must look like "name:value,name:value", got "${pair}"`)
    overrides.set(pair.slice(0, colon), pair.slice(colon + 1))
  }
  return overrides
}

/** Turn a URL value into the feature's value type. check() then judges the result. */
function fromText(feature, text) {
  if (feature.type === 'boolean') return BOOLEAN_WORDS[text]
  if (feature.type === 'range') return text.trim() === '' ? NaN : Number(text) // Number('') is 0
  return text
}

function check(feature, value) {
  const { name, type } = feature
  const ok =
    type === 'boolean' ? typeof value === 'boolean'
    : type === 'choice' ? feature.options.includes(value)
    : Number.isFinite(value) && value >= feature.min && value <= feature.max
  if (ok) return
  const wanted =
    type === 'boolean' ? 'true or false (1 or 0 in the URL)'
    : type === 'choice' ? `one of ${feature.options.join(', ')}`
    : `a number from ${feature.min} to ${feature.max}`
  throw new Error(`feature "${name}" must be ${wanted}, got ${JSON.stringify(value)}`)
}
