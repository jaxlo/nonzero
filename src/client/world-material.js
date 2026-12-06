// The world shader and the sky shader (design.md section 2, D1, D2, D4, D16,
// D25).
// GLSL and the two materials only; loading, features and the clock that
// feeds the uniforms are in client/world.js. The lighting half of the world
// shader is exported as two GLSL pieces (FACE_LIGHT_GLSL, SURFACE_PIXEL_GLSL)
// with the uniforms they read (createLightUniforms()), because the avatars
// (client/avatars.js) are lit by the same code on the same uniforms.
//
// The rule both follow (section 2): on an integrated GPU the cost of a frame
// is pixels times work per pixel, and vertices are nearly free. So
// everything that is the same across a face is computed per VERTEX and
// handed to the pixels as a `flat` varying (not interpolated: every vertex
// of a face carries the same values, see client/world-geometry.js), and a
// pixel does a few small things and reads no texture at all:
//
//   vertex stage (per face)                 fragment stage (per pixel)
//   -----------------------                 --------------------------
//   light = one directional light           one integer hash of the world
//           + a little sky fill               position (surface noise)
//   the face's colour at the two light      the grime terms, if on (below)
//   bands around that light, each           one dither threshold, which picks
//     blended between two times of day        one of the two colours
//     (four colormap fetches, one more     fog by depth
//     for the plant glow and one for
//     whether grime may touch the face)
//   the fog colour behind it
//
// The colormap lookup
// -------------------
// The colormap (bake/colormap.js) is a 3D texture: palette entry x light
// level x time-of-day keyframe. It must not be filtered across entries or
// levels, but must blend along time, and WebGL cannot filter one axis of a
// texture and not the others. So every read is a texelFetch (an exact texel,
// no filtering) and the blend between the two keyframes is a mix() here.
//
// Light bands and the dither
// --------------------------
// The table has 32 light levels, close enough together that a dither between
// NEIGHBOURS cannot be seen. That is right for smooth shading and wrong for
// this look, where the grain is meant to be visible (D2). So the shader uses
// only LIGHT_BANDS + 1 of the rows, evenly spread from the darkest to the
// brightest; a face whose light falls between two of them is drawn in both
// colours, mixed per pixel by the dither. `vFrac` is how far the light is
// from the lower band to the upper, and a pixel shows the upper colour when
// vFrac is above its threshold, which comes from the GRAIN define:
//
//   GRAIN 1  a 4 x 4 Bayer matrix indexed by the pixel coordinate: a static
//            ordered dither, the one grain of the look (D2, D24)
//   GRAIN 0  0.5 everywhere: the nearer band, hard steps (the `grain`
//            switch off, which removes the matrix and its lookup)
//
// An animated white noise and a Bayer matrix shifted a few times a second
// were tried beside it and dropped on 2026-12-06 (D24).
//
// Surface noise (the hash of the world position, in cells of NOISE_CELL)
// shifts vFrac before the comparison. It is anchored to the world, not the
// screen, so it reads as the material's texture and stays put when the
// camera moves. It fades out with distance, before its cells get smaller
// than a pixel.
//
// Colormap or multiply (D4)
// -------------------------
// LIGHTING 0 looks the two band colours up in the table, so shade can change
// hue. LIGHTING 1 reads only the brightest row and darkens it by a factor,
// the ordinary way; shade is then only darker. Everything else is identical,
// so switching between them compares exactly that one thing.
//
// Night, plants and grime (D25)
// ------------------------------
// - Night darkness (the uniform nightDim, which client/world.js sets to the
//   slider times how much of the moment is night) lowers the light row a
//   face is looked up on and then fades its colour (NIGHT_ROWS, NIGHT_FADE).
//   It is in FACE_LIGHT_GLSL, so the figures darken with the walls; the sky
//   and fog colours fade by NIGHT_FADE on the CPU (client/world.js).
// - Plant glow (PLANT_GLOW, uniform plantGlow) mixes a foliage face's two
//   band colours toward its full-bright colour. The colormap marks foliage
//   with an alpha of 128 (bake/colormap.js); emissive entries are 255.
// - Grime: a pixel is "grimy" (it takes the lower band, darkened by
//   GRIME_SHADE) when any of three terms picks it, each compared with the
//   pixel's speckle hash so that it thins out into dots at its edge:
//     EDGE_GRIME    its distance to the nearest crease of the mesh, which
//                   the vertices carry (world-geometry.js) and the
//                   rasteriser interpolates, is under edgeGrimeWidth
//     HEIGHT_GRIME  it is low in the world (HEIGHT_GRIME_*)
//     NOISE_LAYERS  two coarser cells of noise are dark here; they also
//                   push the ordinary speckle down (LAYER_*)
//   Emissive faces get none. All grime fades out with the surface noise,
//   where the speckle gets finer than a pixel; the edge band then settles
//   into a clean line of half its width.
//
// GRAIN, LIGHTING, NOISE (the surface noise and the facet variation, 0 or 1),
// FOG, EDGE_GRIME, HEIGHT_GRIME, NOISE_LAYERS and PLANT_GLOW (each 0 or 1)
// are compile-time #defines, not uniforms: Three.js
// compiles one program per combination in use and keeps it, and no pixel
// ever executes a branch for a mode that is off. That is also what makes
// switching one off a measurement: a uniform set to 0 still costs its hash
// or its exp() on every pixel.
//
// Colours are written to the screen exactly as the table holds them (sRGB
// bytes). There is no colour-space conversion and no tone mapping: a
// ShaderMaterial gets neither unless it asks for them.
//
// What these shaders assume
// -------------------------
// - A world mesh may be moved (mesh.position) but not rotated or scaled: the
//   normal is used as it is stored.
// - The sky is one triangle that covers the screen, drawn at the far plane
//   after everything else, so the depth test discards it wherever something
//   was drawn and it costs only the pixels of sky that are really visible.
//   Above the horizon it runs from the fog colour through the horizon colour
//   to the zenith, below it from the fog colour into a darker depth (HAZE,
//   DEPTH_AT, GROUND_DEPTH).
// - A surface fades into the colour of the sky BEHIND it, not into one fog
//   colour: per vertex, the fog colour darkened by the same depth the sky
//   below the horizon shows in that direction (fogBehind()). From eye level
//   that is the fog colour itself; looking down from a height, far geometry
//   sinks into the dark depth around it instead of glowing pale against it.

