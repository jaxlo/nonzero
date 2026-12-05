// The drawn world: loads the baked level and the colormap, draws them with
// the world shader under a sky, and keeps the time of day in step with the
// server (design.md D1, D2, D4, D14, D22). The shaders are in
// client/world-material.js, the vertex data in client/world-geometry.js.
//
// What is loaded, from the files the bake wrote (served under /baked/):
//
//   colormap.bin                  the lighting table and the sky colours;
//                                 becomes a 3D texture
//   scenes/<level>.mesh.bin       the whole level as one mesh, one draw call
//
// Nothing is drawn until the colormap has arrived, because every colour on
// screen comes out of it. When the level's mesh is drawn, the wireframe
// floor is hidden: it only stood in for a world.
//
// If the level's mesh does not exist, the bake's three demo assets are drawn
// at fixed spots on the wireframe floor instead. That is scaffolding from
// before a level was baked; it keeps the shader visible in a checkout that
// has assets but no scene.
//
// The time of day
// ---------------
// Nobody sends it. The welcome message says once at which server time a day
// began, the client already estimates the server's clock (client/clock.js),
// and shared/daytime.js turns the two into a day fraction, the one light and
// the colormap keyframes. Every client computes the same, so everyone sees
// the same sky. Every frame this module writes the result into the shader's
// uniforms; that is all a day/night cycle costs. It also writes the light,
// the fog and the colormap's tints of the moment into the avatars' uniforms
// (client/avatars.js), so the players stand in the same time of day.
//
// Features (client/features.js), all measured by switching them:
//
//   lighting            colormap | multiply      how light picks a colour (D4)
//   worldNoise          on/off                   noise anchored to surfaces (D2)
//   worldNoiseStrength  0..2                     how strongly, in light bands
//   grain               off | bayer | white | pulse   the screen-space dither (D2)
//   fog                 on/off
//   timeOfDay           server | fixed           follow the server, or hold
//   dayFraction         0..1                     the held time: 0 dawn, 0.25
//                                                noon, 0.5 dusk, 0.75 midnight

import * as THREE from 'three'
import { decodeColormap } from '../shared/colormap-format.js'
import { colormapKeyframes, dayFraction, directionalLight } from '../shared/daytime.js'
import { decodeMesh } from '../shared/mesh-format.js'
import { buildWorldAttributes } from './world-geometry.js'
import { FOG_DENSITY, createWorldMaterials, setDefine, skyFill } from './world-material.js'

// Where the bake's output is served (public/baked/ in the repository).
const BAKED_URL = '/baked/'

// The stand-in for a level: [asset, x, z], spread around the spawn area.
const DEMO_ASSETS = [['kiosk', 0, 9], ['boulder', -7, 4], ['lamp-post', 5, 5]]

// The pulsing dither moves its matrix this many times a second: slow enough
// to read as a flicker of the display, not as noise.
const PULSE_HZ = 4

const GRAIN_DEFINE = { off: 0, bayer: 1, pulse: 1, white: 2 }

/** Fetch a file as bytes. Throws with the URL if the server does not have it. */
async function fetchBytes(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.arrayBuffer()
}

/**
 * Fetch a baked mesh, or null if there is no such file. Vite's dev server
 * answers a missing file with the page itself (status 200, HTML), so that
 * counts as missing too.
 */
async function fetchMesh(url) {
  const response = await fetch(url)
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return null
  return decodeMesh(await response.arrayBuffer())
}

/** A baked mesh as a drawable object: non-indexed, every vertex carrying its face (world-geometry.js). */
function createWorldMesh(mesh, material) {
  const { position, normal, face } = buildWorldAttributes(mesh)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true)) // true: 127 arrives as 1.0
  geometry.setAttribute('face', new THREE.BufferAttribute(face, 2)) // not normalised: 255 arrives as 255.0
  return new THREE.Mesh(geometry, material)
}

/** The sky: one triangle that covers the screen (its corners are clip coordinates), drawn last. */
function createSky(material) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const sky = new THREE.Mesh(geometry, material)
  sky.frustumCulled = false // its "position" is not a place in the world
  sky.renderOrder = 1 // after the world, so that covered pixels are skipped by the depth test
  return sky
}

