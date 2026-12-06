// Neon halos: a soft additive glow around every lit sign, lamp and screen
// (design.md D17: "neon instead uses emissive palette entries plus additive
// halo quads (instanced)", in place of a bloom pass).
//
// Bloom is a blur of the whole picture, several full-screen passes, which the
// performance model rules out (section 2). A halo is the cheap version: a
// square facing the camera, drawn over the light with additive blending, its
// brightness falling off from the middle. It costs the pixels it covers and a
// little arithmetic in each; no texture, no extra pass, and all halos are ONE
// instanced draw call.
//
// Where the halos are
// -------------------
// Worked out once, when the level is loaded, from the drawn mesh itself
// (findHaloSources below): every triangle whose palette entry is emissive
// (alpha 255 in the colormap) is a bit of light. Triangles are binned into
// cubes of CLUSTER_SIZE metres, and each bin that holds any becomes one halo
// at the area-weighted middle of its light, pushed a little out along the
// light's mean normal (so it does not sit inside its sign), sized by the
// square root of the lit area, in the area-weighted colour of the light. The
// largest MAX_HALOS are kept. Lights further than HALO_RANGE from the
// scene's origin get none. An author does nothing: paint a face with a
// neon.*, lamp.*, screen.* or window.* entry and it glows.
//
// How a halo looks
// ----------------
// The falloff is (1 - r)^2 from the middle to the edge of the square, cut
// into a few steps that the world's dither blends (the grain of D2), so the
// glow has the same texture as everything else. It is multiplied by the
// strength of the hour (haloStrength(): faint at noon, full at night), and
// it fades with the world's fog: a light far away is a dot, not a cloud,
// and as the camera comes close (NEAR_FULL): a light next to the camera is
// not a wash over the screen.
// The halo does not write depth and is tested against it, so walls in front
// of a light hide its glow. Its square is drawn nearer the camera than the
// light, by its radius, so the wall the light is set into does not.
//
// Halos that move
// ---------------
// The squares are placed by the mesh's model matrix as well, so a halo mesh
// made from a moving object's own mesh (in its own coordinates) and added
// as a child of that object rides along with it, at the cost of nothing
// but its pixels: client/movers.js does that for the street cleaner's
// beacon (client/world.js, halosFor()).
//
// The `halos` feature switches them off (the mesh is then not drawn at all),
// so their cost can be measured.

import * as THREE from 'three'
import { sunIntensity } from '../shared/daytime.js'
import { FOG_DENSITY, GRAIN_GLSL } from './world-material.js'

// Lights closer together than this, in metres, share one halo. Two metres
// gathers the letters of a sign or the tube of a lamp into one glow, and
// keeps a row of windows a row of glows.
export const CLUSTER_SIZE = 2

// At most this many halos. Each costs the pixels of its square every frame;
// the plaza is meant to have dozens of lights, not thousands. The brightest
// (largest) win.
export const MAX_HALOS = 256

// Lights further than this, in metres, horizontally from the scene's origin
// (the middle of the plaza; its far corners are about 70 m out) get no halo:
// the fog leaves a dot of them anyway. On the Sump the skyline's lit windows,
// 140 m away and more, and large, otherwise took most of the MAX_HALOS slots
// (214 of 256), and the market's and the Root's lamps got none. 110 keeps
// the gondola's billboard, 100 m out over the void.
export const HALO_RANGE = 110

// A halo's radius in metres is HALO_REACH * sqrt(lit area), within these
// limits: a lamp (a few tenths of a square metre) glows the minimum 0.9 m around, a
// shop sign of 2 m^2 about 1.7 m.
const HALO_REACH = 1.2
const HALO_MIN = 0.9
const HALO_MAX = 3.5

// How far out from its light a halo sits, along the light's normal, in
// metres: enough that a sign's wall does not cut the glow in half.
const HALO_LIFT = 0.15

