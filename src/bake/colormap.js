// The lighting colormap: every colour the world can ever show, worked out
// once at bake time (design.md D4, mood from D11).
//
// What it is
// ----------
// A face of the world stores one byte, an index into the palette. The shader
// does not multiply that colour by a brightness. It LOOKS UP the final colour
// in this table, by three coordinates:
//
//   entry      0..255  which palette colour
//   level      0..31   how much light the face gets; 31 = facing the light, 0 = none
//   keyframe   0..K-1  time of day: dawn, noon, dusk, night (KEYFRAME_NAMES)
//
// Doom did the same with its COLORMAP lump. Because a shaded colour is looked
// up, not computed, it can be any colour: shadows here turn cool and a little
// grey by day and deep blue-violet at night, which "multiply by 0.4" cannot
// do. It also keeps the picture strictly on-palette, and gives the dither a
// clear job: choosing between two neighbouring levels.
//
// For the shader author: layout of `data`
// ---------------------------------------
// RGBA, 8 bits per channel, laid out as a 3D texture that is 256 wide
// (entry), 32 high (level) and K deep (keyframe), in the order WebGL and
// THREE.Data3DTexture(data, 256, 32, K) expect: entry varies fastest.
//
//   offset = ((keyframe * 32 + level) * 256 + entry) * 4
//
// - RGB is the final display colour, sRGB-encoded. Write it to the screen as
//   it is: no lighting on top, no colour-space conversion (texture colorSpace
//   NoColorSpace), no tone mapping.
// - Level 0 is NOT black. It is what a face turned away from the light looks
//   like, so the ambient light is already in the table. A shader takes the
//   one light of the moment from shared/daytime.js (the sun by day, a moon
//   at night; D22), computes a light amount in 0..1 from
//   intensity * max(0, dot(normal, direction)) and uses level = light * 31;
//   it adds no ambient COLOUR of its own.
// - Alpha marks two kinds of entry (PLANT_ALPHA, EMISSIVE_ALPHA); it is 0
//   for all others. 255 is emissive (neon): emissive entries hold the same
//   colour on all 32 levels, so the lookup needs no branch, and the alpha is
//   there for effects that want to know (halos, D17, test for exactly 255).
//   128 is foliage (isFoliage()), for the world shader's plant glow (D25);
//   a plant is otherwise shaded like any other entry.
// - Entries beyond the end of the palette are transparent black.
// - Time of day: shared/daytime.js gives the two keyframes and the blend
//   weight. Either fetch both with texelFetch and mix them, or sample once
//   with a LINEAR filter and REPEAT wrapping on the depth axis at
//   r = (dayFraction * K + 0.5) / K, with the other two coordinates on texel
//   centres ((entry + 0.5) / 256, (level + 0.5) / 32) so that nothing blends
//   across entries or levels. REPEAT is what blends night back into dawn.
// - Multiply mode (D4) reads level 31 only and darkens it itself.
//
// The sky and the fog
// -------------------
// `sky` holds three more colours per keyframe. They belong to the same mood
// but are not palette entries: the sky overhead, the sky at the horizon, and
// the fog that distance fades into. Nine bytes per keyframe, sRGB:
//
//   offset = keyframe * 9 + which * 3      which: 0 zenith, 1 horizon, 2 fog
//
// They blend between keyframes exactly as the table does.
//
// How the colours are made
// ------------------------
// In OKLab, a colour space built so that equal steps in its numbers look like
// equal steps to the eye: L is lightness, (a, b) is the colour's position on
// a green-red and a blue-yellow axis, and the length of (a, b) is how
// colourful it is. Two properties make the code below short:
//
//   - scaling all three numbers by s is exactly what dimming the light does
//     (it multiplies linear RGB by s cubed), so "darker" is one multiply;
//   - adding to (a, b) moves the hue without changing the lightness, so a
//     shadow can be made bluer without also making it darker or brighter.
//
// Each keyframe is a MOOD: a few numbers (see MOODS). For one palette colour
// and one level, with t = level / 31:
//
//   1. dim     scale the colour by mix(mood.shade, mood.lit, t)
//   2. drain   scale its colourfulness by mix(mood.shadeColour, 1, t)
//   3. tint    add mix(mood.shadeTint, mood.litTint, t) * L to (a, b)
//
// The tint is proportional to the lightness L, so black stays black and no
// colour is pushed further than its brightness can show. Lightness depends
// only on step 1, which rises with t, so a darker level is never brighter
// than a lighter one. Rounding to 8 bits can still break that by one step
// (red rounds up on one level, green and blue round down on the next), so
// buildColormap() checks the stored bytes and repeats the level above
// wherever it happens. The order of the levels is therefore exact.
//
// Emissive entries skip all of this: they are their palette colour scaled by
// mood.glow on every level.
//
// Skin entries (skin.*) skip steps 2 and 3: they are only dimmed, so their
// hue survives every mood. Pale skin has little colour to begin with, and
// the moods' cool shade tints turned it grey: skin.ivory came out 888f90 on
// the noon keyframe's row 8, a blue-grey, and the figures read as grey
// mannequins (design.md D26 asks for the range of human skin).
//
// Everything here is plain arithmetic on its arguments (no clock, no random
// numbers), so the same palette always bakes to the same bytes (D8).