// sRGB 0..1 to linear: the avatars' colours are linear (Three.js converts
// them when it reads '#rrggbb'), the colormap's are sRGB.
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/**
 * What each keyframe of the colormap does to a colour, as two linear RGB
 * factors: `shade` for a face that gets no light (level 0) and `lit` for one
 * facing the light (the top level), both relative to noon in full light.
 * Averaged over the palette's entries that are not emissive. The avatars
 * multiply their own colours by these (client/avatars.js), which puts them
 * under the same time of day as the world without a colormap of their own.
 *
 * @param {{ data: Uint8Array, entries: number, lightLevels: number, keyframes: number }} colormap
 * @returns {{ shade: number[], lit: number[] }[]}  one per keyframe
 */
export function colormapTints({ data, entries, lightLevels, keyframes }) {
  const noon = colormapKeyframes(0.25).from
  const at = (entry, level, keyframe) => ((keyframe * lightLevels + level) * entries + entry) * 4
  const sum = (level, keyframe) => {
    const total = [0, 0, 0]
    for (let entry = 0; entry < entries; entry++) {
      const reference = at(entry, lightLevels - 1, noon)
      // Emissive entries keep their colour all day; entries past the palette are black.
      if (data[reference + 3] !== 0 || data[reference] + data[reference + 1] + data[reference + 2] === 0) continue
      for (let channel = 0; channel < 3; channel++) total[channel] += linear(data[at(entry, level, keyframe) + channel] / 255)
    }
    return total
  }
  const reference = sum(lightLevels - 1, noon)
  const relative = (total) => total.map((value, channel) => value / reference[channel])
  return Array.from({ length: keyframes }, (_, keyframe) => ({
    shade: relative(sum(0, keyframe)),
    lit: relative(sum(lightLevels - 1, keyframe)),
  }))
}

/**
 * Register the world's features and start loading it.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {THREE.Scene} context.scene
 * @param {THREE.Camera} context.camera
 * @param {ReturnType<import('./clock.js').createClock>} context.clock
 * @param {(listener: Function) => void} context.onFrame
 * @param {THREE.Object3D} context.floor      the wireframe floor, hidden once a level is drawn
 * @param {() => number | null} context.dayStart  server time at which a day began; null before the welcome
 * @param {string} context.levelName           which scene under /baked/scenes/ is the level
 * @param {ReturnType<import('./avatars.js').createAvatars>} context.avatars  lit and fogged like the world
 * @returns {{loaded: Promise<void>, debugState: () => object}}
 *   `loaded` settles when loading has ended, whether it worked or not (a
 *   failure is a console.error); `debugState` is for window.debugState and
 *   is empty until something is drawn.
 */
