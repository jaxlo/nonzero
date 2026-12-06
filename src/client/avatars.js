// Avatars: every player on screen, drawn in one draw call (design.md D12,
// D13, A4).
//
// The local player, the remote players and the profiler's fake players are
// all instances of ONE THREE.InstancedMesh. The GPU draws the same figure up
// to AVATAR_CAPACITY times in a single call, so a crowd costs vertices and
// not draw calls (200 capsules used to be 400 calls).
//
// HOW A FIGURE IS ANIMATED WITHOUT ANY PER-PLAYER WORK ON THE GPU SIDE
// The figure is baked (src/bake/avatar.js) as a mesh in its bind pose, where
// every triangle belongs to exactly one bone, plus a small float texture
// that holds, for every frame of every animation clip, one rotation and one
// translation per bone (the layout is documented at the top of
// src/bake/rig.js). The vertex shader below reads "my bone, this instance's
// row" from that texture with texelFetch and moves the vertex. JavaScript
// only has to say, per instance, which row of the texture to use. There is
// no skinning and no blending: a part moves rigidly with its bone.
//
// WHAT AN INSTANCE CARRIES
//   instanceMatrix  where it stands and which way it faces (position and
//                   yaw; Three.js's own per-instance attribute)
//   playerEntry     the palette index of the player's colour (see COLOUR)
//   instanceColor   that entry's colour, for the capsules (Three.js's own)
//   poseRow         the row of the pose texture, i.e. clip and frame
// They are rewritten for every player on every frame. That is what makes the
// API so small: the caller keeps one `figure` per player (createFigure) and
// calls draw(figure, ...) once per frame for each player that should be
// visible. Nobody has to be removed or hidden; a player that is not drawn
// this frame is simply not there. Each frame starts with beginFrame() (wired
// up in registerAvatars at the bottom), then client/loop.js draws the local
// player and client/remote-players.js the others.
//
// WHICH CLIP (animate() below)
// Chosen here, on the client, from how the drawn position moves; the network
// carries nothing about animation. Falling comes from the caller, who knows
// the vertical velocity (it is exactly 0 for a player on the ground, see
// shared/movement.js). Otherwise the figure runs when it moves faster than
// RUN_MIN_SPEED and stands when not. The run's phase advances with the
// DISTANCE travelled, not with time, so the legs slow down with the player
// and the feet slide as little as the clip allows.
//
// WHICH WAY IT FACES (turn() below)
// The yaw a player sends is its camera's. A figure that strafes or backs up
// while facing that yaw plays the forward run sideways or backwards: it
// slides. So while a figure moves it faces the way it is moving, and when it
// stands it faces the yaw it was given; between the two it turns smoothly,
// with a time constant of TURN_SECONDS. This is drawing only: the physics
// and the wire keep the camera's yaw (the capsule is round).
//
// Clips switch at once, without a cross-fade. A fade between two poses of a
// rigid figure has to mix the posed points, which shortens the limbs in the
// middle of the fade (to half their length in the worst case, see rig.js),
// and it doubles the texture reads. At 10 m/s, reached in 0.2 s, a snap from
// standing to running reads as a start, not as a glitch.
//
// THE CAPSULE FALLBACK
// A second InstancedMesh draws the collision capsule (with a nose to show the
// facing) from the same per-instance data. Only one of the two is visible.
// The `avatars` feature switches between them, to compare their cost; and if
// the baked avatar files are missing (the bake did not run), capsules are
// all there is.
//
// THE WIREFRAME VIEW (the `wireframe` feature in client/renderer.js) replaces
// every material, this one included, so the figures appear in their bind
// pose: standing at the right place, facing the right way, not animated.
//
// COLOUR AND LIGHT (design.md D12, Q10)
// A figure is lit exactly like the world: the shader includes the world's
// own lighting code (FACE_LIGHT_GLSL and SURFACE_PIXEL_GLSL in
// client/world-material.js) and reads the world's uniform objects
// (`lighting`, which client/world.js hands to the world's materials). So a
// face of a figure picks its colour from the colormap by palette entry and
// light level, drains and turns blue at night with the world, is dithered by
// the same grain and fades into the same fog; the world's lighting, grain
// and fog modes switch it too (`litMaterial`). It gets no surface noise: a
// figure moves, and noise anchored to the world would swim over it.
//
// That works because a player's colour is a palette entry too: one of the
// sixteen player.* entries, which the bake lists in avatar.json
// (playerEntries). The server sends a colour as '#rrggbb' (its list is the
// same sixteen, shared/constants.js PLAYER_COLORS); createFigure() takes
// whatever colour it is given and uses the NEAREST player entry, so an old
// server, a fake player or a placeholder grey still gets a lit figure.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  CHARACTER_SKIN, MOVEMENT_SPEED, PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS,
} from '../shared/constants.js'
import { decodeMesh } from '../shared/mesh-format.js'
import { orientationFromYawPitch } from '../shared/orientation.js'
import { FACE_LIGHT_GLSL, SURFACE_PIXEL_GLSL, createLightUniforms } from './world-material.js'

