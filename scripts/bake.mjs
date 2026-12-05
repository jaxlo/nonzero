#!/usr/bin/env node
// Bake every asset under assets/ into a binary mesh under public/baked/,
// with a picture and a report of each so the result can be judged.
//
//   npm run bake               bake what changed, then exit
//   npm run bake -- --watch    the same, then re-bake whenever an asset file is saved
//
// Meshing happens here, at build time, and never in the browser (design.md
// D8): the client only downloads finished triangles, and the server and
// every client read the same bytes. The output directory is gitignored; the
// asset code is the source of truth and the binaries can always be rebuilt.
// Vite serves and copies public/ as it is, so a baked file is reachable at
// /baked/<name>.mesh.bin in development and in the production build.
//
// This script is orchestration only: it finds the asset modules, decides
// which need baking (the cache), and writes the files. Turning one asset
// into triangles is src/bake/asset.js (buildAsset, meshAsset), which never
// touches a file; change the meshing there, and the files here.
//
// What is written per asset
// -------------------------
// (plus one file for the whole directory, assets.txt, see "Deleted and
// renamed assets")
//   <name>.mesh.bin   the triangles that are drawn (src/shared/mesh-format.js)
//   <name>.png        four views of the mesh with a 2 m figure for scale
//                     (src/bake/preview.js explains how to read the sheet)
//   <name>.json       the cache hash, the cell size, the bounds, the
//                     thin-feature warnings, `collisionTriangles` (the size
//                     of the mesh a player collides with, 0 for none), and
//                     `report`: what src/bake/report.js measured on the
//                     finished mesh
//
// The picture and the report are the feedback loop of design.md A6: asset
// code is written without seeing the shape, so the bake shows it. A file
// having been written proves nothing; open the PNG and read the report.
//
// What an asset module is
// -----------------------
// One file per asset, assets/<name>.js. The file name is the asset's name.
//
//   import { box, sphere, union, translate } from '../src/bake/sdf.js'
//
//   export default {
//     cellSize: 0.1,          // optional; metres per grid cell, default 0.25
//     build(params, rng) {    // returns an SDF tree
//       return union(box([1, 1, 1]), translate([0, 1, 0], sphere(0.5, 'moss')))
//     },
//   }
//
// - build() may also return { tree, thin, collisionTree }, any of them left
//   out. `thin` is direct geometry from src/bake/thin.js (a mesh or an array
//   of meshes) for what the grid cannot hold: cables, railings, signs. It is
//   drawn and never collided with. `collisionTree` is a simpler shape to
//   collide with instead of `tree`. On the module, `collision: false` means
//   nothing collides and `collisionCellSize` meshes the collision on its own
//   grid. The header of src/bake/asset.js explains all of this.
// - `params` is an object of options for variants of the asset. This script
//   passes {}, so build() must supply its own defaults; scene placements
//   (design.md A5) will pass real values later.
// - `rng` is a seeded generator from src/bake/random.js.
// - build() must be PURE: the same params and seed must give the same tree.
//   No Math.random, no Date, no reading files. The cache below is wrong
//   otherwise.
// - Space: metres, +Y up, the origin on the ground at the asset's centre.
//
// The cache
// ---------
// The bake skips an asset whose hash in <name>.json has not changed. The
// hash covers two things: the asset's own fingerprint from buildAsset() (the
// tree that build() returned and the cell size), and the source text of the
// bake code itself (everything in src/bake/, the mesh format, this script).
// The last part means that fixing the mesher or reordering the palette
// re-bakes everything without anyone having to remember to bump a version
// number.
//
// Running build() is cheap (it only constructs a tree), so every run builds
// every tree and only the expensive part, meshing, is skipped.
//
// One kind of asset is never skipped: one that buildAsset() reports as not
// cacheable, which today means its tree contains a custom() node. Such a
// node holds a function, and the hash only sees the function's source text.
// A variable the function captures or a helper it calls can change the shape
// without changing that text, and a stale mesh would then be trusted (and
// with it, a bake error hidden). Baking it every time is the rule that
// cannot go wrong.
//
// Deleted and renamed assets
// --------------------------
// The output directory also holds assets.txt, the names of the assets of the
// last run, one per line. At the start of a run, a name on that list with no
// asset file any more has its three files deleted; otherwise a deleted or
// renamed asset would be served, and copied into dist/, forever. The list is
// what makes this safe: the bake deletes only what a bake wrote, so other
// files in the directory, whoever put them there, are left alone. (Output
// from before this list existed is therefore not cleaned up; delete
// public/baked/ once if that matters.)
//
// Watch mode
// ----------
// --watch re-runs the same bake when a file directly in assets/ changes; the
// cache makes that re-mesh only what changed. Limits, both solved by
// restarting it: an edit to the bake code under src/bake/ is not picked up,
// and neither is an edit to a helper module that an asset imports (Node
// caches imported modules; this script only knows how to reload the asset
// files themselves). After an edit to the bake code the watch goes on baking
// with the code it started with and stamps its output accordingly (see
// TOOL_HASH), so the next fresh run sees an old stamp and bakes everything
// again. An asset that throws is reported and the watch goes on.

