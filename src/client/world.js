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
// uniforms; that is all a day/night cycle costs. The avatars (client/
// avatars.js) are lit by the same shader code on the same uniform objects,
// and take the world's lighting, grain and fog modes, so the players stand
// in the same time of day as the walls around them.
//
// Features (client/features.js), all measured by switching them:
//
//   lighting            colormap | multiply      how light picks a colour (D4)
//   worldNoise          on/off                   noise anchored to surfaces (D2)
//   worldNoiseStrength  0..2                     how strongly, in light bands
//   worldNoiseLayers    0..1                     coarse layers where grime pools (D25)
//   edgeGrime           on/off                   grime along the creases of the meshes (D25)
//   edgeGrimeWidth      0.001..0.01 m            how wide that band is
//   heightGrime         on/off                   grime building up toward the ground (D25)
//   plantGlow           0..1                     foliage glows toward full bright (D25)
//   nightDarkness       0..1                     how much darker the night is (D25)
//   grain               on/off                   the screen-space Bayer dither (D2, D24)
//   fog                 on/off
//   halos               on/off                   the glow around emissive faces (client/halos.js, D17)
//   timeOfDay           server | fixed           follow the server, or hold
//   dayFraction         0..1                     the held time: 0 dawn, 0.25
//                                                noon, 0.5 dusk, 0.75 midnight

import * as THREE from 'three'
import { decodeColormap } from '../shared/colormap-format.js'
import { KEYFRAME_NAMES, colormapKeyframes, dayFraction, directionalLight } from '../shared/daytime.js'
import { decodeMesh } from '../shared/mesh-format.js'
import { createHalos, findHaloSources, haloStrength } from './halos.js'
import { buildWorldAttributes, buildCreases } from './world-geometry.js'
import { createWorldMaterials, setDefine, skyFill, NIGHT_FADE } from './world-material.js'

// Where the bake's output is served (public/baked/ in the repository).
const BAKED_URL = '/baked/'

// The stand-in for a level: [asset, x, z], spread around the spawn area.
const DEMO_ASSETS = [['kiosk', 0, 9], ['boulder', -7, 4], ['lamp-post', 5, 5]]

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
export async function fetchMesh(url) {
  const response = await fetch(url)
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return null
  return decodeMesh(await response.arrayBuffer())
}

// The colormap keyframe that the night darkness darkens.
const NIGHT = KEYFRAME_NAMES.indexOf('night')

/** A baked mesh as a drawable object: non-indexed, every vertex carrying its face (world-geometry.js). */
export function createWorldMesh(mesh, material) {
  const { position, normal, face } = buildWorldAttributes(mesh)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true)) // true: 127 arrives as 1.0
  geometry.setAttribute('face', new THREE.BufferAttribute(face, 2)) // not normalised: 255 arrives as 255.0
  return new THREE.Mesh(geometry, material)
}

