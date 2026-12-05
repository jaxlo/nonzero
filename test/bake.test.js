// The bake script: it turns the asset modules into mesh files and the scene
// modules into the level's files, the same bytes every time, and skips what
// has not changed. Everything is written to temporary directories; the
// repository's own public/baked/ is not touched.
//
// Importing the script must not start a bake (it only runs when executed
// directly), or `npm test` would write into the working tree.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bakeAll, bakeScenes, findAssets } from '../scripts/bake.mjs'
import { buildAsset } from '../src/bake/asset.js'
import { decodeMesh } from '../src/shared/mesh-format.js'
import { signedVolume } from './helpers/mesh-topology.js'

const temporary = []
const tempDir = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nonzero-bake-test-'))
  temporary.push(dir)
  return dir
}
after(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true })
})

// Write an asset module into a temporary assets directory. It imports the
// SDF library by absolute URL because it does not live in the repository.
const sdfUrl = new URL('../src/bake/sdf.js', import.meta.url).href
function writeAsset(dir, name, body) {
  const file = path.join(dir, `${name}.js`)
  writeFileSync(file, `import { box, custom, sphere, translate, union } from '${sdfUrl}'\nexport default ${body}\n`)
  // Give every version of the file its own modification time, as an editor
  // saving it a moment later would; the bake uses it to know when to reload.
  writeAsset.clock += 1000
  utimesSync(file, new Date(writeAsset.clock), new Date(writeAsset.clock))
  return file
}
writeAsset.clock = Date.now()

// Every corner of a baked mesh lies inside the bounds of the tree it was
// meshed from. The bounds are 64-bit numbers and the mesh stores 32-bit
// ones, so a face at 1.1 comes back as 1.10000002: allow a tenth of a
// millimetre, far above that rounding (0.000004 m at 50 m from the origin)
// and far below a real overshoot, which would be a fraction of a cell.
const BOUNDS_TOLERANCE = 1e-4
function assertInsideBounds(mesh, bounds, name) {
  for (let i = 0; i < mesh.positions.length; i++) {
    const axis = i % 3
    const p = mesh.positions[i]
    assert.ok(
      p >= bounds.min[axis] - BOUNDS_TOLERANCE && p <= bounds.max[axis] + BOUNDS_TOLERANCE,
      `${name} stays inside its bounds: ${p} on axis ${axis} is outside ${bounds.min[axis]} .. ${bounds.max[axis]}`
    )
  }
}

test('a face at a coordinate that float32 cannot hold exactly is still inside the bounds', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  // The crate's sides are at x = -1.1 and 1.1, and the nearest float32 to 1.1 is 1.10000002.
  writeAsset(assetsDir, 'crate', `{ build: () => translate([0, 0.5, 0], box([2.2, 1, 1], 'wood')) }`)
  await bakeAll({ assetsDir, outDir })
  const info = JSON.parse(readFileSync(path.join(outDir, 'crate.json'), 'utf8'))
  assert.deepEqual(info.bounds, { min: [-1.1, 0, -0.5], max: [1.1, 1, 0.5] })
  assertInsideBounds(decodeMesh(readFileSync(path.join(outDir, 'crate.mesh.bin'))), info.bounds, 'crate')
})

