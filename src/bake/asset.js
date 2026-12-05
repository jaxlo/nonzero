// One asset, from its module to its triangles.
//
// An asset module (assets/<name>.js) default-exports
// `{ cellSize?, build(params, rng) }`, and build() returns an SDF tree; the
// header of scripts/bake.mjs is the authoring guide. This file is the step
// between that object and a mesh. It reads and writes no files: finding the
// asset modules, the cache, the output files and the preview sheets are
// orchestration and live in scripts/bake.mjs. The split is there so that HOW
// an asset becomes triangles (the mesher, and whatever is added around it:
// sharp edges, simplification, thin geometry) can change here without touching
// the script, and the other way round.
//
// Besides `cellSize` a module may set `soft` and `simplify`. The three choose
// how the tree is meshed; they are the options of meshTree() in
// src/bake/mesher.js, whose header explains them:
//
//   cellSize   metres per grid cell (default 0.25)
//   soft       true for organic shapes: every edge rounded, every facet kept
//              (default false: corners and creases stay sharp)
//   simplify   merge flat areas into few triangles (default: on, unless soft)
//
// The work is two steps, because the cache needs to know what an asset IS
// before paying for what it costs:
//
//   const built = buildAsset(asset, { params, seed })   // cheap: runs build()
//   built.hash        // fingerprint of everything in the asset that shapes the mesh
//   built.cacheable   // false if that fingerprint cannot be trusted
//   built.cellSize, built.soft, built.simplify, built.bounds, built.tree
//
//   const { mesh, warnings } = meshAsset(built)         // expensive: samples the grid
//
// and bakeAsset(asset, { params, seed }) is both in one call, for a caller
// with no cache: it returns { tree, cellSize, soft, simplify, bounds, hash,
// cacheable, mesh, warnings }.
//
// The rule that keeps the cache right: everything meshAsset() reads from
// `built` must be covered by `built.hash`. Today that is the tree, the cell
// size and the two mesher options. If an asset module gains another field
// that changes the mesh, add it to the hash in buildAsset() in the same
// commit. Changes to the CODE (this file, the mesher) need nothing: the
// script hashes the source of src/bake/ into its cache key by itself.

import { createHash } from 'node:crypto'
import { DEFAULT_CELL_SIZE, meshTree } from './mesher.js'
import { createRng } from './random.js'
import { containsCustom, hashTree, thinFeatures } from './sdf.js'

// The seed an asset is built with when the caller gives none. Scene
// placements will give each instance its own; a fixed default keeps a lone
// bake reproducible.
export const DEFAULT_SEED = 1

/**
 * Run an asset's build() and describe the result, without meshing it.
 *
 * @param {{ cellSize?: number, soft?: boolean, simplify?: boolean, build: (params: object, rng: object) => object }} asset
 *   the default export of an asset module
 * @param {object} [options]
 * @param {object} [options.params]  passed to build(); the asset supplies its own defaults
 * @param {number} [options.seed]    for the generator passed to build() (src/bake/random.js)
 * @returns {{ tree: object, cellSize: number, soft: boolean, simplify: boolean, bounds: { min: number[], max: number[] }, hash: string, cacheable: boolean }}
 *   `hash` is a hex SHA-256. `cacheable` is false for a tree with a custom()
 *   node in it: such a node holds a function, the hash only sees the
 *   function's source text, and what the function captures or calls can
 *   change the shape without changing that text.
 */
export function buildAsset(asset, { params = {}, seed = DEFAULT_SEED } = {}) {
  if (typeof asset?.build !== 'function') {
    throw new Error('an asset module must "export default { build(params, rng) { ... } }"')
  }
  const cellSize = asset.cellSize ?? DEFAULT_CELL_SIZE
  const soft = asset.soft ?? false
  const simplify = asset.simplify ?? !soft
  const tree = asset.build(params, createRng(seed))
  const hash = createHash('sha256').update(JSON.stringify([cellSize, soft, simplify, hashTree(tree)])).digest('hex')
  return { tree, cellSize, soft, simplify, bounds: tree.bounds, hash, cacheable: !containsCustom(tree) }
}

/**
 * Turn a built asset into triangles.
 *
 * @param {ReturnType<typeof buildAsset>} built
 * @returns {{ mesh: { positions: Float32Array, materials: Uint8Array }, warnings: string[] }}
 *   `mesh` is in the contract every bake module shares: nine floats and one
 *   palette index per triangle, counter-clockwise from outside. `warnings`
 *   are sentences for the person (or model) who wrote the asset.
 */
export function meshAsset({ tree, cellSize, soft, simplify }) {
  const mesh = meshTree(tree, { cellSize, soft, simplify })
  const warnings = thinFeatures(tree, cellSize).map(
    ({ kind, material, thickness, count, cut }) =>
      `${count} ${cut ? 'cut-out ' : ''}${kind} of '${material}' ${thickness.toFixed(3)} m thick: ` +
      `under two cells (${(cellSize * 2).toFixed(3)} m) it will break up or vanish`
  )
  return { mesh, warnings }
}

/** buildAsset() and meshAsset() in one call. Same arguments as buildAsset(). */
export function bakeAsset(asset, options) {
  const built = buildAsset(asset, options)
  return { ...built, ...meshAsset(built) }
}