import * as THREE from 'three'
import { KEYFRAME_NAMES } from '../shared/daytime.js'

// The colormap keyframe whose brightest row is a plant's full-bright colour.
const NOON = KEYFRAME_NAMES.indexOf('noon')

// How many steps of light a surface can show (see "Light bands" above).
// Fewer is more graphic and makes the dither coarser; more approaches smooth
// shading and hides the grain.
const LIGHT_BANDS = 4

// How much of a face's light comes from the sky and not from the sun or
// moon: a face gets this share of full light when it points straight up,
// half of it when vertical, none when it points down. Without it every face
// turned away from the light sits on the same band and the dark side of a
// building is a flat silhouette, and so is everything at the moment of the
// hand-over between sun and moon, when there is no directional light at all.
const SKY_FILL = 0.3

// How much more of the light comes from the sky while the directional light
// is weak: the fill is SKY_FILL + HANDOVER_FILL * (1 - intensity). At dawn
// and dusk the sun or moon is at the horizon with an intensity near 0 (D22),
// and with the plain 30% fill the ground sat on the second band of the
// table, darker than at midnight under a full moon. The sky is never
// brighter than at those hours, so it is the sky that lights the hand-over:
// at intensity 0 the ground gets 70% of full light from it, a little more
// than the moon gives it at midnight, and walls half of that. In full sun
// or moon nothing changes.
const HANDOVER_FILL = 0.4