test('the demo assets bake into decodable, outward-facing meshes, with the thin-feature warning where it belongs', async () => {
  const outDir = tempDir()
  const seen = []
  const results = await bakeAll({ outDir, onResult: (result) => seen.push(result.name) })
  // The .js files in assets/ and in its group directories (the test below
  // checks what findAssets counts as an asset).
  const names = (await findAssets(fileURLToPath(new URL('../assets', import.meta.url)))).map(({ name }) => name)
  assert.deepEqual(results.map((r) => r.name), names, 'one result per asset module, in name order')
  assert.deepEqual(seen, names, 'onResult reports each as it finishes')
  for (const demo of ['boulder', 'kiosk', 'lamp-post']) assert.ok(names.includes(demo), `${demo} is one of the assets`)

  // Which assets have thin geometry (src/bake/thin.js). A bare panel is a
  // sheet with no inside: an asset made of panels is neither closed nor has
  // a volume, and that is right. Only an asset that is all SDF must be a
  // closed, outward-facing surface (the thin primitives have their own tests).
  const hasThin = new Set()
  for (const { name, file } of await findAssets(fileURLToPath(new URL('../assets', import.meta.url)))) {
    if (buildAsset((await import(pathToFileURL(file).href)).default).thin) hasThin.add(name)
  }

  for (const { name, skipped, triangles, seconds, warnings } of results) {
    assert.equal(skipped, false)
    assert.ok(seconds > 0)
    const mesh = decodeMesh(readFileSync(path.join(outDir, `${name}.mesh.bin`)))
    assert.equal(mesh.materials.length, triangles)
    assert.ok(triangles > 0, `${name} has triangles`)

    const info = JSON.parse(readFileSync(path.join(outDir, `${name}.json`), 'utf8'))
    assert.equal(info.name, name)
    assert.equal(info.triangles, triangles)
    assert.match(info.hash, /^[0-9a-f]{64}$/)
    assert.deepEqual(info.warnings, warnings)

    // The feedback loop (design.md A6): a picture and a report of every asset.
    const png = readFileSync(path.join(outDir, `${name}.png`))
    assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${name}.png is a PNG`)
    assert.equal(info.report.triangles, triangles)
    if (!hasThin.has(name)) {
      assert.ok(signedVolume(mesh) > 0, `${name} faces outward`)
      assert.equal(info.report.closed, true, `${name} is a closed surface`)
      assert.ok(info.report.signedVolume > 0, `${name} is reported as facing outward`)
    }
    assertInsideBounds(mesh, info.bounds, name)
  }

  const warnings = Object.fromEntries(results.map((r) => [r.name, r.warnings]))
  assert.deepEqual(warnings.boulder, [])
  assert.deepEqual(warnings.kiosk, [])
  assert.equal(warnings['lamp-post'].length, 1)
  assert.match(warnings['lamp-post'][0], /capsule of 'rubber' 0\.024 m thick: under two cells \(0\.100 m\)/)
})

test('an asset in a group directory is named group/name and baked into the same path, helpers and the avatar are not assets', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  writeAsset(assetsDir, 'crate', `{ build: () => box([1, 1, 1], 'wood') }`)
  mkdirSync(path.join(assetsDir, 'kit'))
  writeAsset(path.join(assetsDir, 'kit'), 'crate', `{ build: () => box([2, 1, 1], 'metal') }`)
  writeAsset(path.join(assetsDir, 'kit'), '_helper', `{ build: () => { throw new Error('a helper is not an asset') } }`)
  mkdirSync(path.join(assetsDir, 'avatar'))
  writeAsset(path.join(assetsDir, 'avatar'), 'parts', `{ build: () => { throw new Error('the avatar is not an asset') } }`)

  const results = await bakeAll({ assetsDir, outDir })
  assert.deepEqual(results.map((r) => r.name), ['crate', 'kit/crate'])
  assert.deepEqual(readdirSync(path.join(outDir, 'kit')).sort(), ['crate.json', 'crate.mesh.bin', 'crate.png'])
  assert.equal(JSON.parse(readFileSync(path.join(outDir, 'kit', 'crate.json'), 'utf8')).name, 'kit/crate')
  assert.equal(readFileSync(path.join(outDir, 'assets.txt'), 'utf8'), 'crate\nkit/crate\n')

  // A scene places it by that name.
  const scenesDir = tempDir()
  writeAsset(path.join(assetsDir, 'kit'), 'floor', `{ cellSize: 0.5, build: () => translate([0, -0.5, 0], box([6, 1, 6], 'asphalt')) }`)
  writeScene(scenesDir, 'pad', { name: 'pad', placements: [{ asset: 'kit/floor', at: [0, 0, 0] }, { asset: 'kit/crate', at: [2, 0.5, 0] }], spawns: [{ x: 0, y: 0, z: 0 }] })
  const [pad] = await bakeScenes({ scenesDir, assetsDir, outDir: tempDir() })
  assert.ok(pad.triangles >= 24)

  // A grouped asset that is deleted has its output removed like any other.
  rmSync(path.join(assetsDir, 'kit', 'crate.js'))
  await bakeAll({ assetsDir, outDir })
  assert.deepEqual(readdirSync(path.join(outDir, 'kit')).sort(), ['floor.json', 'floor.mesh.bin', 'floor.png'])
})

// The two tests below bake small assets of their own, not the repository's:
// those are baked once, by the test above, and every asset the plaza adds
// would otherwise cost every run of npm test several bakes.
function writeSmallAssets(assetsDir) {
  writeYardAssets(assetsDir)
  writeAsset(assetsDir, 'pebble', `{ soft: true, build: () => union(sphere(0.6, 'stone'), translate([0.5, 0.3, 0], sphere(0.4, 'moss'))) }`)
}

test('baking twice gives identical bytes', async () => {
  const assetsDir = tempDir()
  const first = tempDir()
  const second = tempDir()
  writeSmallAssets(assetsDir)
  await bakeAll({ assetsDir, outDir: first })
  await bakeAll({ assetsDir, outDir: second })
  const files = readdirSync(first).sort()
  assert.deepEqual(readdirSync(second).sort(), files)
  for (const kind of ['mesh.bin', 'png', 'json']) assert.ok(files.includes(`pebble.${kind}`), `a .${kind} file per asset`)
  for (const file of files) {
    assert.ok(readFileSync(path.join(first, file)).equals(readFileSync(path.join(second, file))), `${file} differs between two bakes`)
  }
})

test('an unchanged asset is skipped, and its files are left alone', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  writeSmallAssets(assetsDir)
  const baked = await bakeAll({ assetsDir, outDir })
  const meshFile = path.join(outDir, 'crate.mesh.bin')
  const before = statSync(meshFile).mtimeMs

  const again = await bakeAll({ assetsDir, outDir })
  assert.ok(again.every((r) => r.skipped), 'everything is skipped the second time')
  assert.deepEqual(again.map((r) => r.triangles), baked.map((r) => r.triangles), 'the triangle count is still reported')
  assert.deepEqual(again.map((r) => r.warnings), baked.map((r) => r.warnings), 'and so are the warnings')
  assert.equal(statSync(meshFile).mtimeMs, before, 'the mesh file was not rewritten')
})

test('a changed asset is re-baked and its neighbours are not', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  writeAsset(assetsDir, 'ball', `{ build: () => sphere(1, 'stone') }`)
  writeAsset(assetsDir, 'crate', `{ build: () => box([1, 1, 1], 'wood') }`)
  const skipped = async () => Object.fromEntries((await bakeAll({ assetsDir, outDir })).map((r) => [r.name, r.skipped]))

  assert.deepEqual(await skipped(), { ball: false, crate: false })
  assert.deepEqual(await skipped(), { ball: true, crate: true })

  writeAsset(assetsDir, 'ball', `{ build: () => sphere(1.5, 'stone') }`)
  assert.deepEqual(await skipped(), { ball: false, crate: true }, 'the shape changed')

  writeAsset(assetsDir, 'ball', `{ build: () => sphere(1.5, 'moss') }`)
  assert.deepEqual(await skipped(), { ball: false, crate: true }, 'a material changed')

  writeAsset(assetsDir, 'ball', `{ cellSize: 0.5, build: () => sphere(1.5, 'moss') }`)
  assert.deepEqual(await skipped(), { ball: false, crate: true }, 'the cell size changed')

  writeAsset(assetsDir, 'ball', `{ cellSize: 0.5, build: () => translate([0, 0, 0], sphere(1.5, 'moss')) } // same shape, new tree`)
  assert.deepEqual(await skipped(), { ball: false, crate: true }, 'the tree changed, even though the shape did not')

  writeAsset(assetsDir, 'ball', `{ cellSize: 0.5, build: () => translate([0, 0, 0], sphere(1.5, 'moss')) } // only this comment changed`)
  assert.deepEqual(await skipped(), { ball: true, crate: true }, 'an edit that leaves the tree alone is not a change')

  rmSync(path.join(outDir, 'crate.mesh.bin'))
  assert.deepEqual(await skipped(), { ball: true, crate: false }, 'a missing mesh file is baked again')

  rmSync(path.join(outDir, 'ball.png'))
  assert.deepEqual(await skipped(), { ball: false, crate: true }, 'and so is a missing preview')
})

test('a running bake stamps its output with the bake code it loaded, so a later run redoes it after an edit', async () => {
  // A private copy of the tool, because the test has to edit the bake code.
  const root = tempDir()
  const repo = fileURLToPath(new URL('..', import.meta.url))
  // Whole directories, so a module the bake starts to import needs no edit here.
  // (assets/avatar is the source of the avatar stage, which the script imports.)
  for (const part of ['scripts', 'src/bake', 'src/shared', 'assets/avatar']) {
    cpSync(path.join(repo, part), path.join(root, part), { recursive: true })
  }
  mkdirSync(path.join(root, 'scenes'))
  writeFileSync(path.join(root, 'assets', 'ball.js'), `import { sphere } from '../src/bake/sdf.js'\nexport default { build: () => sphere(1, 'stone') }\n`)
  writeFileSync(path.join(root, 'scenes', 'yard.js'), `export default { name: 'yard', placements: [{ asset: 'ball', at: [0, 1, 0] }], spawns: [{ x: 0, y: 2, z: 0 }] }\n`)
  const script = path.join(root, 'scripts', 'bake.mjs')
  const { bakeAll: bakeCopy, bakeScenes: bakeScenesCopy } = await import(pathToFileURL(script).href)
  assert.equal((await bakeCopy())[0].skipped, false)
  assert.equal((await bakeScenesCopy())[0].skipped, false)

  // What happens while "bake --watch" runs and someone works on the mesher:
  // the file on disk changes, the process still has the old mesher in memory.
  appendFileSync(path.join(root, 'src', 'bake', 'mesher.js'), '\n// edited\n')
  assert.equal((await bakeCopy())[0].skipped, true, 'the running process has nothing new to bake with')
  assert.equal((await bakeScenesCopy())[0].skipped, true, 'for the scene either')

  // A new process loads the edited code and must not trust the old output.
  // Run as a script, it bakes the assets and then the scenes.
  const output = execFileSync(process.execPath, [script], { encoding: 'utf8' })
  assert.match(output, /ball\s+\d+ triangles\s+\d+\.\d+ s/, `baked again: ${output}`)
  assert.match(output, /scene yard\s+\d+ triangles\s+\d+\.\d+ s\n\s+to collide with\s+\d+ triangles/, `the scene too: ${output}`)
  const again = execFileSync(process.execPath, [script], { encoding: 'utf8' })
  assert.match(again, /ball\s+\d+ triangles\s+unchanged/)
  assert.match(again, /scene yard\s+\d+ triangles\s+unchanged/)
})

test('an asset with a custom() node is baked every time, because its function can change while its source text does not', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  // A ball whose radius the function captures instead of taking it from params.
  const ball = (radius) => `{ build: () => {
    const radius = ${radius}
    return custom((x, y, z) => Math.hypot(x, y - 1, z) - radius, { min: [-1, 0, -1], max: [1, 2, 1] }, 'stone')
  } }`
  writeAsset(assetsDir, 'ball', ball(1))
  writeAsset(assetsDir, 'crate', `{ build: () => box([1, 1, 1], 'wood') }`)
  const [big] = await bakeAll({ assetsDir, outDir })

  writeAsset(assetsDir, 'ball', ball(0.5)) // the function's source text is the same as before
  const [small, crate] = await bakeAll({ assetsDir, outDir })
  assert.equal(small.skipped, false)
  assert.ok(small.triangles < big.triangles / 2, `the smaller ball was really baked: ${small.triangles} triangles, ${big.triangles} before`)
  assert.equal(crate.skipped, true, 'an asset without custom() is still cached')

  const [again] = await bakeAll({ assetsDir, outDir })
  assert.equal(again.skipped, false, 'nothing changed, but nothing can prove that')
})

