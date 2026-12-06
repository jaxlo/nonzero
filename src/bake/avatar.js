// The avatar bake: body parts and a skeleton in, one mesh with a bone index
// per triangle and the pose texture out (design.md D12, A4).
//
// The avatar is not an asset like a boulder. A boulder is one SDF tree that
// becomes one mesh. The avatar is one mesh PER BONE (assets/avatar/parts.js),
// because binding is rigid: every triangle follows exactly one bone, and the
// simplest way to know which is to keep each bone's part apart. The parts
// are written as triangles directly (lofts from thin.js, for crisp facets;
// design.md D26), so there is nothing to mesh here: this module concatenates
// them while remembering which bone each triangle came from, and samples
// the clips.
//
// What bakeAvatar returns:
//
//   mesh      { positions, materials }: the whole figure in its bind pose, in
//             the contract every mesh here follows (nine floats and one
//             palette index per triangle, counter-clockwise from outside)
//   bones     Uint8Array, one bone index per triangle (an index into the
//             rig's joint list). Kept beside the mesh, not inside it, so the
//             mesh still goes through every function that takes a mesh.
//   pose      the pose texture and its clip table, straight from
//             sampleAnimations() in rig.js, whose header documents the layout
//   info      what the client needs to know besides those three arrays, as
//             plain data for a JSON file:
//               triangles       how many
//               bones           the bone names, by index
//               pose            { width, height } of the pose texture, texels
//               clips           [{ name, firstFrame, frameCount, loop, duration }]
//               colors          { paletteIndex: '#rrggbb' } for every material
//                               the figure uses. The client must not import
//                               the palette (src/bake/ is build-time only),
//                               so the few colours it needs travel with it.
//               playerMaterial  the palette index that the avatar shader
//                               replaces with the player's own colour (the suit)
//               playerEntries   [{ index, color: '#rrggbb' }] for every
//                               player.* entry of the palette: the colours a
//                               player can have, and where the colormap
//                               holds their light (client/avatars.js)
//               skinMaterial    the palette index replaced by the player's skin tone
//               skinEntries     the same list for the skin.* entries
//
// Parts overlap at the joints on purpose (see parts.js), so the figure is
// closed pieces that pass through each other, not one closed
// surface. Hidden triangles inside the overlaps are left in: removing them
// would open holes as soon as a limb moves.
//
// poseMesh() applies one row of the pose texture to the mesh on the CPU,
// with the same formula the vertex shader uses. It exists so that a pose can
// be drawn by the preview rasteriser and checked in tests without a browser.
//
// No file is read or written here; scripts/bake-avatar.mjs does that.

import { PALETTE, materialIndex } from './palette.js'
import { applyBone, sampleAnimations } from './rig.js'
import { mergeMeshes } from './thin.js'

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`

/** [{ index, color }] for every palette entry whose name starts with `prefix`. */
const entriesNamed = (prefix) => PALETTE.flatMap(({ name, color }, index) => (
  name.startsWith(prefix) ? [{ index, color: hex(color) }] : []
))

/**
 * @param {object} avatar
 * @param {ReturnType<import('./rig.js').createRig>} avatar.rig
 * @param {Record<string, { positions: Float32Array, materials: Uint8Array }>} avatar.parts
 *   bone name -> mesh in the bind pose; a bone may have none
 * @param {object[]} avatar.clips                see sampleAnimations() in rig.js
 * @param {number} avatar.framesPerClip
 * @returns {{ mesh: { positions: Float32Array, materials: Uint8Array }, bones: Uint8Array, pose: object, info: object }}
 *   see the header
 */
export function bakeAvatar({ rig, parts, clips, framesPerClip }) {
  for (const name of Object.keys(parts)) {
    // A misspelt bone name would otherwise be a body part that is silently missing.
    if (!rig.index.has(name)) throw new Error(`avatar: there is a part for "${name}", which is not a bone of the rig`)
  }
  // The bone index is stored in a byte; 256 bones is far beyond any figure
  // that is drawn 200 times a frame.
  if (rig.names.length > 256) throw new Error('avatar: more than 256 bones do not fit the one-byte bone index')

  const meshes = []
  const boneOfTriangle = []
  rig.names.forEach((name, bone) => {
    const mesh = parts[name]
    if (!mesh) return
    meshes.push(mesh)
    for (let i = 0; i < mesh.materials.length; i++) boneOfTriangle.push(bone)
  })

  const mesh = mergeMeshes(meshes)
  const pose = sampleAnimations(rig, clips, framesPerClip)
  const colors = {}
  for (const index of new Set(mesh.materials)) {
    colors[index] = hex(PALETTE[index].color)
  }
  const info = {
    triangles: mesh.materials.length,
    bones: rig.names,
    pose: { width: pose.layout.width, height: pose.layout.height },
    clips: pose.clips,
    colors,
    playerMaterial: materialIndex('player'),
    playerEntries: entriesNamed('player.'),
    skinMaterial: materialIndex('skin'),
    skinEntries: entriesNamed('skin.'),
  }
  return { mesh, bones: Uint8Array.from(boneOfTriangle), pose, info }
}

/**
 * The mesh as it stands in one row of the pose texture: every corner of a
 * triangle moved by its bone's transform, p = q * v + t (rig.js).
 *
 * @param {{ positions: Float32Array, materials: Uint8Array }} mesh  in the bind pose; not modified
 * @param {Uint8Array} bones  one bone index per triangle
 * @param {{ data: Float32Array, layout: { width: number } }} pose  from sampleAnimations()
 * @param {number} row        which row of the texture (the `clips` table says which rows a clip owns)
 * @returns {{ positions: Float32Array, materials: Uint8Array }}
 */
export function poseMesh(mesh, bones, pose, row) {
  const positions = new Float32Array(mesh.positions.length)
  for (let corner = 0; corner < positions.length / 3; corner++) {
    const bone = bones[Math.floor(corner / 3)]
    // Two texels of four floats per bone: the quaternion, then the translation.
    const at = (row * pose.layout.width + bone * 2) * 4
    const q = pose.data.subarray(at, at + 4)
    const t = pose.data.subarray(at + 4, at + 7)
    positions.set(applyBone(q, t, mesh.positions.subarray(corner * 3, corner * 3 + 3)), corner * 3)
  }
  return { positions, materials: mesh.materials }
}
