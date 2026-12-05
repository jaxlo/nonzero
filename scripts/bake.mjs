#!/usr/bin/env node
// Bake every asset under assets/ into a binary mesh under public/baked/,
// with a picture and a report of each so the result can be judged, and then
// every scene under scenes/ into the meshes the game loads, under
// public/baked/scenes/.
//
//   npm run bake               bake what changed, then exit
//   npm run bake -- --watch    the same, then re-bake whenever an asset or scene file is saved
//
// Meshing happens here, at build time, and never in the browser (design.md
// D8): the client only downloads finished triangles, and the server and
// every client read the same bytes. The output directory is gitignored; the
// asset code is the source of truth and the binaries can always be rebuilt.
// Vite serves and copies public/ as it is, so a baked file is reachable at
// /baked/<name>.mesh.bin in development and in the production build.
//
// This script is orchestration only: it finds the asset and scene modules,
// decides which need baking (the cache), and writes the files. Turning one
// asset into triangles is src/bake/asset.js (buildAsset, meshAsset) and
// putting a scene together is src/bake/scene.js (buildScene, meshScene);
// neither touches a file. Change the geometry there, and the files here.
//
// What is written per asset
// -------------------------
// (plus one file for the whole directory, assets.txt, see "Deleted and
// renamed assets", and the player avatar in avatar/, which is not an asset
// module and has its own stage: scripts/bake-avatar.mjs)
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
// What is written per scene (into the scenes/ subdirectory)
// ---------------------------------------------------------
// A scene module, scenes/<name>.js, is plain data: which assets stand where,
// the spawns, named points and camera views. The header of src/bake/scene.js
// describes it. A file with another dot in its name (sump.blockout.js) is
// not a scene and is left to whoever owns it.
//   <name>.mesh.bin   the whole scene as ONE mesh in world space, to draw
//   <name>.col.bin    the mesh to collide with, same format; the server
//                     reads it from disk and the client fetches the same bytes
//   <name>.json       { name, bounds, spawns, points, cameraViews } for the
//                     game, plus triangles, collisionTriangles, chunks (runs
//                     of triangles by area, see scene.js), warnings and the
//                     cache hash
//   <name>.png, <name>.col.png   four views of each of the two meshes
// The scene's checks (scene.js: every spawn on the ground with headroom,
// nothing outside the scene) run whenever it is baked; a problem stops the
// bake and nothing new is written for that scene. A scene re-bakes when its
// own data changes, when any asset it places changes, and when the bake code
// changes. It places assets by baking them itself, with the placement's
// params and seed; it does not read the per-asset files above.
//   <name>.variants.json   the scene's variant cache (below); not for the game
//
// The scene's variant cache
// -------------------------
// Re-baking a scene re-merges, re-checks and re-draws all of it, but meshing,
// the expensive part, is done per variant: each distinct (asset, params,
// seed). <name>.variants.json keeps the meshes of the last bake, keyed by
// the variant's hash from buildAsset() and the bake code's hash (as for an
// asset), and a re-bake meshes only the variants that are not in it. So
// moving a placement or editing a camera view meshes nothing, and editing one
// asset meshes only its variants. The file is rewritten with exactly the
// variants of the new bake, so it never grows past one scene's worth. A
// variant that is not cacheable (a custom() node) is meshed every time.
//
// What an asset module is
// -----------------------
// One file per asset, assets/<name>.js, or assets/<group>/<name>.js one
// directory down. The asset's name is its path under assets/ without the
// .js: 'lamp-post', 'kit/shell', 'props/stall'. Groups are there so that
// many people (or models) can add assets at once without two of them ever
// writing the same file; a scene places a grouped asset by the same name,
// and its output goes to the same path under public/baked/ (kit/shell.png).
// Two kinds of file are not assets: a file whose name starts with "_" is a
// helper that the group's assets import (assets/props/_stub.js), and
// assets/avatar/ is the avatar's source, which has a bake stage of its own.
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
//   grid. The header of src/bake/asset.js explains all of this;
//   assets/railing.js and assets/lamp-post.js are worked examples.
// - `params` is an object of options for variants of the asset. For the
//   asset's own files this script passes {}, so build() must supply its own
//   defaults; a scene placement passes its `params` (and its `seed`).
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
// trees and the thin geometry that build() returned, and the cell sizes),
// and the source text of the bake code itself (everything in src/bake/, the
// mesh format, the shared constants, this script).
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
// public/baked/ once if that matters.) Scenes are handled the same way, with
// their own list, scenes/scenes.txt.
//
// The sandbox
// -----------
// Asset and scene modules are code, they will be written by models, and the
// bake runs them. So "npm run bake" starts this script under Node's
// permission model (the flags are in package.json; design.md A8): the
// process can read only the repository, write only public/baked/, and start
// no child process or worker thread. A module that tries gets an
// ERR_ACCESS_DENIED error, which stops the bake with the file's name like
// any other error. The network is NOT closed: Node 22 has no switch for it.
// Starting the script directly ("node scripts/bake.mjs", which is what the
// tests and the Containerfile do) runs it without the sandbox.
//
// Watch mode
// ----------
// --watch re-runs the same bake when a file in assets/ or scenes/ (or a directory in them) changes; the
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
import { buildScene, checkScene, meshScene } from '../src/bake/scene.js'
import { decodeMesh, encodeMesh } from '../src/shared/mesh-format.js'
import { bakeAvatarFiles } from './bake-avatar.mjs'
import { bakeColormap } from './bake-colormap.mjs'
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

