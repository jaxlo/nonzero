// Fetching the baked level, before the client builds its physics world.
//
// The page gets the same two files the server read from disk
// (server/load-level.js): `/baked/scenes/<name>.json` for the spawn points,
// the ladders and the named points (the street cleaner's route,
// client/movers.js), and `/baked/scenes/<name>.col.bin` for the collision
// mesh. Vite serves them
// from public/ in development and copies them into dist/ for production.
// createLevel() in shared/level.js turns them into the level, exactly as on
// the server.
//
// If that fails for any reason the page falls back to the flat floor, like
// the server does, and says so: a warning in the console here, and a red
// line in the HUD (client/main.js). "Any reason" includes the one that looks
// like success: a development server answers a request for a file that does
// not exist with the index page and status 200. That body is not JSON and
// not a mesh file, so parsing it throws, and it ends up here as well.
//
// Whether the page and the server really ended up on the same level is not
// decided here. The welcome message carries the server's level name and
// hash, and main.js compares.

import { createLevel } from '../shared/level.js'
import { decodeMesh } from '../shared/mesh-format.js'
import { FLAT_FLOOR } from '../shared/physics.js'
import { LEVEL_NAME } from '../shared/constants.js'

/**
 * Fetch the scene named LEVEL_NAME.
 *
 * @param {object} [options]
 * @param {typeof fetch} [options.fetch]  defaults to the browser's; tests pass their own
 * @returns {Promise<import('../shared/physics.js').Level>} the level, or FLAT_FLOOR if it could not be loaded
 */
export async function fetchLevel({ fetch = globalThis.fetch } = {}) {
  const name = LEVEL_NAME
  const get = async (url) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    return response
  }
  try {
    const [info, bytes] = await Promise.all([
      get(`/baked/scenes/${name}.json`).then((response) => response.json()),
      get(`/baked/scenes/${name}.col.bin`).then((response) => response.arrayBuffer()),
    ])
    return createLevel({ name, mesh: decodeMesh(bytes), spawns: info.spawns, ladders: info.ladders, points: info.points })
  } catch (err) {
    console.warn(`[client] NO BAKED LEVEL: could not load "${name}" (${err.message}). Playing on the flat floor instead.`)
    return FLAT_FLOOR
  }
}
