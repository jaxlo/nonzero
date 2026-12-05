// The colormap file: what the bake writes is what the client reads, anything
// else is refused with a reason, and the bake stage writes the real palette.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bakeColormap } from '../scripts/bake-colormap.mjs'
import { buildColormap } from '../src/bake/colormap.js'
import { PALETTE, materialIndex } from '../src/bake/palette.js'
import { COLORMAP_VERSION, decodeColormap, encodeColormap } from '../src/shared/colormap-format.js'
import { SAMPLE_PALETTE } from './helpers/sample-palette.js'

const colormap = buildColormap(SAMPLE_PALETTE)

const temporary = []
function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'nonzero-colormap-test-'))
  temporary.push(dir)
  return dir
}
after(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true })
})

test('a colormap survives encoding and decoding unchanged', () => {
  assert.deepEqual(decodeColormap(encodeColormap(colormap)), colormap)
})

test('the layout is the documented one: magic, version, three sizes, the table, the sky', () => {
  const bytes = encodeColormap(colormap)
  assert.ok(bytes instanceof Uint8Array)
  assert.equal(bytes.length, 20 + 256 * 32 * 4 * 4 + 4 * 9)
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'NZCM')
  const view = new DataView(bytes.buffer)
  assert.deepEqual([4, 8, 12, 16].map((offset) => view.getUint32(offset, true)), [COLORMAP_VERSION, 256, 32, 4])
  assert.deepEqual(bytes.subarray(20, 20 + colormap.data.length), colormap.data)
  assert.deepEqual(bytes.subarray(20 + colormap.data.length), colormap.sky)
})

test('decoding accepts an ArrayBuffer and a Node Buffer, and returns plain typed arrays', () => {
  const bytes = encodeColormap(colormap)
  assert.deepEqual(decodeColormap(bytes.buffer), colormap)
  const fromBuffer = decodeColormap(Buffer.concat([Buffer.from('padding'), Buffer.from(bytes)]).subarray(7))
  assert.deepEqual(fromBuffer, colormap)
  assert.equal(fromBuffer.data.constructor, Uint8Array)
  assert.equal(fromBuffer.sky.constructor, Uint8Array)
})

test('files that are not colormaps, and a colormap of the wrong size, are refused with a reason', () => {
  const good = encodeColormap(colormap)
  assert.throws(() => decodeColormap(new TextEncoder().encode('<!doctype html><html>not found</html>')), /wrong magic number/)
  assert.throws(() => decodeColormap(new Uint8Array(3)), /wrong magic number/)

  const stale = good.slice()
  new DataView(stale.buffer).setUint32(4, COLORMAP_VERSION + 1, true)
  assert.throws(() => decodeColormap(stale), /version 2 but this code reads version 1.*npm run bake/)

  assert.throws(() => decodeColormap(good.subarray(0, good.length - 1)), /truncated or corrupt/)
  assert.throws(() => decodeColormap(new Uint8Array([...good, 0])), /truncated or corrupt/)
  assert.throws(() => encodeColormap({ ...colormap, sky: colormap.sky.subarray(1) }), /35 sky bytes/)
  assert.throws(() => encodeColormap({ ...colormap, keyframes: 3 }), /256 x 32 x 3/)
})

test('the bake stage writes the real palette as colormap.bin, with a picture, the same bytes every time', async () => {
  const first = tempDir()
  const second = tempDir()
  await bakeColormap(first)
  await bakeColormap(path.join(second, 'not', 'there', 'yet'))
  const file = readFileSync(path.join(first, 'colormap.bin'))
  assert.ok(file.equals(readFileSync(path.join(second, 'not', 'there', 'yet', 'colormap.bin'))))

  const baked = decodeColormap(file)
  assert.deepEqual([baked.entries, baked.lightLevels, baked.keyframes], [256, 32, 4])
  // Neon is the palette colour itself at night (keyframe 3) and marked in alpha;
  // an ordinary material is not marked, and entries past the palette are empty.
  const cell = (keyframe, level, entry) => [...baked.data.subarray(((keyframe * 32 + level) * 256 + entry) * 4).subarray(0, 4)]
  assert.deepEqual(cell(3, 0, materialIndex('neon.magenta')), [0xff, 0x2b, 0xd6, 255])
  assert.equal(cell(1, 31, materialIndex('concrete'))[3], 0)
  assert.ok(cell(1, 31, materialIndex('concrete'))[0] > 60)
  assert.deepEqual(cell(1, 31, PALETTE.length), [0, 0, 0, 0])

  const picture = readFileSync(path.join(first, 'colormap.png'))
  assert.deepEqual([...picture.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'a PNG file')
  assert.equal(picture.readUInt32BE(16), 256, 'as wide as the palette')
  assert.equal(picture.readUInt32BE(20), 32 * 4, 'one band of 32 levels per keyframe')
})

test('the bake command writes the colormap next to the meshes', async () => {
  // The stage is one line in the main() of scripts/bake.mjs, a file several
  // people edit. Without that line every other test passes and the game
  // draws nothing. So: a private copy of the tool with no assets (only the
  // avatar's source, which the script imports), run as "npm run bake" runs it.
  const root = tempDir()
  const repo = fileURLToPath(new URL('..', import.meta.url))
  for (const part of ['scripts', 'src/bake', 'src/shared', 'assets/avatar']) {
    cpSync(path.join(repo, part), path.join(root, part), { recursive: true })
  }
  execFileSync(process.execPath, [path.join(root, 'scripts', 'bake.mjs')], { encoding: 'utf8' })

  const expected = tempDir()
  await bakeColormap(expected)
  for (const file of ['colormap.bin', 'colormap.png']) {
    assert.ok(readFileSync(path.join(root, 'public', 'baked', file)).equals(readFileSync(path.join(expected, file))), file)
  }
})
