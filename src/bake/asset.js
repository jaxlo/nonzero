// One asset, from its module to its triangles.
//
// An asset module (assets/<name>.js) default-exports
// `{ cellSize?, soft?, simplify?, collisionCellSize?, collision?, build(params, rng) }`; the
// header of scripts/bake.mjs is the authoring guide. This file is the step
// between that object and its meshes. It reads and writes no files: finding
// the asset modules, the cache, the output files and the preview sheets are
// orchestration and live in scripts/bake.mjs. The split is there so that HOW
// an asset becomes triangles (the mesher, and whatever is added around it:
// sharp edges, simplification) can change here without touching the script,
// and the other way round.
//
// What build() may return
// -----------------------
// An asset is made of up to two kinds of geometry, and build() returns either
// or both:
//
//   return tree                         // an SDF tree (src/bake/sdf.js): the usual case
//   return { tree, thin }               // a tree plus direct geometry
//   return { thin }                     // direct geometry only (a cable)
//   return { tree, collisionTree }      // see "Collision"
//
// - `tree` is sampled on a grid by the mesher. Everything solid is a tree.
// - `thin` is a mesh from src/bake/thin.js (tube, panel, railing, grating), or
//   an array of them: triangles written directly, for what a grid cannot hold
//   (design.md A3). They are appended to the meshed tree as they are.
//
// The two together are the asset's VISUAL mesh, the one that is drawn.
//
// Collision
// ---------
// What a player bumps into is a second mesh. By default it is the meshed tree
// again, the very same triangles, so what stops the player is what is drawn
// (design.md D9). Thin geometry is never part of it: a cable or a railing bar
// is far too fine to be worth a physics engine's time, and nobody should snag
// on one. An asset can ask for something else:
//
//   collision: false           on the module: nothing here collides (foliage, a sign)
//   collisionCellSize: 0.5     on the module: mesh the collision on a coarser grid
//   collisionTree              returned by build(): a simpler shape to collide
//                              with (a plain post for an ornate lamp, a low wall
//                              for a railing that is all thin geometry)
//
// An asset without a tree and without a collisionTree has no collision.
//
// (design.md D9 planned ONE coarse pass at about 50 cm for everything. That
// is not the default here because a 30 cm wall does not survive 50 cm cells;
// see the note under D9.)
//
// How the tree is meshed
// -----------------------
// Besides `cellSize` a module may set `soft` and `simplify`. The three choose
// how the tree is meshed; they are the options of meshTree() in
// src/bake/mesher.js, whose header explains them:
//
//   cellSize   metres per grid cell (default 0.25)
//   soft       true for organic shapes: every edge rounded, every facet kept
//              (default false: corners and creases stay sharp)
//   simplify   merge flat areas into few triangles (default: on, unless soft)
//
// The same tree on its own `collisionCellSize` is meshed with the same
// `soft` and `simplify` as the drawn mesh. A separate `collisionTree` is
// always meshed sharp and simplified, even for a soft asset: it is the plain
// stand-in for an organic shape (a trunk's post, a root's blocks), rounding
// its every edge only multiplies triangles (a great root's blocks: 836 soft,
// 180 sharp), and a merged flat floor is what a physics engine likes best.
// The server's cost per player follows the triangles under the capsule
// (design.md D9).
//
// Two steps
// ---------
// The work is two steps, because the cache needs to know what an asset IS
// before paying for what it costs:
//
//   const built = buildAsset(asset, { params, seed })   // cheap: runs build()
//   built.hash        // fingerprint of everything in the asset that shapes the meshes
//   built.cacheable   // false if that fingerprint cannot be trusted
//   built.tree, built.thin, built.cellSize, built.soft, built.simplify,
//   built.bounds, built.collisionTree, built.collisionCellSize
//
//   const { mesh, collision, warnings } = meshAsset(built)   // expensive: samples the grid
//
// and bakeAsset(asset, { params, seed }) is both in one call, for a caller
// with no cache.
//
// The rule that keeps the cache right: everything meshAsset() reads from
// `built` must be covered by `built.hash`. Today that is the two trees, the
// thin geometry, the two cell sizes and the two mesher options. If an asset
// module gains another field that changes a mesh, add it to the hash in
// buildAsset() in the same
// commit. Changes to the CODE (this file, the mesher) need nothing: the
// script hashes the source of src/bake/ into its cache key by itself.

import { createHash } from 'node:crypto'
import { DEFAULT_CELL_SIZE, meshTree } from './mesher.js'
import { createRng } from './random.js'
import { containsCustom, hashTree, thinFeatures } from './sdf.js'
import { mergeMeshes } from './thin.js'

// The seed an asset is built with when the caller gives none. Scene
// placements may give each instance its own; a fixed default keeps a lone
// bake reproducible.
export const DEFAULT_SEED = 1

/**
 * Run an asset's build() and describe the result, without meshing it.
 *
 * @param {{ cellSize?: number, soft?: boolean, simplify?: boolean, collisionCellSize?: number, collision?: false,
 *   build: (params: object, rng: object) => object }} asset
 *   the default export of an asset module
 * @param {object} [options]
 * @param {object} [options.params]  passed to build(); the asset supplies its own defaults
 * @param {number} [options.seed]    for the generator passed to build() (src/bake/random.js)
 * @returns {{ tree: object|null, thin: object|null, cellSize: number, soft: boolean, simplify: boolean, collisionTree: object|null,
 *   collisionCellSize: number, bounds: { min: number[], max: number[] }, hash: string, cacheable: boolean }}
 *   `thin` is the direct geometry merged into one mesh, or null. `collisionTree`
 *   is null when nothing collides. `bounds` contains the visual mesh. `hash`
 *   is a hex SHA-256. `cacheable` is false for a tree with a custom() node in
 *   it: such a node holds a function, the hash only sees the function's
 *   source text, and what the function captures or calls can change the shape
 *   without changing that text.
 */