/** How many players can be drawn. More than the 1000 fake players of the profiler plus a few real ones. */
export const AVATAR_CAPACITY = 1024

// The figure's origin is on the ground between its feet; a player's position
// is the centre of its capsule, which hovers CHARACTER_SKIN above the ground.
const FEET_BELOW_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN

// Slower than this, in metres per second, a player is standing. A tenth of
// the movement speed: reached within one tick of pressing a key, and well
// above the drift of a remote player being interpolated to a stop.
const RUN_MIN_SPEED = 1
// Faster than this over the ground and the player did not run there: it
// respawned, or a correction snapped it. The legs must not spin for that.
const TELEPORT_SPEED = 3 * MOVEMENT_SPEED
// How long a player must have been in the air before the fall clip plays, in
// seconds. Walking off a kerb or down a ramp is not a fall at all: the
// character controller keeps a walking player on ground that is up to 0.3 m
// below (CHARACTER_SNAP_DISTANCE). What is left is a tick in the air at such
// an edge now and then, and drops just over that limit, which last a quarter
// of a second. Neither should flash raised arms. The 1 m drop at a spawn
// lasts 0.4 s, so the last part of it does show the fall.
// test/avatars.test.js walks a real character over a kerb, a ramp and a ledge.
const FALL_AFTER = 0.25
// How quickly a figure turns toward the way it should face: the angle left
// to turn shrinks by a factor e every TURN_SECONDS, so a half turn (backing
// up from standing) is 90% done after a quarter of a second. Quick enough
// that a run never looks like a slide, slow enough to read as a turn.
const TURN_SECONDS = 0.1

/** An angle wrapped into (-PI, PI]. */
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle))

const VERTEX_SHADER = /* glsl */ `
  uniform sampler2D poseTexture;
  attribute float bone;        // per vertex: which bone it moves with
  attribute float entry;       // per vertex: its triangle's palette index
  attribute float tint;        // per vertex: 1 where the player's colour replaces entry
  attribute float playerEntry; // per instance: the palette index of the player's colour
  attribute float poseRow;     // per instance: the row of poseTexture to pose with
  ${FACE_LIGHT_GLSL}
  // The vector v turned by the unit quaternion q (src/bake/quat.js).
  vec3 rotate(vec4 q, vec3 v) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  void main() {
    // Two texels per bone: its rotation, then its translation (rig.js).
    ivec2 texel = ivec2(int(bone + 0.5) * 2, int(poseRow + 0.5));
    vec4 q = texelFetch(poseTexture, texel, 0);
    vec3 t = texelFetch(poseTexture, texel + ivec2(1, 0), 0).xyz;

    // Bind pose -> posed, in character space; then the instance (yaw and
    // position), then the usual camera matrices.
    vec4 world = modelMatrix * instanceMatrix * vec4(rotate(q, position) + t, 1.0);
    // The instance matrix only turns and moves, so it can turn the normal too.
    vec3 worldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * rotate(q, normal));

    // All three corners of a triangle share normal and entry, so the
    // triangle comes out flat, like a face of the world.
    lightFace(int(mix(entry, playerEntry, tint) + 0.5), worldNormal, 0.0);
    fogBehind(world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  ${SURFACE_PIXEL_GLSL}
  void main() {
    gl_FragColor = vec4(surfaceColour(0.0, 1.0, 1.0 / gl_FragCoord.w), 1.0);
  }
`

/**
 * The player entry nearest to a colour, by distance in sRGB.
 *
 * @param {THREE.ColorRepresentation} color  anything THREE.Color takes: '#rrggbb', 'hsl(...)', a number
 * @param {{ index: number, color: string }[]} entries  avatar.json's playerEntries
 * @returns {{ index: number, color: string }} one of `entries`
 */