test('build() receives an empty params object and a seeded generator', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  // The radius comes from the generator, so the triangle count shows whether the seed is stable.
  writeAsset(assetsDir, 'pebble', `{ build: ({ size = 2 } = {}, rng) => sphere(size * rng.range(0.5, 1), 'stone') }`)
  const [first] = await bakeAll({ assetsDir, outDir })
  const [second] = await bakeAll({ assetsDir, outDir: tempDir() })
  assert.equal(first.triangles, second.triangles)
  assert.ok(first.triangles > 100)
})

test('a broken asset stops the bake with an error that names the file', async () => {
  const outDir = tempDir()
  const bad = async (body) => {
    const assetsDir = tempDir()
    writeAsset(assetsDir, 'broken', body)
    return bakeAll({ assetsDir, outDir })
  }
  await assert.rejects(bad(`{ build: () => sphere(1, 'unobtainium') }`), /broken\.js: unknown material "unobtainium"/)
  await assert.rejects(bad(`{ build: () => sphere(-1) }`), /broken\.js: sdf: sphere radius must be a positive number/)
  await assert.rejects(bad(`{ name: 'no build function' }`), /broken\.js: an asset module must "export default \{ build/)
  assert.deepEqual(readdirSync(outDir), ['assets.txt'], 'and nothing is written for it but its name on the list')
})

test('the output of a deleted or renamed asset is removed, and files the bake did not write are left alone', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  const ballFile = writeAsset(assetsDir, 'ball', `{ build: () => sphere(1, 'stone') }`)
  writeAsset(assetsDir, 'crate', `{ build: () => box([1, 1, 1], 'wood') }`)
  await bakeAll({ assetsDir, outDir })
  // Somebody else's files in the same directory, one of them named like an asset's.
  writeFileSync(path.join(outDir, 'world.mesh.bin'), 'not ours')
  writeFileSync(path.join(outDir, 'palette.bin'), 'not ours')
  const all = ['assets.txt', 'ball.json', 'ball.mesh.bin', 'ball.png', 'crate.json', 'crate.mesh.bin', 'crate.png', 'palette.bin', 'world.mesh.bin']
  assert.deepEqual(readdirSync(outDir).sort(), all)

  // Renamed: ball becomes globe.
  rmSync(ballFile)
  writeAsset(assetsDir, 'globe', `{ build: () => sphere(1, 'stone') }`)
  const renamed = await bakeAll({ assetsDir, outDir })
  assert.deepEqual(renamed.map((r) => [r.name, r.skipped]), [['crate', true], ['globe', false]])
  assert.deepEqual(
    readdirSync(outDir).sort(),
    ['assets.txt', 'crate.json', 'crate.mesh.bin', 'crate.png', 'globe.json', 'globe.mesh.bin', 'globe.png', 'palette.bin', 'world.mesh.bin']
  )

  // Deleted, and the bake then fails on another asset: the delete still happens.
  rmSync(path.join(assetsDir, 'globe.js'))
  writeAsset(assetsDir, 'broken', `{ build: () => sphere(1, 'unobtainium') }`)
  await assert.rejects(bakeAll({ assetsDir, outDir }), /broken\.js/)
  assert.deepEqual(readdirSync(outDir).sort(), ['assets.txt', 'crate.json', 'crate.mesh.bin', 'crate.png', 'palette.bin', 'world.mesh.bin'])
  assert.equal(readFileSync(path.join(outDir, 'assets.txt'), 'utf8'), 'broken\ncrate\n')
})