import { createHash } from 'node:crypto'
import { watch } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildAsset, meshAsset } from '../src/bake/asset.js'
import { paletteRGB } from '../src/bake/palette.js'
import { renderViews } from '../src/bake/preview.js'
import { analyseMesh } from '../src/bake/report.js'
import { encodeMesh } from '../src/shared/mesh-format.js'
import { isMain } from './is-main.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const USAGE = 'usage: node scripts/bake.mjs [--watch]'

// Every file the bake writes for one asset. removeStale() deletes exactly
// these, so a new kind of output belongs here.
const outputFiles = (outDir, name) => ({
  meshFile: path.join(outDir, `${name}.mesh.bin`),
  previewFile: path.join(outDir, `${name}.png`),
  infoFile: path.join(outDir, `${name}.json`),
})

// The names of the assets of the last run; see "Deleted and renamed assets".
const ASSET_LIST = 'assets.txt'

// The hash of the bake code, taken once, when this process loads that code.
// Not per bake: in watch mode the files can change on disk while the process
// keeps running the modules it loaded at the start, and its output must
// carry the hash of the code that really made it.
const TOOL_HASH = await hashBakeCode()

/**
 * Bake every asset module in `assetsDir` into `outDir`, skipping the ones
 * whose hash is unchanged. Returns one result per asset, in name order:
 *
 *   { name, skipped, triangles, seconds, warnings }
 *
 * `onResult` is called with each result as soon as it exists, so a caller
 * can print progress. Throws on the first asset that fails.
 */
export async function bakeAll({
  assetsDir = path.join(ROOT, 'assets'),
  outDir = path.join(ROOT, 'public', 'baked'),
  onResult = () => {},
} = {}) {
  await mkdir(outDir, { recursive: true })
  const files = (await readdir(assetsDir)).filter((file) => file.endsWith('.js')).sort()
  await removeStale(outDir, files.map((file) => path.basename(file, '.js')))
  const results = []
  for (const file of files) {
    let result
    try {
      result = await bakeFile(path.join(assetsDir, file), outDir)
    } catch (error) {
      throw new Error(`${file}: ${error.message}`, { cause: error })
    }
    results.push(result)
    onResult(result)
  }
  return results
}

/**
 * Delete the output of assets that were on the last run's list and are not
 * among `names`, then write the new list. The list is written before
 * anything is baked: a name on it means "files for this asset may exist",
 * which stays true if the bake fails half way.
 */
async function removeStale(outDir, names) {
  const listFile = path.join(outDir, ASSET_LIST)
  const before = (await readFile(listFile, 'utf8').catch(() => '')).split('\n').filter(Boolean)
  for (const name of before) {
    // A line that is not a plain file name did not come from this script;
    // never let it steer a delete outside the output directory.
    if (names.includes(name) || name !== path.basename(name)) continue
    for (const file of Object.values(outputFiles(outDir, name))) await rm(file, { force: true })
  }
  await writeFile(listFile, names.map((name) => `${name}\n`).join(''))
}