export function registerWorld({ features, scene, camera, clock, onFrame, floor, dayStart, levelName, avatars }) {
  const materials = createWorldMaterials(camera)
  const uniforms = { ...materials.world.uniforms, ...materials.sky.uniforms }
  const sky = createSky(materials.sky)
  let skyColours = null // from the colormap file: nine bytes per keyframe
  let tints = null      // colormapTints() of the colormap, for the avatars
  let drawn = null      // what is on screen, for debugState: { level, triangles }
  let fraction = 0.25   // the day fraction on screen; noon until the server's time is known

  // --- Features --------------------------------------------------------------

  features.choice('lighting', ['colormap', 'multiply'], 'colormap', (mode) => {
    setDefine(materials.world, 'LIGHTING', mode === 'multiply' ? 1 : 0)
  })

  // Both are #defines (world-material.js): off means the code is not there.
  features.boolean('worldNoise', true, (on) => setDefine(materials.world, 'NOISE', on ? 1 : 0))
  features.range('worldNoiseStrength', { min: 0, max: 2, step: 0.05 }, 0.8, (strength) => { uniforms.noiseStrength.value = strength })

  let grain = 'bayer'
  features.choice('grain', Object.keys(GRAIN_DEFINE), grain, (mode) => {
    grain = mode
    setDefine(materials.world, 'GRAIN', GRAIN_DEFINE[mode])
    setDefine(materials.sky, 'GRAIN', GRAIN_DEFINE[mode])
    uniforms.grainShift.value.set(0, 0)
  })

  features.boolean('fog', true, (on) => {
    setDefine(materials.world, 'FOG', on ? 1 : 0)
    avatars.lighting.fogDensity.value = on ? FOG_DENSITY : 0
  })

  let followServer = true
  let fixedFraction = fraction
  features.choice('timeOfDay', ['server', 'fixed'], 'server', (mode) => { followServer = mode === 'server' })
  features.range('dayFraction', { min: 0, max: 1, step: 0.005 }, fixedFraction, (value) => { fixedFraction = value })

  // --- Every frame -----------------------------------------------------------

  let frame = 0
  onFrame(() => {
    frame++
    if (!followServer) fraction = fixedFraction
    else if (clock.isSynced() && dayStart() !== null) fraction = dayFraction(clock.serverNow(), dayStart())

    const light = directionalLight(fraction)
    uniforms.lightDirection.value.set(light.x, light.y, light.z)
    uniforms.lightIntensity.value = light.intensity
    uniforms.skyFill.value = skyFill(light.intensity)
    const { from, to, blend } = colormapKeyframes(fraction)
    uniforms.keyframes.value.set(from, to)
    uniforms.keyframeBlend.value = blend
    if (skyColours) {
      // The sky's three colours, blended between the two keyframes as the
      // shader blends the table.
      ;[uniforms.skyZenith, uniforms.skyHorizon, uniforms.fogColor].forEach((uniform, which) => {
        const at = (keyframe, channel) => skyColours[keyframe * 9 + which * 3 + channel] / 255
        uniform.value.set(...[0, 1, 2].map((channel) => at(from, channel) + (at(to, channel) - at(from, channel)) * blend))
      })
    }

    // The avatars: the same light and fog, and the colormap's tints of the moment.
    const { lighting } = avatars
    lighting.lightDirection.value.copy(uniforms.lightDirection.value)
    lighting.lightIntensity.value = light.intensity
    lighting.fogColor.value.copy(uniforms.fogColor.value)
    if (tints) {
      for (const which of ['shade', 'lit']) {
        const a = tints[from][which]
        const b = tints[to][which]
        lighting[`${which}Tint`].value.set(...[0, 1, 2].map((channel) => a[channel] + (b[channel] - a[channel]) * blend))
      }
    }

    if (grain === 'white') uniforms.grainShift.value.x = frame % 4096
    if (grain === 'pulse') {
      // A new offset of the 4 x 4 matrix, 0..3 each way, PULSE_HZ times a second.
      const step = Math.floor(performance.now() / 1000 * PULSE_HZ)
      uniforms.grainShift.value.set((step * 7) & 3, (step * 13 >> 2) & 3)
    }

    // The wireframe view replaces every material, and would draw the sky's
    // triangle as three lines somewhere in the world.
    sky.visible = scene.overrideMaterial === null
  })

  // --- Loading ---------------------------------------------------------------

  async function load() {
    const colormap = decodeColormap(await fetchBytes(`${BAKED_URL}colormap.bin`))
    // Data3DTexture's defaults are what a lookup table wants: nearest
    // filtering, no mipmaps, no colour-space conversion.
    const texture = new THREE.Data3DTexture(colormap.data, colormap.entries, colormap.lightLevels, colormap.keyframes)
    texture.needsUpdate = true
    uniforms.colormap.value = texture
    skyColours = colormap.sky
    tints = colormapTints(colormap)

    const level = await fetchMesh(`${BAKED_URL}scenes/${levelName}.mesh.bin`)
    if (level) {
      scene.add(createWorldMesh(level, materials.world))
      floor.visible = false
      drawn = { level: levelName, triangles: level.materials.length }
    } else {
      drawn = { level: null, triangles: 0 }
      for (const [name, x, z] of DEMO_ASSETS) {
        const mesh = await fetchMesh(`${BAKED_URL}${name}.mesh.bin`)
        if (!mesh) continue
        const object = createWorldMesh(mesh, materials.world)
        object.position.set(x, 0, z)
        scene.add(object)
        drawn.triangles += mesh.materials.length
      }
    }
    scene.add(sky)
  }

  const loaded = load().catch((error) => {
    console.error(`[client] The world could not be loaded (was "npm run bake" run?): ${error.message}`)
  })

  return {
    loaded,
    debugState: () => (drawn ? { ...drawn, dayFraction: fraction, lightIntensity: uniforms.lightIntensity.value } : {}),
  }
}