import { KEYFRAME_NAMES } from '../shared/daytime.js'

// The alpha of an entry in the table (see the header). A shader tells them
// apart with thresholds half way between: above 0.75 emissive, between 0.25
// and 0.75 a plant, so the bytes could move a little without breaking it.
export const EMISSIVE_ALPHA = 255
export const PLANT_ALPHA = 128

// Foliage, by the family of its palette name (the part before the dot):
// leaves (all of them, the dead and autumn ones too: they are still a
// plant's leaf), moss, lichen, algae, vines, ferns and grass. Bark, roots,
// wood and flowers are not foliage. The fig and the other trees are built
// from these names (docs/authoring.md), so they glow without a name of
// their own.
const FOLIAGE = new Set(['leaf', 'moss', 'lichen', 'algae', 'vine', 'fern', 'grass'])

/** Whether a palette name is foliage, which the plant glow lights (design.md D25). */
export const isFoliage = (name) => FOLIAGE.has(name.split('.')[0])

export const COLORMAP_ENTRIES = 256
// 32 levels: with the dither choosing between neighbours, steps this fine no
// longer show as bands, and 256 x 32 x 4 keyframes x 4 bytes is only 128 KiB.
export const COLORMAP_LIGHT_LEVELS = 32

// One mood per keyframe. The brief (D11): an overgrown neon district, dim
// even at noon; the day is a shift in TONE and neon strength, not a swing
// from bright to dark. So `lit` never reaches 1, and night keeps its shade
// readable. `shade` is well below `lit` at every hour: the world shader
// shows only a few of the 32 levels and dithers between them, and the grain
// of that dither is only visible if neighbouring steps differ.
//
//   lit          brightness of a face square-on to the light (1 = the palette colour itself)
//   shade        brightness of a face that gets no light (the ambient light)
//   shadeColour  how much of its colourfulness a shaded face keeps
//   litTint      (a, b) cast of the direct light, per unit of lightness
//   shadeTint    (a, b) cast of the shade, per unit of lightness
//   glow         brightness of emissive entries
//   skyZenith, skyHorizon, fog   the three colours of `sky`, as 0xRRGGBB
//
// Reading (a, b): +a is red/magenta, -a is green/teal; +b is yellow, -b is
// blue. A tint of length 0.02 is a hint, 0.06 is unmistakable.
const MOODS = {
  // Low pink-orange sun through haze; shade still holds the night's blue.
  dawn: {
    lit: 0.88, shade: 0.56, shadeColour: 0.7, litTint: [0.02, 0.04], shadeTint: [-0.012, -0.05], glow: 0.9,
    skyZenith: 0x46527a, skyHorizon: 0xc79a86, fog: 0x9a8a8e,
  },
  // Overcast, smog-filtered light with a green-yellow cast from the plants;
  // cool, slightly grey shade. The sky is a lid of haze, not blue.
  noon: {
    lit: 0.9, shade: 0.6, shadeColour: 0.8, litTint: [-0.012, 0.022], shadeTint: [-0.018, -0.035], glow: 0.82,
    skyZenith: 0x6d8a8c, skyHorizon: 0xa9b5a2, fog: 0x93a296,
  },
  // Magenta-amber sun; the shade goes purple as the neon takes over.
  dusk: {
    lit: 0.86, shade: 0.52, shadeColour: 0.7, litTint: [0.05, 0.01], shadeTint: [0.025, -0.065], glow: 0.95,
    skyZenith: 0x3a2f5e, skyHorizon: 0xc0677a, fog: 0x7f5a76,
  },
  // The light is the moon (D22): "lit" is dim and cold, blue with a little
  // cyan, well below any daylight. Shade is deep blue-violet, and stays
  // readable instead of going to black. The horizon glows faintly violet:
  // the district's own light on the haze.
  night: {
    lit: 0.68, shade: 0.45, shadeColour: 0.5, litTint: [-0.03, -0.055], shadeTint: [0.045, -0.11], glow: 1,
    skyZenith: 0x0d1226, skyHorizon: 0x2c2650, fog: 0x1e1c38,
  },
}

// --- sRGB <-> OKLab (Björn Ottosson, https://bottosson.github.io/posts/oklab/) ---
// sRGB bytes are gamma-encoded; the matrices work on linear light, so the
// transfer function is undone first and reapplied at the end.

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const fromLinear = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