export function nearestPlayerEntry(color, entries) {
  const rgb = (value) => {
    const hex = new THREE.Color(value).getHex() // sRGB, 0xrrggbb
    return [hex >> 16, (hex >> 8) & 0xff, hex & 0xff]
  }
  const target = rgb(color)
  let best = entries[0]
  let bestDistance = Infinity
  for (const entry of entries) {
    const distance = rgb(entry.color).reduce((sum, c, i) => sum + (c - target[i]) ** 2, 0)
    if (distance < bestDistance) [best, bestDistance] = [entry, distance]
  }
  return best
}

/**
 * Download the baked avatar. Resolves to null, after logging why, when the
 * files are not there or not readable; the caller then gets capsules.
 *
 * @param {string} [base]  where the bake's avatar directory is served
 * @returns {Promise<null | { info: object, mesh: { positions: Float32Array, materials: Uint8Array }, bones: Uint8Array, pose: Float32Array }>}
 *   `info` is avatar.json (see src/bake/avatar.js), `bones` one bone index
 *   per triangle, `pose` the pose texture's floats
 */
export async function loadAvatar(base = '/baked/avatar/') {
  const bytes = async (file) => {
    const response = await fetch(base + file)
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`)
    return response.arrayBuffer()
  }
  try {
    const [json, mesh, bones, pose] = await Promise.all(
      ['avatar.json', 'avatar.mesh.bin', 'avatar.bones.bin', 'avatar.pose.bin'].map(bytes)
    )
    // The pose file is little-endian float32, read with an explicit byte
    // order like the mesh format.
    const view = new DataView(pose)
    return {
      info: JSON.parse(new TextDecoder().decode(json)),
      mesh: decodeMesh(mesh),
      bones: new Uint8Array(bones),
      pose: Float32Array.from({ length: pose.byteLength / 4 }, (_, i) => view.getFloat32(i * 4, true)),
    }
  } catch (error) {
    console.error(`[client] The avatar could not be loaded (${error.message}); players are drawn as capsules. Run "npm run bake".`)
    return null
  }
}

/** The baked mesh as a Three.js geometry with the per-vertex attributes the shader reads. */
function figureGeometry({ info, mesh, bones }) {
  const { positions, materials } = mesh
  const corners = positions.length / 3
  const normals = new Float32Array(corners * 3)
  const entries = new Float32Array(corners)
  const boneOfCorner = new Float32Array(corners)
  const tints = new Float32Array(corners)

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let triangle = 0; triangle < materials.length; triangle++) {
    // The face normal: triangles are counter-clockwise seen from outside.
    a.fromArray(positions, triangle * 9)
    b.fromArray(positions, triangle * 9 + 3).sub(a)
    c.fromArray(positions, triangle * 9 + 6).sub(a)
    b.cross(c).normalize()
    for (let corner = triangle * 3; corner < triangle * 3 + 3; corner++) {
      b.toArray(normals, corner * 3)
      entries[corner] = materials[triangle]
      boneOfCorner[corner] = bones[triangle]
      tints[corner] = materials[triangle] === info.playerMaterial ? 1 : 0
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('entry', new THREE.BufferAttribute(entries, 1))
  geometry.setAttribute('bone', new THREE.BufferAttribute(boneOfCorner, 1))
  geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 1))
  return geometry
}

/** The collision capsule standing on the instance's origin, with a nose along +Z (forward at yaw 0). */
function capsuleGeometry() {
  // CapsuleGeometry takes the radius and the LENGTH of the straight section,
  // which is twice Rapier's half-height.
  const capsule = new THREE.CapsuleGeometry(PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT * 2, 4, 8)
  const nose = new THREE.BoxGeometry(0.06, 0.06, 1).translate(0, 0, PLAYER_CAPSULE_RADIUS + 0.5)
  return mergeGeometries([capsule, nose]).translate(0, FEET_BELOW_CENTRE, 0)
}

/**
 * @param {THREE.Scene} scene
 * @param {Awaited<ReturnType<typeof loadAvatar>>} data  the baked avatar, or null to draw capsules only
 */
export function createAvatars(scene, data) {
  // Per-instance data, shared by both meshes and rewritten every frame.
  const dynamic = (itemSize) =>
    new THREE.InstancedBufferAttribute(new Float32Array(AVATAR_CAPACITY * itemSize), itemSize).setUsage(THREE.DynamicDrawUsage)
  const matrices = dynamic(16)
  const colors = dynamic(3)
  const playerEntries = dynamic(1)
  const rows = dynamic(1)

  const meshes = []
  function addMesh(geometry, material) {
    const mesh = new THREE.InstancedMesh(geometry, material, AVATAR_CAPACITY)
    mesh.instanceMatrix = matrices
    mesh.instanceColor = colors
    mesh.count = 0
    // Three.js culls an InstancedMesh by a bounding sphere it computes once;
    // these instances move every frame, so leave the clipping to the GPU.
    mesh.frustumCulled = false
    scene.add(mesh)
    meshes.push(mesh)
    return mesh
  }

  // White wireframe, tinted per instance by instanceColor.
  const capsules = addMesh(capsuleGeometry(), new THREE.MeshBasicMaterial({ wireframe: true }))

  // The world's light (see COLOUR AND LIGHT): client/world.js builds the
  // world's materials on these very uniform objects and writes them.
  const lighting = createLightUniforms()
  // The palette's player entries; without a baked avatar there is no
  // colormap lookup, and a figure keeps the colour it was given.
  const choices = data?.info.playerEntries ?? []

  let figures = null
  let clips = null // { idle, run, fall }: each { name, firstFrame, frameCount, duration }
  let runCycleMetres = 0
  if (data) {
    clips = {}
    for (const name of ['idle', 'run', 'fall']) {
      clips[name] = data.info.clips.find((clip) => clip.name === name)
      if (!clips[name]) throw new Error(`the baked avatar has no "${name}" clip; run "npm run bake"`)
    }
    // One cycle of the run is made for this much ground at full speed
    // (assets/avatar/animations.js: duration = stride / MOVEMENT_SPEED).
    runCycleMetres = MOVEMENT_SPEED * clips.run.duration

    // Float texels read one by one with texelFetch: no filtering, no mipmaps
    // (the DataTexture defaults).
    const { width, height } = data.info.pose
    const poseTexture = new THREE.DataTexture(data.pose, width, height, THREE.RGBAFormat, THREE.FloatType)
    poseTexture.needsUpdate = true

    const geometry = figureGeometry(data)
    geometry.setAttribute('poseRow', rows)
    geometry.setAttribute('playerEntry', playerEntries)
    figures = addMesh(geometry, new THREE.ShaderMaterial({
      // The world's modes (client/world.js keeps them in step).
      defines: { LIGHTING: 0, GRAIN: 1, FOG: 1 },
      uniforms: { poseTexture: { value: poseTexture }, ...lighting },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    }))
  }

  let count = 0
  let frameSeconds = 0

  // Reused by draw(); allocating three objects per player per frame would
  // only feed the garbage collector.
  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3(1, 1, 1)

  /** Set a figure's colour to the player entry nearest to `color`. */
  function setColor(figure, color) {
    const chosen = choices.length > 0 ? nearestPlayerEntry(color, choices) : { index: 0, color }
    figure.entry = chosen.index
    figure.color.set(chosen.color)
  }

  /**
   * Move a figure along by one frame: which way it faces, and (with the baked
   * figure) its clip, its phase and its row.
   */
  function advance(figure, x, z, yaw, falling) {
    const dx = figure.x === null ? 0 : x - figure.x
    const dz = figure.z === null ? 0 : z - figure.z
    if (figure.facing === null) figure.facing = yaw
    figure.x = x
    figure.z = z
    // A frame that took no time (two frames inside one tick of a coarse
    // browser clock) has no speed to judge by; keep the pose.
    if (frameSeconds <= 0) return

    const moved = Math.hypot(dx, dz)
    // A jump faster than any run is a respawn or a snapped correction.
    const ran = moved > TELEPORT_SPEED * frameSeconds ? 0 : moved
    const running = ran > RUN_MIN_SPEED * frameSeconds
    // Forward is (sin yaw, 0, cos yaw) (shared/orientation.js).
    turn(figure, running ? Math.atan2(dx, dz) : yaw)
    if (clips) animate(figure, ran, running, falling)
  }

  /** Turn a figure a frame's worth toward `target` (see WHICH WAY IT FACES). */
  function turn(figure, target) {
    const share = 1 - Math.exp(-frameSeconds / TURN_SECONDS)
    figure.facing = wrapAngle(figure.facing + wrapAngle(target - figure.facing) * share)
  }

  /** Choose a figure's clip, advance its phase and set its row, for a frame in which it ran `ran` metres. */
  function animate(figure, ran, running, falling) {
    figure.airSeconds = falling ? figure.airSeconds + frameSeconds : 0
    const clip =
      figure.airSeconds > FALL_AFTER ? clips.fall
      : running ? clips.run
      : clips.idle
    const progress = clip === clips.run ? ran / runCycleMetres : frameSeconds / clip.duration
    figure.phase = (figure.phase + progress) % 1 // every clip loops
    figure.clip = clip.name
    figure.row = clip.firstFrame + Math.floor(figure.phase * clip.frameCount)
  }

  return {
    /** The light uniforms (createLightUniforms()); client/world.js lights the world with these same objects. */
    lighting,

    /** The figures' material, whose LIGHTING, GRAIN and FOG defines follow the world's; null without a baked avatar. */
    litMaterial: figures?.material ?? null,

    /**
     * The state of one player's figure. Keep it for as long as the player
     * exists and pass it to draw() every frame.
     * @param {THREE.ColorRepresentation} color  any colour; the nearest player entry is used
     */
    createFigure(color) {
      const figure = {
        color: new THREE.Color(), // the player entry's colour; change it with setColor()
        entry: 0,                 // its palette index
        clip: 'idle',
        // A random start, so a standing crowd does not breathe in step.
        phase: Math.random(),
        row: 0,
        airSeconds: 0,
        x: null, // where it was drawn last, to measure how far it moved
        z: null,
        facing: null, // the yaw it is drawn with (see WHICH WAY IT FACES); null until first drawn
      }
      setColor(figure, color)
      return figure
    },

    /** Give a figure another colour (the welcome message assigns the local player's). */
    setColor,

    /**
     * Start a frame: nobody is drawn until draw() says so.
     * @param {number} seconds  how long ago the previous frame started
     */
    beginFrame(seconds) {
      frameSeconds = seconds
      count = 0
      for (const mesh of meshes) mesh.count = 0
    },

    /**
     * Draw one player this frame. Call it once per player per frame.
     *
     * @param {ReturnType<this['createFigure']>} figure
     * @param {number} x  the centre of the player's capsule, as on the wire
     * @param {number} y
     * @param {number} z
     * @param {number} yaw      the player's (camera's) yaw, 0 faces +Z
     *                          (shared/orientation.js); the figure faces it
     *                          when standing, and its way when moving
     * @param {boolean} falling  the player is in the air (its vertical velocity is not 0)
     */
    draw(figure, x, y, z, yaw, falling) {
      advance(figure, x, z, yaw, falling)
      // More players than instances: the rest are not drawn.
      if (count === AVATAR_CAPACITY) return

      position.set(x, y - FEET_BELOW_CENTRE, z)
      matrix.compose(position, orientationFromYawPitch(figure.facing, 0), scale).toArray(matrices.array, count * 16)
      figure.color.toArray(colors.array, count * 3)
      playerEntries.array[count] = figure.entry
      rows.array[count] = figure.row
      count++
      for (const mesh of meshes) mesh.count = count
      matrices.needsUpdate = colors.needsUpdate = playerEntries.needsUpdate = rows.needsUpdate = true
    },

    /** Figures (true) or capsules (false). Without a baked avatar it is always capsules. */
    showFigures(on) {
      if (figures) figures.visible = on
      capsules.visible = !(on && figures)
    },

    /** For window.debugState: whether the baked figure is in use, and how many players this frame drew. */
    stats() {
      return { figures: Boolean(figures?.visible), drawn: count }
    },
  }
}

/**
 * Register the `avatars` feature (figures on, capsules off) and start every
 * frame with an empty crowd.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {ReturnType<typeof createAvatars>} context.avatars
 * @param {(listener: (timings: { frameMs: number }) => void) => void} context.onFrame
 */
export function registerAvatars({ features, avatars, onFrame }) {
  features.boolean('avatars', true, avatars.showFigures)
  // onFrame listeners run at the start of a frame, before the loop draws the
  // local player and the remote players; frameMs is the time since the
  // previous frame started, which is how long the drawn positions had to move.
  onFrame(({ frameMs }) => avatars.beginFrame(frameMs / 1000))
}