/**
 * The share of a face's light that comes from the sky (the uniform
 * `skyFill` of the world shader), for a directional light of this intensity.
 * @param {number} intensity  0..1, from shared/daytime.js directionalLight()
 * @returns {number}
 */
export function skyFill(intensity) {
  return SKY_FILL + HANDOVER_FILL * (1 - intensity)
}

// Edge of a cell of surface noise, in metres: about a coarse grain of
// concrete or the gap between paving joints. At 8 cm, the size of a brick's
// short side, a floor near the camera read as two-tone camouflage: a pattern,
// not a material. Smaller turns to shimmer, so the noise fades out sooner
// (NOISE_FADE_*).
export const NOISE_CELL = 0.04

// The noise is sampled this far BEHIND the surface, in cells. Sampled on the
// surface itself, a wall that lies exactly between two cells (and walls are
// built on round numbers, as cells are) would have its cell decided by the
// last bit of the rasteriser's arithmetic, pixel by pixel: the noise tears
// into streaks and crawls. Half a cell would be the obvious inset and is the
// wrong one: it only moves the problem from walls at multiples of 8 cm to
// walls at 4 cm plus a multiple of 8 cm, which is every odd number of
// metres. At 0.5 a platform 3 m high was torn on a software rasteriser
// (Intel's GPUs happen to interpolate a constant exactly, so it looked fine
// there). With 0.47 a wall at any multiple of 5 mm is at least 0.03 of a
// cell away from a boundary. That holds for a cell of 8 cm; check again if
// NOISE_CELL changes (test/world-material.test.js does; at 4 cm it holds
// with the same margin).
export const NOISE_INSET = 0.47

// The noise fades out between these two distances from the camera, in
// metres. Further away a cell is smaller than a pixel (at 19 m a pixel of a
// 720-line picture is 4 cm wide), where the noise no longer reads as texture
// and only crawls when the camera moves.
const NOISE_FADE_START = 10
const NOISE_FADE_END = 22

// Near the camera a cell covers many pixels, and a strong noise flips whole
// cells between the two light bands: blotches. So the noise is gentler there:
// at NOISE_NEAR_GAIN of its strength up to NOISE_NEAR_GAIN * NOISE_FULL_AT
// metres, rising linearly to full strength at NOISE_FULL_AT. Up close it then
// only nudges the pixels the dither already put near a band's edge, which
// reads as the grain of a material.
const NOISE_NEAR_GAIN = 0.5
const NOISE_FULL_AT = 8

// The facet-to-facet variation (the random byte of a face): at a noise
// strength of 1 a facet's light, which runs from 0 to 1, moves by up to plus
// or minus half of this. It scales with the noise strength, so "noise off"
// switches off both.
const FACET_VARIATION = 0.2

// Multiply mode's darkest factor, for a face that gets no light. The colormap
// has its own shade colours; this stands in for them (it is roughly the
// noon shade's brightness relative to lit).
const MULTIPLY_SHADE = 0.62

// Night darkness (D25, the `nightDarkness` slider). At full darkness and full
// night a face's light is scaled by 1 - NIGHT_ROWS, so it is looked up on
// lower rows of the night keyframe (whose blue shade is kept), and then its
// colour by 1 - NIGHT_FADE. Rows alone cannot go far: the darkest row is the
// night's ambient (0.45 of the palette's lightness, colormap.js MOODS),
// against 0.62 to 0.68 for the ground at midnight today (the two bands it
// dithers between), so the fade does the rest.
// Emissive entries are left alone: neon is what a dark night is for.
// client/world.js fades the sky and the fog colour by NIGHT_FADE too, or a
// dark night's near ground went almost black while the distance faded into
// an unchanged purple haze, brighter than the foreground.
const NIGHT_ROWS = 0.6
export const NIGHT_FADE = 0.5

// Grime (D25): a pixel that the grime terms below pick takes the darker of
// its two band colours, times GRIME_SHADE. One factor for all three terms,
// so they read as one material: dirt.
const GRIME_SHADE = 0.6