function rgbToOklab([red, green, blue]) {
  const r = toLinear(red / 255), g = toLinear(green / 255), b = toLinear(blue / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** OKLab to sRGB bytes. Colours no screen can show are clipped per channel. */
function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.round(255 * fromLinear(Math.min(1, Math.max(0, c)))))
}

const mix = (from, to, t) => from + (to - from) * t

/** Relative luminance (Rec. 709) of sRGB bytes: how much light the colour puts out. */
const luminance = ([r, g, b]) => 0.2126 * toLinear(r / 255) + 0.7152 * toLinear(g / 255) + 0.0722 * toLinear(b / 255)

/** One palette colour (already in OKLab) at light amount t in 0..1 under a mood, as sRGB bytes; `dimOnly` skips the drain and the tint (skin). */
function shadeColour([L, a, b], mood, t, dimOnly) {
  const dim = mix(mood.shade, mood.lit, t)
  if (dimOnly) return oklabToRgb(L * dim, a * dim, b * dim)
  const keep = dim * mix(mood.shadeColour, 1, t)
  const lightness = L * dim
  return oklabToRgb(
    lightness,
    a * keep + lightness * mix(mood.shadeTint[0], mood.litTint[0], t),
    b * keep + lightness * mix(mood.shadeTint[1], mood.litTint[1], t),
  )
}

/**
 * Build the colormap for a palette.
 *
 * @param {{name:string, rgb:[number,number,number], emissive?:boolean}[]} palette
 *   Up to 256 entries; an entry's position in the array is its index. `rgb`
 *   is sRGB, 0..255 per channel: the colour as it should look in full light
 *   (for emissive entries: at night, when neon is strongest).
 * @returns {{data:Uint8Array, entries:number, lightLevels:number, keyframes:number, sky:Uint8Array}}
 *   `data` and `sky` are laid out as described in the header of this file.
 */
export function buildColormap(palette) {
  if (palette.length > COLORMAP_ENTRIES) {
    throw new Error(`palette has ${palette.length} entries; a face stores one byte, so ${COLORMAP_ENTRIES} is the limit`)
  }
  const keyframes = KEYFRAME_NAMES.length
  const data = new Uint8Array(COLORMAP_ENTRIES * COLORMAP_LIGHT_LEVELS * keyframes * 4)

  palette.forEach(({ name, rgb, emissive }, entry) => {
    if (rgb?.length !== 3 || !rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)) {
      throw new Error(`palette entry ${entry} (${name}): rgb must be three integers from 0 to 255`)
    }
    const colour = rgbToOklab(rgb)
    KEYFRAME_NAMES.forEach((keyframeName, keyframe) => {
      const mood = MOODS[keyframeName]
      // From the brightest level down, so each level can be held to the one
      // above it: where rounding made it brighter, it repeats that level.
      let above = null
      for (let level = COLORMAP_LIGHT_LEVELS - 1; level >= 0; level--) {
        let out = emissive
          ? oklabToRgb(colour[0] * mood.glow, colour[1] * mood.glow, colour[2] * mood.glow)
          : shadeColour(colour, mood, level / (COLORMAP_LIGHT_LEVELS - 1), name.startsWith('skin.'))
        if (above && luminance(out) > luminance(above)) out = above
        above = out
        data.set([...out, emissive ? EMISSIVE_ALPHA : isFoliage(name) ? PLANT_ALPHA : 0], ((keyframe * COLORMAP_LIGHT_LEVELS + level) * COLORMAP_ENTRIES + entry) * 4)
      }
    })
  })

  const sky = Uint8Array.from(KEYFRAME_NAMES.flatMap((keyframeName) => {
    const { skyZenith, skyHorizon, fog } = MOODS[keyframeName]
    return [skyZenith, skyHorizon, fog].flatMap((colour) => [(colour >> 16) & 0xff, (colour >> 8) & 0xff, colour & 0xff])
  }))

  return { data, entries: COLORMAP_ENTRIES, lightLevels: COLORMAP_LIGHT_LEVELS, keyframes, sky }
}

/**
 * The colormap as a picture, for looking at: palette entries across, light
 * levels down (darkest at the top of each band, fully lit at the bottom), one
 * band per keyframe stacked in KEYFRAME_NAMES order.
 *
 * That is the colormap's own memory order, so the picture is `data` made
 * opaque: the alpha channel, which marks emissive entries and plants in the
 * texture, would otherwise hide every ordinary colour.
 *
 * @param {{data:Uint8Array, entries:number, lightLevels:number, keyframes:number}} colormap
 * @returns {{width:number, height:number, data:Uint8Array}} RGBA, row 0 at the top
 */
export function renderColormapImage({ data, entries, lightLevels, keyframes }) {
  const image = Uint8Array.from(data)
  for (let i = 3; i < image.length; i += 4) image[i] = 255
  return { width: entries, height: lightLevels * keyframes, data: image }
}
