// Tests for the part of scripts/shot.mjs that needs no browser: the command
// line. Importing the script must not start Firefox (it only runs when
// executed directly), which is what keeps `npm test` independent of Firefox
// being installed; the first test would hang or fail otherwise.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArgs } from '../scripts/shot.mjs'

test('url and out are required; wait and size have defaults', () => {
  assert.deepEqual(
    parseArgs(['--url', 'http://127.0.0.1:9100/?debug', '--out', '/tmp/x/shot.png']),
    { url: 'http://127.0.0.1:9100/?debug', out: '/tmp/x/shot.png', waitMs: 3000, width: 1280, height: 720 }
  )
  assert.throws(() => parseArgs([]), /--url and --out are required/)
  assert.throws(() => parseArgs(['--url', 'http://x/']), /--url and --out are required/)
})

test('wait is milliseconds and size is WxH', () => {
  const opts = parseArgs(['--out', 'a.png', '--url', 'http://x/', '--wait', '0', '--size', '640x360'])
  assert.deepEqual([opts.waitMs, opts.width, opts.height], [0, 640, 360])
})

test('bad input is refused with a message instead of producing a wrong screenshot', () => {
  const base = ['--url', 'http://x/', '--out', 'a.png']
  assert.throws(() => parseArgs([...base, '--wait', 'soon']), /--wait must be/)
  assert.throws(() => parseArgs([...base, '--wait', '-1']), /--wait must be/)
  assert.throws(() => parseArgs([...base, '--size', '640']), /--size must look like/)
  assert.throws(() => parseArgs([...base, '--zoom', '2']), /unknown argument/)
  assert.throws(() => parseArgs([...base, 'stray']), /unknown argument/)
  assert.throws(() => parseArgs([...base, '--wait']), /needs a value/)
  assert.throws(() => parseArgs(['--url', 'http://x/', '--out', 'a.jpg']), /must end in \.png/)
})