// The halo's brightness in the middle, at full strength, as a share of its
// light's colour. Additive, so overlapping halos add up: kept well under 1.
const HALO_PEAK = 0.55

// Strength by daylight: HALO_DAY in full sun, 1 at night.
const HALO_DAY = 0.25

// Steps of the falloff, dithered into each other (see "How a halo looks").
const HALO_BANDS = 4

// A halo fades out as the camera comes near it: fully there from NEAR_FULL
// metres away, gone at NEAR_GONE. The robot's beacon passes right by
// players (they walk through it, D31), and from 2.3 m its 0.9 m halo washed
// out a quarter of the screen, the robot included; from 4 m it looked
// right. A lamp on a wall the camera is pulled against is the same. Metres,
// not radii: a big sign's glow (up to HALO_MAX) is meant to be seen from
// 10 m, and inside 4 m of its middle the camera is in the glow anyway.
const NEAR_FULL = 4
const NEAR_GONE = 1.5

/**
 * The halo strength of a moment: faint by day, full at night.
 * @param {number} fraction  day fraction (shared/daytime.js)
 * @returns {number} HALO_DAY .. 1
 */
export function haloStrength(fraction) {
  return HALO_DAY + (1 - HALO_DAY) * (1 - sunIntensity(fraction))
}

/**
 * Where the halos go, from a drawn mesh.
 *
 * @param {{ positions: Float32Array, materials: Uint8Array }} mesh  nine floats and one palette index per triangle
 * @param {(entry: number) => number[] | null} lightOf  the sRGB colour (0..1) of an emissive entry, or null
 * @param {{ cluster?: number, cap?: number }} [options]
 * @returns {{ x: number, y: number, z: number, radius: number, colour: number[], facing: number[] }[]}
 *   largest first; `facing` is the unit normal of a light that faces one
 *   way (a sign, a window), [0, 0, 0] for one that shines all ways (a globe)
 */
export function findHaloSources({ positions, materials }, lightOf, { cluster = CLUSTER_SIZE, cap = MAX_HALOS } = {}) {
  const bins = new Map()
  const p = (corner, axis) => positions[corner * 3 + axis]
  for (let triangle = 0; triangle < materials.length; triangle++) {
    const colour = lightOf(materials[triangle])
    if (!colour) continue
    const a = triangle * 3
    // Edges, their cross product (twice the area, along the normal), and the middle.
    const e1 = [0, 1, 2].map((axis) => p(a + 1, axis) - p(a, axis))
    const e2 = [0, 1, 2].map((axis) => p(a + 2, axis) - p(a, axis))
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const area = Math.hypot(...n) / 2
    if (area === 0) continue
    const middle = [0, 1, 2].map((axis) => (p(a, axis) + p(a + 1, axis) + p(a + 2, axis)) / 3)
    if (Math.hypot(middle[0], middle[2]) > HALO_RANGE) continue
    const key = middle.map((value) => Math.floor(value / cluster)).join()
    let bin = bins.get(key)
    if (!bin) bins.set(key, bin = { area: 0, middle: [0, 0, 0], normal: [0, 0, 0], colour: [0, 0, 0] })
    bin.area += area
    for (let axis = 0; axis < 3; axis++) {
      bin.middle[axis] += middle[axis] * area
      bin.normal[axis] += n[axis] / 2 // area-weighted, as n is twice the area long
      bin.colour[axis] += colour[axis] * area
    }
  }
  return [...bins.values()]
    .sort((a, b) => b.area - a.area)
    .slice(0, cap)
    .map(({ area, middle, normal, colour }) => {
      // Faces of one light that point all ways (a lamp's globe) cancel out:
      // then the halo stays at the middle.
      const length = Math.hypot(...normal)
      const oneWay = length > area * 0.25
      const lift = oneWay ? HALO_LIFT / length : 0
      const [x, y, z] = middle.map((value, axis) => value / area + normal[axis] * lift)
      return {
        x, y, z,
        radius: Math.min(HALO_MAX, Math.max(HALO_MIN, HALO_REACH * Math.sqrt(area))),
        colour: colour.map((value) => value / area),
        facing: oneWay ? normal.map((value) => value / length) : [0, 0, 0],
      }
    })
}