/** Bake one asset module into its three files, unless the cache says they are current. */
async function bakeFile(file, outDir) {
  const started = performance.now()
  const name = path.basename(file, '.js')

  // The query string makes Node load the file again after it was edited (in
  // watch mode); an unchanged file keeps its URL and is not loaded twice.
  const { mtimeMs } = await stat(file)
  const asset = (await import(`${pathToFileURL(file).href}?mtime=${mtimeMs}`)).default
  const built = buildAsset(asset) // default params ({}) and seed
  const hash = sha256(JSON.stringify([TOOL_HASH, built.hash]))

  const { meshFile, previewFile, infoFile } = outputFiles(outDir, name)
  const previous = await readJson(infoFile)
  // An asset that is not cacheable is never skipped: see "The cache".
  const unchanged = previous?.hash === hash && built.cacheable
  if (unchanged && (await exists(meshFile)) && (await exists(previewFile))) {
    return { name, skipped: true, triangles: previous.triangles, seconds: 0, warnings: previous.warnings }
  }

  const { mesh, collision, warnings } = meshAsset(built)
  const triangles = mesh.materials.length
  const collisionTriangles = collision ? collision.materials.length : 0

  // The mesh and its picture go first and the hash last, so a bake that is
  // interrupted in between is redone instead of being trusted.
  await writeFile(meshFile, encodeMesh(mesh))
  await writeFile(previewFile, renderViews(mesh, { paletteRGB: paletteRGB() }))
  const info = { name, hash, cellSize: built.cellSize, triangles, collisionTriangles, bounds: built.bounds, warnings, report: analyseMesh(mesh) }
  await writeFile(infoFile, JSON.stringify(info, null, 2) + '\n')
  return { name, skipped: false, triangles, seconds: (performance.now() - started) / 1000, warnings }
}

// A hash of the source of everything that decides what a baked file contains.
async function hashBakeCode() {
  const bakeDir = path.join(ROOT, 'src', 'bake')
  const files = [
    ...(await readdir(bakeDir)).filter((file) => file.endsWith('.js')).sort().map((file) => path.join(bakeDir, file)),
    path.join(ROOT, 'src', 'shared', 'mesh-format.js'),
    fileURLToPath(import.meta.url),
  ]
  const hash = createHash('sha256')
  for (const file of files) hash.update(await readFile(file))
  return hash.digest('hex')
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null // missing or damaged: treat as "never baked"
  }
}

async function exists(file) {
  return stat(file).then(
    () => true,
    () => false
  )
}

function printResult({ name, skipped, triangles, seconds, warnings }) {
  const time = skipped ? 'unchanged' : `${seconds.toFixed(2)} s`
  console.log(`${name.padEnd(24)} ${String(triangles).padStart(8)} triangles  ${time}`)
  for (const warning of warnings) console.log(`  warning: ${warning}`)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some((arg) => arg !== '--watch')) {
    console.error(USAGE)
    process.exit(2)
  }
  if (!args.includes('--watch')) {
    await bakeAll({ onResult: printResult })
    return
  }

  // Watch mode. One bake runs at a time; a change that arrives during a bake
  // causes one more run afterwards. After the first pass only assets that
  // were actually re-baked are printed.
  let running = false
  let again = false
  let onResult = printResult
  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    do {
      again = false
      try {
        await bakeAll({ onResult })
      } catch (error) {
        console.error(`bake failed: ${error.message}`)
      }
      onResult = (result) => result.skipped || printResult(result)
    } while (again)
    running = false
  }
  await run()
  // Editors save in several steps (write, rename, touch), each of which is an
  // event; wait for 100 ms of quiet before baking.
  let timer
  watch(path.join(ROOT, 'assets'), () => {
    clearTimeout(timer)
    timer = setTimeout(run, 100)
  })
  console.log('watching assets/ (Ctrl+C to stop)')
}

// Only when run as a script: the tests import bakeAll.
if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`bake failed: ${error.message}`)
    process.exit(1)
  })
}
