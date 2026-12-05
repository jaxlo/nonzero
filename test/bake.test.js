// The bake script: it turns the asset modules into mesh files, the same
// bytes every time, and skips what has not changed. Everything is written to
// temporary directories; the repository's own public/baked/ is not touched.
//
// Importing the script must not start a bake (it only runs when executed
// directly), or `npm test` would write into the working tree.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bakeAll } from '../scripts/bake.mjs'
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
  // Only the .js files directly in assets/ are assets; a directory there
  // (assets/avatar/) holds data for another bake step.
  const names = readdirSync(new URL('../assets', import.meta.url))
    .filter((file) => file.endsWith('.js'))
    .map((file) => path.basename(file, '.js'))
    .sort()
  assert.deepEqual(results.map((r) => r.name), names, 'one result per .js file in assets/, in name order')
  assert.deepEqual(seen, names, 'onResult reports each as it finishes')
  for (const demo of ['boulder', 'kiosk', 'lamp-post']) assert.ok(names.includes(demo), `${demo} is one of the assets`)

  for (const { name, skipped, triangles, seconds, warnings } of results) {
    assert.equal(skipped, false)
    assert.ok(seconds > 0)
    const mesh = decodeMesh(readFileSync(path.join(outDir, `${name}.mesh.bin`)))
    assert.equal(mesh.materials.length, triangles)
    assert.ok(triangles > 0, `${name} has triangles`)
    assert.ok(signedVolume(mesh) > 0, `${name} faces outward`)

    const info = JSON.parse(readFileSync(path.join(outDir, `${name}.json`), 'utf8'))
    assert.equal(info.name, name)
    assert.equal(info.triangles, triangles)
    assert.match(info.hash, /^[0-9a-f]{64}$/)
    assert.deepEqual(info.warnings, warnings)

    // The feedback loop (design.md A6): a picture and a report of every asset.
    const png = readFileSync(path.join(outDir, `${name}.png`))
    assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${name}.png is a PNG`)
    assert.equal(info.report.triangles, triangles)
    assert.equal(info.report.closed, true, `${name} is a closed surface`)
    assert.ok(info.report.signedVolume > 0, `${name} is reported as facing outward`)
    assertInsideBounds(mesh, info.bounds, name)
  }

  const warnings = Object.fromEntries(results.map((r) => [r.name, r.warnings]))
  assert.deepEqual(warnings.boulder, [])
  assert.deepEqual(warnings.kiosk, [])
  assert.equal(warnings['lamp-post'].length, 1)
  assert.match(warnings['lamp-post'][0], /capsule of 'rubber' 0\.024 m thick: under two cells \(0\.100 m\)/)
})

test('baking twice gives identical bytes', async () => {
  const first = tempDir()
  const second = tempDir()
  await bakeAll({ outDir: first })
  await bakeAll({ outDir: second })
  const files = readdirSync(first).sort()
  assert.deepEqual(readdirSync(second).sort(), files)
  for (const kind of ['mesh.bin', 'png', 'json']) assert.ok(files.includes(`boulder.${kind}`), `a .${kind} file per asset`)
  for (const file of files) {
    assert.ok(readFileSync(path.join(first, file)).equals(readFileSync(path.join(second, file))), `${file} differs between two bakes`)
  }
})

test('an unchanged asset is skipped, and its files are left alone', async () => {
  const outDir = tempDir()
  const baked = await bakeAll({ outDir })
  const meshFile = path.join(outDir, 'kiosk.mesh.bin')
  const before = statSync(meshFile).mtimeMs

  const again = await bakeAll({ outDir })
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
  // (The avatar stage and its source come along because the script imports them.)
  for (const part of ['scripts/bake.mjs', 'scripts/bake-avatar.mjs', 'scripts/is-main.mjs', 'src/bake', 'src/shared/mesh-format.js', 'assets/avatar']) {
    cpSync(path.join(repo, part), path.join(root, part), { recursive: true })
  }
  writeFileSync(path.join(root, 'assets', 'ball.js'), `import { sphere } from '../src/bake/sdf.js'\nexport default { build: () => sphere(1, 'stone') }\n`)
  const script = path.join(root, 'scripts', 'bake.mjs')
  const { bakeAll: bakeCopy } = await import(pathToFileURL(script).href)
  assert.equal((await bakeCopy())[0].skipped, false)

  // What happens while "bake --watch" runs and someone works on the mesher:
  // the file on disk changes, the process still has the old mesher in memory.
  appendFileSync(path.join(root, 'src', 'bake', 'mesher.js'), '\n// edited\n')
  assert.equal((await bakeCopy())[0].skipped, true, 'the running process has nothing new to bake with')

  // A new process loads the edited code and must not trust the old output.
  const output = execFileSync(process.execPath, [script], { encoding: 'utf8' })
  assert.match(output, /ball\s+\d+ triangles\s+\d+\.\d+ s/, `baked again: ${output}`)
  assert.match(execFileSync(process.execPath, [script], { encoding: 'utf8' }), /ball\s+\d+ triangles\s+unchanged/)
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
