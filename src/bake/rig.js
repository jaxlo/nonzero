// The character rig: joints, forward kinematics, and the baked pose texture
// (design.md D12 and A4).
//
// WHY IT IS BUILT THIS WAY
// Characters are written as code by a language model, and skin weights are
// the part of rigging a model cannot write. So binding is rigid: every vertex
// follows exactly ONE bone, like the parts of an action figure. All players
// are drawn in one instanced draw call, so the animation cannot be computed
// per player in JavaScript either. Instead the bake samples every animation
// into one small float texture, and the vertex shader looks up "my bone, this
// instance's clip and frame" there. This module is the maths behind that
// texture; it draws nothing and knows nothing about SDFs or shaders.
//
// THE RIG
// A rig is a list of joints, each { name, parent, offset }:
// - `parent` is the name of a joint declared EARLIER in the list, or null for
//   a root. Parents-first order lets one forward loop do all the kinematics.
// - `offset` is the joint's position relative to its parent in the bind
//   pose, in metres. For a root it is the position in character space.
// A "bone" is the rigid part that moves with a joint, so bones and joints
// share names and indices (the index is the position in the list).
//
// Character space: +Y up, the character faces +Z, its left hand is on +X
// (its right is -X, as in shared/orientation.js at yaw 0), and the origin is
// on the ground between the feet. The player capsule is 2 m tall, so the
// renderer places this origin 1 m below the capsule centre.
//
// The bind pose is the pose in which every joint rotation is the identity.
// Body parts are modelled in that pose, directly in character space.
//
// A POSE
//   { rotations: { jointName: [x, y, z, w], ... }, root: [x, y, z] }
// `rotations` are LOCAL: each one turns its joint, and everything below it,
// relative to the parent. Joints left out keep the identity. `root` is an
// optional offset in metres added to every root joint (a run's bounce).
// An unknown joint name, or any field other than these two, is an error.
// An animation is a pure function (phase) => pose (see sampleAnimations).
//
// FORWARD KINEMATICS (solvePose)
// Walking the list parents-first:
//   worldRotation[i] = worldRotation[parent] * localRotation[i]
//   position[i]      = position[parent] + worldRotation[parent] * offset[i]
// A bind-pose point v on bone i sits at (v - bindPosition[i]) from its joint,
// and the bone has turned by worldRotation[i], so it ends up at
//   position[i] + worldRotation[i] * (v - bindPosition[i])  =  q * v + t
// with q = worldRotation[i] and t = position[i] - q * bindPosition[i].
// That (q, t) pair per bone is everything a rigid vertex needs, and in the
// bind pose it is exactly (identity, zero).
//
// THE POSE TEXTURE (sampleAnimations). A shader author needs only this part.
//
//   RGBA float texture, 4 floats per texel, read with texelFetch (no
//   filtering, no mipmaps).
//   width  = 2 * bones      two texels per bone
//   height = frames         one row per sampled frame, all clips stacked
//
//   texel (2 * bone,     row) = (qx, qy, qz, qw)   unit quaternion, qw >= 0
//   texel (2 * bone + 1, row) = (tx, ty, tz, 0)    metres, character space
//
//   As a flat array: data[(row * width + 2 * bone + k) * 4 + channel], k = 0
//   for the quaternion and 1 for the translation.
//
//   A bind-pose vertex `v` of that bone goes to, in character space:
//     p = v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v) + t
//   A direction (a face normal) takes the same rotation without the "+ t".
//   The instance transform (the player's yaw, then its position) comes after.
//
//   Rows: clip c owns rows firstFrame .. firstFrame + frameCount - 1 (see
//   the returned `clips`). For a clip at phase p in [0, 1):
//     looping:  row = firstFrame + floor(p * frameCount). Frame i was sampled
//               at phase i / frameCount, so the frame after the last one is
//               the first one again; nothing is stored twice.
//     one-shot: frame i was sampled at phase i / (frameCount - 1), so the
//               last row is the end pose; clamp instead of wrapping.
//   `duration` is the length of one cycle in seconds, copied from the clip:
//   the runtime advances phase by dt / duration.
//
//   Blending two rows (two clips for a cross-fade, or neighbouring frames):
//   pose the vertex with EACH row using the formula above, then mix the two
//   points: p = mix(pA, pB, k). For a normal, mix the two rotated normals
//   and normalize. That is still four texel fetches per vertex (A4).
//   Do NOT mix the two quaternions and the two translations and pose once.
//   `t` is measured from the character's origin, not from the bone's own
//   joint, so a mixed (q, t) is not a pose between the two: half way through
//   a fade from idle to fall it draws the upper arm 0.7 m from the shoulder.
//   Mixing posed points keeps every joint closed, because in each row the
//   two bones that meet at a joint put it in the same place. The price is
//   that a part gets shorter in the middle of a fade between very different
//   poses (an arm going from hanging to raised drops to half its length), so
//   keep cross-fades short.
//   q and -q are the same rotation; the bake stores the one with qw >= 0.
//
// Everything here is deterministic: no randomness, no clock, no shared
// mutable state (design.md D8, R6).

