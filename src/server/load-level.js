// Reading the baked level from disk, for both server entry points.
//
// The bake writes a scene's collision mesh to `<name>.col.bin` and its spawn
// points (among other things) to `<name>.json` (design.md D9). The server
// reads the two files from a directory; the browser fetches the same two
// files over HTTP (client/load-level.js). Both hand them to createLevel() in
// shared/level.js, so both end up with the same collider, and the welcome
// message lets the client check that they did.
//
// If the level cannot be loaded (the files are missing because nothing was
// baked, or one of them is damaged), the server does not refuse to start: it
// runs on the flat floor and says so in a way that is hard to overlook. A
// page that did load the level then reports a level mismatch, and a page that
// could not load it either plays on the same flat floor. The alternative, a
// server that exits, would make a fresh checkout unusable until the first
// bake, and every test that starts a server would need baked files.

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { createLevel } from '../shared/level.js'
import { decodeMesh } from '../shared/mesh-format.js'
import { FLAT_FLOOR } from '../shared/physics.js'
import { LEVEL_NAME } from '../shared/constants.js'

/**
 * @param {string} directory  where the bake put the scene files: `public/baked/scenes` in development, `<dist>/baked/scenes` in production
 * @param {object} [options]
 * @param {string} [options.name]  the scene to load; defaults to LEVEL_NAME
 * @param {(line: string) => void} [options.log]  defaults to console.log
 * @returns {Promise<import('../shared/physics.js').Level>} the level, or FLAT_FLOOR if it could not be loaded
 */
export async function loadLevelFromDisk(directory, { name = LEVEL_NAME, log = console.log } = {}) {
  try {
    const info = JSON.parse(await readFile(path.join(directory, `${name}.json`), 'utf8'))
    const mesh = decodeMesh(await readFile(path.join(directory, `${name}.col.bin`)))
    const level = createLevel({ name, mesh, spawns: info.spawns })
    log(`[server] Level "${name}" (hash ${level.hash}): ${level.indices.length / 3} collision triangles, ${level.spawns.length} spawn points, from ${directory}`)
    return level
  } catch (err) {
    const stars = '*'.repeat(72)
    log([
      stars,
      `[server] NO BAKED LEVEL: could not load "${name}" from ${directory}`,
      `[server]   ${err.message}`,
      '[server] Running on the FLAT FLOOR instead. Bake the level ("npm run bake",',
      '[server] or "npm run build" for production) and restart the server.',
      stars,
    ].join('\n'))
    return FLAT_FLOOR
  }
}