const VERTEX_SHADER = /* glsl */ `
attribute vec3 centre;  // per halo: where, in the world
attribute float radius; // per halo: metres
attribute vec3 tone;    // per halo: its light's colour, sRGB 0..1
attribute vec3 facing;  // per halo: the way a one-sided light faces, or 0
varying vec2 vCorner;   // -1..1 across the square
flat varying vec3 vTone;

void main() {
  // A square in the camera's plane: the corner is added after the view
  // transform, so it always faces the camera.
  vCorner = position.xy;
  // A one-sided light glows fully from in front, half from the side and
  // not at all from behind, where its own back hides it.
  // The mesh's own matrix places the halos: the identity for a level's, the
  // robot's pose for the robot's (client/movers.js). It only turns and moves.
  vec3 world = (modelMatrix * vec4(centre, 1.0)).xyz;
  vec3 towards = mat3(modelMatrix) * facing;
  float seen = dot(towards, towards) > 0.0 ? clamp(0.5 + dot(towards, normalize(cameraPosition - world)), 0.0, 1.0) : 1.0;
  vTone = tone * seen;
  vec4 view = viewMatrix * vec4(world, 1.0);
  float distance = length(view.xyz);
  vTone *= smoothstep(${NEAR_GONE.toFixed(1)}, ${NEAR_FULL.toFixed(1)}, distance); // see NEAR_FULL
  // Pulled toward the camera by its radius (at most half the way), and
  // shrunk to match, so it looks the same size: a light in a recess or
  // flat on a wall would otherwise have the back half of its glow cut off
  // by the very wall it is on, and lit windows showed no glow at all.
  float pull = min(radius, 0.5 * distance);
  view.xyz *= (distance - pull) / distance;
  view.xy += position.xy * radius * (distance - pull) / distance;
  gl_Position = projectionMatrix * view;
}
`

const FRAGMENT_SHADER = /* glsl */ `
uniform float strength;
varying vec2 vCorner;
flat varying vec3 vTone;
${GRAIN_GLSL}
void main() {
  float r = min(length(vCorner), 1.0);
  float glow = (1.0 - r) * (1.0 - r);
  // In a few steps, dithered into each other like the world's light bands.
  float band = glow * ${HALO_BANDS.toFixed(1)};
  float low = floor(band);
  glow = min(low + step(grainThreshold(), band - low), ${HALO_BANDS.toFixed(1)}) / ${HALO_BANDS.toFixed(1)};
#if FOG == 1
  float d = ${FOG_DENSITY.toFixed(4)} / gl_FragCoord.w;
  glow *= exp(-d * d);
#endif
  gl_FragColor = vec4(vTone * glow * strength * ${HALO_PEAK.toFixed(4)}, 1.0);
}
`

/**
 * The halos of a level as one instanced mesh (one draw call).
 *
 * @param {ReturnType<typeof findHaloSources>} sources
 * @returns {THREE.Mesh} with `material.uniforms.strength` to set every frame
 */
export function createHalos(sources) {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const per = (itemSize, value) => new THREE.InstancedBufferAttribute(Float32Array.from(sources.flatMap(value)), itemSize)
  geometry.setAttribute('centre', per(3, (s) => [s.x, s.y, s.z]))
  geometry.setAttribute('radius', per(1, (s) => [s.radius]))
  geometry.setAttribute('tone', per(3, (s) => s.colour))
  geometry.setAttribute('facing', per(3, (s) => s.facing))
  geometry.instanceCount = sources.length

  const material = new THREE.ShaderMaterial({
    defines: { GRAIN: 1, FOG: 1 },
    uniforms: { strength: { value: 1 } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true, // drawn after everything opaque, the sky included
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false // the halos are spread over the whole level
  return mesh
}