// Height grime: dirt that builds up toward the ground. The share of pixels
// it darkens grows (as a square, so it gathers at the bottom) from 0 at
// HEIGHT_GRIME_TOP (world y, metres) to HEIGHT_GRIME_MOST at
// HEIGHT_GRIME_TOP - HEIGHT_GRIME_SPAN. The Sump's court floor is at y = -1
// and its streets at 0, so the foot of every wall in the court is dirty and
// anything a storey up is clean. World height is all a pixel knows, so a
// floor is as low as the foot of its walls; a face that points up gets
// HEIGHT_GRIME_FLOOR of the grime, or the whole court floor is one even
// speckle (tried: it read as gravel, not dirt).
const HEIGHT_GRIME_TOP = 0.5
const HEIGHT_GRIME_SPAN = 1.5
const HEIGHT_GRIME_MOST = 0.4
const HEIGHT_GRIME_FLOOR = 0.25

// Layered world noise: two coarser cells, in metres, on top of the 4 cm
// speckle. Where they are dark the speckle is shifted down by up to
// LAYER_SHIFT light bands and up to LAYER_GRIME of its pixels become grime,
// so dirt pools in blotches. Each layer is sampled LAYER_JITTER metres off
// along the diagonal by the speckle's own hash, so the edges of the big
// cells are dithered into each other instead of drawn as a grid of squares.
const LAYER_FINE = 0.25
const LAYER_COARSE = 1.5
const LAYER_SHIFT = 0.5
const LAYER_GRIME = 0.45
const LAYER_JITTER = 0.3

// Fog: how much of the fog colour a surface takes at distance d is
// 1 - exp(-(d * FOG_DENSITY)^2). At 0.012 that is 6% at 20 m, 21% at 40 m,
// 51% at 70 m: the far side of a plaza is clearly further away, and nothing
// in it is lost.
export const FOG_DENSITY = 0.012

// The sky's gradient is drawn in this many steps from horizon to zenith,
// dithered into each other like the light bands of the world.
const SKY_BANDS = 8

// The sky below the horizon and the band just above it. The plaza is a
// district standing in haze (design.md section 6: "south: void, fog"), and
// without these the view past an edge showed the horizon colour all the way
// down, so the level floated in a flat sky.
//
// - HAZE: from the horizon up to this height (the y of the unit view ray;
//   0.08 is about 5 degrees) the sky turns from the fog colour into the
//   horizon colour. At the horizon it IS the fog colour, the colour distant
//   geometry fades into, so the far edge of the world meets the sky without
//   a seam whatever the keyframe's horizon colour is.
// - Below the horizon the fog colour darkens toward GROUND_DEPTH of itself
//   (a factor, so it keeps the hour's tone) by DEPTH_AT (0.5 is 30 degrees
//   down): a ground fog over a dark depth, not a mirrored sky.
const HAZE = 0.08
const DEPTH_AT = 0.5
const GROUND_DEPTH = 0.4

// A JavaScript number as a GLSL float literal. GLSL ES has no implicit
// conversion from int, so a constant edited to "1" must still arrive as "1.0".
const glsl = (number) => number.toFixed(4)

// Shared by the world, the sky and the halos (client/halos.js): the dither
// threshold of this pixel, and the integer hash the surface noise uses.
export const GRAIN_GLSL = /* glsl */ `
// A hash of three integers to a float in [0, 1): multiply-and-xor rounds
// (after the "lowbias32" family of integer hashes). No trigonometry, no
// texture.
float hash(uvec3 p) {
  uint h = p.x * 0x9e3779b1u ^ p.y * 0x85ebca77u ^ p.z * 0xc2b2ae3du;
  h = (h ^ (h >> 15)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12)) * 0x297a2d39u;
  h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}

#if GRAIN == 1
// The 4 x 4 Bayer matrix: the numbers 0..15 arranged so that any threshold
// lights an evenly spread set of pixels.
const float BAYER[16] = float[16](
   0.0,  8.0,  2.0, 10.0,
  12.0,  4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,
  15.0,  7.0, 13.0,  5.0);
#endif

float grainThreshold() {
#if GRAIN == 1
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  return (BAYER[p.y * 4 + p.x] + 0.5) / 16.0;
#else
  return 0.5;
#endif
}
`