// The same for one scene.
const sceneFiles = (outDir, name) => ({
  meshFile: path.join(outDir, `${name}.mesh.bin`),
  collisionFile: path.join(outDir, `${name}.col.bin`),
  previewFile: path.join(outDir, `${name}.png`),
  collisionPreviewFile: path.join(outDir, `${name}.col.png`),
  infoFile: path.join(outDir, `${name}.json`),
  variantsFile: path.join(outDir, `${name}.variants.json`),
})

// A directory under assets/ that holds no asset modules: the avatar's source,
// read by scripts/bake-avatar.mjs.
const NOT_A_GROUP = new Set(['avatar'])

// The names of the assets, and of the scenes, of the last run; see "Deleted
// and renamed assets".
const ASSET_LIST = 'assets.txt'
const SCENE_LIST = 'scenes.txt'

// A scene's preview sheet is larger than an asset's (1024 x 768): a scene is
// tens of metres across and its parts would otherwise be a few pixels each.
const SCENE_PREVIEW = { width: 1600, height: 1200 }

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
  const found = await findAssets(assetsDir)
  await removeStale(outDir, found.map(({ name }) => name), ASSET_LIST, outputFiles)
  const results = []
  for (const { name, file } of found) {
    let result
    try {
      result = await bakeFile(file, name, outDir)
    } catch (error) {
      throw new Error(`${name}.js: ${error.message}`, { cause: error })
    }
    results.push(result)
    onResult(result)
  }
  return results
}

/**
 * Bake every scene module in `scenesDir` into `outDir`, skipping the ones
 * whose hash is unchanged. The assets a scene places are loaded from
 * `assetsDir`. Returns one result per scene, in name order:
 *
 *   { name, skipped, triangles, collisionTriangles, seconds, warnings }
 *
 * Throws on the first scene that fails, which includes a scene whose checks
 * find a problem. A missing `scenesDir` is no scenes, not an error.
 */
export async function bakeScenes({
  scenesDir = path.join(ROOT, 'scenes'),
  assetsDir = path.join(ROOT, 'assets'),
  outDir = path.join(ROOT, 'public', 'baked', 'scenes'),
  onResult = () => {},
} = {}) {
  await mkdir(outDir, { recursive: true })
  // <name>.js only: sump.blockout.js is a different kind of file.
  const files = (await readdir(scenesDir).catch(() => [])).filter((file) => /^[^.]+\.js$/.test(file)).sort()
  await removeStale(outDir, files.map((file) => path.basename(file, '.js')), SCENE_LIST, sceneFiles)
  if (files.length === 0) return []

  const assets = {}
  for (const { name, file } of await findAssets(assetsDir)) assets[name] = await loadModule(file)
  const results = []
  for (const file of files) {
    let result
    try {
      result = await bakeSceneFile(path.join(scenesDir, file), assets, outDir)
    } catch (error) {
      throw new Error(`scene ${file}: ${error.message}`, { cause: error })
    }
    results.push(result)
    onResult(result)
  }
  return results
}

/**
 * Delete the output of assets (or scenes) that were on the last run's list
 * and are not among `names`, then write the new list. `listName` is the
 * list's file name and `filesOf(outDir, name)` the files one name owns. The
 * list is written before anything is baked: a name on it means "files for
 * this asset may exist", which stays true if the bake fails half way.
 */
