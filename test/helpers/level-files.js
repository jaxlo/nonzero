// Writes the two files of a baked level into a directory, so a test can give
// a server (or a fake fetch) a level without running the bake. The file names
// and the JSON fields are the ones the scene bake writes:
//   <name>.col.bin   the collision mesh (shared/mesh-format.js)
//   <name>.json      { name, bounds, spawns, ladders, points, cameraViews }
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { encodeMesh } from '../../src/shared/mesh-format.js'
import { createLevel } from '../../src/shared/level.js'
import { boxesToMesh } from './mesh-level.js'

/**
 * @param {string} directory  created if it does not exist
 * @param {string} name       the scene's name
 * @param {object} content
 * @param {object[]} content.boxes   as in test/helpers/level.js
 * @param {{x:number, y:number, z:number, yaw:number}[]} [content.spawns]
 * @param {object[]} [content.ladders]  as in a scene's JSON (shared/level.js)
 * @returns {Promise<import('../../src/shared/level.js').MeshLevel>} the level these files load as
 */
export async function writeLevelFiles(directory, name, { boxes, spawns = [], ladders = [], points = {} }) {
  const mesh = boxesToMesh(boxes)
  const level = createLevel({ name, mesh, spawns, ladders, points })
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, `${name}.col.bin`), encodeMesh(mesh))
  await writeFile(path.join(directory, `${name}.json`), JSON.stringify({ name, bounds: level.bounds, spawns, ladders, points, cameraViews: [] }))
  return level
}