// The lighting of a face, shared by the world and the avatars
// (client/avatars.js): everything above the line in the table at the top of
// this file. A vertex shader that includes it calls
//
//   lightFace(entry, normal, variation)
//
// with the face's palette index, its world-space normal and a nudge to its
// light (the world's facet variation; 0 for a figure), and the three flat
// varyings carry the result to the pixels. It also calls
//
//   fogBehind(worldPosition)
//
// for the colour the pixel fades into (see the sky's notes at the top).
export const FACE_LIGHT_GLSL = /* glsl */ `
// PLANT_GLOW is a define of the world's material; a material lit by this
// code that has no plants (the avatars) does not set it.
#ifndef PLANT_GLOW
#define PLANT_GLOW 0
#endif

uniform highp sampler3D colormap;
uniform vec3 lightDirection;  // unit vector toward the sun or the moon, world space
uniform float lightIntensity; // 0..1
uniform float skyFill;        // the share of light from the sky, skyFill() in world-material.js
uniform ivec2 keyframes;      // the two colormap keyframes around now
uniform float keyframeBlend;  // 0 = the first, 1 = the second
uniform vec3 fogColor;
uniform float nightDim;       // the nightDarkness slider times how much of now is night (client/world.js)
uniform float plantGlow;      // 0..1, how far foliage glows toward its full-bright colour

flat varying vec3 vLow;   // the face's colour on the light band below its light
flat varying vec3 vHigh;  // and on the band above
flat varying float vFrac; // where between the two the light is, 0..1
varying vec3 vFogColour;  // what this point fades into: the sky behind it

// The sky's colour below the horizon (SKY_FRAGMENT) in the direction of this
// world position, without its dither. Above the horizon the sky behind
// distant geometry is the haze band, which starts at the fog colour.
void fogBehind(vec3 world) {
  float down = clamp(-normalize(world - cameraPosition).y * ${glsl(1 / DEPTH_AT)}, 0.0, 1.0);
  vFogColour = fogColor * mix(1.0, ${glsl(GROUND_DEPTH)}, down);
}

vec4 colourAt(int entry, int row) {
  return mix(
    texelFetch(colormap, ivec3(entry, row, keyframes.x), 0),
    texelFetch(colormap, ivec3(entry, row, keyframes.y), 0),
    keyframeBlend);
}

void lightFace(int entry, vec3 normal, float variation) {
  const float BANDS = ${glsl(LIGHT_BANDS)};
  float light = lightIntensity * max(dot(normal, lightDirection), 0.0);
  light = mix(light, 0.5 + 0.5 * normal.y, skyFill) + variation;
  light = clamp(light, 0.0, 1.0) * (1.0 - ${glsl(NIGHT_ROWS)} * nightDim);

  float band = light * BANDS;
  float low = min(floor(band), BANDS - 1.0);
  vFrac = band - low;

  int top = textureSize(colormap, 0).y - 1; // the brightest row
  // The colormap's alpha: 1 for emissive entries, 0.5 for plants, 0 for
  // the rest (bake/colormap.js); compared half way between.
#if LIGHTING == 1
  vec4 full = colourAt(entry, top);
  float emissive = step(0.75, full.a);
  // Emissive entries are not darkened.
  vLow = full.rgb * mix(mix(${glsl(MULTIPLY_SHADE)}, 1.0, low / BANDS), 1.0, emissive);
  vHigh = full.rgb * mix(mix(${glsl(MULTIPLY_SHADE)}, 1.0, (low + 1.0) / BANDS), 1.0, emissive);
#else
  vec4 lower = colourAt(entry, int(low / BANDS * float(top) + 0.5));
  float emissive = step(0.75, lower.a);
  vLow = lower.rgb;
  vHigh = colourAt(entry, int((low + 1.0) / BANDS * float(top) + 0.5)).rgb;
#endif
  float fade = mix(1.0 - ${glsl(NIGHT_FADE)} * nightDim, 1.0, emissive);
  vLow *= fade;
  vHigh *= fade;

#if PLANT_GLOW == 1
  // Foliage glows toward its full-bright colour: the brightest row of the
  // noon keyframe, the plant in full daylight. It shows mostly at night,
  // when that is far from the face's own colour.
  vec4 bright = texelFetch(colormap, ivec3(entry, top, ${NOON}), 0);
  float glow = plantGlow * step(0.25, bright.a) * step(bright.a, 0.75);
  vLow = mix(vLow, bright.rgb, glow);
  vHigh = mix(vHigh, bright.rgb, glow);
#endif
}
`

