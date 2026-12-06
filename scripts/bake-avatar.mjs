// The avatar stage of the bake: writes the player figure and its animations
// into public/baked/avatar/. scripts/bake.mjs calls bakeAvatarFiles() after
// the assets; `npm run bake` is still the one command.
//
// The work itself is src/bake/avatar.js (bakeAvatar: parts and skeleton in,
// mesh, bone indices and pose texture out). This file only gathers the
// avatar's source modules from assets/avatar/ and writes the results.
//
// What is written, all in <outDir>/avatar/:
//
//   avatar.mesh.bin    the figure in its bind pose (src/shared/mesh-format.js)
//   avatar.bones.bin   one byte per triangle, in the mesh's triangle order:
//                      the index of the bone the triangle moves with. A
//                      second small file and not a new field in the mesh
//                      format, so that format stays as it is for every other
//                      mesh.
//   avatar.pose.bin    the pose texture: width * height texels of four
//                      little-endian float32 each, row after row, nothing
//                      else. The header of src/bake/rig.js gives the layout
//                      and the formula a shader needs.
//   avatar.json        `info` from bakeAvatar (texture size, clip table, bone
//                      names, the colours of the materials used, which
//                      materials are the player's colour and skin), plus
//                      the mesh report of the bind pose
//   avatar.png         the bind pose, as the usual four-view sheet
//   avatar.<clip>.png  one sheet per clip: four moments of it (phases 0,
//                      1/4, 1/2 and 3/4) standing in a diagonal row, the
//                      first nearest the origin, each 1.5 m further along +X
//                      and -Z. On the diagonal no figure hides another in
//                      any of the four views.
//
// The pictures are the feedback loop of design.md A6 for the figure: open
// them after changing a part or a clip. Limbs must stay attached, the figure
// faces +Z (the shirt and tie), and in `idle` and `run` the feet reach the
// ground line.
//
// There is no cache: the whole stage takes about 0.3 s, most of it drawing
// the pictures.

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { CLIPS, FRAMES_PER_CLIP } from '../assets/avatar/animations.js'
import { PARTS } from '../assets/avatar/parts.js'
import { RIG } from '../assets/avatar/skeleton.js'
import { bakeAvatar, poseMesh } from '../src/bake/avatar.js'
import { paletteRGB } from '../src/bake/palette.js'
import { renderViews } from '../src/bake/preview.js'
import { analyseMesh } from '../src/bake/report.js'
import { mergeMeshes, transformMesh } from '../src/bake/thin.js'
import { encodeMesh } from '../src/shared/mesh-format.js'

// How many moments of a clip its sheet shows, and how far apart they stand.
const SHEET_POSES = 4
const SHEET_SPACING = 1.5 // metres along +X and along -Z

/**
 * Bake the avatar into `<outDir>/avatar/`.
 *
 * @param {string} outDir  the bake's output directory (public/baked)
 * @returns {Promise<{ name: string, skipped: boolean, triangles: number, seconds: number, warnings: string[] }>}
 *   the same shape as one result of bakeAll() in scripts/bake.mjs
 */
export async function bakeAvatarFiles(outDir) {
  const started = performance.now()
  const dir = path.join(outDir, 'avatar')
  await mkdir(dir, { recursive: true })

  const { mesh, bones, pose, info } = bakeAvatar({ rig: RIG, parts: PARTS, clips: CLIPS, framesPerClip: FRAMES_PER_CLIP })

  // Written through a DataView with an explicit byte order, like the mesh
  // format, so the file does not depend on the machine that baked it.
  const poseBytes = new Uint8Array(pose.data.length * 4)
  const view = new DataView(poseBytes.buffer)
  pose.data.forEach((value, i) => view.setFloat32(i * 4, value, true))

  const palette = paletteRGB()
  await writeFile(path.join(dir, 'avatar.mesh.bin'), encodeMesh(mesh))
  await writeFile(path.join(dir, 'avatar.bones.bin'), bones)
  await writeFile(path.join(dir, 'avatar.pose.bin'), poseBytes)
  await writeFile(path.join(dir, 'avatar.png'), renderViews(mesh, { paletteRGB: palette }))
  for (const clip of pose.clips) {
    const moments = []
    for (let i = 0; i < SHEET_POSES; i++) {
      const row = clip.firstFrame + Math.floor((i * clip.frameCount) / SHEET_POSES)
      const offset = [i * SHEET_SPACING, 0, -i * SHEET_SPACING]
      moments.push(transformMesh(poseMesh(mesh, bones, pose, row), { translate: offset }))
    }
    await writeFile(path.join(dir, `avatar.${clip.name}.png`), renderViews(mergeMeshes(moments), { paletteRGB: palette }))
  }
  const json = { ...info, report: analyseMesh(mesh) }
  await writeFile(path.join(dir, 'avatar.json'), JSON.stringify(json, null, 2) + '\n')

  // No mesher, so no thin-feature warnings; the field is there for bake.mjs.
  return { name: 'avatar', skipped: false, triangles: info.triangles, seconds: (performance.now() - started) / 1000, warnings: [] }
}
