// Time of day: from the server's clock to where the light comes from and
// which lighting colours apply (design.md D1, D14, D22).
//
// Why this is shared and pure
// ---------------------------
// Everyone in the plaza should see the same sky, so the time of day is not
// state that is sent around: it is a pure function of the server's clock.
// The server tells each client once, in the welcome message, at which server
// time a day started. From then on a client computes
//
//   fraction = dayFraction(clock.serverNow(), welcome.dayStart)
//
// with the server-time estimate it already keeps (client/clock.js), and gets
// the same answer as every other client without any further messages. The
// functions below have no state and read no clock themselves, so they can
// equally be driven by a slider (the profiler's time-of-day override).
//
// The day fraction
// ----------------
// A number in [0, 1) that wraps once per DAY_LENGTH_SECONDS:
//
//   0.00  dawn      the sun rises in the east (-X)
//   0.25  noon      the sun is at its highest, leaning south (-Z)
//   0.50  dusk      the sun sets in the west (+X)
//   0.75  midnight  the sun is at its lowest, under the ground
//
// A day starts at dawn, not at midnight, because the four lighting keyframes
// then fall on the four quarter points, which makes everything below a
// single multiplication. Dawn itself is the hand-over from moon to sun, where
// the light's intensity is 0, so a freshly started server does not open
// there: server/game.js dates its first day back to fraction 0.1, morning.
//
// Compass: +Y is up and north is +Z (design.md section 6). Seen from above
// with north at the top of the page, east is then on the right, which in this
// right-handed frame is -X (the same reason "right" is -X at yaw 0 in
// shared/orientation.js).
//
// One light at all times
// ----------------------
// The world shader lights every face with exactly one directional light
// (D1). By day that is the sun. With the sun alone, every face would sit on
// the same light level all night and shapes would go flat, so at night the
// one light is a moon on the opposite side of the sky (D22). The renderer
// asks directionalLight() and never needs to know which of the two it got:
// how dim and how blue moonlight is, is the colormap's night keyframe
// (bake/colormap.js).

import { DAY_LENGTH_SECONDS } from './constants.js'

// The lighting keyframes of the colormap, in the order of its time axis
// (bake/colormap.js builds one slice per name, in this order). They are
// evenly spaced over the day: keyframe i is exact at day fraction i / 4.
export const KEYFRAME_NAMES = Object.freeze(['dawn', 'noon', 'dusk', 'night'])

// How far the sun's arc leans away from straight overhead, toward the south.
// With no lean the noon sun would shine straight down and light every wall
// equally (not at all), so buildings would lose their shape exactly when the
// light is best. 35 degrees puts the noon sun 55 degrees above the horizon,
// about what a mid-latitude city gets in spring, and it lights the south
// faces of the housing along the plaza's north side, the ones facing the
// player.
const SUN_TILT = 35 * Math.PI / 180

// The sun reaches full strength once it is this far above the horizon,
// measured as the y of its unit direction (0.2 is about 12 degrees). Fading
// in over a range, instead of switching on at the horizon, avoids a visible
// pop on every face at sunrise and sunset.
const SUN_FULL_HEIGHT = 0.2

// The moon reaches full strength only at its highest point, at midnight: it
// fades in over its whole climb, not over the first few degrees as the sun
// does. The reason is the colormap. Its colours for "lit" belong to the sun
// at dusk and to the moon at night, and they blend from one to the other
// over the quarter of a day after sunset. A moon at full strength a minute
// after sunset would light the east faces in the colours of the sunset that
// just ended on the west faces, as if the sun had jumped across the sky.
// Rising slowly, the moon gains strength at the pace the colours turn cool.
const MOON_FULL_HEIGHT = Math.cos(SUN_TILT)

