// Tests for scripts/is-main.mjs, through the scripts that use it: started by
// a path that goes through a symbolic link, each one must still run. Before
// the fix they did nothing and exited with code 0, which a build takes for
// success.
//
// Each script is started with a bad command line, so that "it ran" shows as
// its usage error and nothing is baked, drawn or photographed. That importing
// a script does NOT run it is covered by the tests that import them
// (bake, shot, blockout-svg): they would start a bake or a browser otherwise.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from '../scripts/is-main.mjs'

const scripts = fileURLToPath(new URL('../scripts', import.meta.url))
const temporary = mkdtempSync(path.join(tmpdir(), 'nonzero-is-main-test-'))
after(() => rmSync(temporary, { recursive: true, force: true }))

const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })

// Creating a symbolic link needs special rights on Windows.
const skip = process.platform === 'win32' ? 'symbolic links need special rights on Windows' : false

test('a script started through a symlinked directory runs', { skip }, () => {
  const link = path.join(temporary, 'linked-scripts')
  symlinkSync(scripts, link, 'dir')
  const cases = [
    ['bake.mjs', /usage: node scripts\/bake\.mjs/, 2],
    ['shot.mjs', /shot failed: unknown argument/, 1],
    ['blockout-svg.mjs', /usage: node scripts\/blockout-svg\.mjs/, 1],
    ['walk.mjs', /Unknown option '--no-such-option'/, 1],
  ]
  for (const [script, message, code] of cases) {
    const direct = run(path.join(scripts, script), '--no-such-option')
    const linked = run(path.join(link, script), '--no-such-option')
    assert.match(direct.stderr, message, `${script}, started directly`)
    assert.match(linked.stderr, message, `${script}, started through the link`)
    assert.equal(linked.status, code, `${script} through the link exits like the direct run`)
    assert.equal(direct.status, code)
  }
})

test('a script started through a symlink to the file itself runs', { skip }, () => {
  const link = path.join(temporary, 'bake-link.mjs')
  symlinkSync(path.join(scripts, 'bake.mjs'), link, 'file')
  const result = run(link, '--no-such-option')
  assert.match(result.stderr, /usage: node scripts\/bake\.mjs/)
  assert.equal(result.status, 2)
})

test('a module that was imported is not the main module, whatever argv[1] is', () => {
  // Here the program is the test runner's file, not is-main.mjs or this URL's neighbour.
  assert.equal(isMain(new URL('../scripts/bake.mjs', import.meta.url).href), false)
  assert.equal(isMain(import.meta.url), true, 'this file is what Node was started with')

  const saved = process.argv[1]
  try {
    process.argv[1] = path.join(temporary, 'does-not-exist.mjs')
    assert.equal(isMain(import.meta.url), false, 'an argv[1] that is no file')
    process.argv.length = 1 // as under `node -e`
    assert.equal(isMain(import.meta.url), false, 'no argv[1] at all')
  } finally {
    process.argv[1] = saved
  }
})