// The pixel's half of the same, shared like FACE_LIGHT_GLSL: one of the two
// band colours by the dither (shifted by the noise), darkened by `shade`
// (the world's grime; 1.0 for none), then the fog.
export const SURFACE_PIXEL_GLSL = /* glsl */ `
flat varying vec3 vLow;
flat varying vec3 vHigh;
flat varying float vFrac;
varying vec3 vFogColour;
${GRAIN_GLSL}
vec3 surfaceColour(float noise, float shade, float depth) {
  vec3 colour = (vFrac + noise > grainThreshold() ? vHigh : vLow) * shade;
#if FOG == 1
  float d = depth * ${glsl(FOG_DENSITY)};
  colour = mix(vFogColour, colour, exp(-d * d));
#endif
  return colour;
}
`

// Any of the grime terms needs the per-pixel hash and the vertex's flag.
const GRIME = 'EDGE_GRIME == 1 || HEIGHT_GRIME == 1 || NOISE_LAYERS == 1'

const WORLD_VERTEX = /* glsl */ `
uniform float noiseStrength;

attribute vec2 face; // x: palette index 0..255, y: the facet's random byte 0..255

varying vec3 vNoisePos; // world position in units of noise cells
#if EDGE_GRIME == 1
attribute vec3 edge;    // metres to each crease of the triangle (world-geometry.js)
varying vec3 vEdge;
#endif
#if ${GRIME}
flat varying float vGrimy; // 0 on emissive faces: neon is not dirty
#endif
#if HEIGHT_GRIME == 1
flat varying float vHeightGrime; // how much height grime this face takes
#endif
${FACE_LIGHT_GLSL}
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;

  // A little behind the surface, so that the wall decides which cell a
  // pixel falls in, not rounding (see NOISE_INSET).
  vNoisePos = world.xyz / ${glsl(NOISE_CELL)} - normal * ${glsl(NOISE_INSET)};

#if NOISE == 1
  float variation = (face.y / 255.0 - 0.5) * ${glsl(FACET_VARIATION)} * noiseStrength;
#else
  float variation = 0.0;
#endif
  int entry = int(face.x + 0.5);
  lightFace(entry, normal, variation);
  fogBehind(world.xyz);
#if EDGE_GRIME == 1
  vEdge = edge;
#endif
#if ${GRIME}
  vGrimy = step(texelFetch(colormap, ivec3(entry, 0, 0), 0).a, 0.75);
#endif
#if HEIGHT_GRIME == 1
  vHeightGrime = ${glsl(HEIGHT_GRIME_MOST)} * mix(1.0, ${glsl(HEIGHT_GRIME_FLOOR)}, max(normal.y, 0.0));
#endif
}
`