async function removeStale(outDir, names, listName, filesOf) {
  const listFile = path.join(outDir, listName)
  const before = (await readFile(listFile, 'utf8').catch(() => '')).split('\n').filter(Boolean)
  for (const name of before) {
    // A line that is not a plain name (or group/name) did not come from this
    // script; never let it steer a delete outside the output directory.
    if (names.includes(name) || !isPlainName(name)) continue
    for (const file of Object.values(filesOf(outDir, name))) await rm(file, { force: true })
  }
  await writeFile(listFile, names.map((name) => `${name}\n`).join(''))
}

/**
 * The asset modules under `assetsDir`, in name order: [{ name, file }]. The
 * files directly in it are named by their file name, the files one directory
 * down by 'group/name' (see "What an asset module is").
 */
export async function findAssets(assetsDir) {
  const found = []
  for (const entry of await readdir(assetsDir, { withFileTypes: true })) {
    if (entry.isFile() && isAssetFile(entry.name)) {
      found.push({ name: path.basename(entry.name, '.js'), file: path.join(assetsDir, entry.name) })
    } else if (entry.isDirectory() && !NOT_A_GROUP.has(entry.name)) {
      for (const file of (await readdir(path.join(assetsDir, entry.name))).filter(isAssetFile)) {
        found.push({ name: `${entry.name}/${path.basename(file, '.js')}`, file: path.join(assetsDir, entry.name, file) })
      }
    }
  }
  return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

const isAssetFile = (file) => file.endsWith('.js') && !file.startsWith('_')

// 'name' or 'group/name', with no part that could climb out of a directory.
const isPlainName = (name) => {
  const parts = name.split('/')
  return parts.length <= 2 && parts.every((part) => part !== '' && part !== '.' && part !== '..' && part === path.basename(part))
}

/** Bake one asset module into its three files, unless the cache says they are current. */
async function bakeFile(file, name, outDir) {
  const started = performance.now()
  const built = buildAsset(await loadModule(file)) // default params ({}) and seed
  const hash = sha256(JSON.stringify([TOOL_HASH, built.hash]))

  const { meshFile, previewFile, infoFile } = outputFiles(outDir, name)
  await mkdir(path.dirname(meshFile), { recursive: true }) // a grouped asset's files go in its group's directory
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

/** Bake one scene module into its files, unless the cache says they are current. */
async function bakeSceneFile(file, assets, outDir) {
  const started = performance.now()
  const name = path.basename(file, '.js')
  const scene = await loadModule(file)
  if (scene?.name !== name) {
    throw new Error(`a scene module must "export default { name: '${name}', placements: [...] }", named after its file`)
  }
  const built = buildScene(scene, assets)
  const hash = sha256(JSON.stringify([TOOL_HASH, built.hash]))

  const files = sceneFiles(outDir, name)
  const previous = await readJson(files.infoFile)
  const present = await Promise.all(Object.values(files).map(exists))
  if (previous?.hash === hash && built.cacheable && present.every(Boolean)) {
    const { triangles, collisionTriangles, warnings } = previous
    return { name, skipped: true, meshed: 0, triangles, collisionTriangles, seconds: 0, warnings }
  }

  // Each variant (asset, params, seed) is meshed only if the last bake of
  // this scene did not already mesh it; see "The scene's variant cache".
  const cache = await readVariantCache(files.variantsFile)
  const kept = new Map()
  let meshed = 0
  const meshVariant = (variant) => {
    const key = sha256(JSON.stringify([TOOL_HASH, variant.hash]))
    let result = variant.cacheable ? cache.get(key) : undefined
    if (!result) {
      result = meshAsset(variant)
      meshed++
    }
    if (variant.cacheable) kept.set(key, result)
    return result
  }
  const baked = meshScene(built, { meshVariant })
  const problems = checkScene(scene, baked)
  if (problems.length > 0) throw new Error(problems.join('; '))
  await writeFile(files.variantsFile, writeVariantCache(kept))

  // As for an asset: the hash goes last, so an interrupted bake is redone.
  const preview = { paletteRGB: paletteRGB(), ...SCENE_PREVIEW }
  await writeFile(files.meshFile, encodeMesh(baked.mesh))
  await writeFile(files.collisionFile, encodeMesh(baked.collision))
  await writeFile(files.previewFile, renderViews(baked.mesh, preview))
  await writeFile(files.collisionPreviewFile, renderViews(baked.collision, preview))
  await writeFile(files.infoFile, JSON.stringify({ ...baked.info, warnings: baked.warnings, hash }, null, 2) + '\n')
  const { triangles, collisionTriangles } = baked.info
  return { name, skipped: false, meshed, triangles, collisionTriangles, seconds: (performance.now() - started) / 1000, warnings: baked.warnings }
}

// The variant cache file: cache key -> { mesh, collision, warnings }, the
// meshes as base64 of the mesh format. `collision` is 'mesh' when the
// variant collides with the mesh it draws, null when nothing collides.
// A missing or damaged file is an empty cache.
async function readVariantCache(file) {
  const entries = (await readJson(file)) ?? {}
  const decode = (text) => decodeMesh(Buffer.from(text, 'base64'))
  return new Map(Object.entries(entries).map(([key, { mesh, collision, warnings }]) => {
    const drawn = decode(mesh)
    return [key, { mesh: drawn, collision: collision === 'mesh' ? drawn : collision && decode(collision), warnings }]
  }))
}

function writeVariantCache(variants) {
  const encode = (mesh) => Buffer.from(encodeMesh(mesh)).toString('base64')
  const entries = {}
  for (const [key, { mesh, collision, warnings }] of variants) {
    entries[key] = { mesh: encode(mesh), collision: collision === mesh ? 'mesh' : collision && encode(collision), warnings }
  }
  return JSON.stringify(entries)
}

// The default export of an asset or scene module. The query string makes
// Node load the file again after it was edited (in watch mode); an unchanged
// file keeps its URL and is not loaded twice.
async function loadModule(file) {
  const { mtimeMs } = await stat(file)
  return (await import(`${pathToFileURL(file).href}?mtime=${mtimeMs}`)).default
}

// A hash of the source of everything that decides what a baked file contains.
async function hashBakeCode() {
  const bakeDir = path.join(ROOT, 'src', 'bake')
  const files = [
    ...(await readdir(bakeDir)).filter((file) => file.endsWith('.js')).sort().map((file) => path.join(bakeDir, file)),
    path.join(ROOT, 'src', 'shared', 'mesh-format.js'),
    path.join(ROOT, 'src', 'shared', 'constants.js'), // the player's size, which the scene checks measure against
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

// A scene's two totals, each on a line of its own, then its warnings.
function printSceneResult(result) {
  printResult({ ...result, name: `scene ${result.name}`, warnings: [] })
  console.log(`${'  to collide with'.padEnd(24)} ${String(result.collisionTriangles).padStart(8)} triangles`)
  for (const warning of result.warnings) console.log(`  warning: ${warning}`)
}

// Assets first, then the scenes that place them. `wanted` picks the results to print.
async function bakeEverything(wanted = () => true) {
  await bakeAll({ onResult: (result) => wanted(result) && printResult(result) })
  await bakeScenes({ onResult: (result) => wanted(result) && printSceneResult(result) })
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some((arg) => arg !== '--watch')) {
    console.error(USAGE)
    process.exit(2)
  }
  await bakeColormap() // colormap.bin, the lighting table: see scripts/bake-colormap.mjs
  // The player avatar is a stage of its own, see scripts/bake-avatar.mjs. It
  // runs once, also in watch mode: the watch does not follow assets/avatar/.
  printResult(await bakeAvatarFiles(path.join(ROOT, 'public', 'baked')))
  if (!args.includes('--watch')) {
    await bakeEverything()
    return
  }

  // Watch mode. One bake runs at a time; a change that arrives during a bake
  // causes one more run afterwards. After the first pass only what was
  // actually re-baked is printed.
  let running = false
  let again = false
  let wanted = () => true
  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    do {
      again = false
      try {
        await bakeEverything(wanted)
      } catch (error) {
        console.error(`bake failed: ${error.message}`)
      }
      wanted = (result) => !result.skipped
    } while (again)
    running = false
  }
  await run()
  // Editors save in several steps (write, rename, touch), each of which is an
  // event; wait for 100 ms of quiet before baking.
  let timer
  for (const dir of ['assets', 'scenes']) {
    watch(path.join(ROOT, dir), { recursive: true }, () => {
      clearTimeout(timer)
      timer = setTimeout(run, 100)
    })
  }
  console.log('watching assets/ and scenes/ (Ctrl+C to stop)')
}

// Only when run as a script: the tests import bakeAll and bakeScenes.
if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`bake failed: ${error.message}`)
    process.exit(1)
  })
}
