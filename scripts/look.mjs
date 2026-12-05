#!/usr/bin/env node
// Look at part of a baked scene, or at an asset with chosen params, without
// a browser: a preview sheet (src/bake/preview.js) of just that.
//
//   node scripts/look.mjs --scene <name> --box <x0>,<z0>,<x1>,<z1> --out <file.png>
//        [--y <y0>,<y1>] [--collision] [--size <W>x<H>]
//   node scripts/look.mjs --asset <name> --out <file.png>
//        [--params '<json>'] [--seed <n>] [--size <W>x<H>]
//
// Why: the bake draws one sheet per scene, and a whole plaza 90 m across on
// one sheet is a few pixels per prop. With --scene this reads the scene the
// last `npm run bake` wrote (public/baked/scenes/<name>.mesh.bin, or
// .col.bin with --collision), keeps the part inside the box (x and z in
// metres, either corner first; --y limits the height too, so a roof can be
// lifted off to see under it) and draws that. Triangles that cross the box
// are cut at its sides, so a solid cut open shows its inside: those faces
// are drawn dark grey (SECTION), not the magenta that marks a fault on an
// asset's sheet.
//
// With --asset it bakes one asset in memory with the given params and seed
// (the bake's own files are always the defaults) and draws it with its
// report. Nothing is written but the picture, so it is safe to run any time.
//
// The sheet is 1600 x 1200 unless --size says otherwise. Read it like any
// preview sheet: CLAUDE.md, "Looking at a mesh" (docs/bake.md).

import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bakeAsset } from '../src/bake/asset.js'
import { clipMesh } from '../src/bake/clip.js'
import { paletteRGB } from '../src/bake/palette.js'
import { renderViews } from '../src/bake/preview.js'
import { analyseMesh } from '../src/bake/report.js'
import { decodeMesh } from '../src/shared/mesh-format.js'
import { isMain } from './is-main.mjs'

// The colour of faces seen from behind in a cut scene: the inside of a wall
// the box sliced through. Darker than any lit face, so it reads as a section.
const SECTION = [28, 30, 36]

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const USAGE = `usage: node scripts/look.mjs --scene <name> --box <x0>,<z0>,<x1>,<z1> --out <file.png> [--y <y0>,<y1>] [--collision] [--size <W>x<H>]
       node scripts/look.mjs --asset <name> --out <file.png> [--params '<json>'] [--seed <n>] [--size <W>x<H>]`

/** The command line as options; throws a sentence on anything malformed. */
export function parseArgs(args) {
  const options = { collision: false, width: 1600, height: 1200, params: {}, seed: undefined }
  const numbers = (text, count, what) => {
    const values = String(text).split(',').map(Number)
    if (values.length !== count || !values.every(Number.isFinite)) throw new Error(`${what} must be ${count} numbers separated by commas, got '${text}'`)
    return values
  }
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]
    const value = () => {
      if (i + 1 >= args.length) throw new Error(`${flag} needs a value`)
      return args[++i]
    }
    if (flag === '--scene') options.scene = value()
    else if (flag === '--asset') options.asset = value()
    else if (flag === '--out') options.out = value()
    else if (flag === '--box') options.box = numbers(value(), 4, '--box')
    else if (flag === '--y') options.y = numbers(value(), 2, '--y')
    else if (flag === '--collision') options.collision = true
    else if (flag === '--params') options.params = JSON.parse(value())
    else if (flag === '--seed') options.seed = numbers(value(), 1, '--seed')[0]
    else if (flag === '--size') [options.width, options.height] = numbers(value().replace('x', ','), 2, '--size')
    else throw new Error(`unknown option ${flag}`)
  }
  if (!options.out) throw new Error('--out is required')
  if (Boolean(options.scene) === Boolean(options.asset)) throw new Error('give exactly one of --scene and --asset')
  if (options.scene && !options.box) throw new Error('--scene needs --box')
  return options
}

/** Draw what the options ask for; returns a line saying what was drawn. */
export async function look(options, { root = ROOT } = {}) {
  let mesh
  let summary
  let backFace // the preview's default, magenta, unless the mesh was cut
  if (options.scene) {
    const file = path.join(root, 'public', 'baked', 'scenes', `${options.scene}.${options.collision ? 'col' : 'mesh'}.bin`)
    const whole = decodeMesh(await readFile(file).catch(() => {
      throw new Error(`no baked scene at ${path.relative(root, file)}: run npm run bake first`)
    }))
    const [x0, z0, x1, z1] = options.box
    const [y0, y1] = options.y ?? [-Infinity, Infinity]
    mesh = clipMesh(whole, { min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)] })
    summary = `${mesh.materials.length} of ${whole.materials.length} triangles of ${options.scene} in the box`
    backFace = SECTION
  } else {
    const module = (await import(pathToFileURL(path.join(root, 'assets', `${options.asset}.js`)).href)).default
    const baked = bakeAsset(module, { params: options.params, seed: options.seed })
    mesh = baked.mesh
    const report = analyseMesh(mesh)
    summary = `${options.asset}: ${mesh.materials.length} triangles, ${baked.collision ? baked.collision.materials.length : 0} to collide with; ` +
      `bounds ${JSON.stringify(baked.bounds, (key, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value))}; closed ${report.closed}, components ${report.components}` +
      baked.warnings.map((warning) => `\n  warning: ${warning}`).join('')
  }
  await writeFile(options.out, renderViews(mesh, { paletteRGB: paletteRGB(), width: options.width, height: options.height, backFace }))
  return summary
}

if (isMain(import.meta.url)) {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`)
    process.exit(2)
  }
  look(options).then(
    (summary) => console.log(`${summary}\nwrote ${options.out}`),
    (error) => {
      console.error(`look failed: ${error.message}`)
      process.exit(1)
    }
  )
}