/** Give a world mesh its creases (the `edge` attribute the edge grime reads), unless it has them. */
function addCreases(object) {
  const { geometry } = object
  if (geometry.attributes.edge) return
  const edge = buildCreases({ positions: geometry.attributes.position.array })
  geometry.setAttribute('edge', new THREE.Float16BufferAttribute(edge, 3)) // half floats, metres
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
 * @param {ReturnType<import('./avatars.js').createAvatars>} context.avatars  lit like the world: its `lighting` uniforms become the world's, its `litMaterial` follows the modes
 * @returns {{loaded: Promise<void>, follow: Function, halosFor: Function, debugState: () => object}}
 *   `loaded` settles when loading has ended, whether it worked or not (a
 *   failure is a console.error); `follow` and `halosFor` (below) are for
 *   other things lit like the world (client/movers.js); `debugState` is for
 *   window.debugState and is empty until something is drawn.
 */
export function registerWorld({ features, scene, camera, clock, onFrame, floor, dayStart, levelName, avatars }) {
  // The avatars' light uniforms ARE the world's (createLightUniforms() in
  // world-material.js), so a figure stands in exactly this light.
  const materials = createWorldMaterials(camera, avatars.lighting)
  const uniforms = { ...materials.world.uniforms, ...materials.sky.uniforms }
  const sky = createSky(materials.sky)
  // Everything whose LIGHTING, GRAIN and FOG follow the world's modes: the
  // world, the figures, the halos and whatever else follow() is given.
  const followers = [materials.world, avatars.litMaterial].filter(Boolean)
  const halos = []      // every halo mesh (client/halos.js): the level's, and those halosFor() made
  const worldMeshes = [] // what is drawn with the world material: the level, or the demo assets
  let colormap = null   // the decoded colormap file, once loaded
  let skyColours = null // from the colormap file: nine bytes per keyframe
  let drawn = null      // what is on screen, for debugState: { level, triangles, halos }
  let fraction = 0.25   // the day fraction on screen; noon until the server's time is known

  // --- Features --------------------------------------------------------------

  features.choice('lighting', ['colormap', 'multiply'], 'colormap', (mode) => {
    for (const material of followers) setDefine(material, 'LIGHTING', mode === 'multiply' ? 1 : 0)
  })

  // Both are #defines (world-material.js): off means the code is not there.
  features.boolean('worldNoise', true, (on) => setDefine(materials.world, 'NOISE', on ? 1 : 0))
  features.range('worldNoiseStrength', { min: 0, max: 2, step: 0.05 }, 0.6, (strength) => { uniforms.noiseStrength.value = strength })

  // The look controls of D25. Each switch is a #define and each slider a
  // uniform beside it; a slider whose 0 means "not there" (the layers, the
  // plant glow) also switches its #define, so at 0 it costs nothing.
  features.range('worldNoiseLayers', { min: 0, max: 1, step: 0.05 }, 0, (amount) => {
    uniforms.worldNoiseLayers.value = amount
    setDefine(materials.world, 'NOISE_LAYERS', amount > 0 ? 1 : 0)
  })
  // The creases are worked out the first time the switch is on, so with it
  // off nothing is computed or uploaded (world-geometry.js, "Creases").
  let edgeGrimeOn = false
  features.boolean('edgeGrime', true, (on) => {
    edgeGrimeOn = on
    if (on) worldMeshes.forEach(addCreases)
    setDefine(materials.world, 'EDGE_GRIME', on ? 1 : 0)
  })
  // 1 mm to 1 cm, 5 mm by default: the maintainer's range (2026-12-06). A thin
  // dirty line on every crease reads as worn paint; wider bands read as soot.
  features.range('edgeGrimeWidth', { min: 0.001, max: 0.01, step: 0.0005 }, 0.005, (metres) => { uniforms.edgeGrimeWidth.value = metres })
  features.boolean('heightGrime', true, (on) => setDefine(materials.world, 'HEIGHT_GRIME', on ? 1 : 0))
  features.range('plantGlow', { min: 0, max: 1, step: 0.05 }, 0, (amount) => {
    uniforms.plantGlow.value = amount
    setDefine(materials.world, 'PLANT_GLOW', amount > 0 ? 1 : 0)
  })
  // A uniform of the light, so the figures darken with the world. What the
  // shader gets is this times how much of the moment is night (every frame).
  let nightDarkness = 0
  features.range('nightDarkness', { min: 0, max: 1, step: 0.05 }, nightDarkness, (amount) => { nightDarkness = amount })

  features.boolean('grain', true, (on) => {
    for (const material of [...followers, materials.sky]) setDefine(material, 'GRAIN', on ? 1 : 0)
  })

  features.boolean('fog', true, (on) => {
    for (const material of followers) setDefine(material, 'FOG', on ? 1 : 0)
  })

  // Off: the halos' mesh is not drawn at all, so the difference is their cost.
  let halosOn = true
  features.boolean('halos', halosOn, (on) => { halosOn = on })

  let followServer = true
  let fixedFraction = fraction
  features.choice('timeOfDay', ['server', 'fixed'], 'server', (mode) => { followServer = mode === 'server' })
  features.range('dayFraction', { min: 0, max: 1, step: 0.005 }, fixedFraction, (value) => { fixedFraction = value })

  // --- Every frame -----------------------------------------------------------

  onFrame(() => {
    if (!followServer) fraction = fixedFraction
    else if (clock.isSynced() && dayStart() !== null) fraction = dayFraction(clock.serverNow(), dayStart())

    const light = directionalLight(fraction)
    uniforms.lightDirection.value.set(light.x, light.y, light.z)
    uniforms.lightIntensity.value = light.intensity
    uniforms.skyFill.value = skyFill(light.intensity)
    const { from, to, blend } = colormapKeyframes(fraction)
    uniforms.keyframes.value.set(from, to)
    uniforms.keyframeBlend.value = blend
    const night = (from === NIGHT ? 1 - blend : 0) + (to === NIGHT ? blend : 0)
    uniforms.nightDim.value = nightDarkness * night
    if (skyColours) {
      // The sky's three colours, blended between the two keyframes as the
      // shader blends the table, and faded as the world's colours are by the
      // night darkness, so the distance does not outshine the foreground.
      const fade = 1 - NIGHT_FADE * uniforms.nightDim.value
      ;[uniforms.skyZenith, uniforms.skyHorizon, uniforms.fogColor].forEach((uniform, which) => {
        const at = (keyframe, channel) => skyColours[keyframe * 9 + which * 3 + channel] / 255
        uniform.value.set(...[0, 1, 2].map((channel) => fade * (at(from, channel) + (at(to, channel) - at(from, channel)) * blend)))
      })
    }

    // The wireframe view replaces every material, and would draw the sky's
    // triangle as three lines somewhere in the world (and the halos' squares
    // as wire squares).
    sky.visible = scene.overrideMaterial === null
    for (const halo of halos) {
      halo.visible = halosOn && sky.visible
      halo.material.uniforms.strength.value = haloStrength(fraction)
    }
  })

  /** From now on, `material`'s LIGHTING, GRAIN and FOG defines follow the world's modes; they are set to them now. */
  function follow(material) {
    setDefine(material, 'LIGHTING', features.get('lighting') === 'multiply' ? 1 : 0)
    setDefine(material, 'GRAIN', features.get('grain') ? 1 : 0)
    setDefine(material, 'FOG', features.get('fog') ? 1 : 0)
    followers.push(material)
  }

  /**
   * The halos of a mesh's emissive faces, in the mesh's own coordinates, as
   * a halo mesh that follows the modes, the hour and the `halos` feature.
   * The caller adds it to the scene, or to a moving object (it rides along,
   * see client/halos.js). Null when the mesh has no light, or before the
   * colormap has loaded (await `loaded` first).
   *
   * @param {{ positions: Float32Array, materials: Uint8Array }} mesh  a baked mesh
   */
  function halosFor(mesh) {
    if (!colormap) return null
    // The colour the colormap gives an emissive entry at night, when neon
    // is its own colour; null for any other entry.
    const lightOf = (entry) => {
      const at = ((NIGHT * colormap.lightLevels + colormap.lightLevels - 1) * colormap.entries + entry) * 4
      return colormap.data[at + 3] === 255 ? [0, 1, 2].map((channel) => colormap.data[at + channel] / 255) : null
    }
    const sources = findHaloSources(mesh, lightOf)
    if (sources.length === 0) return null
    const halo = createHalos(sources)
    follow(halo.material)
    halos.push(halo)
    return halo
  }

  // --- Loading ---------------------------------------------------------------

  async function load() {
    colormap = decodeColormap(await fetchBytes(`${BAKED_URL}colormap.bin`))
    // Data3DTexture's defaults are what a lookup table wants: nearest
    // filtering, no mipmaps, no colour-space conversion.
    const texture = new THREE.Data3DTexture(colormap.data, colormap.entries, colormap.lightLevels, colormap.keyframes)
    texture.needsUpdate = true
    uniforms.colormap.value = texture
    skyColours = colormap.sky

    const level = await fetchMesh(`${BAKED_URL}scenes/${levelName}.mesh.bin`)
    if (level) {
      worldMeshes.push(createWorldMesh(level, materials.world))
      scene.add(worldMeshes[0])
      floor.visible = false
      // A halo around every cluster of emissive faces.
      const levelHalos = halosFor(level)
      if (levelHalos) scene.add(levelHalos)
      drawn = { level: levelName, triangles: level.materials.length, halos: levelHalos?.geometry.instanceCount ?? 0 }
    } else {
      drawn = { level: null, triangles: 0 }
      for (const [name, x, z] of DEMO_ASSETS) {
        const mesh = await fetchMesh(`${BAKED_URL}${name}.mesh.bin`)
        if (!mesh) continue
        const object = createWorldMesh(mesh, materials.world)
        object.position.set(x, 0, z)
        worldMeshes.push(object)
        scene.add(object)
        drawn.triangles += mesh.materials.length
      }
    }
    if (edgeGrimeOn) worldMeshes.forEach(addCreases)
    scene.add(sky)
  }

  const loaded = load().catch((error) => {
    console.error(`[client] The world could not be loaded (was "npm run bake" run?): ${error.message}`)
  })

  return {
    loaded,
    follow,
    halosFor,
    debugState: () => (drawn ? { ...drawn, dayFraction: fraction, lightIntensity: uniforms.lightIntensity.value } : {}),
  }
}