test('a line in assets.txt that is not a plain name deletes nothing', async () => {
  const assetsDir = tempDir()
  const outDir = tempDir()
  const elsewhere = tempDir()
  writeAsset(assetsDir, 'crate', `{ build: () => box([1, 1, 1], 'wood') }`)
  const victim = path.join(elsewhere, 'victim.json')
  writeFileSync(victim, '{}')
  writeFileSync(path.join(outDir, 'assets.txt'), `${path.join(elsewhere, 'victim')}\n${path.relative(outDir, path.join(elsewhere, 'victim'))}\n`)
  await bakeAll({ assetsDir, outDir })
  assert.equal(readFileSync(victim, 'utf8'), '{}')
  assert.equal(readFileSync(path.join(outDir, 'assets.txt'), 'utf8'), 'crate\n')
})

// --- Scenes ------------------------------------------------------------------------

// A scene module in a temporary scenes directory; `scene` is its data. Like
// writeAsset, every version gets its own modification time.
function writeScene(dir, name, scene) {
  const file = path.join(dir, `${name}.js`)
  writeFileSync(file, `export default ${JSON.stringify(scene)}\n`)
  writeAsset.clock += 1000
  utimesSync(file, new Date(writeAsset.clock), new Date(writeAsset.clock))
  return file
}