import { quatMultiply, quatNormalize, quatRotate } from './quat.js'

// Two texels per bone (quaternion, translation), four floats per texel.
const TEXELS_PER_BONE = 2
const FLOATS_PER_TEXEL = 4

/**
 * Validate a joint list and precompute what the kinematics needs.
 *
 * @param {{ name: string, parent: string|null, offset: number[] }[]} joints
 * @returns {{
 *   names: string[],            joint name by index
 *   parents: number[],          parent index by index, -1 for a root
 *   offsets: number[][],        offset from the parent in the bind pose
 *   bindPositions: number[][],  character-space position in the bind pose
 *   index: Map<string, number>, joint name to index
 * }}
 */
export function createRig(joints) {
  const rig = { names: [], parents: [], offsets: [], bindPositions: [], index: new Map() }
  for (const { name, parent, offset } of joints) {
    if (rig.index.has(name)) throw new Error(`rig: joint "${name}" is declared twice`)
    if (offset?.length !== 3 || !offset.every(Number.isFinite)) {
      throw new Error(`rig: joint "${name}" needs an offset of three numbers`)
    }
    let parentIndex = -1
    let position = offset
    if (parent != null) {
      parentIndex = rig.index.get(parent)
      if (parentIndex === undefined) {
        throw new Error(`rig: joint "${name}" has parent "${parent}", which must be declared before it`)
      }
      const base = rig.bindPositions[parentIndex]
      position = [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]]
    }
    rig.index.set(name, rig.names.length)
    rig.names.push(name)
    rig.parents.push(parentIndex)
    rig.offsets.push([...offset])
    rig.bindPositions.push([...position])
  }
  return rig
}

/**
 * Forward kinematics: turn a pose (local rotations) into one rigid transform
 * per bone, relative to the bind pose. See the header for the derivation.
 *
 * @param {ReturnType<typeof createRig>} rig
 * @param {{ rotations?: Record<string, number[]>, root?: number[] }} [pose]
 * @returns {{ q: number[][], t: number[][], joints: number[][] }} per bone:
 *   the rotation `q` and translation `t` that move a bind-pose point to
 *   q * v + t, and the posed position of the joint itself.
 */
export function solvePose(rig, pose = {}) {
  // A misspelt field ("rotation", "offset") would otherwise be ignored, and
  // the clip would bake as the bind pose without a word.
  for (const field of Object.keys(pose)) {
    if (field !== 'rotations' && field !== 'root') throw new Error(`rig: pose has unknown field "${field}"`)
  }
  const count = rig.names.length
  const local = new Array(count).fill(null)
  for (const [name, rotation] of Object.entries(pose.rotations ?? {})) {
    const i = rig.index.get(name)
    // A misspelt joint name would otherwise be a limb that silently never moves.
    if (i === undefined) throw new Error(`rig: pose rotates unknown joint "${name}"`)
    // Normalised here so a slightly off-unit quaternion cannot scale a bone.
    local[i] = quatNormalize(rotation)
  }
  const root = pose.root ?? [0, 0, 0]

  const q = []
  const t = []
  const joints = []
  for (let i = 0; i < count; i++) {
    const parent = rig.parents[i]
    const offset = rig.offsets[i]
    if (parent < 0) {
      q.push(local[i] ?? [0, 0, 0, 1])
      joints.push([offset[0] + root[0], offset[1] + root[1], offset[2] + root[2]])
    } else {
      q.push(local[i] ? quatMultiply(q[parent], local[i]) : q[parent])
      const arm = quatRotate(q[parent], offset)
      const base = joints[parent]
      joints.push([base[0] + arm[0], base[1] + arm[1], base[2] + arm[2]])
    }
    const bind = quatRotate(q[i], rig.bindPositions[i])
    t.push([joints[i][0] - bind[0], joints[i][1] - bind[1], joints[i][2] - bind[2]])
  }
  return { q, t, joints }
}