/** 0 at or below 0, 1 at or above 1, and no kink at either end. */
function smoothstep(t) {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/**
 * How far through the current day the server is.
 *
 * `dayStart` may be the start of ANY day, not only the current one: the
 * result wraps, so a start many days in the past gives the same answer. A
 * `serverTime` before `dayStart` (a client's clock estimate can be a few
 * milliseconds off right after connecting) wraps backwards into the previous
 * night instead of going negative.
 *
 * @param {number} serverTime  the server's clock now, in seconds
 * @param {number} dayStart    server time at which a day started, in seconds
 * @returns {number} in [0, 1); 0 is dawn, see the table in the header
 */
export function dayFraction(serverTime, dayStart) {
  const days = (serverTime - dayStart) / DAY_LENGTH_SECONDS
  const fraction = days - Math.floor(days)
  // A tiny negative `days` rounds to exactly 1 above; 1 is the same moment as 0.
  return fraction < 1 ? fraction : 0
}

/**
 * Unit vector pointing from the ground toward the sun.
 *
 * The sun moves on a circle: east at dawn, up and to the south at noon, west
 * at dusk, under the ground at night. Its y is negative for the whole night
 * half of the day (fractions between 0.5 and 1).
 *
 * @param {number} fraction  day fraction, see dayFraction()
 * @returns {{x:number, y:number, z:number}}
 */
export function sunDirection(fraction) {
  const angle = fraction * 2 * Math.PI
  const height = Math.sin(angle)
  return {
    x: -Math.cos(angle),
    y: height * Math.cos(SUN_TILT),
    z: -height * Math.sin(SUN_TILT),
  }
}

/**
 * How strongly the sun lights a face turned toward it: 0 while the sun is
 * below the horizon, rising smoothly to 1 shortly after sunrise.
 *
 * This is only the on/off of the direct light. How bright and what colour
 * the lit and shaded sides are at each time of day is the colormap's job
 * (bake/colormap.js), so there is deliberately no colour or "ambient" here.
 *
 * The renderer does not call this: it wants the one light of the moment,
 * sun or moon, from directionalLight().
 *
 * @param {number} fraction  day fraction, see dayFraction()
 * @returns {number} in [0, 1]
 */
export function sunIntensity(fraction) {
  return smoothstep(sunDirection(fraction).y / SUN_FULL_HEIGHT)
}

/**
 * The one directional light of this moment (design.md D22): the sun while it
 * is above the horizon, otherwise a moon at the opposite point of the sky.
 *
 * `x, y, z` is the unit vector from the ground toward the light; its y is
 * never negative. `intensity` is how strongly the light reaches a face
 * turned toward it, 0 to 1, so the shader's light amount for a face is
 *
 *   intensity * max(0, dot(faceNormal, direction))
 *
 * The direction jumps to the other side of the sky at sunset and at
 * sunrise. Nothing on screen jumps with it, because the intensity is exactly
 * 0 at that moment: the sun fades out as it reaches the horizon, and the
 * moon fades in from nothing afterwards. So the hand-over passes through a
 * moment without directional light, in which the lit side of a building
 * fades out before the opposite side fades in.
 *
 * @param {number} fraction  day fraction, see dayFraction()
 * @returns {{x:number, y:number, z:number, intensity:number}}
 */
export function directionalLight(fraction) {
  const sun = sunDirection(fraction)
  if (sun.y >= 0) return { ...sun, intensity: sunIntensity(fraction) }
  return { x: -sun.x, y: -sun.y, z: -sun.z, intensity: smoothstep(-sun.y / MOON_FULL_HEIGHT) }
}

/**
 * Which two colormap keyframes surround this moment, and how far it is from
 * the first to the second. The colour to use is
 *
 *   mix(colormap[from], colormap[to], blend)
 *
 * so `from` has weight 1 - blend and `to` has weight blend. Exactly at a
 * keyframe's time, blend is 0 and `from` is that keyframe. After the last
 * keyframe (night) the pair wraps around to the first (dawn).
 *
 * Like the sun functions above, this accepts any number and wraps it, so a
 * caller may write "a quarter of a day earlier" as fraction - 0.25. The
 * wrap is done by hand because JavaScript's % keeps the sign of a negative
 * number, which would give a keyframe index of -1.
 *
 * @param {number} fraction  day fraction, see dayFraction()
 * @returns {{from:number, to:number, blend:number}} indices into
 *   KEYFRAME_NAMES, and blend in [0, 1)
 */
export function colormapKeyframes(fraction) {
  const count = KEYFRAME_NAMES.length
  const position = (fraction - Math.floor(fraction)) * count
  const from = Math.floor(position) % count
  return { from, to: (from + 1) % count, blend: position - Math.floor(position) }
}