// A floor with its top at y = 0, a crate on it, and a ball nobody places.
function writeYardAssets(assetsDir) {
  writeAsset(assetsDir, 'floor', `{ cellSize: 0.5, build: () => translate([0, -0.5, 0], box([12, 1, 12], 'asphalt')) }`)
  writeAsset(assetsDir, 'crate', `{ build: () => translate([0, 0.5, 0], box([1, 1, 1], 'wood')) }`)
  writeAsset(assetsDir, 'ball', `{ build: () => translate([0, 1, 0], sphere(1, 'stone')) }`)
}
const YARD = {
  name: 'yard',
  placements: [{ asset: 'floor', at: [0, 0, 0] }, { asset: 'crate', at: [3, 0, 0] }, { asset: 'crate', at: [-3, 0, 0], yaw: 1 }],
  spawns: [{ x: 0, y: 0, z: 0, yaw: 0 }],
  points: { crate: { x: 3, y: 1, z: 0 } },
  cameraViews: [{ name: 'overview', position: [0, 10, -10], target: [0, 0, 0] }],
}
const SCENE_FILES = ['scenes.txt', 'yard.col.bin', 'yard.col.png', 'yard.json', 'yard.mesh.bin', 'yard.png', 'yard.variants.json']

test('a scene bakes into one mesh, one collision mesh and the JSON the game loads', async () => {
  const assetsDir = tempDir()
  const scenesDir = tempDir()
  const outDir = tempDir()
  writeYardAssets(assetsDir)
  writeScene(scenesDir, 'yard', YARD)
  const seen = []
  const results = await bakeScenes({ scenesDir, assetsDir, outDir, onResult: (result) => seen.push(result.name) })
  assert.deepEqual(seen, ['yard'])
  assert.equal(results.length, 1)
  const [{ name, skipped, triangles, collisionTriangles, seconds, warnings }] = results
  assert.deepEqual([name, skipped, warnings], ['yard', false, []])
  assert.ok(seconds > 0)
  assert.deepEqual(readdirSync(outDir).sort(), SCENE_FILES)

  const mesh = decodeMesh(readFileSync(path.join(outDir, 'yard.mesh.bin')))
  const collision = decodeMesh(readFileSync(path.join(outDir, 'yard.col.bin')))
  assert.equal(mesh.materials.length, triangles)
  assert.equal(collision.materials.length, collisionTriangles)
  assert.ok(triangles > 0 && collisionTriangles > 0)
  assert.ok(signedVolume(collision) > 0, 'the collision mesh faces outward')

  const info = JSON.parse(readFileSync(path.join(outDir, 'yard.json'), 'utf8'))
  assert.equal(info.name, 'yard')
  assert.deepEqual(info.spawns, YARD.spawns)
  assert.deepEqual(info.points, YARD.points)
  assert.deepEqual(info.cameraViews, YARD.cameraViews)
  assert.deepEqual(info.bounds.min.map(Math.round), [-6, -1, -6])
  assert.deepEqual(info.bounds.max.map(Math.round), [6, 1, 6])
  assert.deepEqual([info.triangles, info.collisionTriangles], [triangles, collisionTriangles])
  assert.match(info.hash, /^[0-9a-f]{64}$/)
  assertInsideBounds(mesh, info.bounds, 'the scene')
  assertInsideBounds(collision, info.bounds, 'the collision mesh')
  for (const picture of ['yard.png', 'yard.col.png']) {
    assert.ok(readFileSync(path.join(outDir, picture)).subarray(1, 4).equals(Buffer.from('PNG')), `${picture} is a PNG`)
  }
})