const WORLD_FRAGMENT = /* glsl */ `
uniform float noiseStrength;
uniform float edgeGrimeWidth;
uniform float worldNoiseLayers;

varying vec3 vNoisePos;
#if EDGE_GRIME == 1
varying vec3 vEdge;
#endif
#if ${GRIME}
flat varying float vGrimy;
#endif
#if HEIGHT_GRIME == 1
flat varying float vHeightGrime;
#endif
${SURFACE_PIXEL_GLSL}
void main() {
  // The distance in front of the camera, in metres, for free.
  float depth = 1.0 / gl_FragCoord.w;

#if NOISE == 1 || ${GRIME}
  // The speckle: one hash of the 4 cm cell, shared by the noise and the grime.
  float speckle = hash(uvec3(ivec3(floor(vNoisePos))));
  // 1 up close, 0 from NOISE_FADE_END on, where a cell is smaller than a pixel.
  float fade = clamp((${glsl(NOISE_FADE_END)} - depth) / ${glsl(NOISE_FADE_END - NOISE_FADE_START)}, 0.0, 1.0);
#endif
#if NOISE == 1
  float noise = (speckle - 0.5) * noiseStrength
    * clamp(depth * ${glsl(1 / NOISE_FULL_AT)}, ${glsl(NOISE_NEAR_GAIN)}, 1.0) * fade;
#else
  float noise = 0.0;
#endif

  float grime = 0.0;
#if NOISE_LAYERS == 1
  // How dark the two coarse layers are here, 0..1, the bigger one counting more.
  vec3 metres = vNoisePos * ${glsl(NOISE_CELL)} + (speckle - 0.5) * ${glsl(LAYER_JITTER)};
  float dark = 1.0
    - 0.4 * hash(uvec3(ivec3(floor(metres * ${glsl(1 / LAYER_FINE)})) + ivec3(7919, 6151, 3571)))
    - 0.6 * hash(uvec3(ivec3(floor(metres * ${glsl(1 / LAYER_COARSE)})) + ivec3(2909, 4271, 8467)));
  dark *= dark * worldNoiseLayers;
  noise -= dark * ${glsl(LAYER_SHIFT)} * fade;
  grime = max(grime, step(speckle, dark * ${glsl(LAYER_GRIME)} * fade));
#endif
#if HEIGHT_GRIME == 1
  float low = clamp((${glsl(HEIGHT_GRIME_TOP)} - vNoisePos.y * ${glsl(NOISE_CELL)}) / ${glsl(HEIGHT_GRIME_SPAN)}, 0.0, 1.0);
  grime = max(grime, step(speckle, low * low * vHeightGrime * fade));
#endif
#if EDGE_GRIME == 1
  // The distance to the nearest crease against a noisy threshold: always
  // grime on the crease, never beyond the width, a ragged band between.
  // Far away, where the speckle is finer than a pixel, the band settles to
  // a clean line of half the width.
  float crease = min(min(vEdge.x, vEdge.y), vEdge.z);
  grime = max(grime, step(crease, edgeGrimeWidth * mix(0.5, speckle, fade)));
#endif
#if ${GRIME}
  grime *= vGrimy;
#endif
  // A grimy pixel takes the lower band (noise far below any threshold),
  // darkened.
  gl_FragColor = vec4(surfaceColour(noise - 2.0 * grime, 1.0 - ${glsl(1 - GRIME_SHADE)} * grime, depth), 1.0);
}
`

const SKY_VERTEX = /* glsl */ `
uniform mat4 inverseProjection;
uniform mat4 cameraWorld;
varying vec3 vRay; // from the camera through this pixel, world space, not normalised

void main() {
  // The triangle's corners are already in clip space; z = w puts it exactly
  // on the far plane.
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 view = inverseProjection * gl_Position;
  vRay = mat3(cameraWorld) * (view.xyz / view.w);
}
`

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 skyZenith;
uniform vec3 skyHorizon;
uniform vec3 fogColor;
varying vec3 vRay;
${GRAIN_GLSL}
// x in 0..1 in so many bands, each pixel taking the band above or below by
// the dither, like the light bands of the world.
float dithered(float x, float bands, float threshold) {
  float band = x * bands;
  float low = floor(band);
  return min(low + step(threshold, band - low), bands) / bands;
}