/** Where the bind-pose point `v` of a bone ends up: q * v + t. */
export function applyBone(q, t, v) {
  const r = quatRotate(q, v)
  return [r[0] + t[0], r[1] + t[1], r[2] + t[2]]
}

/**
 * Sample every clip into the pose texture described in the header.
 *
 * A clip is { name, loop, duration, pose }: `pose` is a pure function of the
 * phase that returns a pose, `loop` says whether the phase wraps, `duration`
 * is the length of one cycle in seconds. A looping clip is sampled at phases
 * 0, 1/n, ... (n-1)/n, so its pose function must give the same pose at 1 as
 * at 0; a one-shot clip is sampled at 0, 1/(n-1), ... 1.
 *
 * @param {ReturnType<typeof createRig>} rig
 * @param {{ name: string, loop: boolean, duration: number, pose: (phase: number) => object }[]} clips
 * @param {number} framesPerClip rows per clip, the same for every clip
 * @returns {{
 *   data: Float32Array,
 *   frames: number,   rows in total
 *   bones: number,
 *   clips: { name: string, firstFrame: number, frameCount: number, loop: boolean, duration: number }[],
 *   layout: { width: number, height: number, texelsPerBone: number, floatsPerTexel: number },
 * }}
 */
export function sampleAnimations(rig, clips, framesPerClip) {
  if (!Number.isInteger(framesPerClip) || framesPerClip < 1) {
    throw new Error(`rig: framesPerClip must be a positive integer, got ${framesPerClip}`)
  }
  const bones = rig.names.length
  const frames = clips.length * framesPerClip
  const width = bones * TEXELS_PER_BONE
  const data = new Float32Array(frames * width * FLOATS_PER_TEXEL)

  const records = clips.map((clip, clipIndex) => {
    // The runtime divides by the duration to advance the phase.
    if (!(clip.duration > 0)) throw new Error(`rig: clip "${clip.name}" needs a duration in seconds above 0`)
    const firstFrame = clipIndex * framesPerClip
    for (let frame = 0; frame < framesPerClip; frame++) {
      const phase = clip.loop ? frame / framesPerClip : frame / Math.max(1, framesPerClip - 1)
      const pose = clip.pose(phase)
      // A pose function that forgets its `return` would bake as the bind pose.
      if (pose == null) throw new Error(`rig: clip "${clip.name}" returned no pose at phase ${phase}`)
      const { q, t } = solvePose(rig, pose)
      for (let bone = 0; bone < bones; bone++) {
        // q and -q are the same rotation; store the one with w >= 0 so that
        // each rotation has exactly one stored form.
        const sign = q[bone][3] < 0 ? -1 : 1
        const texel = [
          q[bone][0] * sign, q[bone][1] * sign, q[bone][2] * sign, q[bone][3] * sign,
          t[bone][0], t[bone][1], t[bone][2], 0,
        ]
        // NaN here means a pose function returned a broken quaternion or
        // offset. Stop the bake: in the texture it would be an invisible limb.
        if (!texel.every(Number.isFinite)) {
          throw new Error(`rig: clip "${clip.name}" at phase ${phase} gives a non-finite transform for "${rig.names[bone]}"`)
        }
        data.set(texel, ((firstFrame + frame) * width + bone * TEXELS_PER_BONE) * FLOATS_PER_TEXEL)
      }
    }
    return { name: clip.name, firstFrame, frameCount: framesPerClip, loop: Boolean(clip.loop), duration: clip.duration }
  })

  return {
    data,
    frames,
    bones,
    clips: records,
    layout: { width, height: frames, texelsPerBone: TEXELS_PER_BONE, floatsPerTexel: FLOATS_PER_TEXEL },
  }
}