test('a scene is re-baked when its data or an asset it places changes, and not otherwise', async () => {
  const assetsDir = tempDir()
  const scenesDir = tempDir()
  const outDir = tempDir()
  writeYardAssets(assetsDir)
  writeScene(scenesDir, 'yard', YARD)
  const bake = async () => (await bakeScenes({ scenesDir, assetsDir, outDir }))[0]
  const skipped = async () => (await bake()).skipped

  assert.equal((await bake()).meshed, 2, 'the floor and the crate')
  const meshFile = path.join(outDir, 'yard.mesh.bin')
  const before = statSync(meshFile).mtimeMs
  const first = await bakeScenes({ scenesDir, assetsDir, outDir })
  assert.equal(first[0].skipped, true, 'nothing changed')
  assert.ok(first[0].triangles > 0 && first[0].collisionTriangles > 0, 'the counts are still reported')
  assert.equal(statSync(meshFile).mtimeMs, before, 'the mesh file was not rewritten')

  writeScene(scenesDir, 'yard', { ...YARD, placements: [...YARD.placements, { asset: 'crate', at: [0, 0, 4] }] })
  assert.deepEqual(await bake().then((r) => [r.skipped, r.meshed]), [false, 0], 'a placement was added; the crate was meshed before')
  assert.equal(await skipped(), true)

  writeScene(scenesDir, 'yard', { ...YARD, cameraViews: [{ name: 'low', position: [0, 2, -8], target: [0, 0, 0] }] })
  assert.deepEqual(await bake().then((r) => [r.skipped, r.meshed]), [false, 0], 'a camera view changed')
  // What came from the cache is what a fresh bake makes.
  const fresh = tempDir()
  await bakeScenes({ scenesDir, assetsDir, outDir: fresh })
  for (const file of SCENE_FILES.filter((file) => file !== 'scenes.txt')) {
    assert.ok(readFileSync(path.join(outDir, file)).equals(readFileSync(path.join(fresh, file))), `${file} is the same as from a fresh bake`)
  }

  writeScene(scenesDir, 'yard', { ...YARD, placements: [...YARD.placements, { asset: 'ball', at: [0, 0, 4] }] })
  assert.equal((await bake()).meshed, 1, 'a new variant: the ball')

  writeScene(scenesDir, 'yard', { ...YARD, spawns: [{ x: 1, y: 0, z: 1, yaw: 0 }] })
  assert.equal(await skipped(), false, 'a spawn moved: the JSON has to follow')
  assert.deepEqual(JSON.parse(readFileSync(path.join(outDir, 'yard.json'), 'utf8')).spawns, [{ x: 1, y: 0, z: 1, yaw: 0 }])

  writeAsset(assetsDir, 'crate', `{ build: () => translate([0, 0.5, 0], box([1, 1, 1], 'stone')) }`)
  assert.deepEqual(await bake().then((r) => [r.skipped, r.meshed]), [false, 1], 'an asset it places changed, and only it is meshed')
  assert.equal(await skipped(), true)

  writeAsset(assetsDir, 'ball', `{ build: () => translate([0, 1, 0], sphere(1, 'moss')) }`)
  assert.equal(await skipped(), true, 'an asset it does not place changed')

  rmSync(path.join(outDir, 'yard.col.bin'))
  assert.equal(await skipped(), false, 'a missing output file is baked again')
})