void main() {
  float y = normalize(vRay).y;
  float threshold = grainThreshold();

  // Above the haze: horizon to zenith; the curve puts most of the change
  // low in the sky.
  float up = clamp((y - ${glsl(HAZE)}) / ${glsl(1 - HAZE)}, 0.0, 1.0);
  vec3 sky = mix(skyHorizon, skyZenith, dithered(1.0 - (1.0 - up) * (1.0 - up), ${glsl(SKY_BANDS)}, threshold));
  // The haze band: the fog colour at the horizon into the sky above it.
  vec3 above = mix(fogColor, sky, dithered(clamp(y * ${glsl(1 / HAZE)}, 0.0, 1.0), 3.0, threshold));
  // Below the horizon: the fog over a darker depth.
  vec3 below = fogColor * mix(1.0, ${glsl(GROUND_DEPTH)}, dithered(clamp(-y * ${glsl(1 / DEPTH_AT)}, 0.0, 1.0), 4.0, threshold));
  gl_FragColor = vec4(mix(below, above, step(0.0, y)), 1.0);
}
`

/**
 * The uniforms of the light of the moment, as one object of Three.js uniform
 * objects: everything FACE_LIGHT_GLSL and SURFACE_PIXEL_GLSL read. A
 * material built with these very objects (not copies) follows every value
 * the world writes, so the world, the sky and the avatars are under one
 * light with one assignment per frame.
 *
 * Colours are THREE.Vector3 holding sRGB 0..1, not THREE.Color, which would
 * convert them. Before the world has loaded it is noon under a light from
 * straight above, and `colormap` is null (anything lit by it is black).
 */
export function createLightUniforms() {
  return {
    colormap: { value: null },
    lightDirection: { value: new THREE.Vector3(0, 1, 0) },
    lightIntensity: { value: 1 },
    skyFill: { value: SKY_FILL },
    keyframes: { value: new THREE.Vector2(1, 2) },
    keyframeBlend: { value: 0 },
    fogColor: { value: new THREE.Vector3() },
    nightDim: { value: 0 },
    plantGlow: { value: 0 },
  }
}

/**
 * The two materials, both on the uniforms of `light`, so that the sky at the
 * horizon is exactly the colour the world fades into.
 *
 * Uniforms a caller sets: those of createLightUniforms(), noiseStrength,
 * edgeGrimeWidth and worldNoiseLayers on `world`, and skyZenith and
 * skyHorizon on `sky`. To change a mode, use
 * setDefine().
 *
 * @param {THREE.Camera} camera  the sky follows its projection and rotation
 * @param {ReturnType<typeof createLightUniforms>} [light]  shared with whatever else is lit (the avatars)
 * @returns {{world: THREE.ShaderMaterial, sky: THREE.ShaderMaterial}}
 */
export function createWorldMaterials(camera, light = createLightUniforms()) {
  const { fogColor } = light
  const world = new THREE.ShaderMaterial({
    defines: { LIGHTING: 0, GRAIN: 1, NOISE: 1, FOG: 1, EDGE_GRIME: 0, HEIGHT_GRIME: 0, NOISE_LAYERS: 0, PLANT_GLOW: 0 },
    uniforms: {
      ...light,
      noiseStrength: { value: 0 },
      edgeGrimeWidth: { value: 0 },
      worldNoiseLayers: { value: 0 },
    },
    vertexShader: WORLD_VERTEX,
    fragmentShader: WORLD_FRAGMENT,
  })
  const sky = new THREE.ShaderMaterial({
    defines: { GRAIN: 1 },
    uniforms: {
      // The camera's own matrices, not copies: Three.js reads them at draw time.
      inverseProjection: { value: camera.projectionMatrixInverse },
      cameraWorld: { value: camera.matrixWorld },
      skyZenith: { value: new THREE.Vector3() },
      skyHorizon: { value: new THREE.Vector3() },
      fogColor,
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    depthWrite: false,
  })
  return { world, sky }
}

/** Change a #define of a material; Three.js then switches to (or compiles) the matching program. */
export function setDefine(material, name, value) {
  material.defines[name] = value
  material.needsUpdate = true
}