export function buildAsset(asset, { params = {}, seed = DEFAULT_SEED } = {}) {
  if (typeof asset?.build !== 'function') {
    throw new Error('an asset module must "export default { build(params, rng) { ... } }"')
  }
  const result = asset.build(params, createRng(seed))
  // An SDF node is the short way of writing { tree: node }.
  const parts = isNode(result) ? { tree: result } : result
  const tree = parts?.tree ?? null
  const thinMeshes = [parts?.thin ?? []].flat()
  if ((tree && !isNode(tree)) || !thinMeshes.every(isMesh) || (!tree && thinMeshes.length === 0)) {
    throw new Error('build() must return an SDF tree, or { tree, thin } with a tree, meshes from src/bake/thin.js, or both')
  }
  const thin = thinMeshes.length > 0 ? mergeMeshes(thinMeshes) : null

  const collisionTree = asset.collision === false ? null : (parts.collisionTree ?? tree)
  if (collisionTree && !isNode(collisionTree)) throw new Error('collisionTree must be an SDF tree')
  const cellSize = asset.cellSize ?? DEFAULT_CELL_SIZE
  const soft = asset.soft ?? false
  const simplify = asset.simplify ?? !soft
  const collisionCellSize = asset.collisionCellSize ?? cellSize

  const trees = [tree, collisionTree].filter(Boolean)
  const hash = createHash('sha256')
    .update(
      JSON.stringify([cellSize, soft, simplify, tree && hashTree(tree), collisionCellSize, collisionTree && hashTree(collisionTree)])
    )
    .update(thin ? new Uint8Array(thin.positions.buffer, thin.positions.byteOffset, thin.positions.byteLength) : '')
    .update(thin ? thin.materials : '')
    .digest('hex')
  return {
    tree,
    thin,
    cellSize,
    soft,
    simplify,
    collisionTree,
    collisionCellSize,
    bounds: enclose([tree?.bounds, thin && meshBounds(thin)].filter(Boolean)),
    hash,
    cacheable: !trees.some(containsCustom),
  }
}

/**
 * Turn a built asset into triangles.
 *
 * @param {ReturnType<typeof buildAsset>} built
 * @returns {{ mesh: { positions: Float32Array, materials: Uint8Array },
 *   collision: { positions: Float32Array, materials: Uint8Array } | null, warnings: string[] }}
 *   `mesh` is what is drawn and `collision` what is collided with (null when
 *   nothing is), both in the contract every bake module shares: nine floats
 *   and one palette index per triangle, counter-clockwise from outside.
 *   `warnings` are sentences for the person (or model) who wrote the asset.
 */
export function meshAsset({ tree, thin, cellSize, soft, simplify, collisionTree, collisionCellSize }) {
  const solid = tree ? meshTree(tree, { cellSize, soft, simplify }) : null
  const mesh = solid && thin ? mergeMeshes([solid, thin]) : (solid ?? thin)
  const warnings = tree ? thinWarnings(tree, cellSize) : []

  // The default collision is the solid part itself: not a second pass over the
  // grid that happens to give the same triangles, but the same mesh.
  let collision = null
  if (collisionTree === tree && collisionCellSize === cellSize) {
    collision = solid
  } else if (collisionTree) {
    const own = collisionTree !== tree
    collision = meshTree(collisionTree, { cellSize: collisionCellSize, soft: own ? false : soft, simplify: own ? true : simplify })
    warnings.push(...thinWarnings(collisionTree, collisionCellSize).map((warning) => `collision: ${warning}`))
  }
  return { mesh, collision, warnings }
}

/** buildAsset() and meshAsset() in one call. Same arguments as buildAsset(). */
export function bakeAsset(asset, options) {
  const built = buildAsset(asset, options)
  return { ...built, ...meshAsset(built) }
}

function thinWarnings(tree, cellSize) {
  return thinFeatures(tree, cellSize).map(
    ({ kind, material, thickness, count, cut }) =>
      `${count} ${cut ? 'cut-out ' : ''}${kind} of '${material}' ${thickness.toFixed(3)} m thick: ` +
      `under two cells (${(cellSize * 2).toFixed(3)} m) it will break up or vanish`
  )
}

// Every constructor in sdf.js returns an object with a `kind` and `bounds`.
function isNode(value) {
  return typeof value?.kind === 'string' && Boolean(value.bounds)
}

function isMesh(value) {
  return (
    value?.positions instanceof Float32Array &&
    value.materials instanceof Uint8Array &&
    value.positions.length === value.materials.length * 9
  )
}

/** The box around a mesh's corners: { min: [x, y, z], max: [x, y, z] }. */
export function meshBounds({ positions }) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i])
    max[i % 3] = Math.max(max[i % 3], positions[i])
  }
  return { min, max }
}

/** The smallest box around several { min, max } boxes. */
export function enclose(boxes) {
  return {
    min: [0, 1, 2].map((axis) => Math.min(...boxes.map((box) => box.min[axis]))),
    max: [0, 1, 2].map((axis) => Math.max(...boxes.map((box) => box.max[axis]))),
  }
}