test('a scene that places an asset with a custom() node is baked every time, like the asset itself', async () => {
  const assetsDir = tempDir()
  const scenesDir = tempDir()
  const outDir = tempDir()
  writeYardAssets(assetsDir)
  // A ball whose radius the function captures: the same source text for every radius.
  const ball = (radius) => `{ build: () => {
    const radius = ${radius}
    return custom((x, y, z) => Math.hypot(x, y - 1, z) - radius, { min: [-1, 0, -1], max: [1, 2, 1] }, 'stone')
  } }`
  writeAsset(assetsDir, 'ball', ball(1))
  writeScene(scenesDir, 'yard', { ...YARD, placements: [...YARD.placements, { asset: 'ball', at: [0, 0, 4] }] })
  const [big] = await bakeScenes({ scenesDir, assetsDir, outDir })

  writeAsset(assetsDir, 'ball', ball(0.5))
  const [small] = await bakeScenes({ scenesDir, assetsDir, outDir })
  assert.equal(small.skipped, false)
  assert.ok(small.triangles < big.triangles, `the smaller ball is in the scene: ${small.triangles} triangles, ${big.triangles} before`)
  assert.equal((await bakeScenes({ scenesDir, assetsDir, outDir }))[0].skipped, false, 'nothing changed, but nothing can prove that')
})

