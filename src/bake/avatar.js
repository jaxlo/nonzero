// The avatar bake: body parts and a skeleton in, one mesh with a bone index
// per triangle and the pose texture out (design.md D12, A4).
//
// The avatar is not an asset like a boulder. A boulder is one SDF tree that
// becomes one mesh. The avatar is one tree PER BONE (assets/avatar/parts.js),
// because binding is rigid: every triangle follows exactly one bone, and the
// simplest way to know which is to mesh each bone's part by itself. So this
// module meshes the parts one at a time, through the same step every asset
// goes through (asset.js), merges the flat areas of each (simplify-planar.js;
// a crowd of 200 is drawn every frame, so triangles count), and concatenates
// the results while remembering which bone each triangle came from.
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
//                               replaces with the player's own colour
//               playerEntries   [{ index, color: '#rrggbb' }] for every
//                               player.* entry of the palette: the colours a
//                               player can have, and where the colormap
//                               holds their light (client/avatars.js)
//   warnings  thin-feature warnings from the parts, prefixed with the bone
//
// Parts overlap at the joints on purpose (see parts.js), so the figure is
// thirteen closed pieces that pass through each other, not one closed
// surface. Hidden triangles inside the overlaps are left in: removing them
// would open holes as soon as a limb moves.
//
// poseMesh() applies one row of the pose texture to the mesh on the CPU,
// with the same formula the vertex shader uses. It exists so that a pose can
// be drawn by the preview rasteriser and checked in tests without a browser.
//
// No file is read or written here; scripts/bake-avatar.mjs does that.

import { bakeAsset } from './asset.js'
import { PALETTE, materialIndex } from './palette.js'
import { applyBone, sampleAnimations } from './rig.js'
import { simplifyPlanar } from './simplify-planar.js'
import { mergeMeshes } from './thin.js'

/**
 * @param {object} avatar
 * @param {ReturnType<import('./rig.js').createRig>} avatar.rig
 * @param {Record<string, object>} avatar.parts  bone name -> SDF tree in the bind pose; a bone may have none
 * @param {number} avatar.cellSize               grid cell for meshing the parts, metres
 * @param {object[]} avatar.clips                see sampleAnimations() in rig.js
 * @param {number} avatar.framesPerClip
 * @returns {{ mesh: { positions: Float32Array, materials: Uint8Array }, bones: Uint8Array, pose: object, info: object, warnings: string[] }}
 *   see the header
 */
export function bakeAvatar({ rig, parts, cellSize, clips, framesPerClip }) {
  for (const name of Object.keys(parts)) {
    // A misspelt bone name would otherwise be a body part that is silently missing.
    if (!rig.index.has(name)) throw new Error(`avatar: there is a part for "${name}", which is not a bone of the rig`)
  }
  // The bone index is stored in a byte; 256 bones is far beyond any figure
  // that is drawn 200 times a frame.
  if (rig.names.length > 256) throw new Error('avatar: more than 256 bones do not fit the one-byte bone index')

  const meshes = []
  const boneOfTriangle = []
  const warnings = []
  rig.names.forEach((name, bone) => {
    if (!parts[name]) return
    // Soft on purpose: the rounding of every edge by about half a cell IS the
    // figure's bevel (assets/avatar/parts.js, "The look"). A soft mesh is not
    // simplified by the mesher, so the flat faces are merged here. Meshed
    // sharp, the figure is plain boxes: 180 triangles instead of 1364.
    const baked = bakeAsset({ cellSize, soft: true, build: () => parts[name] })
    const mesh = simplifyPlanar(baked.mesh)
    meshes.push(mesh)
    for (let i = 0; i < mesh.materials.length; i++) boneOfTriangle.push(bone)
    warnings.push(...baked.warnings.map((warning) => `${name}: ${warning}`))
  })

  const mesh = mergeMeshes(meshes)
  const pose = sampleAnimations(rig, clips, framesPerClip)
  const colors = {}
  for (const index of new Set(mesh.materials)) {
    colors[index] = `#${PALETTE[index].color.toString(16).padStart(6, '0')}`
  }
  const info = {
    triangles: mesh.materials.length,
    bones: rig.names,
    pose: { width: pose.layout.width, height: pose.layout.height },
    clips: pose.clips,
    colors,
    playerMaterial: materialIndex('player'),
    playerEntries: PALETTE.flatMap(({ name, color }, index) => (
      name.startsWith('player.') ? [{ index, color: `#${color.toString(16).padStart(6, '0')}` }] : []
    )),
  }
  return { mesh, bones: Uint8Array.from(boneOfTriangle), pose, info, warnings }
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
