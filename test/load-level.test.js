// Loading the baked level: the server from disk (src/server/load-level.js)
// and the page by fetch (src/client/load-level.js). The point of the pair is
// that the same two files give both sides the same level, and that either
// side falls back to the flat floor, loudly, when it cannot load them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadLevelFromDisk } from '../src/server/load-level.js'
import { fetchLevel } from '../src/client/load-level.js'
import { levelMismatch } from '../src/shared/level.js'
import { FLAT_FLOOR } from '../src/shared/physics.js'
import { LEVEL_NAME } from '../src/shared/constants.js'
import { TEST_LEVEL } from './helpers/level.js'
import { writeLevelFiles } from './helpers/level-files.js'

const SPAWNS = [{ x: 1, y: 0, z: -2, yaw: 0.5 }, { x: -6, y: 0.3, z: 8, yaw: 0 }]
const POINTS = { 'robot-route-0': { x: 3, y: 0, z: 3 }, 'ball-spot': { x: 0, y: 0, z: 1 } }
let root, scenes, written

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'nonzero-level-'))
  scenes = path.join(root, 'baked', 'scenes')
  written = await writeLevelFiles(scenes, LEVEL_NAME, { boxes: TEST_LEVEL.boxes, spawns: SPAWNS, ladders: TEST_LEVEL.ladders, points: POINTS })
})
after(async () => { await rm(root, { recursive: true, force: true }) })

/**
 * A stand-in for the browser's fetch that serves `root` the way the game's
 * servers do. `missing` chooses what a file that does not exist looks like:
 * a 404 (production) or the index page with status 200 (a development server).
 */
function fetchFrom(directory, missing = '404') {
  return async (url) => {
    try {
      return new Response(await readFile(path.join(directory, url)))
    } catch {
      return missing === '404' ? new Response('Not found', { status: 404 }) : new Response('<!DOCTYPE html><title>nonzero</title>')
    }
  }
}

/** Run `fn` with console.warn collected instead of printed. */
async function collectingWarnings(fn) {
  const original = console.warn
  const warnings = []
  console.warn = (...args) => warnings.push(args.join(' '))
  try { return { result: await fn(), warnings } } finally { console.warn = original }
}

test('the server loads the level from disk: the mesh, the spawn points, the ladders, and a log line that names it', async () => {
  const lines = []
  const level = await loadLevelFromDisk(scenes, { log: (line) => lines.push(line) })
  assert.equal(level.name, LEVEL_NAME)
  assert.equal(level.hash, written.hash)
  assert.deepEqual(level.vertices, written.vertices)
  assert.deepEqual(level.indices, written.indices)
  assert.deepEqual(level.spawns, SPAWNS)
  assert.deepEqual(level.ladders, TEST_LEVEL.ladders)
  assert.equal(lines.length, 1)
  assert.ok(lines[0].includes(LEVEL_NAME) && lines[0].includes(level.hash), lines[0])
})

test('the page fetches the same files and ends up on the same level as the server', async () => {
  const onServer = await loadLevelFromDisk(scenes, { log: () => {} })
  const { result: onPage, warnings } = await collectingWarnings(() => fetchLevel({ fetch: fetchFrom(root) }))
  assert.deepEqual(warnings, [])
  assert.equal(levelMismatch({ name: onServer.name, hash: onServer.hash }, onPage), null)
  assert.deepEqual(onPage.vertices, onServer.vertices)
  assert.deepEqual(onPage.indices, onServer.indices)
  assert.deepEqual(onPage.ladders, onServer.ladders)
  assert.equal(onPage.ladders.length, 1)
  // The named points too: the page draws the robot on them (client/movers.js).
  assert.deepEqual(onPage.points, POINTS)
  assert.deepEqual(onServer.points, POINTS)
})

test('without baked files the server runs on the flat floor and says so loudly', async () => {
  const lines = []
  const level = await loadLevelFromDisk(path.join(root, 'nothing-here'), { log: (line) => lines.push(line) })
  assert.equal(level, FLAT_FLOOR)
  const said = lines.join('\n')
  assert.match(said, /NO BAKED LEVEL/)
  assert.match(said, /FLAT FLOOR/)
  assert.ok(said.includes(LEVEL_NAME) && said.includes('nothing-here'), 'names the level and where it looked')
})

test('a damaged collision file is treated like a missing one, and the reason is logged', async () => {
  const damaged = path.join(root, 'damaged')
  await writeLevelFiles(damaged, LEVEL_NAME, { boxes: TEST_LEVEL.boxes })
  const file = path.join(damaged, `${LEVEL_NAME}.col.bin`)
  await writeFile(file, (await readFile(file)).subarray(0, 100)) // cut off after 100 bytes
  const lines = []
  assert.equal(await loadLevelFromDisk(damaged, { log: (line) => lines.push(line) }), FLAT_FLOOR)
  assert.match(lines.join('\n'), /truncated or corrupt/)
})

test('a page that cannot fetch the level falls back to the flat floor with a warning', async () => {
  // Production answers 404; a development server answers with the index page.
  for (const missing of ['404', 'index page']) {
    const { result, warnings } = await collectingWarnings(() => fetchLevel({ fetch: fetchFrom(path.join(root, 'nothing-here'), missing) }))
    assert.equal(result, FLAT_FLOOR, missing)
    assert.equal(warnings.length, 1, missing)
    assert.match(warnings[0], /NO BAKED LEVEL/, missing)
  }
  // And then it does not agree with a server that did load the level.
  assert.match(levelMismatch({ name: written.name, hash: written.hash }, FLAT_FLOOR), /LEVEL MISMATCH/)
})