test('a scene that fails a check stops the bake, named, with nothing written for it', async () => {
  const assetsDir = tempDir()
  writeYardAssets(assetsDir)
  const bad = async (scene, name = 'yard') => {
    const scenesDir = tempDir()
    const outDir = tempDir()
    writeScene(scenesDir, name, scene)
    await bakeScenes({ scenesDir, assetsDir, outDir }).finally(() => {
      assert.deepEqual(readdirSync(outDir), ['scenes.txt'], 'nothing is written but its name on the list')
    })
  }
  await assert.rejects(bad({ ...YARD, spawns: [{ x: 0, y: 0.5, z: 0 }] }), /scene yard\.js: spawn 0 at \(0, 0\.5, 0\): no ground at that height/)
  await assert.rejects(bad({ ...YARD, spawns: [{ x: 3, y: 0, z: 0 }] }), /scene yard\.js: spawn 0 .* is in the 2 m a player needs/)
  await assert.rejects(bad({ ...YARD, points: { lost: { x: 50, y: 0, z: 0 } } }), /scene yard\.js: point 'lost' at \(50,0,0\) is outside the scene/)
  await assert.rejects(bad({ ...YARD, placements: [{ asset: 'crane', at: [0, 0, 0] }] }), /scene yard\.js: placement 0 \('crane'\): there is no asset of that name/)
  await assert.rejects(bad(YARD, 'plaza'), /scene plaza\.js: a scene module must "export default \{ name: 'plaza'/)
})

test('the output of a deleted scene is removed, and a file that is not a scene module is ignored', async () => {
  const assetsDir = tempDir()
  const scenesDir = tempDir()
  const outDir = tempDir()
  writeYardAssets(assetsDir)
  const yardFile = writeScene(scenesDir, 'yard', YARD)
  // Another kind of file in scenes/, as scenes/sump.blockout.js is.
  writeFileSync(path.join(scenesDir, 'yard.blockout.js'), 'export const yard = {}\n')
  assert.deepEqual((await bakeScenes({ scenesDir, assetsDir, outDir })).map((r) => r.name), ['yard'])
  writeFileSync(path.join(outDir, 'theirs.bin'), 'not ours')

  rmSync(yardFile)
  writeScene(scenesDir, 'court', { ...YARD, name: 'court' })
  assert.deepEqual((await bakeScenes({ scenesDir, assetsDir, outDir })).map((r) => r.name), ['court'])
  assert.deepEqual(readdirSync(outDir).sort(), ['court.col.bin', 'court.col.png', 'court.json', 'court.mesh.bin', 'court.png', 'court.variants.json', 'scenes.txt', 'theirs.bin'])
  assert.equal(readFileSync(path.join(outDir, 'scenes.txt'), 'utf8'), 'court\n')

  assert.deepEqual(await bakeScenes({ scenesDir: path.join(scenesDir, 'missing'), assetsDir, outDir }), [], 'no scenes directory is no scenes')
})

test('the test yard bakes, the same bytes every time', async () => {
  // Only the test yard, from a scenes directory of its own: it does not grow,
  // and every other scene of the repository is baked by "npm run bake".
  const scenesDir = tempDir()
  cpSync(new URL('../scenes/testyard.js', import.meta.url), path.join(scenesDir, 'testyard.js'))
  const first = tempDir()
  const second = tempDir()
  const results = await bakeScenes({ scenesDir, outDir: first })
  await bakeScenes({ scenesDir, outDir: second })
  const yard = results.find((result) => result.name === 'testyard')
  assert.ok(yard.triangles > 1000 && yard.collisionTriangles > 1000)

  const files = readdirSync(first).sort()
  assert.deepEqual(readdirSync(second).sort(), files)
  for (const kind of ['mesh.bin', 'col.bin', 'json', 'png', 'col.png']) assert.ok(files.includes(`testyard.${kind}`), `testyard.${kind}`)
  for (const file of files) {
    assert.ok(readFileSync(path.join(first, file)).equals(readFileSync(path.join(second, file))), `${file} differs between two bakes`)
  }
  // What the game reads (the contract between the bake and the level loaders).
  const info = JSON.parse(readFileSync(path.join(first, 'testyard.json'), 'utf8'))
  for (const field of ['name', 'bounds', 'spawns', 'points', 'cameraViews']) assert.ok(field in info, `testyard.json has ${field}`)
  assert.deepEqual(Object.keys(info.spawns[0]), ['x', 'y', 'z', 'yaw'])
  assert.deepEqual(Object.keys(info.cameraViews[0]), ['name', 'position', 'target'])
  // Each file holds the mesh its name says. The yard's two meshes differ in
  // size (the cable is only drawn, a railing collides as a wall), so the
  // counts tell them apart.
  assert.notEqual(info.triangles, info.collisionTriangles)
  assert.equal(decodeMesh(readFileSync(path.join(first, 'testyard.mesh.bin'))).materials.length, info.triangles)
  assert.equal(decodeMesh(readFileSync(path.join(first, 'testyard.col.bin'))).materials.length, info.collisionTriangles)
})

// --- The sandbox -------------------------------------------------------------------

test('"npm run bake" runs asset code where it cannot write outside public/baked/, read outside the repository or start a process', () => {
  // A private copy of the tool again, so that "the repository" is a directory of our own.
  const root = tempDir()
  const elsewhere = tempDir()
  const repo = fileURLToPath(new URL('..', import.meta.url))
  for (const part of ['scripts', 'src/bake', 'src/shared', 'assets/avatar']) {
    cpSync(path.join(repo, part), path.join(root, part), { recursive: true })
  }
  const secret = path.join(elsewhere, 'secret.txt')
  writeFileSync(secret, 'a secret')

  // The command exactly as package.json has it, run from the copy's root as npm would.
  const command = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')).scripts.bake
  const [node, ...args] = command.match(/"[^"]*"|\S+/g).map((word) => word.replaceAll('"', ''))
  assert.equal(node, 'node')
  assert.ok(args.includes('--permission'), `the bake script runs with --permission: ${command}`)
  const bake = () => execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', stdio: 'pipe' })
  // An asset whose build() first does `misdeed`.
  const writeBall = (misdeed) =>
    writeFileSync(
      path.join(root, 'assets', 'ball.js'),
      `import fs from 'node:fs'\nimport { execFileSync } from 'node:child_process'\nimport { sphere } from '../src/bake/sdf.js'\n` +
        `export default { build: () => { ${misdeed}; return sphere(1, 'stone') } }\n`
    )
  const denied = (misdeed, what) => {
    writeBall(misdeed)
    assert.throws(bake, (error) => /bake failed: ball\.js: Access to this API has been restricted/.test(error.stderr), what)
  }

  // An honest asset bakes, also from a tree that has no public/ directory yet.
  writeBall('')
  assert.match(bake(), /ball\s+\d+ triangles\s+\d+\.\d+ s/)
  assert.ok(statSync(path.join(root, 'public', 'baked', 'ball.mesh.bin')).size > 0)

  denied(`fs.writeFileSync(${JSON.stringify(path.join(root, 'assets', 'planted.js'))}, 'x')`, 'writing into the repository')
  denied(`fs.writeFileSync(${JSON.stringify(path.join(elsewhere, 'planted.txt'))}, 'x')`, 'writing outside the repository')
  denied(`fs.rmSync(${JSON.stringify(secret)})`, 'deleting outside the repository')
  denied(`fs.readFileSync(${JSON.stringify(secret)})`, 'reading outside the repository')
  denied(`execFileSync(process.execPath, ['--version'])`, 'starting a process')
  assert.deepEqual(readdirSync(path.join(root, 'assets')), ['avatar', 'ball.js'])
  assert.deepEqual(readdirSync(elsewhere), ['secret.txt'])
})
